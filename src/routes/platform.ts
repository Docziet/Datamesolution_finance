import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { and, count, desc, eq, gte, inArray } from "drizzle-orm";
import { GoogleGenAI } from "@google/genai";
import { db } from "../db/index.ts";
import {
  aiUsageLogs,
  auditLogs,
  bizExpenses,
  businesses,
  customers,
  externalProjects,
  manualPayments,
  obligations,
  payments,
  personalObligations,
  personalRepayments,
  projectEntries,
  sales,
  subscriptions,
  transactions,
  transfers,
  whatsappLinks,
} from "../db/schema.ts";
import { requireAuth, type AuthRequest } from "../middleware/auth.ts";
import {
  MANUAL_BANK_ACCOUNT,
  SUBSCRIPTION_PLANS,
  computeSubscriptionPeriodEnd,
  validateManualPaymentInput,
} from "../lib/billing.ts";
import { businessData, businessSummary, generalOverview } from "../../shared/business.js";
import { fmtMinor } from "../../shared/money.js";
import { resolvePeriod } from "../../shared/periods.js";
import { normalizePhone } from "../../shared/reminders.js";

export { MANUAL_BANK_ACCOUNT, SUBSCRIPTION_PLANS };

async function activateSubscription(
  userId: number,
  planCode: string,
  billingCycle: "monthly" | "annual",
  paystackReference: string
) {
  const periodEnd = computeSubscriptionPeriodEnd(billingCycle);
  const [sub] = await db
    .insert(subscriptions)
    .values({
      userId,
      planCode,
      billingCycle,
      status: "active",
      paystackReference,
      currentPeriodEnd: periodEnd,
    })
    .onConflictDoUpdate({
      target: subscriptions.userId,
      set: {
        planCode,
        billingCycle,
        status: "active",
        paystackReference,
        currentPeriodEnd: periodEnd,
        updatedAt: new Date(),
      },
    })
    .returning();
  return sub;
}

export const billingRouter = Router();

billingRouter.get("/plans", (_req, res) => {
  res.json({
    plans: SUBSCRIPTION_PLANS,
    paystackConfigured: Boolean(process.env.PAYSTACK_SECRET_KEY),
    bankAccount: MANUAL_BANK_ACCOUNT,
  });
});

billingRouter.get("/status", requireAuth, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!;
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    const [[sub], [{ value: aiRequests }], [{ value: bizCount }], myManualPayments] = await Promise.all([
      db.select().from(subscriptions).where(eq(subscriptions.userId, userId)).limit(1),
      db
        .select({ value: count() })
        .from(aiUsageLogs)
        .where(and(eq(aiUsageLogs.userId, userId), gte(aiUsageLogs.createdAt, monthStart))),
      db
        .select({ value: count() })
        .from(businesses)
        .where(and(eq(businesses.userId, userId), eq(businesses.deleted, 0))),
      db
        .select()
        .from(manualPayments)
        .where(eq(manualPayments.userId, userId))
        .orderBy(desc(manualPayments.createdAt))
        .limit(15),
    ]);

    const currentPlan =
      SUBSCRIPTION_PLANS.find((p) => p.code === (sub?.planCode || "free")) ||
      SUBSCRIPTION_PLANS[0];

    return res.json({
      subscription: sub || { planCode: "free", billingCycle: "monthly", status: "active" },
      plan: currentPlan,
      usage: {
        monthlyAiRequests: Number(aiRequests),
        businesses: Number(bizCount),
      },
      paystackConfigured: Boolean(process.env.PAYSTACK_SECRET_KEY),
      bankAccount: MANUAL_BANK_ACCOUNT,
      manualPayments: myManualPayments,
    });
  } catch (error) {
    console.error("[billing/status]", error);
    return res.status(500).json({ error: "Failed to load billing status" });
  }
});

billingRouter.get("/manual", requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(manualPayments)
      .where(eq(manualPayments.userId, req.userId!))
      .orderBy(desc(manualPayments.createdAt))
      .limit(25);
    return res.json({
      bankAccount: MANUAL_BANK_ACCOUNT,
      payments: rows,
    });
  } catch (error) {
    console.error("[billing/manual GET]", error);
    return res.status(500).json({ error: "Failed to load manual payment requests" });
  }
});

