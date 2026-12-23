import test from "node:test";
import assert from "node:assert/strict";
import {
  budgetPeriodReport,
  budgetSetupStage,
  carryForwardSuggestions,
  evaluateMonthlyBudgetSetup,
  nextMonthInfo,
} from "./budgets.js";

test("nextMonthInfo and budgetSetupStage trigger T-7, T-3, T-1, and overdue in local timezone", () => {
  const dec22 = new Date(2026, 11, 22, 10, 0, 0);
  const n22 = nextMonthInfo(dec22);
  assert.equal(n22.monthKey, "2027-01");
  assert.equal(n22.daysUntil, 10);
  assert.equal(budgetSetupStage({ now: dec22, monthKey: "2027-01" }), "none");
  assert.equal(budgetSetupStage({ now: dec22, monthKey: "2026-12" }), "overdue");

  const dec25 = new Date(2026, 11, 25, 9, 0, 0);
  assert.equal(nextMonthInfo(dec25).daysUntil, 7);
  assert.equal(budgetSetupStage({ now: dec25, monthKey: "2027-01" }), "t7");

  const dec29 = new Date(2026, 11, 29, 9, 0, 0);
  assert.equal(nextMonthInfo(dec29).daysUntil, 3);
  assert.equal(budgetSetupStage({ now: dec29, monthKey: "2027-01" }), "t3");

  const dec31 = new Date(2026, 11, 31, 9, 0, 0);
  assert.equal(nextMonthInfo(dec31).daysUntil, 1);
  assert.equal(budgetSetupStage({ now: dec31, monthKey: "2027-01" }), "t1");
});

test("evaluateMonthlyBudgetSetup respects completed and opted_out records and deduplicates", () => {
  const dec29 = new Date(2026, 11, 29, 10, 0, 0);
  const workspaces = [
    { id: "personal", name: "Personal" },
    { id: "biz_1", name: "Shop A" },
  ];

  // Current month unconfirmed -> surfaces overdue first
  const res1 = evaluateMonthlyBudgetSetup({ budgetPeriods: [], workspaces, now: dec29 });
  assert.equal(res1.needsSetup, true);
  assert.equal(res1.stage, "overdue");
  assert.equal(res1.target.monthKey, "2026-12");
  assert.equal(res1.pendingWorkspaces.length, 2);

  // Current month handled (1 completed, 1 opted_out) -> switches to upcoming Jan 2027 T-3
  const res2 = evaluateMonthlyBudgetSetup({
    budgetPeriods: [
      { workspaceId: "personal", monthKey: "2026-12", status: "completed", deleted: 0 },
      { workspaceId: "biz_1", monthKey: "2026-12", status: "opted_out", deleted: 0 },
    ],
    workspaces,
    now: dec29,
  });
  assert.equal(res2.needsSetup, true);
  assert.equal(res2.stage, "t3");
  assert.equal(res2.target.monthKey, "2027-01");
  assert.ok(res2.dedupKey.includes("2027-01:t3"));

  // Both done for Jan 2027 too -> no setup needed
  const res3 = evaluateMonthlyBudgetSetup({
    budgetPeriods: [
      { workspaceId: "personal", monthKey: "2026-12", status: "completed", deleted: 0 },
      { workspaceId: "biz_1", monthKey: "2026-12", status: "opted_out", deleted: 0 },
      { workspaceId: "personal", monthKey: "2027-01", status: "completed", deleted: 0 },
      { workspaceId: "biz_1", monthKey: "2027-01", status: "completed", deleted: 0 },
    ],
    workspaces,
    now: dec29,
  });
  assert.equal(res3.needsSetup, false);
  assert.equal(res3.dedupKey, null);
});

test("budgetPeriodReport isolates personal and business workspace budgets and spend", () => {
  const now = new Date(2026, 11, 15, 12, 0, 0);
  const categories = [
    { id: "c_food", name: "Food", type: "expense", businessId: null },
    { id: "c_rent", name: "Shop Rent", type: "expense", businessId: "biz_1" },
  ];
  const budgets = [
    { id: "b_p", categoryId: "c_food", workspaceId: "personal", monthlyLimitMinor: 5000000 },
    { id: "b_b", categoryId: "c_rent", workspaceId: "biz_1", monthlyLimitMinor: 20000000 },
  ];
  const transactions = [
    { id: "t1", type: "expense", categoryId: "c_food", amountMinor: 1500000, date: "2026-12-05T10:00:00Z" },
  ];
  const bizExpenses = [
    { id: "e1", businessId: "biz_1", categoryId: "c_rent", amountMinor: 18000000, date: "2026-12-02T10:00:00Z" },
    { id: "e2", businessId: "biz_2", categoryId: "c_rent", amountMinor: 9999999, date: "2026-12-03T10:00:00Z" },
  ];

  const personal = budgetPeriodReport({ budgets, transactions, bizExpenses, categories, workspaceId: "personal", year: 2026, month: 11, now });
  assert.equal(personal.items.length, 1);
  assert.equal(personal.items[0].spentMinor, 1500000);
  assert.equal(personal.summary.totalBudgetMinor, 5000000);

  const biz1 = budgetPeriodReport({ budgets, transactions, bizExpenses, categories, workspaceId: "biz_1", year: 2026, month: 11, now });
  assert.equal(biz1.items.length, 1);
  assert.equal(biz1.items[0].spentMinor, 18000000);
  assert.equal(biz1.items[0].status, "warn");
});

test("carryForwardSuggestions excludes system categories and pre-fills workspace limits", () => {
  const categories = [
    { id: "c1", name: "Food", type: "expense", businessId: null, isSystem: 0 },
    { id: "c2", name: "Loan Given", type: "expense", businessId: null, isSystem: 1, systemKey: "loan_given" },
    { id: "c3", name: "Transport", type: "expense", businessId: null, isSystem: 0 },
    { id: "c4", name: "Stock", type: "expense", businessId: "biz_1", isSystem: 0 },
  ];
  const budgets = [{ id: "b1", categoryId: "c1", workspaceId: "personal", monthlyLimitMinor: 4000000 }];

  const draft = carryForwardSuggestions({ budgets, categories, workspaceId: "personal" });
  assert.equal(draft.length, 2);
  assert.equal(draft[0].categoryId, "c1");
  assert.equal(draft[0].previousLimitMinor, 4000000);
  assert.equal(draft[1].categoryId, "c3");
  assert.equal(draft[1].previousLimitMinor, 0);
});
