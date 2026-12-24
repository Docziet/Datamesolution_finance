// Pure workspace-scoped financial overview & deterministic alerts shared across Dashboard and tests.
import {
  businessData,
  businessSummary,
  calculateFinancialPosition,
  generalOverview,
  obligationState,
} from "./business.js";
import { budgetPeriodReport } from "./budgets.js";
import {
  allocatePersonalRepayments,
  effectiveTransactions,
  personalLedgerSummary,
  personalObligationState,
  projectState,
  txMinor,
} from "./ledger.js";
import {
  isOperatingExpenseClassification,
  isOperatingIncomeClassification,
  resolveTxClassification,
} from "./classification.js";
import { addDays, diffDays, inPeriod, startOfWeek } from "./periods.js";

const live = (arr) => (arr || []).filter((x) => !x.deleted);
const fmtWeekLabel = (d) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function summarizeTransactionsInPeriod(txs, period, categories = []) {
  const catMap = new Map(live(categories).map((c) => [c.id, c]));
  const active = effectiveTransactions(txs).filter(
    (t) => (t.workspaceId || "personal") === "personal" && inPeriod(t.date, period)
  );
  const incomeMinor = active
    .filter((t) => t.type === "income" && isOperatingIncomeClassification(resolveTxClassification(t, catMap)))
    .reduce((s, t) => s + txMinor(t), 0);
  const expenseMinor = active
    .filter((t) => t.type === "expense" && isOperatingExpenseClassification(resolveTxClassification(t, catMap)))
    .reduce((s, t) => s + txMinor(t), 0);
  const savingsMinor = active
    .filter((t) => t.type === "savings")
    .reduce((s, t) => s + txMinor(t), 0);
  return {
    incomeMinor,
    expenseMinor,
    savingsMinor,
    netMinor: incomeMinor - expenseMinor,
    txCount: active.length,
    savingsRate: incomeMinor > 0 ? (incomeMinor - expenseMinor) / incomeMinor : null,
  };
}

/**
 * Builds an 8-week financial trend (Monday–Sunday weeks ending this week),
 * strictly scoped to personal, a single business, or combined same-currency workspaces.
 * Excludes internal transfers, borrowing/lending principals, repayments, and reversed/cancelled entries.
 */
export function buildEightWeekTrend({
  scope = "personal",
  userCurrency = "NGN",
  transactions = [],
  businesses = [],
  tables = {},
  now = new Date(),
}) {
  const currentWeekStart = startOfWeek(now);
  const weeks = [];
  for (let i = 7; i >= 0; i--) {
    const start = addDays(currentWeekStart, -7 * i);
    const end = addDays(start, 7);
    weeks.push({ start, end, label: fmtWeekLabel(start), incomeMinor: 0, expenseMinor: 0 });
  }

  const bucketFor = (iso) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    for (const w of weeks) {
      if (d >= w.start && d < w.end) return w;
    }
    return null;
  };

  const targetBizId = scope.startsWith("business:") ? scope.slice("business:".length) : null;
  const activeBiz = (businesses || []).filter((b) => !b.archived && !b.deleted);
  const primaryCurr = (userCurrency || activeBiz[0]?.currency || "NGN").toUpperCase();

  if (scope === "personal" || scope === "combined") {
    const catMap = new Map(live(tables.categories || []).map((c) => [c.id, c]));
    for (const t of effectiveTransactions(transactions)) {
      if ((t.workspaceId || "personal") !== "personal") continue;
      const w = bucketFor(t.date);
      if (!w) continue;
      const cls = resolveTxClassification(t, catMap);
      if (t.type === "income" && isOperatingIncomeClassification(cls)) w.incomeMinor += txMinor(t);
      else if (t.type === "expense" && isOperatingExpenseClassification(cls)) w.expenseMinor += txMinor(t);
    }
  }

  if (targetBizId || scope === "combined") {
    const targetBusinesses = targetBizId
      ? activeBiz.filter((b) => b.id === targetBizId)
      : activeBiz.filter((b) => (b.currency || primaryCurr).toUpperCase() === primaryCurr);

    for (const biz of targetBusinesses) {
      const data = businessData(tables, biz);
      for (const s of data.sales) {
        if (s.cancelled) continue;
        const w = bucketFor(s.date);
        if (w) w.incomeMinor += s.totalMinor || 0;
      }
      for (const e of data.expenses) {
        const w = bucketFor(e.date);
        if (w) w.expenseMinor += e.amountMinor || 0;
      }
      for (const ob of data.borrowedObligations || []) {
        if (ob.kind !== "borrowed" || ob.cancelledAt) continue;
        for (const a of allocatePersonalRepayments(ob, data.personalRepayments || [])) {
          const w = bucketFor(a.repayment.date);
          if (w) w.expenseMinor += a.interestPart + a.feePart + a.unallocated;
        }
      }
    }
  }

  return weeks.map((w) => {
    const netMinor = w.incomeMinor - w.expenseMinor;
    return {
      label: w.label,
      start: w.start.toISOString(),
      end: w.end.toISOString(),
      incomeMinor: w.incomeMinor,
      expenseMinor: w.expenseMinor,
      netMinor,
      income: w.incomeMinor / 100,
      expense: w.expenseMinor / 100,
      net: netMinor / 100,
    };
  });
}

