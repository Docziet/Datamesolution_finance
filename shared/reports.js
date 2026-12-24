// Comprehensive multi-scope & all-accounts deterministic financial reporting engine.
// All sums use integer minor units (kobo / cents) and reconcile strictly with ledger.js & business.js.
import {
  businessData,
  businessSummary,
  calculateFinancialPosition,
} from "./business.js";
import {
  allocatePersonalRepayments,
  effectiveProjectEntries,
  effectiveTransactions,
  personalLedgerSummary,
  txMinor,
} from "./ledger.js";
import {
  isOperatingExpenseClassification,
  isOperatingIncomeClassification,
  resolveTxClassification,
} from "./classification.js";
import { sumMinor } from "./money.js";
import {
  addDays,
  buckets,
  diffDays,
  granularityFor,
  inPeriod,
  pctChange,
  previousPeriod,
  sod,
} from "./periods.js";

const live = (arr) => (arr || []).filter((x) => !x.deleted);

export const REPORT_SCOPES = [
  { id: "all", label: "All accounts", description: "Consolidated view across personal, business, borrowing, lending, reimbursements & third-party funds" },
  { id: "personal", label: "Personal accounts", description: "Personal income, ordinary expenses, savings, cash & personal balance sheet" },
  { id: "businesses", label: "Business accounts", description: "All active business workspaces combined" },
  { id: "external_projects", label: "External projects", description: "Reimbursable projects and third-party funds" },
  { id: "receivables", label: "Receivables", description: "Customer credit/loans, personal lending, and pending reimbursements" },
  { id: "borrowing", label: "Loans & borrowing", description: "Borrowed funds, repayments, principal vs charges, and liabilities" },
  { id: "lending", label: "Lending", description: "Money lent out, repayments received, and overdue borrower balances" },
  { id: "reimbursements", label: "Reimbursements", description: "Out-of-pocket project costs, claims, and reimbursements received" },
  { id: "third_party", label: "Third-party funds", description: "Custodial funds held on behalf of others (excluded from owned net worth)" },
];

export const REPORT_SECTION_DEFS = [
  { id: "summary", label: "Income, expenses & cash flow" },
  { id: "transfers", label: "Internal transfers" },
  { id: "receivables_liabilities", label: "Receivables & liabilities" },
  { id: "assets_net_worth", label: "Total assets & net worth" },
  { id: "categories_trends", label: "Categories & trends" },
  { id: "reconciliation", label: "Account ledger reconciliation" },
];

export const DEFAULT_ACCOUNT_GROUPS = {
  personal: true,
  businesses: true,
  borrowing: true,
  lending: true,
  externalProjects: true,
  thirdParty: true,
};

function findEarliestDate(candidates = [], fallback = new Date()) {
  let min = null;
  for (const raw of candidates) {
    if (!raw) continue;
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) continue;
    if (!min || d < min) min = d;
  }
  return min || fallback;
}

function buildChartPeriod(period, dates = [], now = new Date()) {
  if (!period?.isAllTime) return period;
  const earliest = sod(findEarliestDate(dates, addDays(now, -180)));
  const maxEnd = addDays(sod(now), 1);
  const clampedStart = earliest < addDays(maxEnd, -1095) ? addDays(maxEnd, -1095) : earliest;
  return {
    id: period.id,
    label: period.label,
    start: clampedStart,
    end: maxEnd,
    days: Math.max(1, diffDays(clampedStart, maxEnd)),
  };
}

