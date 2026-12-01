import test from "node:test";
import assert from "node:assert/strict";
import { budgetPeriodReport } from "./budgets.js";
import { buildDashboardAlerts, buildDashboardOverview } from "./overview.js";
import { buildCustomer, buildSale } from "./ops.js";
import { buildExternalProject, buildPersonalObligation, buildProjectEntry } from "./ledger.js";
import { resolvePeriod } from "./periods.js";

test("budgetPeriodReport computes monthly, yearly, and qualifying spend accurately without mutating budgets", () => {
  const categories = [
    { id: "cat-food", name: "Food", type: "expense", color: "#dc2626" },
    { id: "cat-data", name: "Data & Airtime", type: "expense", color: "#393185" },
  ];
  const budgets = [
    { id: "bud-1", categoryId: "cat-food", monthlyLimit: 100_000, monthlyLimitMinor: 10_000_000 },
    { id: "bud-2", categoryId: "cat-data", monthlyLimit: 20_000, monthlyLimitMinor: 2_000_000 },
  ];
  const snapshotBudgets = structuredClone(budgets);

  const transactions = [
    // November qualifying food spend: ₦65,000
    { id: "tx-1", type: "expense", categoryId: "cat-food", amount: 65_000, amountMinor: 6_500_000, date: "2026-11-10T10:00:00.000Z", deleted: 0, cancelled: 0 },
    // Mistaken food spend + reversal -> excluded from qualifying spend!
    { id: "tx-2", type: "expense", categoryId: "cat-food", amount: 50_000, amountMinor: 5_000_000, date: "2026-11-12T10:00:00.000Z", deleted: 0, cancelled: 0 },
    { id: "tx-3", type: "expense", categoryId: "cat-food", amount: 50_000, amountMinor: 5_000_000, date: "2026-11-12T11:00:00.000Z", reversalOf: "tx-2", deleted: 0, cancelled: 0 },
    // Savings / income must not count toward expense budgets even if categoryId is present
    { id: "tx-4", type: "savings", categoryId: "cat-food", amount: 40_000, amountMinor: 4_000_000, date: "2026-11-15T10:00:00.000Z", deleted: 0, cancelled: 0 },
    // November Data spend: ₦25,000 -> exceeds ₦20,000 limit
    { id: "tx-5", type: "expense", categoryId: "cat-data", amount: 25_000, amountMinor: 2_500_000, date: "2026-11-18T10:00:00.000Z", deleted: 0, cancelled: 0 },
    // October Food spend: ₦85,000 -> approaching (85%)
    { id: "tx-6", type: "expense", categoryId: "cat-food", amount: 85_000, amountMinor: 8_500_000, date: "2026-10-20T10:00:00.000Z", deleted: 0, cancelled: 0 },
  ];

  const nov = budgetPeriodReport({
    budgets,
    transactions,
    categories,
    mode: "month",
    year: 2026,
    month: 10, // November
    now: new Date("2026-11-30T12:00:00.000Z"),
  });

  assert.equal(nov.items[0].spentMinor, 6_500_000);
  assert.equal(nov.items[0].remainingMinor, 3_500_000);
  assert.equal(nov.items[0].pctRounded, 65);
  assert.equal(nov.items[0].status, "ok");
  assert.equal(nov.items[1].status, "over");
  assert.equal(nov.summary.totalBudgetMinor, 12_000_000);
  assert.equal(nov.summary.totalSpentMinor, 9_000_000);
  assert.equal(nov.summary.totalRemainingMinor, 3_000_000);
  assert.equal(nov.summary.pctConsumedRounded, 75);
  assert.equal(nov.summary.exceedingCount, 1);

  const oct = budgetPeriodReport({
    budgets,
    transactions,
    categories,
    mode: "month",
    year: 2026,
    month: 9, // October
    now: new Date("2026-11-30T12:00:00.000Z"),
  });
  assert.equal(oct.items[0].spentMinor, 8_500_000);
  assert.equal(oct.items[0].status, "warn");
  assert.equal(oct.summary.approachingCount, 1);

  const yr = budgetPeriodReport({
    budgets,
    transactions,
    categories,
    mode: "year",
    year: 2026,
    now: new Date("2026-11-30T12:00:00.000Z"),
  });
  assert.equal(yr.summary.totalBudgetMinor, 12_000_000 * 12);
  assert.equal(yr.summary.totalSpentMinor, 17_500_000);
  assert.equal(yr.monthlyBreakdown.length, 12);
  assert.equal(yr.monthlyBreakdown[9].spentMinor, 8_500_000); // Oct
  assert.equal(yr.monthlyBreakdown[10].spentMinor, 9_000_000); // Nov
  assert.deepEqual(budgets, snapshotBudgets);
});