/**
 * Computes top expense categories for the active workspace scope & reporting period,
 * returning exact minor totals, rounded percentages, and visual category colors.
 */
export function buildTopCategories({
  scope = "personal",
  userCurrency = "NGN",
  period,
  transactions = [],
  categories = [],
  businesses = [],
  tables = {},
  limit = 6,
}) {
  const targetBizId = scope.startsWith("business:") ? scope.slice("business:".length) : null;
  const activeBiz = (businesses || []).filter((b) => !b.archived && !b.deleted);
  const primaryCurr = (userCurrency || activeBiz[0]?.currency || "NGN").toUpperCase();
  const byKey = new Map();

  const addEntry = ({ key, id, name, color, amountMinor }) => {
    if (!amountMinor || amountMinor <= 0) return;
    const prev = byKey.get(key) || {
      id: id || key,
      name: name || "Uncategorised",
      color: color || "#94A3B8",
      amountMinor: 0,
      count: 0,
    };
    prev.amountMinor += amountMinor;
    prev.count += 1;
    byKey.set(key, prev);
  };

  if (scope === "personal" || scope === "combined") {
    const catById = new Map((categories || []).map((c) => [c.id, c]));
    for (const t of effectiveTransactions(transactions)) {
      if ((t.workspaceId || "personal") !== "personal" || t.type !== "expense") continue;
      if (!isOperatingExpenseClassification(resolveTxClassification(t, catById))) continue;
      if (period && !inPeriod(t.date, period)) continue;
      const c = t.categoryId ? catById.get(t.categoryId) : null;
      const name = c?.name || "Uncategorised";
      const key = scope === "combined" ? name.trim().toLowerCase() : `p:${c?.id || "none"}`;
      addEntry({
        key,
        id: c?.id || "none",
        name,
        color: c?.color || "#94A3B8",
        amountMinor: txMinor(t),
      });
    }
  }

  if (targetBizId || scope === "combined") {
    const targetBusinesses = targetBizId
      ? activeBiz.filter((b) => b.id === targetBizId)
      : activeBiz.filter((b) => (b.currency || primaryCurr).toUpperCase() === primaryCurr);
    const bizCats = live(tables.categories);
    const personalCatMap = new Map((categories || []).map((c) => [c.id, c]));

    for (const biz of targetBusinesses) {
      const data = businessData(tables, biz);
      const localCatMap = new Map([
        ...personalCatMap.entries(),
        ...bizCats.filter((c) => !c.businessId || c.businessId === biz.id).map((c) => [c.id, c]),
        ...data.categories.map((c) => [c.id, c]),
      ]);
      for (const e of data.expenses) {
        if (period && !inPeriod(e.date, period)) continue;
        const c = e.categoryId ? localCatMap.get(e.categoryId) : null;
        const name = c?.name || "Uncategorised";
        const key = scope === "combined" ? name.trim().toLowerCase() : `b:${c?.id || "none"}`;
        addEntry({
          key,
          id: c?.id || "none",
          name,
          color: c?.color || "#94A3B8",
          amountMinor: e.amountMinor || 0,
        });
      }
      for (const ob of data.borrowedObligations || []) {
        if (ob.kind !== "borrowed" || ob.cancelledAt) continue;
        for (const a of allocatePersonalRepayments(ob, data.personalRepayments || [])) {
          if (period && !inPeriod(a.repayment.date, period)) continue;
          const charge = a.interestPart + a.feePart + a.unallocated;
          if (charge <= 0) continue;
          addEntry({
            key: scope === "combined" ? "interest & loan fees" : "b:interest_charges",
            id: "interest_charges",
            name: "Interest & Loan Fees",
            color: "#D97706",
            amountMinor: charge,
          });
        }
      }
    }
  }

  const allSorted = Array.from(byKey.values()).sort(
    (a, b) => b.amountMinor - a.amountMinor || a.name.localeCompare(b.name)
  );
  const totalExpenseMinor = allSorted.reduce((sum, item) => sum + item.amountMinor, 0);
  const items = allSorted.slice(0, limit).map((item) => ({
    ...item,
    amount: item.amountMinor / 100,
    pctExact: totalExpenseMinor > 0 ? (item.amountMinor / totalExpenseMinor) * 100 : 0,
    pct: totalExpenseMinor > 0 ? Math.round((item.amountMinor / totalExpenseMinor) * 100) : 0,
  }));

  return {
    items,
    totalExpenseMinor,
    categoryCount: allSorted.length,
  };
}