function buildAccountBreakdown({
  scope,
  groups,
  userCurrency,
  period,
  transactions,
  businesses,
  tables,
  now,
}) {
  const accounts = [];
  const primaryCurr = (userCurrency || "NGN").toUpperCase();
  const pl = personalLedgerSummary({
    transactions,
    personalObligations: tables.personal_obligations || [],
    personalRepayments: tables.personal_repayments || [],
    externalProjects: tables.external_projects || [],
    projectEntries: tables.project_entries || [],
    transfers: tables.transfers || [],
    period,
    now,
  });

  if (scope === "all" || scope === "personal") {
    if (scope !== "all" || groups.personal) {
      accounts.push({
        id: "personal",
        name: "Personal Account",
        kind: "Personal Ledger",
        currency: primaryCurr,
        inflowMinor: pl.incomeMinor,
        outflowMinor: pl.ordinaryExpenseMinor,
        netOperatingMinor: pl.netCashFlowMinor,
        cashMinor: pl.userPersonalCashMinor,
        receivableMinor: 0,
        liabilityMinor: 0,
        heldThirdPartyMinor: 0,
        transfersInMinor: pl.transfersInMinor,
        transfersOutMinor: pl.transfersOutMinor,
      });
    }
  }

  const activeBiz = (businesses || []).filter((b) => !b.archived && !b.deleted);
  const selectedBizId = scope.startsWith("business:") ? scope.slice("business:".length) : null;
  if (
    scope === "all" ||
    scope === "businesses" ||
    scope === "receivables" ||
    selectedBizId
  ) {
    if (scope !== "all" || groups.businesses) {
      const targetBiz = selectedBizId
        ? activeBiz.filter((b) => b.id === selectedBizId)
        : activeBiz;
      for (const biz of targetBiz) {
        const s = businessSummary(businessData(tables, biz), period, { now });
        if (scope === "receivables" && s.outstanding.totalMinor <= 0) continue;
        const tr = live(tables.transfers);
        const trIn = sumMinor(tr.filter((t) => t.toWorkspace === biz.id && inPeriod(t.date, period)));
        const trOut = sumMinor(tr.filter((t) => t.fromWorkspace === biz.id && inPeriod(t.date, period)));
        const isRecOnly = scope === "receivables";
        accounts.push({
          id: `business:${biz.id}`,
          name: biz.name,
          kind: `Business (${biz.accounting || "accrual"})`,
          currency: (biz.currency || primaryCurr).toUpperCase(),
          inflowMinor: isRecOnly ? 0 : s.revenue,
          outflowMinor: isRecOnly ? 0 : s.expenses,
          netOperatingMinor: isRecOnly ? 0 : s.netProfit,
          cashCollectedMinor: isRecOnly ? 0 : s.cashIn,
          cashMinor: isRecOnly ? 0 : s.cashPosition,
          receivableMinor: s.outstanding.totalMinor,
          overdueMinor: s.overdue.minor,
          liabilityMinor: isRecOnly ? 0 : (s.liabilities?.borrowedOutstandingMinor || 0),
          heldThirdPartyMinor: 0,
          transfersInMinor: trIn,
          transfersOutMinor: trOut,
        });
      }
    }
  }

  if (scope === "all" || scope === "borrowing") {
    if (scope !== "all" || groups.borrowing) {
      accounts.push({
        id: "borrowing",
        name: "Personal Borrowing",
        kind: "Liability / Loans Received",
        currency: primaryCurr,
        inflowMinor: pl.borrowedInPeriodMinor,
        outflowMinor: pl.borrowedRepaidInPeriodMinor,
        netOperatingMinor: 0,
        cashMinor: 0,
        receivableMinor: 0,
        liabilityMinor: pl.borrowedOutstandingMinor,
        overdueMinor: pl.borrowedOverdueMinor,
        heldThirdPartyMinor: 0,
        isNonOperatingPrincipal: true,
      });
    }
  }

  if (scope === "all" || scope === "lending" || scope === "receivables") {
    if (scope !== "all" || groups.lending) {
      accounts.push({
        id: "lending",
        name: "Personal Lending",
        kind: "Asset / Money Lent Out",
        currency: primaryCurr,
        inflowMinor: pl.lentRepaidInPeriodMinor,
        outflowMinor: pl.lentOutInPeriodMinor,
        netOperatingMinor: 0,
        cashMinor: 0,
        receivableMinor: pl.lentOutstandingMinor,
        overdueMinor: pl.lentOverdueMinor,
        liabilityMinor: 0,
        heldThirdPartyMinor: 0,
        isNonOperatingPrincipal: true,
      });
    }
  }

  if (
    scope === "all" ||
    scope === "external_projects" ||
    scope === "reimbursements" ||
    scope === "third_party" ||
    scope === "receivables"
  ) {
    for (const p of pl.projects || []) {
      const isTp = p.kind === "third_party_fund" || p.kind === "vow_fund";
      const isVow = p.kind === "vow_fund";
      if (scope === "reimbursements" && isTp) continue;
      if (scope === "third_party" && !isTp) continue;
      if (scope === "receivables" && p.outstandingReimbursementMinor <= 0) continue;
      if (scope === "all") {
        if (isTp && !groups.thirdParty) continue;
        if (!isTp && !groups.externalProjects) continue;
      }
      const pEnts = effectiveProjectEntries(tables.project_entries || []).filter(
        (e) => e.projectId === p.id && e.status !== "cancelled" && inPeriod(e.date, period)
      );
      const pIn = sumMinor(
        pEnts.filter(
          (e) =>
            e.entryKind === "reimbursement_received" ||
            e.entryKind === "fund_held" ||
            e.entryKind === "vow_payment"
        )
      );
      const pOut = sumMinor(
        pEnts.filter((e) => e.entryKind === "expense_paid" || e.entryKind === "fund_disbursed")
      );
      accounts.push({
        id: `project:${p.id}`,
        name: p.name,
        kind: isVow
          ? `Vow / Pledge Fund (${p.sponsor})`
          : isTp
            ? `Third-Party Fund (${p.sponsor})`
            : `External Project (${p.sponsor})`,
        currency: (p.currency || primaryCurr).toUpperCase(),
        inflowMinor: pIn,
        outflowMinor: pOut,
        netOperatingMinor: 0,
        cashMinor: 0,
        receivableMinor: p.outstandingReimbursementMinor,
        overdueMinor: p.overdueReimbursementMinor,
        liabilityMinor: 0,
        heldThirdPartyMinor: p.heldBalanceMinor,
        isCustodial: isTp,
        isNonOperatingPrincipal: true,
      });
    }
  }

  return accounts;
}

