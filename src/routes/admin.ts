import { Router } from "express";
import bcrypt from "bcryptjs";
import { and, count, desc, eq, gte, ilike, or } from "drizzle-orm";
import { db } from "../db/index.ts";
import {
  aiUsageLogs,
  auditLogs,
  businesses,
  customers,
  manualPayments,
  obligations,
  sales,
  subscriptions,
  transactions,
  users,
} from "../db/schema.ts";
import { isBootstrapAdminEmail } from "../db/users.ts";
import { requireAdmin, requireAuth, type AuthRequest } from "../middleware/auth.ts";
import {
  MANUAL_BANK_ACCOUNT,
  SUBSCRIPTION_PLANS,
  computeSubscriptionPeriodEnd,
  validatePasswordInput,
} from "../lib/billing.ts";

const router = Router();
router.use(requireAuth, requireAdmin);

router.get("/overview", async (_req: AuthRequest, res) => {
  try {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 86_400_000);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86_400_000);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    const [
      [{ value: totalUsers }],
      [{ value: newUsers7d }],
      [{ value: newUsers30d }],
      [{ value: totalBusinesses }],
      [{ value: totalTransactions }],
      [{ value: totalSales }],
      [{ value: totalCustomers }],
      [{ value: totalObligations }],
      [{ value: monthlyAiRequests }],
      [{ value: pendingManualPayments }],
      allSubs,
      approvedManualSums,
      recentAudit,
    ] = await Promise.all([
      db.select({ value: count() }).from(users),
      db.select({ value: count() }).from(users).where(gte(users.createdAt, sevenDaysAgo)),
      db.select({ value: count() }).from(users).where(gte(users.createdAt, thirtyDaysAgo)),
      db.select({ value: count() }).from(businesses).where(eq(businesses.deleted, 0)),
      db.select({ value: count() }).from(transactions).where(eq(transactions.deleted, 0)),
      db.select({ value: count() }).from(sales).where(eq(sales.deleted, 0)),
      db.select({ value: count() }).from(customers).where(eq(customers.deleted, 0)),
      db.select({ value: count() }).from(obligations).where(eq(obligations.deleted, 0)),
      db
        .select({ value: count() })
        .from(aiUsageLogs)
        .where(gte(aiUsageLogs.createdAt, monthStart)),
      db
        .select({ value: count() })
        .from(manualPayments)
        .where(eq(manualPayments.status, "pending")),
      db.select({ planCode: subscriptions.planCode, status: subscriptions.status }).from(subscriptions),
      db
        .select({ amountNgn: manualPayments.amountNgn })
        .from(manualPayments)
        .where(eq(manualPayments.status, "approved")),
      db
        .select({
          id: auditLogs.id,
          userId: auditLogs.userId,
          workspaceId: auditLogs.workspaceId,
          action: auditLogs.action,
          entityType: auditLogs.entityType,
          entityId: auditLogs.entityId,
          summary: auditLogs.summary,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt))
        .limit(20),
    ]);

    const planCounts: Record<string, number> = {};
    let paidSubscriptions = 0;
    for (const s of allSubs) {
      planCounts[s.planCode] = (planCounts[s.planCode] || 0) + 1;
      if (s.planCode !== "free" && s.status === "active") paidSubscriptions += 1;
    }

    const approvedManualRevenueNgn = approvedManualSums.reduce(
      (sum, row) => sum + Number(row.amountNgn || 0),
      0
    );

    const planBreakdown = SUBSCRIPTION_PLANS.map((p) => ({
      code: p.code,
      name: p.name,
      count: planCounts[p.code] || 0,
    }));

    return res.json({
      metrics: {
        totalUsers: Number(totalUsers),
        newUsers7d: Number(newUsers7d),
        newUsers30d: Number(newUsers30d),
        paidSubscriptions,
        pendingManualPayments: Number(pendingManualPayments),
        approvedManualRevenueNgn,
        totalBusinesses: Number(totalBusinesses),
        totalTransactions: Number(totalTransactions),
        totalSales: Number(totalSales),
        totalCustomers: Number(totalCustomers),
        totalObligations: Number(totalObligations),
        monthlyAiRequests: Number(monthlyAiRequests),
      },
      planBreakdown,
      bankAccount: MANUAL_BANK_ACCOUNT,
      recentAudit,
    });
  } catch (error) {
    console.error("[admin/overview]", error);
    return res.status(500).json({ error: "Failed to load admin overview" });
  }
});

