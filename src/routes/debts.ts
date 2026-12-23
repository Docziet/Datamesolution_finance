import { Router } from "express";
import { and, eq } from "drizzle-orm";
import { db } from "../db/index.ts";
import {
  bizExpenses,
  businesses,
  contactMethods,
  contacts,
  customers,
  debtAuditLogs,
  obligationAllocations,
  obligations,
  payments,
  personalObligations,
  personalRepayments,
  projectEntries,
  sales,
  transactions,
  transfers,
} from "../db/schema.ts";
import { requireAuth, type AuthRequest } from "../middleware/auth.ts";
import { obligationState } from "../../shared/business.js";
import { personalObligationState } from "../../shared/ledger.js";
import {
  buildAllocationBatch,
  buildContactMerge,
  buildUnifiedDebtOverview,
} from "../../shared/contacts.js";
import { normalize, TABLES } from "../../shared/schema.js";

const router = Router();
router.use(requireAuth);

let debtSeq = Date.now();
function nextDebtSeq() {
  debtSeq = Math.max(Date.now(), debtSeq + 1);
  return debtSeq;
}

const DRIZZLE_MUTATION_TABLES: Record<string, any> = {
  contacts,
  contact_methods: contactMethods,
  customers,
  obligations,
  payments,
  personal_obligations: personalObligations,
  personal_repayments: personalRepayments,
  transactions,
  obligation_allocations: obligationAllocations,
  debt_audit_logs: debtAuditLogs,
};

async function loadUserDebtTables(userId: number) {
  const [
    bizRows,
    contactRows,
    methodRows,
    custRows,
    saleRows,
    obRows,
    payRows,
    pObRows,
    pRepRows,
    bExpRows,
    trRows,
    peRows,
  ] = await Promise.all([
    db.select().from(businesses).where(and(eq(businesses.userId, userId), eq(businesses.deleted, 0))),
    db.select().from(contacts).where(and(eq(contacts.userId, userId), eq(contacts.deleted, 0))),
    db.select().from(contactMethods).where(and(eq(contactMethods.userId, userId), eq(contactMethods.deleted, 0))),
    db.select().from(customers).where(and(eq(customers.userId, userId), eq(customers.deleted, 0))),
    db.select().from(sales).where(and(eq(sales.userId, userId), eq(sales.deleted, 0))),
    db.select().from(obligations).where(and(eq(obligations.userId, userId), eq(obligations.deleted, 0))),
    db.select().from(payments).where(and(eq(payments.userId, userId), eq(payments.deleted, 0))),
    db.select().from(personalObligations).where(and(eq(personalObligations.userId, userId), eq(personalObligations.deleted, 0))),
    db.select().from(personalRepayments).where(and(eq(personalRepayments.userId, userId), eq(personalRepayments.deleted, 0))),
    db.select().from(bizExpenses).where(and(eq(bizExpenses.userId, userId), eq(bizExpenses.deleted, 0))),
    db.select().from(transfers).where(and(eq(transfers.userId, userId), eq(transfers.deleted, 0))),
    db.select().from(projectEntries).where(and(eq(projectEntries.userId, userId), eq(projectEntries.deleted, 0))),
  ]);

  return {
    businesses: bizRows,
    tables: {
      contacts: contactRows,
      contact_methods: methodRows,
      customers: custRows,
      sales: saleRows,
      obligations: obRows,
      payments: payRows,
      personal_obligations: pObRows,
      personal_repayments: pRepRows,
      biz_expenses: bExpRows,
      transfers: trRows,
      project_entries: peRows,
    },
  };
}

router.get("/overview", async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!;
    const { businesses: bizRows, tables } = await loadUserDebtTables(userId);
    const overview = buildUnifiedDebtOverview({
      userCurrency: req.user?.currency || "NGN",
      businesses: bizRows,
      tables,
      now: new Date(),
    });
    return res.json(overview);
  } catch (err) {
    console.error("[debts/overview] error:", err);
    return res.status(500).json({ error: "Failed to build unified debt overview" });
  }
});