/**
 * Computes standalone Customer Receivables totals (plus overdue balances & target receivables route)
 * from real business obligation/payment records.
 */
export function buildCustomerReceivablesSummary({
  scope = "personal",
  userCurrency = "NGN",
  businesses = [],
  tables = {},
  now = new Date(),
}) {
  const activeBiz = (businesses || []).filter((b) => !b.archived && !b.deleted);
  const targetBizId = scope.startsWith("business:") ? scope.slice("business:".length) : null;
  const scopedBiz = targetBizId ? activeBiz.filter((b) => b.id === targetBizId) : activeBiz;
  const displayCurrency = targetBizId
    ? (scopedBiz[0]?.currency || userCurrency || "NGN").toUpperCase()
    : (userCurrency || scopedBiz[0]?.currency || "NGN").toUpperCase();

  let totalOutstandingMinor = 0;
  let creditMinor = 0;
  let loansMinor = 0;
  let overdueMinor = 0;
  let overdueCount = 0;
  const openCustomerIds = new Set();
  const otherCurrencies = new Map();
  let bestBiz = scopedBiz[0] || null;
  let bestScore = -1;

  for (const biz of scopedBiz) {
    const data = businessData(tables, biz);
    const bizCurr = (biz.currency || displayCurrency).toUpperCase();
    let bizOutstanding = 0;
    let bizCredit = 0;
    let bizLoans = 0;
    let bizOverdue = 0;
    let bizOverdueCount = 0;

    for (const ob of data.obligations) {
      const st = obligationState(ob, data.payments, now);
      if (st.status === "cancelled" || st.outstandingMinor <= 0) continue;
      bizOutstanding += st.outstandingMinor;
      if (ob.kind === "cash_loan") bizLoans += st.outstandingMinor;
      else bizCredit += st.outstandingMinor;
      if (st.status === "overdue") {
        bizOverdue += st.outstandingMinor;
        bizOverdueCount += 1;
      }
      if (bizCurr === displayCurrency && ob.customerId) {
        openCustomerIds.add(`${biz.id}:${ob.customerId}`);
      }
    }

    const score = bizOverdue * 10 + bizOutstanding;
    if (score > bestScore) {
      bestScore = score;
      bestBiz = biz;
    }

    if (bizCurr === displayCurrency) {
      totalOutstandingMinor += bizOutstanding;
      creditMinor += bizCredit;
      loansMinor += bizLoans;
      overdueMinor += bizOverdue;
      overdueCount += bizOverdueCount;
    } else if (bizOutstanding > 0) {
      const prev = otherCurrencies.get(bizCurr) || { currency: bizCurr, totalOutstandingMinor: 0, overdueMinor: 0 };
      prev.totalOutstandingMinor += bizOutstanding;
      prev.overdueMinor += bizOverdue;
      otherCurrencies.set(bizCurr, prev);
    }
  }

  return {
    businessCount: scopedBiz.length,
    currency: displayCurrency,
    totalOutstandingMinor,
    creditMinor,
    loansMinor,
    overdueMinor,
    overdueCount,
    openCustomerCount: openCustomerIds.size,
    otherCurrencies: Array.from(otherCurrencies.values()),
    targetTo: bestBiz ? `/business?ws=${bestBiz.id}&tab=credit` : "/business",
    targetBusinessName: bestBiz?.name || null,
  };
}

