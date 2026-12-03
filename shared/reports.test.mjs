import test from "node:test";
import assert from "node:assert/strict";
import {
  availableRecordYears,
  buildHistoryPeriodOptions,
  inPeriod,
  resolvePeriod,
} from "./periods.js";
import {
  buildAllAccountsReport,
} from "./reports.js";
import { calculateFinancialPosition } from "./business.js";

test("period helpers support today, this_week, this_month, last_month, this_year, previous years, custom range, and all_time", () => {
  const now = new Date("2026-12-03T10:00:00Z");
  const allTime = resolvePeriod("all_time", now);
  assert.equal(allTime.label, "All time");
  assert.equal(inPeriod("2022-05-01T10:00:00Z", allTime), true);

  const yr2024 = resolvePeriod("year:2024", now);
  assert.equal(yr2024.label, "2024");
  assert.equal(inPeriod("2024-06-15T00:00:00Z", yr2024), true);
  assert.equal(inPeriod("2025-01-02T00:00:00Z", yr2024), false);

  const years = availableRecordYears(
    ["2026-11-01T00:00:00Z", "2025-03-01T00:00:00Z", "2023-08-12T00:00:00Z"],
    now
  );
  assert.deepEqual(years, [2025, 2023]);

  const opts = buildHistoryPeriodOptions(
    ["2025-03-01T00:00:00Z", "2023-08-12T00:00:00Z"],
    { now }
  );
  assert.deepEqual(
    opts.map((o) => o.id),
    ["all_time", "today", "this_week", "this_month", "last_month", "this_year", "year:2025", "year:2023", "custom"]
  );
});

