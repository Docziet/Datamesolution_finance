import { Router } from "express";
import { and, eq } from "drizzle-orm";
import { db } from "../db/index.ts";
import {
  categories,
  externalProjects,
  personalObligations,
  personalRepayments,
  projectEntries,
  transactions,
  transfers,
} from "../db/schema.ts";
import { requireAuth, type AuthRequest } from "../middleware/auth.ts";
import { effectiveTransactions, personalLedgerSummary, txMinor } from "../../shared/ledger.js";

const router = Router();
router.use(requireAuth);

function getWeekBounds(referenceDate = new Date()) {
  const start = new Date(referenceDate);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return { start, end };
}

const pct = (curr: number, prev: number) =>
  prev === 0 ? (curr === 0 ? 0 : 100) : Math.round(((curr - prev) / Math.abs(prev)) * 100);

async function buildWeeklyReport(userId: number, referenceDate = new Date()) {
  const { start, end } = getWeekBounds(referenceDate);
  const prevStart = new Date(start);
  prevStart.setDate(prevStart.getDate() - 7);

  const [allTx, userCats, userPersObs, userPersReps, userProjects, userProjEntries, userTransfers] =
    await Promise.all([
      db
        .select()
        .from(transactions)
        .where(and(eq(transactions.userId, userId), eq(transactions.deleted, 0))),
      db
        .select()
        .from(categories)
        .where(and(eq(categories.userId, userId), eq(categories.deleted, 0))),
      db
        .select()
        .from(personalObligations)
        .where(and(eq(personalObligations.userId, userId), eq(personalObligations.deleted, 0))),
      db
        .select()
        .from(personalRepayments)
        .where(and(eq(personalRepayments.userId, userId), eq(personalRepayments.deleted, 0))),
      db
        .select()
        .from(externalProjects)
        .where(and(eq(externalProjects.userId, userId), eq(externalProjects.deleted, 0))),
      db
        .select()
        .from(projectEntries)
        .where(and(eq(projectEntries.userId, userId), eq(projectEntries.deleted, 0))),
      db
        .select()
        .from(transfers)
        .where(and(eq(transfers.userId, userId), eq(transfers.deleted, 0))),
    ]);

  const activeTx = effectiveTransactions(allTx);
  const inBounds = (isoDate: string, a: Date, b: Date) => {
    const d = new Date(isoDate);
    return d >= a && d < b;
  };
  const thisWeekRows = activeTx.filter((t) => inBounds(t.date, start, end));

  const thisPeriod = { start, end };
  const prevPeriod = { start: prevStart, end: start };

  const currSummary = personalLedgerSummary({
    transactions: allTx,
    personalObligations: userPersObs,
    personalRepayments: userPersReps,
    externalProjects: userProjects,
    projectEntries: userProjEntries,
    transfers: userTransfers,
    period: thisPeriod,
    now: referenceDate,
  });
  const prevSummary = personalLedgerSummary({
    transactions: allTx,
    personalObligations: userPersObs,
    personalRepayments: userPersReps,
    externalProjects: userProjects,
    projectEntries: userProjEntries,
    transfers: userTransfers,
    period: prevPeriod,
    now: referenceDate,
  });

  const catNames = new Map(userCats.map((c) => [c.id, c.name]));
  const byCatMinor: Record<string, number> = {};
  for (const t of thisWeekRows) {
    if (t.type === "expense") {
      const label = (t.categoryId && catNames.get(t.categoryId)) || "Uncategorized";
      byCatMinor[label] = (byCatMinor[label] || 0) + txMinor(t);
    }
  }

  const income = currSummary.incomeMinor / 100;
  const expense = currSummary.ordinaryExpenseMinor / 100;
  const prevIncome = prevSummary.incomeMinor / 100;
  const prevExpense = prevSummary.ordinaryExpenseMinor / 100;

  return {
    weekStart: start.toISOString(),
    weekEnd: new Date(end.getTime() - 1).toISOString(),
    totalIncome: income,
    totalExpense: expense,
    totalSavings: currSummary.savingsAllocatedMinor / 100,
    netSavings: (currSummary.incomeMinor - currSummary.ordinaryExpenseMinor) / 100,
    incomeChangePct: pct(income, prevIncome),
    expenseChangePct: pct(expense, prevExpense),
    topCategories: Object.entries(byCatMinor)
      .map(([name, totalMinor]) => ({ name, total: totalMinor / 100 }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 3),
    transactionCount: thisWeekRows.length,
    extended: {
      borrowedInPeriodMinor: currSummary.borrowedInPeriodMinor,
      borrowedRepaidInPeriodMinor: currSummary.borrowedRepaidInPeriodMinor,
      lentOutInPeriodMinor: currSummary.lentOutInPeriodMinor,
      lentRepaidInPeriodMinor: currSummary.lentRepaidInPeriodMinor,
      projectPaidInPeriodMinor: currSummary.projectPaidInPeriodMinor,
      reimbursedInPeriodMinor: currSummary.reimbursedInPeriodMinor,
      borrowedOutstandingMinor: currSummary.borrowedOutstandingMinor,
      lentOutstandingMinor: currSummary.lentOutstandingMinor,
      reimbursementReceivableMinor: currSummary.reimbursementReceivableMinor,
      thirdPartyCashHeldMinor: currSummary.thirdPartyCashHeldMinor,
      userPersonalCashMinor: currSummary.userPersonalCashMinor,
      totalCashOnHandMinor: currSummary.totalCashOnHandMinor,
    },
  };
}

router.get("/weekly", async (req: AuthRequest, res) => {
  try {
    return res.json(await buildWeeklyReport(req.userId!, new Date()));
  } catch (error) {
    console.error("[reports/weekly]", error);
    return res.status(500).json({ error: "Failed to generate weekly report" });
  }
});

router.get("/weekly/:date", async (req: AuthRequest, res) => {
  const d = new Date(String(req.params.date));
  if (Number.isNaN(d.getTime())) return res.status(400).json({ error: "Invalid date" });
  try {
    return res.json(await buildWeeklyReport(req.userId!, d));
  } catch (error) {
    console.error("[reports/weekly/:date]", error);
    return res.status(500).json({ error: "Failed to generate weekly report" });
  }
});

export default router;