router.get("/users", async (req: AuthRequest, res) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const limitParam = Math.min(Math.max(Number(req.query.limit) || 100, 1), 250);

    const whereClause = q
      ? or(ilike(users.name, `%${q}%`), ilike(users.email, `%${q}%`))
      : undefined;

    const [userRows, subRows, bizRows, txRows] = await Promise.all([
      db
        .select({
          id: users.id,
          uid: users.uid,
          name: users.name,
          email: users.email,
          currency: users.currency,
          accountType: users.accountType,
          role: users.role,
          onboardingCompleted: users.onboardingCompleted,
          createdAt: users.createdAt,
          hasPassword: users.passwordHash,
        })
        .from(users)
        .where(whereClause)
        .orderBy(desc(users.createdAt))
        .limit(limitParam),
      db.select().from(subscriptions),
      db
        .select({ userId: businesses.userId, value: count() })
        .from(businesses)
        .where(eq(businesses.deleted, 0))
        .groupBy(businesses.userId),
      db
        .select({ userId: transactions.userId, value: count() })
        .from(transactions)
        .where(eq(transactions.deleted, 0))
        .groupBy(transactions.userId),
    ]);

    const subMap = new Map(subRows.map((s) => [s.userId, s]));
    const bizMap = new Map(bizRows.map((b) => [b.userId, Number(b.value)]));
    const txMap = new Map(txRows.map((t) => [t.userId, Number(t.value)]));

    const formatted = userRows.map((u) => {
      const sub = subMap.get(u.id);
      return {
        id: u.id,
        uid: u.uid,
        name: u.name,
        email: u.email,
        currency: u.currency,
        accountType: u.accountType,
        role: isBootstrapAdminEmail(u.email) ? "admin" : u.role,
        onboardingCompleted: u.onboardingCompleted,
        hasPassword: Boolean(u.hasPassword),
        authProvider: u.uid.startsWith("local:") ? "Email & Password" : "Google / Firebase",
        planCode: sub?.planCode || "free",
        billingCycle: sub?.billingCycle || "monthly",
        subscriptionStatus: sub?.status || "active",
        currentPeriodEnd: sub?.currentPeriodEnd || null,
        businessCount: bizMap.get(u.id) || 0,
        transactionCount: txMap.get(u.id) || 0,
        createdAt: u.createdAt,
      };
    });

    return res.json({ users: formatted });
  } catch (error) {
    console.error("[admin/users]", error);
    return res.status(500).json({ error: "Failed to load users" });
  }
});

router.post("/users/:id/reset-password", async (req: AuthRequest, res) => {
  const targetUserId = Number(req.params.id);
  if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
    return res.status(400).json({ error: "Invalid user ID" });
  }

  const check = validatePasswordInput(req.body?.newPassword);
  if (!check.ok) {
    return res.status(400).json({ error: check.error });
  }

  try {
    const [target] = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
    if (!target) {
      return res.status(404).json({ error: "User not found" });
    }

    const passwordHash = bcrypt.hashSync(check.password, 10);

    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ passwordHash })
        .where(eq(users.id, targetUserId));

      await tx.insert(auditLogs).values({
        userId: req.userId!,
        workspaceId: "admin",
        action: "admin.password_reset",
        entityType: "user",
        entityId: String(targetUserId),
        summary: `Admin ${req.user!.email} reset password for ${target.email}`,
      });
    });

    return res.json({
      ok: true,
      message: target.uid.startsWith("local:")
        ? `Password updated for ${target.email}.`
        : `Local sign-in password set for ${target.email} (Google sign-in remains active).`,
    });
  } catch (error) {
    console.error("[admin/reset-password]", error);
    return res.status(500).json({ error: "Failed to reset password" });
  }
});