test("buildAllAccountsReport reconciles All Accounts without double-counting transfers, loans, or third-party funds", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  const period = resolvePeriod("this_month", now);

  const personalTx = [
    { id: "tx-inc-01", type: "income", amountMinor: 100_000_00, date: "2026-12-01T09:00:00Z", deleted: 0 },
    { id: "tx-exp-01", type: "expense", amountMinor: 20_000_00, date: "2026-12-02T09:00:00Z", categoryId: "cat-rent", deleted: 0 },
    { id: "tx-sav-01", type: "savings", amountMinor: 15_000_00, date: "2026-12-02T11:00:00Z", deleted: 0 },
  ];

  const biz = {
    id: "biz-00001",
    name: "Apex Retail",
    currency: "NGN",
    accounting: "accrual",
    openingBalanceMinor: 50_000_00,
    archived: 0,
    deleted: 0,
  };

  const tables = {
    categories: [
      { id: "cat-rent", name: "Rent", type: "expense", color: "#393185", deleted: 0 },
      { id: "cat-ops", name: "Operations", type: "expense", color: "#dc2626", deleted: 0 },
    ],
    customers: [
      { id: "cust-0001", businessId: "biz-00001", name: "Amaka", deleted: 0 },
    ],
    sales: [
      {
        id: "sale-0001",
        businessId: "biz-00001",
        customerId: "cust-0001",
        title: "Inventory Bundle",
        quantity: 1,
        unitPriceMinor: 60_000_00,
        totalMinor: 60_000_00,
        date: "2026-12-02T10:00:00Z",
        cancelled: 0,
        deleted: 0,
      },
    ],
    obligations: [
      {
        id: "ob-000001",
        businessId: "biz-00001",
        customerId: "cust-0001",
        kind: "credit_sale",
        saleId: "sale-0001",
        principalMinor: 35_000_00,
        issuedDate: "2026-12-02T10:00:00Z",
        dueDate: "2026-12-15T10:00:00Z",
        deleted: 0,
      },
    ],
    payments: [
      {
        id: "pay-00001",
        businessId: "biz-00001",
        kind: "sale",
        saleId: "sale-0001",
        obligationId: null,
        amountMinor: 25_000_00,
        date: "2026-12-02T10:05:00Z",
        reference: "PAY-1",
        deleted: 0,
      },
    ],
    biz_expenses: [
      {
        id: "bexp-0001",
        businessId: "biz-00001",
        title: "Shop Diesel",
        amountMinor: 10_000_00,
        categoryId: "cat-ops",
        date: "2026-12-02T12:00:00Z",
        deleted: 0,
      },
    ],
    transfers: [
      {
        id: "tr-000001",
        fromWorkspace: "personal",
        toWorkspace: "biz-00001",
        amountMinor: 30_000_00,
        date: "2026-12-02T13:00:00Z",
        note: "Working capital",
        deleted: 0,
      },
    ],
    personal_obligations: [
      {
        id: "pob-00001",
        kind: "borrowed",
        counterparty: "Bank Micro",
        principalMinor: 40_000_00,
        issuedDate: "2026-12-01T08:00:00Z",
        dueDate: "2026-12-20T08:00:00Z",
        deleted: 0,
      },
      {
        id: "pob-00002",
        kind: "lent",
        counterparty: "Tunde",
        principalMinor: 12_000_00,
        issuedDate: "2026-12-02T08:00:00Z",
        dueDate: "2026-12-22T08:00:00Z",
        deleted: 0,
      },
    ],
    personal_repayments: [
      {
        id: "prep-0001",
        obligationId: "pob-00001",
        amountMinor: 10_000_00,
        date: "2026-12-03T08:00:00Z",
        reference: "PRP-1",
        deleted: 0,
      },
    ],
    external_projects: [
      {
        id: "ext-00001",
        name: "Community Hall",
        sponsor: "Association",
        kind: "third_party_fund",
        currency: "NGN",
        status: "active",
        deleted: 0,
      },
      {
        id: "ext-00002",
        name: "Client Site Travel",
        sponsor: "Acme Corp",
        kind: "reimbursable_project",
        currency: "NGN",
        status: "active",
        deleted: 0,
      },
    ],
    project_entries: [
      {
        id: "pe-000001",
        projectId: "ext-00001",
        entryKind: "fund_held",
        description: "Escrow deposit",
        amountMinor: 50_000_00,
        date: "2026-12-02T09:00:00Z",
        reference: "PRJ-1",
        deleted: 0,
      },
      {
        id: "pe-000002",
        projectId: "ext-00002",
        entryKind: "expense_paid",
        description: "Flight ticket",
        amountMinor: 8_000_00,
        expectedReimbursementMinor: 8_000_00,
        date: "2026-12-02T10:00:00Z",
        sourceWorkspace: "personal",
        reference: "PRJ-2",
        status: "pending_reimbursement",
        deleted: 0,
      },
    ],
  };

  const report = buildAllAccountsReport({
    scope: "all",
    userCurrency: "NGN",
    period,
    transactions: personalTx,
    categories: tables.categories,
    businesses: [biz],
    tables,
    now,
  });

  const directPos = calculateFinancialPosition({
    userCurrency: "NGN",
    personalTx,
    businesses: [biz],
    tables,
    now,
    period,
  });

  // 1. Transfers, borrowing, lending, and third-party funds must NOT inflate operating income/expense
  assert.equal(report.operating.incomeMinor, 160_000_00); // 100k personal + 60k business sale
  assert.equal(report.operating.expenseMinor, 30_000_00); // 20k personal + 10k business expense
  assert.equal(report.transfers.volumeMinor, 30_000_00);

  // 2. Personal own cash = 100k - 20k - 30k(xfer) + 40k(borrowed) - 10k(repaid) - 12k(lent) - 8k(reimb outlay) = 60k
  //    Business cash = 50k(open) + 25k(sale cash) - 10k(exp) + 30k(xfer) = 95k
  assert.equal(report.position.personalOwnCashMinor, 60_000_00);
  assert.equal(report.position.businessCashMinor, 95_000_00);
  assert.equal(report.position.totalOwnCashMinor, 155_000_00);

  // 3. Third-party funds strictly separate from owned cash and net worth
  assert.equal(report.position.thirdPartyCashHeldMinor, 50_000_00);
  assert.equal(report.position.totalPhysicalCashMinor, 205_000_00);

  // 4. Receivables (35k customer + 12k lending + 8k reimbursement = 55k) & Liabilities (30k borrowed)
  assert.equal(report.position.customerReceivablesMinor, 35_000_00);
  assert.equal(report.position.personalLendingReceivableMinor, 12_000_00);
  assert.equal(report.position.reimbursementsReceivableMinor, 8_000_00);
  assert.equal(report.position.totalReceivablesMinor, 55_000_00);
  assert.equal(report.position.totalLiabilitiesMinor, 30_000_00);

  // 5. Net worth = (155k + 55k) - 30k = 180k, reconciling exactly with calculateFinancialPosition
  assert.equal(report.position.totalAssetsMinor, directPos.assets.totalAssetsMinor);
  assert.equal(report.position.netWorthMinor, directPos.netWorthMinor);
  assert.equal(report.position.netWorthMinor, 180_000_00);
  assert.equal(report.reconciliation.reconciled, true);

  // 6. Single-scope filtering & reconciliation across every scope
  for (const sc of ["personal", "businesses", `business:${biz.id}`, "external_projects", "receivables", "borrowing", "lending", "reimbursements", "third_party"]) {
    const r = buildAllAccountsReport({
      scope: sc,
      userCurrency: "NGN",
      period,
      transactions: personalTx,
      categories: tables.categories,
      businesses: [biz],
      tables,
      now,
    });
    assert.equal(r.reconciliation.reconciled, true, `Scope ${sc} should reconcile cleanly`);
  }

  const tpReport = buildAllAccountsReport({
    scope: "third_party",
    userCurrency: "NGN",
    period,
    transactions: personalTx,
    categories: tables.categories,
    businesses: [biz],
    tables,
    now,
  });
  assert.equal(tpReport.operating.incomeMinor, 0);
  assert.equal(tpReport.operating.expenseMinor, 0);
  assert.equal(tpReport.position.thirdPartyCashHeldMinor, 50_000_00);
  assert.equal(tpReport.position.netWorthMinor, 0);

  // 7. Account group toggles exclude disabled groups in All Accounts mode
  const noBizReport = buildAllAccountsReport({
    scope: "all",
    accountGroups: { businesses: false, thirdParty: false },
    userCurrency: "NGN",
    period,
    transactions: personalTx,
    categories: tables.categories,
    businesses: [biz],
    tables,
    now,
  });
  assert.equal(noBizReport.operating.incomeMinor, 100_000_00);
  assert.equal(noBizReport.position.businessCashMinor, 0);
  assert.equal(noBizReport.position.thirdPartyCashHeldMinor, 0);
  assert.equal(noBizReport.reconciliation.reconciled, true);

  // 8. Multi-currency business notice + all_time period works safely
  const usdBiz = { id: "biz-usd", name: "US Branch", currency: "USD", archived: 0, deleted: 0 };
  const allTimeReport = buildAllAccountsReport({
    scope: "all",
    userCurrency: "NGN",
    period: resolvePeriod("all_time", now),
    transactions: personalTx,
    categories: tables.categories,
    businesses: [biz, usdBiz],
    tables,
    now,
  });
  assert.equal(allTimeReport.otherCurrencyBusinesses.length, 1);
  assert.equal(allTimeReport.otherCurrencyBusinesses[0].name, "US Branch");
  assert.ok(allTimeReport.series.length > 0);
  assert.equal(allTimeReport.reconciliation.reconciled, true);
});