billingRouter.post("/manual", requireAuth, async (req: AuthRequest, res) => {
  try {
    const validated = validateManualPaymentInput(req.body || {});
    if (!validated.ok) {
      return res.status(400).json({ error: validated.error });
    }

    const userId = req.userId!;
    const existingDuplicate = await db
      .select({ id: manualPayments.id, status: manualPayments.status })
      .from(manualPayments)
      .where(
        and(
          eq(manualPayments.transferReference, validated.transferReference),
          inArray(manualPayments.status, ["pending", "approved"])
        )
      )
      .limit(1);

    if (existingDuplicate.length > 0) {
      return res.status(409).json({
        error: "A manual payment with this transfer reference has already been submitted.",
      });
    }

    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(manualPayments)
        .values({
          userId,
          planCode: validated.plan.code,
          billingCycle: validated.billingCycle,
          amountNgn: validated.amountNgn,
          bankName: MANUAL_BANK_ACCOUNT.bankName,
          accountName: MANUAL_BANK_ACCOUNT.accountName,
          accountNumber: MANUAL_BANK_ACCOUNT.accountNumber,
          senderName: validated.senderName,
          transferReference: validated.transferReference,
          note: validated.note,
          status: "pending",
        })
        .returning();

      await tx.insert(auditLogs).values({
        userId,
        workspaceId: "billing",
        action: "billing.manual_submitted",
        entityType: "manual_payment",
        entityId: String(row.id),
        summary: `Submitted manual transfer of ₦${validated.amountNgn.toLocaleString()} for ${validated.plan.name} (${validated.billingCycle}) · Ref ${validated.transferReference}`,
      });

      return row;
    });

    return res.status(201).json({ payment: created, bankAccount: MANUAL_BANK_ACCOUNT });
  } catch (error) {
    console.error("[billing/manual POST]", error);
    return res.status(500).json({ error: "Failed to submit manual payment notification" });
  }
});

billingRouter.post("/checkout", requireAuth, async (req: AuthRequest, res) => {
  const { planCode, billingCycle = "monthly" } = req.body || {};
  const plan = SUBSCRIPTION_PLANS.find((p) => p.code === planCode);
  if (!plan) return res.status(400).json({ error: "Unknown subscription plan" });

  if (plan.code === "free") {
    await activateSubscription(req.userId!, "free", "monthly", "free-tier");
    return res.json({ activated: true, planCode: "free" });
  }

  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) {
    return res.status(503).json({
      configured: false,
      error: "Paystack billing is not configured yet. Set PAYSTACK_SECRET_KEY in Settings > Secrets.",
    });
  }

  const amountKobo = (billingCycle === "annual" ? plan.annualNgn : plan.monthlyNgn) * 100;
  if (amountKobo <= 0) {
    return res.status(400).json({ error: "Enterprise plans require custom invoicing." });
  }

  const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https");
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "");
  const origin = process.env.APP_URL || (host ? `${proto}://${host}` : undefined);
  const callbackUrl = origin ? `${origin.replace(/\/$/, "")}/settings` : undefined;

  try {
    const r = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: req.user!.email,
        amount: amountKobo,
        callback_url: callbackUrl,
        metadata: { userId: req.userId, planCode: plan.code, billingCycle },
      }),
    });
    const data = (await r.json()) as { status?: boolean; message?: string; data?: any };
    if (!r.ok || !data.status) {
      return res.status(502).json({ error: data.message || "Paystack initialization failed" });
    }
    return res.json({
      configured: true,
      authorizationUrl: data.data?.authorization_url,
      reference: data.data?.reference,
    });
  } catch (err: any) {
    return res.status(502).json({ error: err?.message || "Unable to reach Paystack" });
  }
});

billingRouter.get("/verify", requireAuth, async (req: AuthRequest, res) => {
  const reference = String(req.query.reference || "").trim();
  if (!reference) return res.status(400).json({ error: "reference is required" });

  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) {
    return res.status(503).json({ error: "PAYSTACK_SECRET_KEY is not configured" });
  }

  try {
    const r = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      { headers: { Authorization: `Bearer ${secret}` } }
    );
    const data = (await r.json()) as { status?: boolean; message?: string; data?: any };
    if (!r.ok || !data.status || data.data?.status !== "success") {
      return res.status(400).json({ error: data.message || "Payment has not succeeded yet" });
    }

    const meta = data.data?.metadata || {};
    const metaUserId = Number(meta.userId);
    if (metaUserId && metaUserId !== req.userId) {
      return res.status(403).json({ error: "Payment reference does not belong to this account" });
    }

    const planCode = String(meta.planCode || "");
    if (!SUBSCRIPTION_PLANS.some((p) => p.code === planCode)) {
      return res.status(400).json({ error: "Invalid plan metadata on transaction" });
    }
    const billingCycle = meta.billingCycle === "annual" ? "annual" : "monthly";
    const sub = await activateSubscription(req.userId!, planCode, billingCycle, reference);
    return res.json({ verified: true, subscription: sub });
  } catch (err: any) {
    return res.status(502).json({ error: err?.message || "Failed to verify Paystack reference" });
  }
});