/**
 * Builds deterministic alerts across overdue customers, upcoming/overdue repayments,
 * pending reimbursements, and approaching/exceeding monthly budgets — strictly scoped to workspace.
 */
export function buildDashboardAlerts({
  scope = "personal", // "personal" | "combined" | "business:<id>"
  businesses = [],
  tables = {},
  budgets = [],
  transactions = [],
  categories = [],
  personalObligations = [],
  personalRepayments = [],
  externalProjects = [],
  projectEntries = [],
  now = new Date(),
  upcomingWindowDays = 7,
}) {
  const alerts = [];
  const targetBizId = scope.startsWith("business:") ? scope.slice("business:".length) : null;
  const targetBusinesses = targetBizId
    ? businesses.filter((b) => b.id === targetBizId)
    : scope === "combined"
      ? businesses
      : [];

  // 1. Overdue & upcoming business customer obligations
  if (targetBusinesses.length > 0) {
    let overdueCount = 0;
    let overdueMinor = 0;
    let upcomingCount = 0;
    let upcomingMinor = 0;
    let topOverdue = null;

    for (const biz of targetBusinesses) {
      const data = businessData(tables, biz);
      for (const ob of data.obligations) {
        const st = obligationState(ob, data.payments, now);
        if (st.outstandingMinor <= 0 || st.status === "cancelled" || st.status === "paid") continue;
        const cust = data.customers.find((c) => c.id === ob.customerId);
        if (st.status === "overdue") {
          overdueCount++;
          overdueMinor += st.outstandingMinor;
          if (!topOverdue || st.outstandingMinor > topOverdue.amountMinor) {
            topOverdue = {
              businessId: biz.id,
              businessName: biz.name,
              customerId: cust?.id || null,
              customerName: cust?.name || "Customer",
              amountMinor: st.outstandingMinor,
            };
          }
        } else {
          const daysLeft = diffDays(now, ob.dueDate);
          if (daysLeft >= 0 && daysLeft <= upcomingWindowDays) {
            upcomingCount++;
            upcomingMinor += st.outstandingMinor;
          }
        }
      }
    }

    if (overdueCount > 0) {
      alerts.push({
        id: "biz-overdue",
        kind: "overdue_customer",
        tone: "danger",
        title: `${overdueCount} overdue customer balance${overdueCount === 1 ? "" : "s"}`,
        amountMinor: overdueMinor,
        detail: topOverdue
          ? `Largest: ${topOverdue.customerName} (${topOverdue.businessName})`
          : "Follow up on overdue credit sales or loans.",
        to:
          topOverdue?.customerId && topOverdue?.businessId
            ? `/business/${topOverdue.businessId}/customers/${topOverdue.customerId}`
            : targetBizId
              ? `/business?ws=${targetBizId}&tab=customers`
              : "/business",
        actionLabel: topOverdue?.customerId ? "Open Customer" : "Review",
      });
    }

    if (upcomingCount > 0) {
      alerts.push({
        id: "biz-upcoming",
        kind: "upcoming_repayment",
        tone: "warn",
        title: `${upcomingCount} customer repayment${upcomingCount === 1 ? "" : "s"} due within ${upcomingWindowDays} days`,
        amountMinor: upcomingMinor,
        detail: "Prepare reminders before balances become overdue.",
        to: targetBizId ? `/business?ws=${targetBizId}&tab=credit` : "/business",
        actionLabel: "View Credit & Loans",
      });
    }
  }

  // 2. Personal obligations (borrowed / lent) & external reimbursements (Personal & Combined scopes)
  if (scope === "personal" || scope === "combined") {
    let personalOverdueCount = 0;
    let personalOverdueMinor = 0;
    let personalUpcomingCount = 0;
    let personalUpcomingMinor = 0;

    for (const ob of personalObligations) {
      if (ob.deleted || (ob.workspaceId || "personal") !== "personal") continue;
      const st = personalObligationState(ob, personalRepayments, now);
      if (st.outstandingMinor <= 0 || st.status === "cancelled" || st.status === "paid") continue;
      if (st.status === "overdue") {
        personalOverdueCount++;
        personalOverdueMinor += st.outstandingMinor;
      } else {
        const daysLeft = diffDays(now, ob.dueDate);
        if (daysLeft >= 0 && daysLeft <= upcomingWindowDays) {
          personalUpcomingCount++;
          personalUpcomingMinor += st.outstandingMinor;
        }
      }
    }

    if (personalOverdueCount > 0) {
      alerts.push({
        id: "pers-overdue",
        kind: "overdue_personal_obligation",
        tone: "danger",
        title: `${personalOverdueCount} overdue personal debt/loan${personalOverdueCount === 1 ? "" : "s"}`,
        amountMinor: personalOverdueMinor,
        detail: "Settlement deadline has passed on personal borrowing or lending.",
        to: "/transactions?tab=obligations",
        actionLabel: "Review",
      });
    }
    if (personalUpcomingCount > 0) {
      alerts.push({
        id: "pers-upcoming",
        kind: "upcoming_repayment",
        tone: "warn",
        title: `${personalUpcomingCount} personal repayment${personalUpcomingCount === 1 ? "" : "s"} due soon`,
        amountMinor: personalUpcomingMinor,
        detail: `Due within the next ${upcomingWindowDays} days.`,
        to: "/transactions?tab=obligations",
        actionLabel: "Open Ledger",
      });
    }

    // Pending reimbursements
    let pendingReimbCount = 0;
    let pendingReimbMinor = 0;
    for (const proj of externalProjects) {
      if (proj.deleted || proj.status === "cancelled") continue;
      const st = projectState(proj, projectEntries, now);
      if (st.outstandingReimbursementMinor > 0) {
        pendingReimbCount++;
        pendingReimbMinor += st.outstandingReimbursementMinor;
      }
    }
    if (pendingReimbCount > 0) {
      alerts.push({
        id: "ext-reimb",
        kind: "outstanding_reimbursement",
        tone: "warn",
        title: `${pendingReimbCount} pending project reimbursement${pendingReimbCount === 1 ? "" : "s"}`,
        amountMinor: pendingReimbMinor,
        detail: "Expenses paid on behalf of organisations/clients awaiting settlement.",
        to: "/transactions?tab=projects",
        actionLabel: "Track Claims",
      });
    }

    // 3. Monthly budgets approaching or exceeding limits
    if (budgets.length > 0) {
      const budgetRep = budgetPeriodReport({
        budgets,
        transactions,
        categories,
        mode: "month",
        year: now.getFullYear(),
        month: now.getMonth(),
        now,
      });
      if (budgetRep.summary.exceedingCount > 0) {
        const overItems = budgetRep.items.filter((b) => b.status === "over");
        const overSpentMinor = overItems.reduce((s, b) => s + b.spentMinor, 0);
        alerts.push({
          id: "budget-over",
          kind: "budget_exceeded",
          tone: "danger",
          title: `${budgetRep.summary.exceedingCount} budget${budgetRep.summary.exceedingCount === 1 ? "" : "s"} exceeded this month`,
          amountMinor: overSpentMinor,
          detail: overItems.map((b) => `${b.name} (${b.pctRounded}%)`).join(", "),
          to: "/budgets",
          actionLabel: "View Budgets",
        });
      }
      if (budgetRep.summary.approachingCount > 0) {
        const warnItems = budgetRep.items.filter((b) => b.status === "warn");
        const warnSpentMinor = warnItems.reduce((s, b) => s + b.spentMinor, 0);
        alerts.push({
          id: "budget-warn",
          kind: "budget_approaching",
          tone: "warn",
          title: `${budgetRep.summary.approachingCount} budget${budgetRep.summary.approachingCount === 1 ? "" : "s"} approaching limit`,
          amountMinor: warnSpentMinor,
          detail: warnItems.map((b) => `${b.name} (${b.pctRounded}%)`).join(", "),
          to: "/budgets",
          actionLabel: "Check Pace",
        });
      }
    }
  }

  const rank = { danger: 0, warn: 1, info: 2 };
  return alerts.sort((a, b) => (rank[a.tone] ?? 9) - (rank[b.tone] ?? 9));
}

