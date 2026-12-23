// Pure monthly & yearly budget analytics plus compulsory monthly setup scheduling.
// Minor-unit safe and shared across Budgets, Dashboard, Notification Centre, and unit tests.
import { effectiveTransactions, txMinor } from "./ledger.js";
import { isSystemCategory } from "./classification.js";

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function budgetLimitMinor(budget) {
  if (Number.isSafeInteger(budget?.monthlyLimitMinor)) return budget.monthlyLimitMinor;
  return Math.round((Number(budget?.monthlyLimit) || 0) * 100);
}

export function budgetWorkspaceId(budget) {
  return budget?.workspaceId || "personal";
}

export function scopeBudgets(budgets = [], workspaceId = "personal") {
  const ws = workspaceId || "personal";
  return (budgets || []).filter((b) => !b.deleted && budgetWorkspaceId(b) === ws);
}

export function monthKeyOf(year, monthIndex) {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
}

export function formatMonthLabel(year, monthIndex) {
  return new Date(year, monthIndex, 1).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
  });
}

export function currentMonthInfo(now = new Date()) {
  const year = now.getFullYear();
  const month = now.getMonth();
  return {
    year,
    month,
    monthKey: monthKeyOf(year, month),
    label: formatMonthLabel(year, month),
  };
}

export function nextMonthInfo(now = new Date()) {
  const year = now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();
  const month = (now.getMonth() + 1) % 12;
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const nextStart = new Date(year, month, 1);
  const daysUntil = Math.max(0, Math.round((nextStart - todayStart) / 86_400_000));
  return {
    year,
    month,
    monthKey: monthKeyOf(year, month),
    label: formatMonthLabel(year, month),
    daysUntil,
  };
}

/**
 * Determines the compulsory budget setup reminder stage in the user's local timezone.
 * - T-7 days: "t7"
 * - T-3 days: "t3"
 * - T-1 day:  "t1"
 * - Current month unconfigured: "overdue"
 */
export function budgetSetupStage({ now = new Date(), monthKey } = {}) {
  const cur = currentMonthInfo(now);
  const next = nextMonthInfo(now);
  if (monthKey === cur.monthKey) return "overdue";
  if (monthKey === next.monthKey) {
    if (next.daysUntil <= 1) return "t1";
    if (next.daysUntil <= 3) return "t3";
    if (next.daysUntil <= 7) return "t7";
  }
  return "none";
}

export function stageLabel(stage, daysUntil = 0) {
  if (stage === "overdue") return "Action overdue";
  if (stage === "t1") return daysUntil === 0 ? "Starts tomorrow" : "1 day left";
  if (stage === "t3") return `${daysUntil} days left`;
  if (stage === "t7") return `${daysUntil} days left`;
  return "";
}

export function workspacePeriodStatus(budgetPeriods = [], workspaceId = "personal", monthKey) {
  const ws = workspaceId || "personal";
  const row = (budgetPeriods || []).find(
    (p) => !p.deleted && (p.workspaceId || "personal") === ws && p.monthKey === monthKey
  );
  return row ? { status: row.status, note: row.note || null, completedAt: row.completedAt } : null;
}

/**
 * Evaluates whether compulsory monthly budget setup is required across Personal and Business workspaces.
 * Produces a stable dedupKey per (targetMonth, stage, pendingWorkspaceIds) so no duplicate reminders occur.
 */
export function evaluateMonthlyBudgetSetup({
  budgetPeriods = [],
  workspaces = [{ id: "personal", name: "Personal" }],
  now = new Date(),
} = {}) {
  const list = (workspaces || []).length ? workspaces : [{ id: "personal", name: "Personal" }];
  const cur = currentMonthInfo(now);
  const next = nextMonthInfo(now);

  const checkTarget = (target, stage) => {
    const statuses = list.map((w) => ({
      id: w.id,
      name: w.name,
      record: workspacePeriodStatus(budgetPeriods, w.id, target.monthKey),
    }));
    const pending = statuses.filter((s) => !s.record);
    return {
      target,
      stage,
      statuses,
      pendingWorkspaces: pending.map((s) => ({ id: s.id, name: s.name })),
      completedCount: statuses.filter((s) => s.record?.status === "completed").length,
      optedOutCount: statuses.filter((s) => s.record?.status === "opted_out").length,
      totalWorkspaces: list.length,
    };
  };

  const curEval = checkTarget(cur, "overdue");
  const nextStage = next.daysUntil <= 1 ? "t1" : next.daysUntil <= 3 ? "t3" : next.daysUntil <= 7 ? "t7" : "none";
  const nextEval = nextStage !== "none" ? checkTarget({ ...next }, nextStage) : null;

  // Prefer prompting for the upcoming month once inside T-7 if the user already handled current month;
  // otherwise surface the overdue current month first so neither period is missed.
  const chosen =
    curEval.pendingWorkspaces.length > 0
      ? curEval
      : nextEval && nextEval.pendingWorkspaces.length > 0
        ? nextEval
        : nextEval || curEval;

  const needsSetup = chosen.pendingWorkspaces.length > 0;
  const pendingKey = chosen.pendingWorkspaces.map((w) => w.id).sort().join(",");
  const dedupKey = needsSetup
    ? `live:budget_setup:${chosen.target.monthKey}:${chosen.stage}:${pendingKey}`
    : null;

  return {
    needsSetup,
    stage: chosen.stage,
    stageBadge: stageLabel(chosen.stage, chosen.target.daysUntil ?? 0),
    target: chosen.target,
    statuses: chosen.statuses,
    pendingWorkspaces: chosen.pendingWorkspaces,
    completedCount: chosen.completedCount,
    optedOutCount: chosen.optedOutCount,
    totalWorkspaces: chosen.totalWorkspaces,
    upcomingPending: Boolean(nextEval && nextEval.pendingWorkspaces.length > 0),
    dedupKey,
  };
}