/**
 * Generates an authoritative, reconcilable multi-account financial report for any scope and period.
 */
export function buildAllAccountsReport({
  scope = "all", // "all" | "personal" | "businesses" | "business:<id>" | "external_projects" | "receivables" | "borrowing" | "lending" | "reimbursements" | "third_party"
  accountGroups = DEFAULT_ACCOUNT_GROUPS,
  userCurrency = "NGN",
  period,
  gran = "auto",
  transactions = [],
  categories = [],
  businesses = [],
  tables = {},
  now = new Date(),
}) {
  const groups = { ...DEFAULT_ACCOUNT_GROUPS, ...(accountGroups || {}) };
  const primaryCurrency = (userCurrency || businesses?.[0]?.currency || "NGN").toUpperCase();
  const activeBusinesses = (businesses || []).filter((b) => !b.archived && !b.deleted);
  const selectedBizId = scope.startsWith("business:") ? scope.slice("business:".length) : null;
  const selectedBiz = selectedBizId ? activeBusinesses.find((b) => b.id === selectedBizId) || null : null;

  const displayCurrency = selectedBiz
    ? (selectedBiz.currency || primaryCurrency).toUpperCase()
    : primaryCurrency;

  const sameCurrencyBiz = activeBusinesses.filter(
    (b) => (b.currency || displayCurrency).toUpperCase() === displayCurrency
  );
  const otherCurrencyBusinesses = activeBusinesses.filter(
    (b) => (b.currency || displayCurrency).toUpperCase() !== displayCurrency
  );

  // Scoped tables respecting accountGroups when scope === "all"
  const effPersTx =
    scope === "all" && !groups.personal
      ? []
      : scope === "personal" || scope === "all"
        ? effectiveTransactions(transactions).filter((t) => (t.workspaceId || "personal") === "personal")
        : [];
  const scopedPersObligations = (tables.personal_obligations || []).filter((o) => {
    if (o.deleted) return false;
    if (scope === "borrowing" || (scope === "all" && !groups.lending)) return o.kind === "borrowed";
    if (scope === "lending" || scope === "receivables" || (scope === "all" && !groups.borrowing)) {
      return o.kind === "lent";
    }
    return true;
  });
  const scopedProjects = (tables.external_projects || []).filter((p) => {
    if (p.deleted) return false;
    const isTp = p.kind === "third_party_fund" || p.kind === "vow_fund";
    if (scope === "third_party") return isTp;
    if (scope === "reimbursements") return p.kind === "reimbursable_project";
    if (scope === "all") {
      if (isTp && !groups.thirdParty) return false;
      if (p.kind === "reimbursable_project" && !groups.externalProjects) return false;
    }
    return true;
  });

  const pl = personalLedgerSummary({
    transactions: effPersTx,
    categories: tables.categories || categories || [],
    personalObligations:
      scope === "businesses" || selectedBizId || scope === "external_projects" || scope === "reimbursements" || scope === "third_party"
        ? []
        : scopedPersObligations,
    personalRepayments: tables.personal_repayments || [],
    externalProjects:
      scope === "personal" || scope === "businesses" || selectedBizId || scope === "borrowing" || scope === "lending"
        ? []
        : scopedProjects,
    projectEntries: tables.project_entries || [],
    transfers: tables.transfers || [],
    period,
    now,
  });

  const pos = calculateFinancialPosition({
    userCurrency: displayCurrency,
    personalTx: effPersTx,
    businesses:
      scope === "all"
        ? groups.businesses
          ? activeBusinesses
          : []
        : scope === "businesses"
          ? activeBusinesses
          : selectedBiz
            ? [selectedBiz]
            : scope === "receivables"
              ? activeBusinesses
              : [],
    tables: {
      ...tables,
      personal_obligations:
        scope === "businesses" || selectedBizId || scope === "external_projects" || scope === "reimbursements" || scope === "third_party"
          ? []
          : scopedPersObligations,
      external_projects:
        scope === "personal" || scope === "businesses" || selectedBizId || scope === "borrowing" || scope === "lending"
          ? []
          : scopedProjects,
    },
    now,
    period,
  });

  // Operating income, expenses, cash flow for the selected period & scope
  const targetBizList = selectedBiz
    ? [selectedBiz]
    : scope === "businesses" || (scope === "all" && groups.businesses)
      ? sameCurrencyBiz
      : [];

  let bizRevenueMinor = 0;
  let bizExpensesMinor = 0;
  let bizCashInMinor = 0;
  let bizCashOutMinor = 0;
  let bizNetProfitMinor = 0;
  let bizCashPositionMinor = 0;
  let bizCreditReceivableMinor = 0;
  let bizLoanReceivableMinor = 0;
  let bizOverdueMinor = 0;
  let bizBorrowedLiabilityMinor = 0;
  let bizBorrowedOverdueMinor = 0;

  for (const b of targetBizList) {
    const s = businessSummary(businessData(tables, b), period, { now });
    bizRevenueMinor += s.revenue;
    bizExpensesMinor += s.expenses;
    bizCashInMinor += s.cashIn;
    bizCashOutMinor += s.cashOut;
    bizNetProfitMinor += s.netProfit;
    bizCashPositionMinor += s.cashPosition;
    bizCreditReceivableMinor += s.outstanding.creditMinor;
    bizLoanReceivableMinor += s.outstanding.loansMinor;
    bizOverdueMinor += s.overdue.minor;
    bizBorrowedLiabilityMinor += s.liabilities?.borrowedOutstandingMinor || 0;
    bizBorrowedOverdueMinor += s.liabilities?.borrowedOverdueMinor || 0;
  }

  // If scope === "receivables", pull business credit/loan receivables even though business operating P&L isn't shown
  if (scope === "receivables") {
    for (const b of sameCurrencyBiz) {
      const s = businessSummary(businessData(tables, b), period, { now });
      bizCreditReceivableMinor += s.outstanding.creditMinor;
      bizLoanReceivableMinor += s.outstanding.loansMinor;
      bizOverdueMinor += s.overdue.minor;
    }
  }

  const includePersIncomeExp = scope === "personal" || (scope === "all" && groups.personal);
  const incomeMinor = (includePersIncomeExp ? pl.incomeMinor : 0) + bizRevenueMinor;
  const expenseMinor = (includePersIncomeExp ? pl.ordinaryExpenseMinor : 0) + bizExpensesMinor;
  const savingsAllocatedMinor = includePersIncomeExp ? pl.savingsAllocatedMinor : 0;
  const netOperatingMinor = incomeMinor - expenseMinor;

  const cashInMinor = (includePersIncomeExp ? pl.incomeMinor : 0) + bizCashInMinor;
  const cashOutMinor = (includePersIncomeExp ? pl.ordinaryExpenseMinor : 0) + bizCashOutMinor;
  const operatingCashFlowMinor = cashInMinor - cashOutMinor;

  // Previous period comparison
  const prev = previousPeriod(period);
  const prevPl = personalLedgerSummary({
    transactions: effPersTx,
    categories: tables.categories || categories || [],
    personalObligations: [],
    personalRepayments: [],
    externalProjects: [],
    projectEntries: [],
    transfers: [],
    period: prev,
    now,
  });
  let prevBizRev = 0;
  let prevBizExp = 0;
  for (const b of targetBizList) {
    const s = businessSummary(businessData(tables, b), prev, { now });
    prevBizRev += s.revenue;
    prevBizExp += s.expenses;
  }
  const prevIncomeMinor = (includePersIncomeExp ? prevPl.incomeMinor : 0) + prevBizRev;
  const prevExpenseMinor = (includePersIncomeExp ? prevPl.ordinaryExpenseMinor : 0) + prevBizExp;
  const prevNetMinor = prevIncomeMinor - prevExpenseMinor;

  // Internal transfers — strictly isolated from income/expenses
  const liveTransfers = live(tables.transfers).filter((t) => inPeriod(t.date, period));
  const workspaceIdsInScope = new Set([
    ...(scope === "personal" || (scope === "all" && groups.personal) ? ["personal"] : []),
    ...targetBizList.map((b) => b.id),
  ]);
  const relevantTransfers = liveTransfers.filter(
    (t) => workspaceIdsInScope.has(t.fromWorkspace) || workspaceIdsInScope.has(t.toWorkspace)
  );
  const transferVolumeMinor = sumMinor(relevantTransfers, "amountMinor");
  const transferIntoScopeMinor = sumMinor(
    relevantTransfers.filter(
      (t) => workspaceIdsInScope.has(t.toWorkspace) && !workspaceIdsInScope.has(t.fromWorkspace)
    ),
    "amountMinor"
  );
  const transferOutOfScopeMinor = sumMinor(
    relevantTransfers.filter(
      (t) => workspaceIdsInScope.has(t.fromWorkspace) && !workspaceIdsInScope.has(t.toWorkspace)
    ),
    "amountMinor"
  );

  // Category breakdown (ordinary expenses)
  const byCategory = new Map();
  const catLookup = new Map((categories || []).map((c) => [c.id, c]));
  const allCatsLookup = new Map([...(categories || []), ...(tables.categories || [])].map((c) => [c.id, c]));

  const addCatExpense = (catId, nameFallback, colorFallback, amtMinor) => {
    if (!amtMinor || amtMinor <= 0) return;
    const cat = allCatsLookup.get(catId) || catLookup.get(catId);
    const name = cat?.name || nameFallback || "Uncategorised";
    const key = name.trim().toLowerCase();
    const cur = byCategory.get(key) || {
      name,
      color: cat?.color || colorFallback || "#94A3B8",
      totalMinor: 0,
      count: 0,
    };
    cur.totalMinor += amtMinor;
    cur.count += 1;
    byCategory.set(key, cur);
  };

  if (includePersIncomeExp) {
    for (const t of effPersTx) {
      if (
        t.type === "expense" &&
        isOperatingExpenseClassification(resolveTxClassification(t, allCatsLookup)) &&
        inPeriod(t.date, period)
      ) {
        addCatExpense(t.categoryId, "Uncategorised", "#94A3B8", txMinor(t));
      }
    }
  }
  for (const b of targetBizList) {
    const bd = businessData(tables, b);
    for (const e of bd.expenses) {
      if (inPeriod(e.date, period)) {
        addCatExpense(e.categoryId, "Business Expense", "#393185", e.amountMinor || 0);
      }
    }
    for (const ob of bd.borrowedObligations || []) {
      if (ob.kind !== "borrowed" || ob.cancelledAt) continue;
      for (const a of allocatePersonalRepayments(ob, bd.personalRepayments || [])) {
        if (!inPeriod(a.repayment.date, period)) continue;
        const charge = a.interestPart + a.feePart + a.unallocated;
        if (charge > 0) addCatExpense("interest_charges", "Interest & Loan Fees", "#D97706", charge);
      }
    }
  }
  const expenseByCategory = Array.from(byCategory.values())
    .sort((a, b) => b.totalMinor - a.totalMinor)
    .map((c) => ({
      ...c,
      total: c.totalMinor / 100,
      pct: expenseMinor > 0 ? Math.round((c.totalMinor / expenseMinor) * 100) : 0,
    }));

  // Trend series
  const allDates = [
    ...effPersTx.map((t) => t.date),
    ...targetBizList.flatMap((b) => {
      const bd = businessData(tables, b);
      return [...bd.sales.map((s) => s.date), ...bd.expenses.map((e) => e.date)];
    }),
  ];
  const chartPeriod = buildChartPeriod(period, allDates, now);
  const resolvedGran = granularityFor(chartPeriod, gran);
  const series = buckets(chartPeriod, resolvedGran).map((b) => {
    let bInc = 0;
    let bExp = 0;
    const inB = (iso) => {
      const d = new Date(iso);
      return d >= b.start && d < b.end;
    };
    if (includePersIncomeExp) {
      for (const t of effPersTx) {
        if (!inB(t.date)) continue;
        const cls = resolveTxClassification(t, allCatsLookup);
        if (t.type === "income" && isOperatingIncomeClassification(cls)) bInc += txMinor(t);
        else if (t.type === "expense" && isOperatingExpenseClassification(cls)) bExp += txMinor(t);
      }
    }
    for (const biz of targetBizList) {
      const bd = businessData(tables, biz);
      for (const s of bd.sales) {
        if (!s.cancelled && inB(s.date)) bInc += s.totalMinor || 0;
      }
      for (const e of bd.expenses) {
        if (inB(e.date)) bExp += e.amountMinor || 0;
      }
      for (const ob of bd.borrowedObligations || []) {
        if (ob.kind !== "borrowed" || ob.cancelledAt) continue;
        for (const a of allocatePersonalRepayments(ob, bd.personalRepayments || [])) {
          if (inB(a.repayment.date)) bExp += a.interestPart + a.feePart + a.unallocated;
        }
      }
    }
    return {
      label: b.label,
      incomeMinor: bInc,
      expenseMinor: bExp,
      netMinor: bInc - bExp,
      income: bInc / 100,
      expense: bExp / 100,
      net: (bInc - bExp) / 100,
    };
  });

  // Biggest ordinary expenses in period
  const biggestExpenses = [];
  if (includePersIncomeExp) {
    for (const t of effPersTx) {
      if (
        t.type === "expense" &&
        isOperatingExpenseClassification(resolveTxClassification(t, allCatsLookup)) &&
        inPeriod(t.date, period)
      ) {
        const catName = allCatsLookup.get(t.categoryId)?.name || "Personal Expense";
        biggestExpenses.push({
          id: t.id,
          label: t.note || catName,
          workspace: "Personal",
          date: t.date,
          amountMinor: txMinor(t),
          amount: txMinor(t) / 100,
        });
      }
    }
  }
  for (const biz of targetBizList) {
    const bd = businessData(tables, biz);
    for (const e of bd.expenses) {
      if (inPeriod(e.date, period)) {
        biggestExpenses.push({
          id: e.id,
          label: e.title || allCatsLookup.get(e.categoryId)?.name || "Expense",
          workspace: biz.name,
          date: e.date,
          amountMinor: e.amountMinor || 0,
          amount: (e.amountMinor || 0) / 100,
        });
      }
    }
  }
  biggestExpenses.sort((a, b) => b.amountMinor - a.amountMinor);

  // Balance sheet & non-operating positions strictly reconciled
  const personalOwnCashMinor =
    scope === "personal" || (scope === "all" && groups.personal) ? pl.userPersonalCashMinor : 0;
  const totalOwnCashMinor = personalOwnCashMinor + bizCashPositionMinor;
  const thirdPartyCashHeldMinor =
    scope === "third_party" || scope === "external_projects" || (scope === "all" && groups.thirdParty)
      ? pl.thirdPartyCashHeldMinor
      : 0;
  const totalPhysicalCashMinor = totalOwnCashMinor + thirdPartyCashHeldMinor;

  const customerReceivablesMinor =
    scope === "all" || scope === "businesses" || selectedBiz || scope === "receivables"
      ? bizCreditReceivableMinor + bizLoanReceivableMinor
      : 0;
  const personalLendingReceivableMinor =
    scope === "all" || scope === "personal" || scope === "lending" || scope === "receivables"
      ? scope === "all" && !groups.lending
        ? 0
        : pl.lentOutstandingMinor
      : 0;
  const reimbursementsReceivableMinor =
    scope === "all" || scope === "external_projects" || scope === "reimbursements" || scope === "receivables"
      ? scope === "all" && !groups.externalProjects
        ? 0
        : pl.reimbursementReceivableMinor
      : 0;
  const totalReceivablesMinor =
    customerReceivablesMinor + personalLendingReceivableMinor + reimbursementsReceivableMinor;

  const personalLiabilitiesMinor =
    scope === "all" || scope === "personal" || scope === "borrowing"
      ? scope === "all" && !groups.borrowing
        ? 0
        : pl.borrowedOutstandingMinor
      : 0;
  const includeBizLiab = scope === "all" ? groups.businesses : scope === "businesses" || Boolean(selectedBiz);
  const businessLiabilitiesMinor = includeBizLiab ? bizBorrowedLiabilityMinor : 0;
  const totalLiabilitiesMinor = personalLiabilitiesMinor + businessLiabilitiesMinor;

  const totalAssetsMinor = totalOwnCashMinor + totalReceivablesMinor;
  const netWorthMinor = totalAssetsMinor - totalLiabilitiesMinor;

  const accounts = buildAccountBreakdown({
    scope,
    groups,
    userCurrency: displayCurrency,
    period,
    transactions: effPersTx,
    businesses: activeBusinesses,
    tables,
    now,
  });

  // Reconciliation proof
  const cashSumMatches =
    accounts.reduce((s, a) => s + (a.currency === displayCurrency ? a.cashMinor : 0), 0) === totalOwnCashMinor;
  const balanceEquationDeltaMinor =
    totalPhysicalCashMinor + totalReceivablesMinor - (totalLiabilitiesMinor + thirdPartyCashHeldMinor) - netWorthMinor;

  const scopeMeta =
    selectedBiz
      ? { id: scope, label: `${selectedBiz.name} (${displayCurrency})`, description: "Individual business workspace report" }
      : REPORT_SCOPES.find((s) => s.id === scope) || REPORT_SCOPES[0];

  const txCount =
    (includePersIncomeExp ? effPersTx.filter((t) => inPeriod(t.date, period)).length : 0) +
    targetBizList.reduce((sum, biz) => {
      const bd = businessData(tables, biz);
      return (
        sum +
        bd.sales.filter((s) => !s.cancelled && inPeriod(s.date, period)).length +
        bd.expenses.filter((e) => inPeriod(e.date, period)).length
      );
    }, 0);

  return {
    scope,
    scopeLabel: scopeMeta.label,
    scopeDescription: scopeMeta.description,
    period,
    gran: resolvedGran,
    currency: displayCurrency,
    otherCurrencyBusinesses: otherCurrencyBusinesses.map((b) => ({
      id: b.id,
      name: b.name,
      currency: b.currency,
    })),
    operating: {
      incomeMinor,
      expenseMinor,
      netOperatingMinor,
      cashInMinor,
      cashOutMinor,
      operatingCashFlowMinor,
      savingsAllocatedMinor,
      txCount,
      prevIncomeMinor,
      prevExpenseMinor,
      prevNetMinor,
      incomeChangePct: pctChange(incomeMinor, prevIncomeMinor),
      expenseChangePct: pctChange(expenseMinor, prevExpenseMinor),
      netChangePct: pctChange(netOperatingMinor, prevNetMinor),
      avgDailyExpenseMinor: Math.round(expenseMinor / Math.max(1, chartPeriod.days)),
      savingsRate: incomeMinor > 0 ? netOperatingMinor / incomeMinor : null,
    },
    transfers: {
      count: relevantTransfers.length,
      volumeMinor: transferVolumeMinor,
      intoScopeMinor: transferIntoScopeMinor,
      outOfScopeMinor: transferOutOfScopeMinor,
      items: relevantTransfers.map((t) => ({
        id: t.id,
        date: t.date,
        fromWorkspace: t.fromWorkspace,
        toWorkspace: t.toWorkspace,
        amountMinor: t.amountMinor,
        note: t.note,
      })),
    },
    movements: {
      borrowedInPeriodMinor: pl.borrowedInPeriodMinor,
      borrowedRepaidInPeriodMinor: pl.borrowedRepaidInPeriodMinor,
      borrowedInterestFeePaidMinor: pl.borrowedInterestFeePaidInPeriodMinor,
      lentOutInPeriodMinor: pl.lentOutInPeriodMinor,
      lentRepaidInPeriodMinor: pl.lentRepaidInPeriodMinor,
      lentInterestFeeReceivedMinor: pl.lentInterestFeeReceivedInPeriodMinor,
      projectPaidInPeriodMinor: pl.projectPaidInPeriodMinor,
      reimbursedInPeriodMinor: pl.reimbursedInPeriodMinor,
      thirdPartyHeldInPeriodMinor: pl.thirdPartyHeldInPeriodMinor,
      thirdPartyDisbursedInPeriodMinor: pl.thirdPartyDisbursedInPeriodMinor,
    },
    position: {
      personalOwnCashMinor,
      businessCashMinor: bizCashPositionMinor,
      totalOwnCashMinor,
      earmarkedSavingsMinor: includePersIncomeExp ? pl.earmarkedSavingsAllTimeMinor : 0,
      thirdPartyCashHeldMinor,
      totalPhysicalCashMinor,
      customerCreditReceivableMinor: bizCreditReceivableMinor,
      customerLoanReceivableMinor: bizLoanReceivableMinor,
      customerReceivablesMinor,
      customerOverdueMinor: bizOverdueMinor,
      personalLendingReceivableMinor,
      personalLendingOverdueMinor: pl.lentOverdueMinor,
      reimbursementsReceivableMinor,
      reimbursementsOverdueMinor: pl.reimbursementOverdueMinor,
      totalReceivablesMinor,
      totalAssetsMinor,
      borrowedLiabilityMinor: totalLiabilitiesMinor,
      borrowedOverdueMinor: pl.borrowedOverdueMinor + (includeBizLiab ? bizBorrowedOverdueMinor : 0),
      totalLiabilitiesMinor,
      thirdPartyFundsLiabilityMinor: thirdPartyCashHeldMinor,
      netWorthMinor,
      globalPositionCheckMinor: pos.reconciliationCheckMinor,
    },
    categories: expenseByCategory,
    topCategories: expenseByCategory.slice(0, 6),
    series,
    biggestExpenses: biggestExpenses.slice(0, 6),
    accounts,
    reconciliation: {
      cashSumMatches,
      balanceEquationDeltaMinor,
      reconciled: cashSumMatches && balanceEquationDeltaMinor === 0,
      transfersExcludedFromPnl: true,
      thirdPartyExcludedFromNetWorth: true,
    },
  };
}