billingRouter.post("/webhook", async (req, res) => {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  const sig = String(req.headers["x-paystack-signature"] || "");
  if (!secret || !sig) return res.status(401).json({ error: "Unauthorized webhook" });

  const rawBody: Buffer = (req as any).rawBody || Buffer.from(JSON.stringify(req.body || {}), "utf8");
  const hash = createHmac("sha512", secret).update(rawBody).digest("hex");

  const hashBuf = Buffer.from(hash, "utf8");
  const sigBuf = Buffer.from(sig, "utf8");
  if (hashBuf.length !== sigBuf.length || !timingSafeEqual(hashBuf, sigBuf)) {
    return res.status(401).json({ error: "Invalid signature" });
  }

  const event = req.body;
  if (event?.event === "charge.success") {
    const meta = event.data?.metadata || {};
    const userId = Number(meta.userId);
    const planCode = String(meta.planCode || "");
    const billingCycle = meta.billingCycle === "annual" ? "annual" : "monthly";
    const ref = String(event.data?.reference || "");
    if (userId && SUBSCRIPTION_PLANS.some((p) => p.code === planCode)) {
      await activateSubscription(userId, planCode, billingCycle, ref);
    }
  }
  return res.json({ received: true });
});

export const whatsappRouter = Router();

async function sendWhatsAppReply(to: string, text: string) {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneId) return false;

  const r = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "text",
      text: { body: text.slice(0, 4000) },
    }),
  });
  return r.ok;
}