/**
 * Authoritative workspace- and period-scoped financial overview for the Dashboard.
 * Ensures personal, single-business, and combined workspaces remain cleanly separated and explicitly labelled.
 */
export function buildDashboardOverview({
  scope = "personal", // "personal" | "combined" | "business:<id>"
  userCurrency = "NGN",
  period,
  transactions = [],
  categories = [],
  budgets = [],
  personalObligations = [],
  personalRepayments = [],
  externalProjects = [],
  projectEntries = [],
  businesses = [],
  tables = {},
  now = new Date(),
}) {
  const personalPeriod = summarizeTransactionsInPeriod(transactions, period, categories);
  const personalLedger = personalLedgerSummary({
    transactions,
    categories,
    personalObligations,
    personalRepayments,
    externalProjects,
    projectEntries,
    transfers: tables.transfers || [],
    period,
    now,
  });
  const financialPosition = calculateFinancialPosition({
    userCurrency,
    personalTx: transactions,
    businesses,
    tables: {
      ...tables,
      personal_obligations: personalObligations,
      personal_repayments: personalRepayments,
      external_projects: externalProjects,
      project_entries: projectEntries,
    },
    now,
    period,
  });

  const currentMonthBudget = budgetPeriodReport({
    budgets,
    transactions,
    categories,
    mode: "month",
    year: now.getFullYear(),
    month: now.getMonth(),
    now,
  });

  const alerts = buildDashboardAlerts({
    scope,
    businesses,
    tables,
    budgets,
    transactions,
    categories,
    personalObligations,
    personalRepayments,
    externalProjects,
    projectEntries,
    now,
  });

  const eightWeekTrend = buildEightWeekTrend({
    scope,
    userCurrency,
    transactions,
    businesses,
    tables,
    now,
  });

  const topCategoriesSummary = buildTopCategories({
    scope,
    userCurrency,
    period,
    transactions,
    categories,
    businesses,
    tables,
  });

  const customerReceivablesSummary = buildCustomerReceivablesSummary({
    scope,
    userCurrency,
    businesses,
    tables,
    now,
  });

  if (scope.startsWith("business:")) {
    const bizId = scope.slice("business:".length);
    const biz = businesses.find((b) => b.id === bizId) || null;
    if (!biz) {
      return buildDashboardOverview({
        scope: "personal",
        userCurrency,
        period,
        transactions,
        categories,
        budgets,
        personalObligations,
        personalRepayments,
        externalProjects,
        projectEntries,
        businesses,
        tables,
        now,
      });
    }
    const data = businessData(tables, biz);
    const bizSum = businessSummary(data, period, { now });
    return {
      scope,
      scopeType: "business",
      scopeLabel: biz.name,
      currency: biz.currency || "NGN",
      periodLabel: period.label,
      metrics: {
        incomeMinor: bizSum.revenue,
        expenseMinor: bizSum.expenses,
        netCashFlowMinor: bizSum.cashIn - bizSum.cashOut,
        netProfitMinor: bizSum.netProfit,
        availableBalanceMinor: bizSum.cashPosition,
        receivablesMinor: bizSum.outstanding.totalMinor,
        overdueReceivablesMinor: bizSum.overdue.minor,
        liabilitiesMinor: bizSum.liabilities?.borrowedOutstandingMinor || 0,
        overdueLiabilitiesMinor: bizSum.liabilities?.borrowedOverdueMinor || 0,
        reimbursementsMinor: 0,
      },
      business: biz,
      businessSummary: bizSum,
      personalPeriod,
      personalLedger,
      financialPosition,
      budgetSummary: null,
      alerts,
      eightWeekTrend,
      topCategoriesSummary,
      topCategories: topCategoriesSummary.items,
      customerReceivablesSummary,
    };
  }

  if (scope === "combined") {
    const combinedOverview = generalOverview({
      personalTx: transactions,
      businesses,
      tables: {
        ...tables,
        personal_obligations: personalObligations,
        personal_repayments: personalRepayments,
        external_projects: externalProjects,
        project_entries: projectEntries,
      },
      period,
      now,
      userCurrency,
    });
    const bizTotalRevenue = combinedOverview.businesses.reduce((s, b) => s + b.summary.revenue, 0);
    const bizTotalExpenses = combinedOverview.businesses.reduce((s, b) => s + b.summary.expenses, 0);
    const bizTotalCashIn = combinedOverview.businesses.reduce((s, b) => s + b.summary.cashIn, 0);
    const bizOverdueReceivablesMinor = combinedOverview.businesses.reduce(
      (s, b) => s + b.summary.overdue.minor,
      0
    );
    const totalIncomeMinor = personalPeriod.incomeMinor + bizTotalRevenue;
    const totalExpenseMinor = personalPeriod.expenseMinor + bizTotalExpenses;
    const netCashFlowMinor = personalPeriod.netMinor + (bizTotalCashIn - bizTotalExpenses);
    const personalReceivablesMinor =
      personalLedger.lentOutstandingMinor + personalLedger.reimbursementReceivableMinor;
    const personalOverdueReceivablesMinor =
      personalLedger.lentOverdueMinor + (personalLedger.reimbursementOverdueMinor || 0);

    return {
      scope: "combined",
      scopeType: "combined",
      scopeLabel: "Combined Overview (Personal + Businesses)",
      currency: null, // Caller uses user's primary display currency
      periodLabel: period.label,
      metrics: {
        incomeMinor: totalIncomeMinor,
        expenseMinor: totalExpenseMinor,
        netCashFlowMinor,
        availableBalanceMinor: combinedOverview.combined.cash,
        receivablesMinor: personalReceivablesMinor + combinedOverview.combined.outstandingCredit,
        overdueReceivablesMinor: personalOverdueReceivablesMinor + bizOverdueReceivablesMinor,
        overdueLiabilitiesMinor:
          (financialPosition.liabilities.personalBorrowingOverdueMinor || 0) +
          (financialPosition.liabilities.businessBorrowingOverdueMinor || 0),
        liabilitiesMinor: financialPosition.liabilities.totalLiabilitiesMinor,
        reimbursementsMinor: personalLedger.reimbursementReceivableMinor,
        totalAssetsMinor: financialPosition.assets.totalAssetsMinor,
        totalLiabilitiesMinor: financialPosition.liabilities.totalLiabilitiesMinor,
        netWorthMinor: financialPosition.netWorthMinor,
      },
      personalPeriod,
      personalLedger,
      combinedOverview,
      financialPosition,
      budgetSummary: currentMonthBudget,
      alerts,
      eightWeekTrend,
      topCategoriesSummary,
      topCategories: topCategoriesSummary.items,
      customerReceivablesSummary,
    };
  }

  // Default: "personal" scope strictly isolated from business workspaces
  const personalReceivablesMinor =
    personalLedger.lentOutstandingMinor + personalLedger.reimbursementReceivableMinor;
  const personalOverdueReceivablesMinor =
    personalLedger.lentOverdueMinor + (personalLedger.reimbursementOverdueMinor || 0);
  const personalAssetsMinor =
    personalLedger.userPersonalCashMinor + personalReceivablesMinor;
  const personalLiabilitiesMinor = personalLedger.borrowedOutstandingMinor;
  const personalCatMap = new Map(live(categories).map((c) => [c.id, c]));
  const hasOpeningBalance = effectiveTransactions(transactions).some((t) => {
    if ((t.workspaceId || "personal") !== "personal") return false;
    const cls = resolveTxClassification(t, personalCatMap);
    return cls === "opening_balance" || cls === "balance_adjustment";
  });
  return {
    scope: "personal",
    scopeType: "personal",
    scopeLabel: "Personal Account",
    currency: null,
    periodLabel: period.label,
    metrics: {
      incomeMinor: personalPeriod.incomeMinor,
      expenseMinor: personalPeriod.expenseMinor,
      netCashFlowMinor: personalPeriod.netMinor,
      availableBalanceMinor: personalLedger.userPersonalCashMinor,
      hasOpeningBalance,
      receivablesMinor: personalReceivablesMinor,
      overdueReceivablesMinor: personalOverdueReceivablesMinor,
      overdueLiabilitiesMinor: personalLedger.borrowedOverdueMinor,
      liabilitiesMinor: personalLiabilitiesMinor,
      reimbursementsMinor: personalLedger.reimbursementReceivableMinor,
      totalAssetsMinor: personalAssetsMinor,
      totalLiabilitiesMinor: personalLiabilitiesMinor,
      netWorthMinor: personalAssetsMinor - personalLiabilitiesMinor,
    },
    personalPeriod,
    personalLedger,
    financialPosition,
    budgetSummary: currentMonthBudget,
    alerts,
    eightWeekTrend,
    topCategoriesSummary,
    topCategories: topCategoriesSummary.items,
    customerReceivablesSummary,
  };
}