router.patch("/users/:id/role", async (req: AuthRequest, res) => {
  const targetUserId = Number(req.params.id);
  const nextRole = req.body?.role;
  if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
    return res.status(400).json({ error: "Invalid user ID" });
  }
  if (nextRole !== "user" && nextRole !== "admin") {
    return res.status(400).json({ error: "Role must be 'user' or 'admin'" });
  }
  if (targetUserId === req.userId && nextRole !== "admin") {
    return res.status(400).json({ error: "You cannot remove your own admin access" });
  }

  try {
    const [target] = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
    if (!target) {
      return res.status(404).json({ error: "User not found" });
    }
    if (isBootstrapAdminEmail(target.email) && nextRole !== "admin") {
      return res.status(400).json({ error: "Primary owner account must remain admin" });
    }

    const [updated] = await db.transaction(async (tx) => {
      const rows = await tx
        .update(users)
        .set({ role: nextRole })
        .where(eq(users.id, targetUserId))
        .returning({ id: users.id, email: users.email, role: users.role });

      await tx.insert(auditLogs).values({
        userId: req.userId!,
        workspaceId: "admin",
        action: "admin.role_updated",
        entityType: "user",
        entityId: String(targetUserId),
        summary: `Admin ${req.user!.email} changed role for ${target.email} to ${nextRole}`,
      });
      return rows;
    });

    return res.json({ user: updated });
  } catch (error) {
    console.error("[admin/role]", error);
    return res.status(500).json({ error: "Failed to update user role" });
  }
});

router.get("/payments", async (req: AuthRequest, res) => {
  try {
    const statusFilter =
      typeof req.query.status === "string" ? req.query.status.trim().toLowerCase() : "all";

    const whereClause =
      statusFilter === "pending" || statusFilter === "approved" || statusFilter === "rejected"
        ? eq(manualPayments.status, statusFilter)
        : undefined;

    const rows = await db
      .select({
        id: manualPayments.id,
        userId: manualPayments.userId,
        userName: users.name,
        userEmail: users.email,
        planCode: manualPayments.planCode,
        billingCycle: manualPayments.billingCycle,
        amountNgn: manualPayments.amountNgn,
        bankName: manualPayments.bankName,
        accountName: manualPayments.accountName,
        accountNumber: manualPayments.accountNumber,
        senderName: manualPayments.senderName,
        transferReference: manualPayments.transferReference,
        note: manualPayments.note,
        status: manualPayments.status,
        reviewedByUserId: manualPayments.reviewedByUserId,
        reviewNote: manualPayments.reviewNote,
        reviewedAt: manualPayments.reviewedAt,
        createdAt: manualPayments.createdAt,
      })
      .from(manualPayments)
      .innerJoin(users, eq(manualPayments.userId, users.id))
      .where(whereClause)
      .orderBy(desc(manualPayments.createdAt))
      .limit(150);

    return res.json({ payments: rows, bankAccount: MANUAL_BANK_ACCOUNT });
  } catch (error) {
    console.error("[admin/payments]", error);
    return res.status(500).json({ error: "Failed to load manual payments" });
  }
});