function parseQuickWhatsAppTx(body: string) {
  const clean = body.trim();
  const isIncome = /^(received|earned|got|income|salary|sold)\b/i.test(clean);
  const isExpense = /^(spent|paid|bought|expense|cost)\b/i.test(clean);
  if (!isIncome && !isExpense) return null;

  const m = clean.match(/(?:₦|ngn|\$|£|€)?\s*([\d,]+(?:\.\d{1,2})?)\s*(k|m)?/i);
  if (!m) return null;
  let amount = Number(m[1].replace(/,/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  if (m[2]?.toLowerCase() === "k") amount *= 1000;
  if (m[2]?.toLowerCase() === "m") amount *= 1_000_000;

  return {
    type: isIncome ? "income" : "expense",
    amount: Math.round(amount * 100) / 100,
    note: clean.slice(0, 180),
  };
}

async function buildWhatsAppSummary(userId: number, defaultBusinessId: string | null) {
  const now = new Date();
  const period = resolvePeriod("this_month", now);
  const [userBiz, userTx, userSales, userExp, userObs, userPay, userCust, userXfer, userPersObs, userPersReps, userProjects, userProjEntries] =
    await Promise.all([
      db.select().from(businesses).where(and(eq(businesses.userId, userId), eq(businesses.deleted, 0))),
      db.select().from(transactions).where(and(eq(transactions.userId, userId), eq(transactions.deleted, 0))),
      db.select().from(sales).where(and(eq(sales.userId, userId), eq(sales.deleted, 0))),
      db.select().from(bizExpenses).where(and(eq(bizExpenses.userId, userId), eq(bizExpenses.deleted, 0))),
      db.select().from(obligations).where(and(eq(obligations.userId, userId), eq(obligations.deleted, 0))),
      db.select().from(payments).where(and(eq(payments.userId, userId), eq(payments.deleted, 0))),
      db.select().from(customers).where(and(eq(customers.userId, userId), eq(customers.deleted, 0))),
      db.select().from(transfers).where(and(eq(transfers.userId, userId), eq(transfers.deleted, 0))),
      db.select().from(personalObligations).where(and(eq(personalObligations.userId, userId), eq(personalObligations.deleted, 0))),
      db.select().from(personalRepayments).where(and(eq(personalRepayments.userId, userId), eq(personalRepayments.deleted, 0))),
      db.select().from(externalProjects).where(and(eq(externalProjects.userId, userId), eq(externalProjects.deleted, 0))),
      db.select().from(projectEntries).where(and(eq(projectEntries.userId, userId), eq(projectEntries.deleted, 0))),
    ]);

  const tables = {
    sales: userSales,
    biz_expenses: userExp,
    obligations: userObs,
    payments: userPay,
    customers: userCust,
    transfers: userXfer,
    personal_obligations: userPersObs,
    personal_repayments: userPersReps,
    external_projects: userProjects,
    project_entries: userProjEntries,
    categories: [],
    channels: [],
  };

  if (defaultBusinessId) {
    const biz = userBiz.find((b) => b.id === defaultBusinessId);
    if (biz) {
      const s: any = businessSummary(businessData(tables, biz), period, { now });
      return `${biz.name} (This month):\n• Revenue: ${fmtMinor(s.revenue, biz.currency)}\n• Cash collected: ${fmtMinor(s.cashIn, biz.currency)}\n• Expenses: ${fmtMinor(s.expenses, biz.currency)}\n• Net profit: ${fmtMinor(s.netProfit, biz.currency)}\n• Outstanding credit/loans: ${fmtMinor(s.outstanding.totalMinor, biz.currency)} (${s.overdue.count} overdue)`;
    }
  }

  const ov: any = generalOverview({ personalTx: userTx, businesses: userBiz, tables, period, now });
  const lines = [
    `Datamesolution Finance (This month):`,
    `• Own personal balance: ${fmtMinor(ov.personal.balance)}`,
    `• Personal net cashflow: ${fmtMinor(ov.personal.net)}`,
    `• Active businesses: ${ov.businesses.length}`,
    `• Business profit: ${fmtMinor(ov.combined.businessProfit)}`,
    `• Business receivables: ${fmtMinor(ov.combined.outstandingCredit)} (${fmtMinor(ov.combined.overdue)} overdue)`,
  ];
  if (ov.personal.reimbursementReceivable > 0) {
    lines.push(`• Expected reimbursements: ${fmtMinor(ov.personal.reimbursementReceivable)}`);
  }
  if (ov.personal.lentOutstanding > 0) {
    lines.push(`• Personal money lent: ${fmtMinor(ov.personal.lentOutstanding)}`);
  }
  if (ov.personal.borrowedOutstanding > 0) {
    lines.push(`• Personal money borrowed: ${fmtMinor(ov.personal.borrowedOutstanding)}`);
  }
  if (ov.personal.thirdPartyHeld > 0) {
    lines.push(`• Third-party funds held: ${fmtMinor(ov.personal.thirdPartyHeld)}`);
  }
  return lines.join("\n");
}

whatsappRouter.get("/status", requireAuth, async (req: AuthRequest, res) => {
  try {
    const [link] = await db
      .select()
      .from(whatsappLinks)
      .where(eq(whatsappLinks.userId, req.userId!))
      .limit(1);
    return res.json({
      configured: Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
      link: link || null,
    });
  } catch (error) {
    console.error("[whatsapp/status]", error);
    return res.status(500).json({ error: "Failed to load WhatsApp status" });
  }
});

whatsappRouter.post("/link", requireAuth, async (req: AuthRequest, res) => {
  try {
    const { phoneNumber, defaultBusinessId, notificationsEnabled = true } = req.body || {};
    if (typeof phoneNumber !== "string" || !/^[+\d][\d\s()-]{6,20}$/.test(phoneNumber.trim())) {
      return res.status(400).json({ error: "Enter a valid WhatsApp phone number" });
    }
    const cleanPhone = phoneNumber.trim();
    const linkCode = `DMF-${randomInt(100000, 999999)}`;

    const [saved] = await db
      .insert(whatsappLinks)
      .values({
        userId: req.userId!,
        phoneNumber: cleanPhone,
        linkCode,
        defaultBusinessId: typeof defaultBusinessId === "string" && defaultBusinessId ? defaultBusinessId : null,
        verified: false,
        notificationsEnabled: Boolean(notificationsEnabled),
      })
      .onConflictDoUpdate({
        target: whatsappLinks.userId,
        set: {
          phoneNumber: cleanPhone,
          linkCode,
          defaultBusinessId: typeof defaultBusinessId === "string" && defaultBusinessId ? defaultBusinessId : null,
          verified: false,
          notificationsEnabled: Boolean(notificationsEnabled),
        },
      })
      .returning();

    return res.json({ link: saved });
  } catch (error) {
    console.error("[whatsapp/link]", error);
    return res.status(500).json({ error: "Failed to create WhatsApp link" });
  }
});

whatsappRouter.delete("/link", requireAuth, async (req: AuthRequest, res) => {
  try {
    await db.delete(whatsappLinks).where(eq(whatsappLinks.userId, req.userId!));
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ error: "Failed to disconnect WhatsApp" });
  }
});

whatsappRouter.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (mode === "subscribe" && process.env.WHATSAPP_VERIFY_TOKEN && token === process.env.WHATSAPP_VERIFY_TOKEN) {
    return res.status(200).send(String(challenge || ""));
  }
  return res.status(403).json({ error: "Verification failed" });
});