test("buildDashboardOverview and buildDashboardAlerts strictly isolate workspaces and surface PRD alerts", () => {
  const now = new Date("2026-11-26T12:00:00.000Z");
  const period = resolvePeriod("this_month", now);
  const categories = [{ id: "cat-ops", name: "Utilities", type: "expense", color: "#393185" }];
  const budgets = [{ id: "bud-u", categoryId: "cat-ops", monthlyLimit: 50_000, monthlyLimitMinor: 5_000_000 }];

  const transactions = [
    { id: "ptx-1", type: "income", amount: 200_000, amountMinor: 20_000_000, date: "2026-11-05T10:00:00.000Z", deleted: 0, cancelled: 0 },
    { id: "ptx-2", type: "expense", categoryId: "cat-ops", amount: 45_000, amountMinor: 4_500_000, date: "2026-11-10T10:00:00.000Z", deleted: 0, cancelled: 0 },
  ];

  const biz = {
    id: "biz-11111111",
    name: "Datame Electronics",
    kind: "Retail",
    currency: "NGN",
    accounting: "accrual",
    openingBalanceMinor: 0,
    deleted: 0,
  };
  const custRes = buildCustomer({ id: "cust-11111111", name: "Adaeze Nnaji", phone: "+2348011112222" }, { business: biz, data: { customers: [] } });
  const customers = [custRes.records[0].record];
  const saleRes = buildSale(
    {
      id: "sale-11111111",
      title: "UPS Backup",
      quantity: 1,
      unitPriceMinor: 8_000_000,
      paidMinor: 2_000_000,
      customerId: "cust-11111111",
      date: "2026-11-05T10:00:00.000Z",
      dueDate: "2026-11-20T10:00:00.000Z", // overdue as of Nov 26
      channel: "Cash",
    },
    { business: biz, data: { customers, payments: [] } }
  );
  const sales = saleRes.records.filter((r) => r.table === "sales").map((r) => r.record);
  const obligations = saleRes.records.filter((r) => r.table === "obligations").map((r) => r.record);
  const payments = saleRes.records.filter((r) => r.table === "payments").map((r) => r.record);

  const personalObligations = [
    buildPersonalObligation({
      id: "pob-1",
      kind: "borrowed",
      counterparty: "Kola",
      principalMinor: 3_000_000,
      issuedDate: "2026-11-10T10:00:00.000Z",
      dueDate: "2026-11-29T10:00:00.000Z", // due in 3 days (upcoming!)
    }).records[0].record,
  ];
  const proj = buildExternalProject({
    id: "proj-1",
    name: "Office Trip",
    sponsor: "Client Corp",
    kind: "reimbursable_project",
    currency: "NGN",
  }).records[0].record;
  const projEntry = buildProjectEntry(
    {
      projectId: "proj-1",
      entryKind: "expense_paid",
      description: "Flight ticket",
      amountMinor: 1_500_000,
      expectedReimbursementMinor: 1_500_000,
      date: "2026-11-14T10:00:00.000Z",
      dueDate: "2026-12-01T10:00:00.000Z",
    },
    { projects: [proj], entries: [] }
  ).records[0].record;

  const tables = {
    customers,
    sales,
    obligations,
    payments,
    biz_expenses: [],
    channels: [],
    categories: [],
    transfers: [],
  };

  // 1. Personal scope: must NOT include business revenue or customer receivables
  const pers = buildDashboardOverview({
    scope: "personal",
    period,
    transactions,
    categories,
    budgets,
    personalObligations,
    personalRepayments: [],
    externalProjects: [proj],
    projectEntries: [projEntry],
    businesses: [biz],
    tables,
    now,
  });
  assert.equal(pers.metrics.incomeMinor, 20_000_000);
  assert.equal(pers.metrics.expenseMinor, 4_500_000);
  assert.equal(pers.metrics.receivablesMinor, 1_500_000); // reimbursement only, NOT ₦60k business credit
  assert.equal(pers.metrics.liabilitiesMinor, 3_000_000);
  assert.ok(pers.alerts.some((a) => a.kind === "upcoming_repayment"));
  assert.ok(pers.alerts.some((a) => a.kind === "outstanding_reimbursement"));
  assert.ok(pers.alerts.some((a) => a.kind === "budget_approaching"));
  assert.equal(pers.alerts.some((a) => a.kind === "overdue_customer"), false);

  // 2. Single Business scope: must NOT mix personal income or personal debts
  const singleBiz = buildDashboardOverview({
    scope: `business:${biz.id}`,
    period,
    transactions,
    categories,
    budgets,
    personalObligations,
    personalRepayments: [],
    externalProjects: [proj],
    projectEntries: [projEntry],
    businesses: [biz],
    tables,
    now,
  });
  assert.equal(singleBiz.metrics.incomeMinor, 8_000_000);
  assert.equal(singleBiz.metrics.receivablesMinor, 6_000_000);
  assert.equal(singleBiz.metrics.overdueReceivablesMinor, 6_000_000);
  assert.equal(singleBiz.budgetSummary, null);
  assert.ok(singleBiz.alerts.some((a) => a.kind === "overdue_customer"));
  assert.equal(singleBiz.alerts.some((a) => a.kind === "outstanding_reimbursement"), false);

  // 3. Combined scope: explicitly labelled combined view including both alerts & totals
  const combined = buildDashboardOverview({
    scope: "combined",
    period,
    transactions,
    categories,
    budgets,
    personalObligations,
    personalRepayments: [],
    externalProjects: [proj],
    projectEntries: [projEntry],
    businesses: [biz],
    tables,
    now,
  });
  assert.equal(combined.scopeLabel, "Combined Overview (Personal + Businesses)");
  assert.equal(combined.metrics.incomeMinor, 28_000_000);
  assert.equal(combined.metrics.receivablesMinor, 7_500_000);
  assert.ok(combined.alerts.some((a) => a.kind === "overdue_customer"));
  assert.ok(combined.alerts.some((a) => a.kind === "outstanding_reimbursement"));

  // Alert helper sanity
  const rawAlerts = buildDashboardAlerts({
    scope: "combined",
    businesses: [biz],
    tables,
    budgets,
    transactions,
    categories,
    personalObligations,
    personalRepayments: [],
    externalProjects: [proj],
    projectEntries: [projEntry],
    now,
  });
  assert.ok(rawAlerts.length >= 4);
});