router.post("/allocate", async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!;
    const body = req.body || {};
    const totalAmountMinor = Number(body.totalAmountMinor);
    const strategy = body.strategy === "manual" ? "manual" : "fifo";
    const direction = body.direction === "payable" ? "payable" : "receivable";
    const contactId = typeof body.contactId === "string" && body.contactId.trim() ? body.contactId.trim() : null;
    const requestedObIds = Array.isArray(body.obligationIds)
      ? body.obligationIds.filter((x: unknown) => typeof x === "string")
      : null;

    if (!Number.isSafeInteger(totalAmountMinor) || totalAmountMinor <= 0) {
      return res.status(400).json({ error: "Enter a payment amount above 0." });
    }

    const result = await db.transaction(async (tx) => {
      const [bizRows, obRows, payRows, pObRows, pRepRows, saleRows] = await Promise.all([
        tx.select().from(businesses).where(and(eq(businesses.userId, userId), eq(businesses.deleted, 0))),
        tx.select().from(obligations).where(and(eq(obligations.userId, userId), eq(obligations.deleted, 0))),
        tx.select().from(payments).where(and(eq(payments.userId, userId), eq(payments.deleted, 0))),
        tx.select().from(personalObligations).where(and(eq(personalObligations.userId, userId), eq(personalObligations.deleted, 0))),
        tx.select().from(personalRepayments).where(and(eq(personalRepayments.userId, userId), eq(personalRepayments.deleted, 0))),
        tx.select().from(sales).where(and(eq(sales.userId, userId), eq(sales.deleted, 0))),
      ]);

      const bizById = new Map(bizRows.map((b) => [b.id, b]));
      const saleById = new Map(saleRows.map((s) => [s.id, s]));
      const now = new Date();
      const candidateObs: any[] = [];

      if (direction === "receivable") {
        for (const ob of obRows) {
          if (requestedObIds && !requestedObIds.includes(ob.id)) continue;
          if (!requestedObIds && contactId && ob.contactId && ob.contactId !== contactId) continue;
          const biz = bizById.get(ob.businessId);
          if (!biz || biz.archived) continue;
          const st = obligationState(ob, payRows, now);
          if (st.status === "cancelled" || st.outstandingMinor <= 0) continue;
          const sale = ob.saleId ? saleById.get(ob.saleId) : null;
          candidateObs.push({
            id: ob.id,
            obligationType: "business",
            direction: "receivable",
            workspaceId: ob.businessId,
            label: sale ? `${sale.title} (Credit Sale)` : ob.kind === "cash_loan" ? "Cash Loan Given" : "Credit Sale",
            issuedDate: ob.issuedDate,
            dueDate: ob.dueDate,
            outstandingMinor: st.outstandingMinor,
            principalOutstandingMinor: st.principalOutstandingMinor,
            interestOutstandingMinor: st.interestOutstandingMinor,
            feeOutstandingMinor: 0,
            status: st.status,
          });
        }
      }

      for (const po of pObRows) {
        const dir = po.kind === "borrowed" ? "payable" : "receivable";
        if (dir !== direction) continue;
        if (requestedObIds && !requestedObIds.includes(po.id)) continue;
        if (!requestedObIds && contactId && po.contactId && po.contactId !== contactId) continue;
        const st = personalObligationState(po, pRepRows, now);
        if (st.status === "cancelled" || st.outstandingMinor <= 0) continue;
        candidateObs.push({
          id: po.id,
          obligationType: "personal",
          direction: dir,
          workspaceId: po.workspaceId || "personal",
          label: po.kind === "borrowed" ? `Loan Received (${po.counterparty})` : `Loan Given (${po.counterparty})`,
          issuedDate: po.issuedDate,
          dueDate: po.dueDate,
          outstandingMinor: st.outstandingMinor,
          principalOutstandingMinor: st.principalOutstandingMinor,
          interestOutstandingMinor: st.interestOutstandingMinor,
          feeOutstandingMinor: st.feeOutstandingMinor,
          status: st.status,
        });
      }

      const filteredObs = requestedObIds
        ? candidateObs.filter((o) => requestedObIds.includes(o.id))
        : candidateObs;

      const batch = buildAllocationBatch(
        {
          contactId,
          obligations: filteredObs,
          totalAmountMinor,
          strategy,
          manualAllocations: Array.isArray(body.manualAllocations) ? body.manualAllocations : [],
          explicitSplit: body.explicitSplit || null,
          date: body.date || undefined,
          channel: body.channel || null,
          reference: body.reference || null,
          note: body.note || null,
        },
        now
      );

      if (!batch.ok) {
        return { ok: false as const, status: 400, error: batch.error };
      }

      let maxSeq = debtSeq;
      for (const item of batch.records) {
        const tbl = DRIZZLE_MUTATION_TABLES[item.table];
        if (!tbl || !TABLES[item.table]) continue;
        const values = normalize(item.table, item.record);
        maxSeq = nextDebtSeq();
        const row = {
          id: item.record.id,
          userId,
          ...values,
          updatedAt: Number(item.record.updatedAt || Date.now()),
          syncedAt: maxSeq,
          deleted: 0,
        };
        await tx.insert(tbl).values(row).onConflictDoUpdate({ target: tbl.id, set: row });
      }

      return {
        ok: true as const,
        allocationGroupId: batch.allocationGroupId,
        strategy: batch.strategy,
        allocations: batch.allocations.map((a: any) => ({
          obligationId: a.obligation.id,
          obligationType: a.obligation.obligationType,
          workspaceId: a.obligation.workspaceId,
          amountMinor: a.amountMinor,
          principalMinor: a.principalMinor,
          interestMinor: a.interestMinor,
          feeMinor: a.feeMinor,
          beforeOutstandingMinor: a.beforeOutstandingMinor,
          afterOutstandingMinor: a.afterOutstandingMinor,
        })),
        records: batch.records,
        serverTime: maxSeq,
      };
    });

    if (!result.ok) {
      return res.status(result.status || 400).json({ error: result.error });
    }
    return res.json(result);
  } catch (err) {
    console.error("[debts/allocate] error:", err);
    return res.status(500).json({ error: "Failed to record allocated payment" });
  }
});