whatsappRouter.post("/webhook", async (req, res) => {
  const appSecret = process.env.WHATSAPP_APP_SECRET;
  const sig = String(req.headers["x-hub-signature-256"] || "");
  if (!appSecret) {
    return res.status(503).json({ error: "WhatsApp webhook secret not configured" });
  }

  const rawBody: Buffer = (req as any).rawBody || Buffer.from(JSON.stringify(req.body || {}), "utf8");
  const expected = "sha256=" + createHmac("sha256", appSecret).update(rawBody).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(sig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return res.status(401).json({ error: "Invalid WhatsApp signature" });
  }

  const entry = req.body?.entry?.[0]?.changes?.[0]?.value;
  const msg = entry?.messages?.[0];
  if (msg?.text?.body && msg?.from) {
    const body = String(msg.text.body).trim();
    const senderDigits = normalizePhone(String(msg.from)) || String(msg.from).replace(/\D/g, "");
    const match = body.match(/DMF-\d{6}/i);

    if (match) {
      const code = match[0].toUpperCase();
      const [linked] = await db
        .update(whatsappLinks)
        .set({ verified: true, linkCode: null, phoneNumber: senderDigits })
        .where(eq(whatsappLinks.linkCode, code))
        .returning();

      if (linked) {
        await sendWhatsAppReply(
          msg.from,
          "Datamesolution Finance linked! Try sending:\n• summary\n• spent 3500 on lunch\n• received 50000 salary\n• or ask any question about your finances."
        );
      }
    } else {
      const links = await db.select().from(whatsappLinks).where(eq(whatsappLinks.verified, true));
      const matched = links.find((l) => {
        const stored = normalizePhone(l.phoneNumber || "") || String(l.phoneNumber || "").replace(/\D/g, "");
        return stored && stored === senderDigits;
      });

      if (matched) {
        const quick = parseQuickWhatsAppTx(body);
        if (quick) {
          const now = Date.now();
          await db.insert(transactions).values({
            id: randomUUID(),
            userId: matched.userId,
            categoryId: null,
            type: quick.type,
            amount: quick.amount,
            amountMinor: Math.round(quick.amount * 100),
            note: `${quick.note} (WhatsApp)`,
            date: new Date().toISOString(),
            updatedAt: now,
            syncedAt: now,
            deleted: 0,
          });
          await sendWhatsAppReply(
            msg.from,
            `Recorded ${quick.type} of ${fmtMinor(Math.round(quick.amount * 100))}: "${quick.note}".`
          );
        } else {
          const summaryText = await buildWhatsAppSummary(matched.userId, matched.defaultBusinessId);
          if (/^(summary|status|balance|report|overdue)$/i.test(body) || !process.env.GEMINI_API_KEY) {
            await sendWhatsAppReply(msg.from, summaryText);
          } else {
            try {
              const ai = new GoogleGenAI({
                apiKey: process.env.GEMINI_API_KEY,
                httpOptions: { headers: { "User-Agent": "aistudio-build" } },
              });
              const r = await ai.models.generateContent({
                model: process.env.GEMINI_MODEL || "gemini-4-hydrogen",
                contents: `Ledger snapshot:\n${summaryText}\n\nUser WhatsApp question: ${body}`,
                config: {
                  systemInstruction:
                    "Answer concisely for WhatsApp (under 120 words) using ONLY the figures in the ledger snapshot.",
                },
              });
              await sendWhatsAppReply(msg.from, (r.text || summaryText).trim());
            } catch {
              await sendWhatsAppReply(msg.from, summaryText);
            }
          }
        }
      }
    }
  }
  return res.json({ received: true });
});

export const auditRouter = Router();
auditRouter.use(requireAuth);

auditRouter.get("/", async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.userId, req.userId!))
      .orderBy(desc(auditLogs.createdAt))
      .limit(50);
    return res.json({ logs: rows });
  } catch {
    return res.status(500).json({ error: "Failed to load audit logs" });
  }
});

auditRouter.post("/", async (req: AuthRequest, res) => {
  try {
    const { workspaceId = "personal", action, entityType, entityId, summary } = req.body || {};
    if (!action || !entityType || !entityId || !summary) {
      return res.status(400).json({ error: "action, entityType, entityId and summary are required" });
    }
    const [row] = await db
      .insert(auditLogs)
      .values({
        userId: req.userId!,
        workspaceId: String(workspaceId).slice(0, 64),
        action: String(action).slice(0, 64),
        entityType: String(entityType).slice(0, 64),
        entityId: String(entityId).slice(0, 64),
        summary: String(summary).slice(0, 400),
      })
      .returning();
    return res.status(201).json({ log: row });
  } catch {
    return res.status(500).json({ error: "Failed to record audit log" });
  }
});