router.post("/payments/:id/approve", async (req: AuthRequest, res) => {
  const paymentId = Number(req.params.id);
  if (!Number.isInteger(paymentId) || paymentId <= 0) {
    return res.status(400).json({ error: "Invalid payment ID" });
  }
  const reviewNote =
    typeof req.body?.reviewNote === "string" && req.body.reviewNote.trim()
      ? req.body.reviewNote.trim().slice(0, 300)
      : "Confirmed Moniepoint MFB transfer";

  try {
    const result = await db.transaction(async (tx) => {
      const [updatedPayment] = await tx
        .update(manualPayments)
        .set({
          status: "approved",
          reviewedByUserId: req.userId!,
          reviewNote,
          reviewedAt: new Date(),
        })
        .where(and(eq(manualPayments.id, paymentId), eq(manualPayments.status, "pending")))
        .returning();

      if (!updatedPayment) {
        return null;
      }

      const cycle = updatedPayment.billingCycle === "annual" ? "annual" : "monthly";
      const periodEnd = computeSubscriptionPeriodEnd(cycle);
      const refTag = `MANUAL-${updatedPayment.transferReference}`;

      const [sub] = await tx
        .insert(subscriptions)
        .values({
          userId: updatedPayment.userId,
          planCode: updatedPayment.planCode,
          billingCycle: cycle,
          status: "active",
          paystackReference: refTag,
          currentPeriodEnd: periodEnd,
        })
        .onConflictDoUpdate({
          target: subscriptions.userId,
          set: {
            planCode: updatedPayment.planCode,
            billingCycle: cycle,
            status: "active",
            paystackReference: refTag,
            currentPeriodEnd: periodEnd,
            updatedAt: new Date(),
          },
        })
        .returning();

      await tx.insert(auditLogs).values([
        {
          userId: updatedPayment.userId,
          workspaceId: "billing",
          action: "billing.manual_approved",
          entityType: "manual_payment",
          entityId: String(updatedPayment.id),
          summary: `Subscription upgraded to ${updatedPayment.planCode} (${cycle}) via Moniepoint transfer ${updatedPayment.transferReference}`,
        },
        {
          userId: req.userId!,
          workspaceId: "admin",
          action: "admin.payment_approved",
          entityType: "manual_payment",
          entityId: String(updatedPayment.id),
          summary: `Approved manual transfer #${updatedPayment.id} (₦${updatedPayment.amountNgn.toLocaleString()} · Ref ${updatedPayment.transferReference})`,
        },
      ]);

      return { payment: updatedPayment, subscription: sub };
    });

    if (!result) {
      return res.status(409).json({
        error: "Payment request was not found or has already been reviewed.",
      });
    }

    return res.json({ approved: true, ...result });
  } catch (error) {
    console.error("[admin/payments/approve]", error);
    return res.status(500).json({ error: "Failed to approve manual payment" });
  }
});

router.post("/payments/:id/reject", async (req: AuthRequest, res) => {
  const paymentId = Number(req.params.id);
  if (!Number.isInteger(paymentId) || paymentId <= 0) {
    return res.status(400).json({ error: "Invalid payment ID" });
  }
  const reviewNote =
    typeof req.body?.reviewNote === "string" && req.body.reviewNote.trim()
      ? req.body.reviewNote.trim().slice(0, 300)
      : "Transfer could not be matched to bank statement";

  try {
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(manualPayments)
        .set({
          status: "rejected",
          reviewedByUserId: req.userId!,
          reviewNote,
          reviewedAt: new Date(),
        })
        .where(and(eq(manualPayments.id, paymentId), eq(manualPayments.status, "pending")))
        .returning();

      if (!row) return null;

      await tx.insert(auditLogs).values([
        {
          userId: row.userId,
          workspaceId: "billing",
          action: "billing.manual_rejected",
          entityType: "manual_payment",
          entityId: String(row.id),
          summary: `Manual transfer ${row.transferReference} rejected: ${reviewNote}`,
        },
        {
          userId: req.userId!,
          workspaceId: "admin",
          action: "admin.payment_rejected",
          entityType: "manual_payment",
          entityId: String(row.id),
          summary: `Rejected manual transfer #${row.id} (Ref ${row.transferReference}): ${reviewNote}`,
        },
      ]);

      return row;
    });

    if (!updated) {
      return res.status(409).json({
        error: "Payment request was not found or has already been reviewed.",
      });
    }

    return res.json({ rejected: true, payment: updated });
  } catch (error) {
    console.error("[admin/payments/reject]", error);
    return res.status(500).json({ error: "Failed to reject manual payment" });
  }
});

export default router;