router.post("/merge", async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!;
    const body = req.body || {};

    const result = await db.transaction(async (tx) => {
      const [contactRows, methodRows, custRows, obRows, pObRows, txRows, allocRows] = await Promise.all([
        tx.select().from(contacts).where(and(eq(contacts.userId, userId), eq(contacts.deleted, 0))),
        tx.select().from(contactMethods).where(and(eq(contactMethods.userId, userId), eq(contactMethods.deleted, 0))),
        tx.select().from(customers).where(and(eq(customers.userId, userId), eq(customers.deleted, 0))),
        tx.select().from(obligations).where(and(eq(obligations.userId, userId), eq(obligations.deleted, 0))),
        tx.select().from(personalObligations).where(and(eq(personalObligations.userId, userId), eq(personalObligations.deleted, 0))),
        tx.select().from(transactions).where(and(eq(transactions.userId, userId), eq(transactions.deleted, 0))),
        tx.select().from(obligationAllocations).where(and(eq(obligationAllocations.userId, userId), eq(obligationAllocations.deleted, 0))),
      ]);

      const mergeRes = buildContactMerge(
        {
          targetContactId: body.targetContactId,
          sourceContactIds: Array.isArray(body.sourceContactIds) ? body.sourceContactIds : [],
          customerIds: Array.isArray(body.customerIds) ? body.customerIds : [],
          personalObligationIds: Array.isArray(body.personalObligationIds) ? body.personalObligationIds : [],
          obligationIds: Array.isArray(body.obligationIds) ? body.obligationIds : [],
          reason: typeof body.reason === "string" && body.reason.trim() ? body.reason.trim() : "Manual contact merge",
        },
        {
          contacts: contactRows,
          contact_methods: methodRows,
          customers: custRows,
          obligations: obRows,
          personal_obligations: pObRows,
          transactions: txRows,
          obligation_allocations: allocRows,
        },
        new Date()
      );

      if (!mergeRes.ok) {
        return { ok: false as const, error: mergeRes.error };
      }

      let maxSeq = debtSeq;
      for (const item of mergeRes.records) {
        const tbl = DRIZZLE_MUTATION_TABLES[item.table];
        if (!tbl || !TABLES[item.table]) continue;
        const values = normalize(item.table, item.record);
        maxSeq = nextDebtSeq();
        const row = {
          id: item.record.id,
          userId,
          ...values,
          updatedAt: Number(item.record.updatedAt || Date.now()),
          syncedAt: maxSeq,
          deleted: item.record.deleted ? 1 : 0,
        };
        await tx.insert(tbl).values(row).onConflictDoUpdate({ target: tbl.id, set: row });
      }

      return {
        ok: true as const,
        summary: mergeRes.summary,
        targetContact: mergeRes.targetContact,
        records: mergeRes.records,
        serverTime: maxSeq,
      };
    });

    if (!result.ok) {
      return res.status(400).json({ error: result.error });
    }
    return res.json(result);
  } catch (err) {
    console.error("[debts/merge] error:", err);
    return res.status(500).json({ error: "Failed to merge contacts" });
  }
});

export default router;