/**
 * Builds editable draft rows for a workspace's monthly budget setup wizard,
 * excluding system categories and pre-filling any existing monthly limit.
 */
export function carryForwardSuggestions({
  budgets = [],
  categories = [],
  workspaceId = "personal",
} = {}) {
  const ws = workspaceId || "personal";
  const scoped = scopeBudgets(budgets, ws);
  const byCat = new Map(scoped.map((b) => [b.categoryId, budgetLimitMinor(b)]));

  const eligibleCats = (categories || []).filter((c) => {
    if (c.deleted || c.archived || c.type !== "expense") return false;
    if (isSystemCategory(c)) return false;
    const catWs = c.businessId || "personal";
    return catWs === ws;
  });

  return eligibleCats
    .map((c) => ({
      categoryId: c.id,
      name: c.name,
      color: c.color || "#393185",
      previousLimitMinor: byCat.get(c.id) || 0,
    }))
    .sort((a, b) => {
      if ((b.previousLimitMinor > 0) !== (a.previousLimitMinor > 0)) {
        return b.previousLimitMinor > 0 ? 1 : -1;
      }
      return a.name.localeCompare(b.name);
    });
}

function monthRange(year, monthIndex) {
  return {
    start: new Date(year, monthIndex, 1),
    end: new Date(year, monthIndex + 1, 1),
  };
}

function yearRange(year) {
  return {
    start: new Date(year, 0, 1),
    end: new Date(year + 1, 0, 1),
  };
}

function inBounds(iso, start, end) {
  const d = new Date(iso);
  return d >= start && d < end;
}

function daysInLocalMonth(year, monthIndex) {
  return new Date(year, monthIndex + 1, 0).getDate();
}

function classifyBudget({ limitMinor, spentMinor, projectedMinor }) {
  const pct = limitMinor > 0 ? spentMinor / limitMinor : 0;
  let status = "ok";
  if (spentMinor > limitMinor) {
    status = "over";
  } else if (
    pct >= 0.8 ||
    (projectedMinor != null && pct >= 0.4 && projectedMinor > limitMinor * 1.05)
  ) {
    status = "warn";
  }
  return { pct, status };
}

/**
 * Computes deterministic budget utilization for either a specific calendar month or a full calendar year,
 * scoped to Personal (default) or a specific Business workspace.
 * Personal expenses exclude transfers, debt repayments, reimbursements, and reversals.
 * Business expenses read active biz_expenses belonging strictly to that businessId.
 */
