// Pure monthly & yearly budget analytics — minor-unit safe and shared across Budgets, Dashboard, and unit tests.
import { effectiveTransactions, txMinor } from "./ledger.js";

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function budgetLimitMinor(budget) {
  if (Number.isSafeInteger(budget?.monthlyLimitMinor)) return budget.monthlyLimitMinor;
  return Math.round((Number(budget?.monthlyLimit) || 0) * 100);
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
 * Computes deterministic budget utilization for either a specific calendar month or a full calendar year.
 * Only genuine qualifying personal expenses (non-reversed, non-cancelled) count toward budget consumption;
 * transfers, debt repayments, reimbursements, and customer repayments never count as budget spend.
 */
export function budgetPeriodReport({
  budgets = [],
  transactions = [],
  categories = [],
  mode = "month", // "month" | "year"
  year,
  month, // 0-indexed (0..11)
  now = new Date(),
}) {
  const targetYear = Number.isInteger(year) ? year : now.getFullYear();
  const targetMonth = Number.isInteger(month) ? month : now.getMonth();
  const bounds = mode === "year" ? yearRange(targetYear) : monthRange(targetYear, targetMonth);

  const activeExpenses = effectiveTransactions(transactions).filter((t) => t.type === "expense");
  const periodExpenses = activeExpenses.filter((t) => inBounds(t.date, bounds.start, bounds.end));

  const isCurrentMonth =
    mode === "month" && targetYear === now.getFullYear() && targetMonth === now.getMonth();
  const isCurrentYear = mode === "year" && targetYear === now.getFullYear();

  const totalDays = mode === "month" ? daysInLocalMonth(targetYear, targetMonth) : 365;
  const elapsedDays = isCurrentMonth
    ? Math.max(1, now.getDate())
    : isCurrentYear
      ? Math.max(1, Math.ceil((now - new Date(targetYear, 0, 1)) / 86_400_000) + 1)
      : totalDays;

  const items = budgets.map((b) => {
    const cat = categories.find((c) => c.id === b.categoryId);
    const monthlyMinor = budgetLimitMinor(b);
    const limitMinor = mode === "year" ? monthlyMinor * 12 : monthlyMinor;
    const spentMinor = periodExpenses
      .filter((t) => t.categoryId === b.categoryId)
      .reduce((s, t) => s + txMinor(t), 0);
    const remainingMinor = limitMinor - spentMinor;

    const showPace = isCurrentMonth || isCurrentYear;
    const projectedMinor = showPace ? Math.round((spentMinor / elapsedDays) * totalDays) : null;
    const { pct, status } = classifyBudget({ limitMinor, spentMinor, projectedMinor });

    return {
      id: b.id,
      categoryId: b.categoryId,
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
    const totalMonthlyBudgetMinor = budgets.reduce((s, b) => s + budgetLimitMinor(b), 0);
    monthlyBreakdown = MONTH_LABELS.map((label, mIdx) => {
      const mBounds = monthRange(targetYear, mIdx);
      const mExp = periodExpenses.filter((t) => inBounds(t.date, mBounds.start, mBounds.end));
      let mSpentMinor = 0;
      let overCount = 0;
      let warnCount = 0;

      for (const b of budgets) {
        const mLimit = budgetLimitMinor(b);
        const catSpent = mExp
          .filter((t) => t.categoryId === b.categoryId)
          .reduce((s, t) => s + txMinor(t), 0);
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
        fullLabel: new Date(targetYear, mIdx, 1).toLocaleDateString("en-GB", {
          month: "long",
          year: "numeric",
        }),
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

  const periodLabel =
    mode === "year"
      ? `${targetYear} (Full Year)`
      : new Date(targetYear, targetMonth, 1).toLocaleDateString("en-GB", {
          month: "long",
          year: "numeric",
        });

  return {
    mode,
    year: targetYear,
    month: targetMonth,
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
