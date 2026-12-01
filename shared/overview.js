// Pure workspace-scoped financial overview & deterministic alerts shared across Dashboard and tests.
import {
  businessData,
  businessSummary,
  generalOverview,
  obligationState,
} from "./business.js";
import { budgetPeriodReport } from "./budgets.js";
import {
  effectiveTransactions,
  personalLedgerSummary,
  personalObligationState,
  projectState,
  txMinor,
} from "./ledger.js";
import { diffDays, inPeriod } from "./periods.js";

function summarizeTransactionsInPeriod(txs, period) {
  const active = effectiveTransactions(txs).filter((t) => inPeriod(t.date, period));
  const sumType = (type) =>
    active.filter((t) => t.type === type).reduce((s, t) => s + txMinor(t), 0);
  const incomeMinor = sumType("income");
  const expenseMinor = sumType("expense");
  const savingsMinor = sumType("savings");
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
      if (ob.deleted) continue;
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
  const personalPeriod = summarizeTransactionsInPeriod(transactions, period);
  const personalLedger = personalLedgerSummary({
    transactions,
    personalObligations,
    personalRepayments,
    externalProjects,
    projectEntries,
    now,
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

  if (scope.startsWith("business:")) {
    const bizId = scope.slice("business:".length);
    const biz = businesses.find((b) => b.id === bizId) || null;
    if (!biz) {
      return buildDashboardOverview({
        scope: "personal",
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
        netCashFlowMinor: bizSum.cashIn - bizSum.expenses,
        netProfitMinor: bizSum.netProfit,
        availableBalanceMinor: bizSum.cashPosition,
        receivablesMinor: bizSum.outstanding.totalMinor,
        overdueReceivablesMinor: bizSum.overdue.minor,
        liabilitiesMinor: 0,
        reimbursementsMinor: 0,
      },
      business: biz,
      businessSummary: bizSum,
      personalPeriod,
      personalLedger,
      budgetSummary: null,
      alerts,
    };
  }

  if (scope === "combined") {
    const combinedOverview = generalOverview({
      personalTx: transactions,
      businesses,
      tables,
      period,
      now,
    });
    const bizTotalRevenue = combinedOverview.businesses.reduce((s, b) => s + b.summary.revenue, 0);
    const bizTotalExpenses = combinedOverview.businesses.reduce((s, b) => s + b.summary.expenses, 0);
    const bizTotalCashIn = combinedOverview.businesses.reduce((s, b) => s + b.summary.cashIn, 0);
    const totalIncomeMinor = personalPeriod.incomeMinor + bizTotalRevenue;
    const totalExpenseMinor = personalPeriod.expenseMinor + bizTotalExpenses;
    const netCashFlowMinor = personalPeriod.netMinor + (bizTotalCashIn - bizTotalExpenses);
    const personalReceivablesMinor =
      personalLedger.lentOutstandingMinor + personalLedger.reimbursementReceivableMinor;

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
        overdueReceivablesMinor: combinedOverview.combined.overdue,
        liabilitiesMinor: personalLedger.borrowedOutstandingMinor,
        reimbursementsMinor: personalLedger.reimbursementReceivableMinor,
      },
      personalPeriod,
      personalLedger,
      combinedOverview,
      budgetSummary: currentMonthBudget,
      alerts,
    };
  }

  // Default: "personal" scope strictly isolated from business workspaces
  const personalReceivablesMinor =
    personalLedger.lentOutstandingMinor + personalLedger.reimbursementReceivableMinor;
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
      receivablesMinor: personalReceivablesMinor,
      overdueReceivablesMinor: 0,
      liabilitiesMinor: personalLedger.borrowedOutstandingMinor,
      reimbursementsMinor: personalLedger.reimbursementReceivableMinor,
    },
    personalPeriod,
    personalLedger,
    budgetSummary: currentMonthBudget,
    alerts,
  };
}