export function budgetPeriodReport({
  budgets = [],
  transactions = [],
  bizExpenses = [],
  categories = [],
  workspaceId = "personal",
  mode = "month", // "month" | "year"
  year,
  month, // 0-indexed (0..11)
  now = new Date(),
}) {
  const ws = workspaceId || "personal";
  const scopedBudgets = scopeBudgets(budgets, ws);
  const targetYear = Number.isInteger(year) ? year : now.getFullYear();
  const targetMonth = Number.isInteger(month) ? month : now.getMonth();
  const bounds = mode === "year" ? yearRange(targetYear) : monthRange(targetYear, targetMonth);

  const periodExpenses =
    ws === "personal"
      ? effectiveTransactions(transactions)
          .filter((t) => t.type === "expense" && inBounds(t.date, bounds.start, bounds.end))
          .map((t) => ({ categoryId: t.categoryId, amountMinor: txMinor(t), date: t.date }))
      : (bizExpenses || [])
          .filter((e) => !e.deleted && e.businessId === ws && inBounds(e.date, bounds.start, bounds.end))
          .map((e) => ({
            categoryId: e.categoryId,
            amountMinor: Number.isSafeInteger(e.amountMinor) ? e.amountMinor : 0,
            date: e.date,
          }));

  const isCurrentMonth =
    mode === "month" && targetYear === now.getFullYear() && targetMonth === now.getMonth();
  const isCurrentYear = mode === "year" && targetYear === now.getFullYear();

  const totalDays = mode === "month" ? daysInLocalMonth(targetYear, targetMonth) : 365;
  const elapsedDays = isCurrentMonth
    ? Math.max(1, now.getDate())
    : isCurrentYear
      ? Math.max(1, Math.ceil((now - new Date(targetYear, 0, 1)) / 86_400_000) + 1)
      : totalDays;

  const items = scopedBudgets.map((b) => {
    const cat = categories.find((c) => c.id === b.categoryId);
    const monthlyMinor = budgetLimitMinor(b);
    const limitMinor = mode === "year" ? monthlyMinor * 12 : monthlyMinor;
    const spentMinor = periodExpenses
      .filter((t) => t.categoryId === b.categoryId)
      .reduce((s, t) => s + t.amountMinor, 0);
    const remainingMinor = limitMinor - spentMinor;

    const showPace = isCurrentMonth || isCurrentYear;
    const projectedMinor = showPace ? Math.round((spentMinor / elapsedDays) * totalDays) : null;
    const { pct, status } = classifyBudget({ limitMinor, spentMinor, projectedMinor });

    return {
      id: b.id,
      categoryId: b.categoryId,
      workspaceId: ws,
      name: cat?.name || "Category",
      color: cat?.color || "#393185",
      monthlyLimitMinor: monthlyMinor,
      limitMinor,
      spentMinor,
      remainingMinor,
      pct,
      pctRounded: Math.round(pct * 100),
      projectedMinor,
      status,
    };
  });

  const totalBudgetMinor = items.reduce((s, b) => s + b.limitMinor, 0);
  const totalSpentMinor = items.reduce((s, b) => s + b.spentMinor, 0);
  const totalRemainingMinor = totalBudgetMinor - totalSpentMinor;
  const pctConsumed = totalBudgetMinor > 0 ? totalSpentMinor / totalBudgetMinor : 0;

  const approaching = items.filter((b) => b.status === "warn");
  const exceeding = items.filter((b) => b.status === "over");
  const onTrack = items.filter((b) => b.status === "ok");

  let monthlyBreakdown = [];
  if (mode === "year") {
    const totalMonthlyBudgetMinor = scopedBudgets.reduce((s, b) => s + budgetLimitMinor(b), 0);
    monthlyBreakdown = MONTH_LABELS.map((label, mIdx) => {
      const mBounds = monthRange(targetYear, mIdx);
      const mExp = periodExpenses.filter((t) => inBounds(t.date, mBounds.start, mBounds.end));
      let mSpentMinor = 0;
      let overCount = 0;
      let warnCount = 0;

      for (const b of scopedBudgets) {
        const mLimit = budgetLimitMinor(b);
        const catSpent = mExp
          .filter((t) => t.categoryId === b.categoryId)
          .reduce((s, t) => s + t.amountMinor, 0);
        mSpentMinor += catSpent;
        const { status } = classifyBudget({ limitMinor: mLimit, spentMinor: catSpent, projectedMinor: null });
        if (status === "over") overCount++;
        else if (status === "warn") warnCount++;
      }

      const mRemainingMinor = totalMonthlyBudgetMinor - mSpentMinor;
      const pct = totalMonthlyBudgetMinor > 0 ? mSpentMinor / totalMonthlyBudgetMinor : 0;
      const status =
        overCount > 0 || mSpentMinor > totalMonthlyBudgetMinor
          ? "over"
          : warnCount > 0 || pct >= 0.8
            ? "warn"
            : "ok";

      return {
        monthIndex: mIdx,
        label,
        fullLabel: formatMonthLabel(targetYear, mIdx),
        budgetMinor: totalMonthlyBudgetMinor,
        spentMinor: mSpentMinor,
        remainingMinor: mRemainingMinor,
        pct,
        pctRounded: Math.round(pct * 100),
        overCount,
        warnCount,
        status,
      };
    });
  }

  const periodLabel = mode === "year" ? `${targetYear} (Full Year)` : formatMonthLabel(targetYear, targetMonth);

  return {
    workspaceId: ws,
    mode,
    year: targetYear,
    month: targetMonth,
    monthKey: monthKeyOf(targetYear, targetMonth),
    periodLabel,
    items,
    summary: {
      budgetCount: items.length,
      totalBudgetMinor,
      totalSpentMinor,
      totalRemainingMinor,
      pctConsumed,
      pctConsumedRounded: Math.round(pctConsumed * 100),
      approachingCount: approaching.length,
      exceedingCount: exceeding.length,
      onTrackCount: onTrack.length,
      approachingNames: approaching.map((b) => b.name),
      exceedingNames: exceeding.map((b) => b.name),
    },
    monthlyBreakdown,
  };
}
