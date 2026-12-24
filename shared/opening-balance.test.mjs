import test from "node:test";
import assert from "node:assert/strict";
import { buildDashboardOverview } from "./overview.js";
import { resolvePeriod } from "./periods.js";
import { validateRecord } from "./schema.js";
import {
  isFinancingClassification,
  isOperatingExpenseClassification,
  isOperatingIncomeClassification,
} from "./classification.js";

test("opening_balance and balance_adjustment calibrate cash balance without distorting P&L or budgets", () => {
  const now = new Date("2026-12-20T12:00:00.000Z");
  const period = resolvePeriod("this_month", now);

  assert.equal(isOperatingIncomeClassification("opening_balance"), false);
  assert.equal(isOperatingExpenseClassification("balance_adjustment"), false);
  assert.equal(isFinancingClassification("opening_balance"), true);
  assert.equal(isFinancingClassification("balance_adjustment"), true);

  assert.equal(
    validateRecord("transactions", {
      id: "tx-open-bal-001",
      type: "income",
      classification: "opening_balance",
      workspaceId: "personal",
      amount: 250000,
      amountMinor: 25000000,
      note: "Starting balance calibration",
      date: "2026-12-20T09:00:00.000Z",
      updatedAt: 1734685200000,
      deleted: 0,
    }),
    null
  );
  assert.equal(
    validateRecord("transactions", {
      id: "tx-bal-adj-001",
      type: "expense",
      classification: "balance_adjustment",
      workspaceId: "personal",
      amount: 20000,
      amountMinor: 2000000,
      note: "Cash reconciliation",
      date: "2026-12-20T10:00:00.000Z",
      updatedAt: 1734685200001,
      deleted: 0,
    }),
    null
  );

  // Before opening balance: expense alone drives negative running balance, hasOpeningBalance === false
  const before = buildDashboardOverview({
    scope: "personal",
    userCurrency: "NGN",
    period,
    transactions: [
      {
        id: "t1",
        type: "expense",
        classification: "operating_expense",
        workspaceId: "personal",
        amount: 50000,
        amountMinor: 5000000,
        note: "Rent",
        date: "2026-12-10T10:00:00.000Z",
        deleted: 0,
      },
    ],
    categories: [],
    now,
  });

  assert.equal(before.metrics.hasOpeningBalance, false);
  assert.equal(before.metrics.availableBalanceMinor, -5000000);
  assert.equal(before.metrics.expenseMinor, 5000000);
  assert.equal(before.metrics.netCashFlowMinor, -5000000);

  // After adding opening_balance of ₦250,000: cash becomes ₦200,000, income stays ₦0, net cash flow stays -₦50,000
  const afterOpen = buildDashboardOverview({
    scope: "personal",
    userCurrency: "NGN",
    period,
    transactions: [
      {
        id: "t1",
        type: "expense",
        classification: "operating_expense",
        workspaceId: "personal",
        amount: 50000,
        amountMinor: 5000000,
        note: "Rent",
        date: "2026-12-10T10:00:00.000Z",
        deleted: 0,
      },
      {
        id: "t2",
        type: "income",
        classification: "opening_balance",
        workspaceId: "personal",
        amount: 250000,
        amountMinor: 25000000,
        note: "Starting balance calibration",
        date: "2026-12-20T09:00:00.000Z",
        deleted: 0,
      },
    ],
    categories: [],
    now,
  });

  assert.equal(afterOpen.metrics.hasOpeningBalance, true);
  assert.equal(afterOpen.metrics.availableBalanceMinor, 20000000);
  assert.equal(afterOpen.metrics.incomeMinor, 0);
  assert.equal(afterOpen.metrics.expenseMinor, 5000000);
  assert.equal(afterOpen.metrics.netCashFlowMinor, -5000000);

  // Downward balance_adjustment reduces cash without inflating operating expenses
  const afterAdjust = buildDashboardOverview({
    scope: "personal",
    userCurrency: "NGN",
    period,
    transactions: [
      {
        id: "t1",
        type: "expense",
        classification: "operating_expense",
        workspaceId: "personal",
        amount: 50000,
        amountMinor: 5000000,
        note: "Rent",
        date: "2026-12-10T10:00:00.000Z",
        deleted: 0,
      },
      {
        id: "t2",
        type: "income",
        classification: "opening_balance",
        workspaceId: "personal",
        amount: 250000,
        amountMinor: 25000000,
        note: "Starting balance calibration",
        date: "2026-12-20T09:00:00.000Z",
        deleted: 0,
      },
      {
        id: "t3",
        type: "expense",
        classification: "balance_adjustment",
        workspaceId: "personal",
        amount: 20000,
        amountMinor: 2000000,
        note: "Cash reconciliation",
        date: "2026-12-20T10:00:00.000Z",
        deleted: 0,
      },
    ],
    categories: [],
    now,
  });

  assert.equal(afterAdjust.metrics.availableBalanceMinor, 18000000);
  assert.equal(afterAdjust.metrics.expenseMinor, 5000000);
  assert.equal(afterAdjust.metrics.incomeMinor, 0);
});
