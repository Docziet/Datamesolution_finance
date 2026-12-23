import test from "node:test";
import assert from "node:assert/strict";
import {
  detectTransactionIntent,
  isSystemCategory,
  missingSystemCategories,
  resolveTxClassification,
  validateCategoryMutation,
} from "./classification.js";
import {
  buildPersonalObligation,
  buildPersonalRepayment,
  personalLedgerSummary,
  personalObligationState,
} from "./ledger.js";
import {
  businessData,
  businessSummary,
  calculateFinancialPosition,
} from "./business.js";
import { buildAllAccountsReport } from "./reports.js";
import { resolvePeriod } from "./periods.js";

test("Loan Received, Loan Given, Owner Capital, and Principal+Interest splits keep P&L pure and cash reconciled", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  const period = resolvePeriod("this_month", now);

  // 1. Personal Loan Received (₦100,000) + Repayment ₦20,000 split into ₦18,000 principal + ₦2,000 interest
  const obRes = buildPersonalObligation(
    {
      kind: "borrowed",
      workspaceId: "personal",
      counterparty: "Access Microfinance",
      principalMinor: 100_000_00,
      issuedDate: "2026-12-01T09:00:00Z",
      dueDate: "2026-12-30T09:00:00Z",
    },
    { now }
  );
  assert.equal(obRes.ok, true);
  const personalOb = obRes.records[0].record;

  const repRes = buildPersonalRepayment(
    {
      obligationId: personalOb.id,
      amountMinor: 20_000_00,
      principalMinor: 18_000_00,
      interestMinor: 2_000_00,
      feeMinor: 0,
      date: "2026-12-02T10:00:00Z",
    },
    { obligations: [personalOb], repayments: [], now }
  );
  assert.equal(repRes.ok, true);
  assert.equal(repRes.afterOutstandingMinor, 82_000_00);
  const personalRep = repRes.records[0].record;

  const st = personalObligationState(personalOb, [personalRep], now);
  assert.equal(st.principalPaidMinor, 18_000_00);
  assert.equal(st.interestPaidMinor, 2_000_00);
  assert.equal(st.outstandingMinor, 82_000_00);

  // 2. Business workspace Loan Received (₦50,000) + Principal/Interest repayment (₦12,000 = ₦10,000 principal + ₦1,500 interest + ₦500 fee)
  //    plus Owner Capital Contribution (₦40,000) + Earned Sale (₦60,000)
  const biz = {
    id: "biz-fin-01",
    name: "Kano Supply Co",
    currency: "NGN",
    accounting: "accrual",
    openingBalanceMinor: 0,
    archived: 0,
    deleted: 0,
  };
  const bizObRes = buildPersonalObligation(
    {
      kind: "borrowed",
      workspaceId: biz.id,
      counterparty: "Aliko Trade Credit",
      principalMinor: 50_000_00,
      issuedDate: "2026-12-01T10:00:00Z",
      dueDate: "2026-12-28T10:00:00Z",
    },
    { now }
  );
  assert.equal(bizObRes.ok, true);
  const bizOb = bizObRes.records[0].record;

  const bizRepRes = buildPersonalRepayment(
    {
      obligationId: bizOb.id,
      amountMinor: 12_000_00,
      principalMinor: 10_000_00,
      interestMinor: 1_500_00,
      feeMinor: 500_00,
      date: "2026-12-03T09:00:00Z",
    },
    { obligations: [bizOb], repayments: [], now }
  );
  assert.equal(bizRepRes.ok, true);
  const bizRep = bizRepRes.records[0].record;

  const tables = {
    categories: [],
    customers: [],
    sales: [
      {
        id: "sale-b1",
        businessId: biz.id,
        title: "Wholesale Order",
        quantity: 1,
        unitPriceMinor: 60_000_00,
        totalMinor: 60_000_00,
        date: "2026-12-02T12:00:00Z",
        cancelled: 0,
        deleted: 0,
      },
    ],
    payments: [
      {
        id: "pay-b1",
        businessId: biz.id,
        kind: "sale",
        saleId: "sale-b1",
        amountMinor: 60_000_00,
        date: "2026-12-02T12:00:00Z",
        reference: "SAL-1",
        deleted: 0,
      },
    ],
    obligations: [],
    biz_expenses: [],
    transfers: [],
    personal_obligations: [personalOb, bizOb],
    personal_repayments: [personalRep, bizRep],
    transactions: [
      // Earned personal salary
      { id: "tx-sal", workspaceId: "personal", type: "income", classification: "operating_income", amountMinor: 30_000_00, date: "2026-12-01T08:00:00Z", deleted: 0 },
      // Business Owner Capital Contribution — increases cash, 0 revenue
      { id: "tx-cap", workspaceId: biz.id, type: "income", classification: "owner_capital", amountMinor: 40_000_00, date: "2026-12-01T09:00:00Z", deleted: 0 },
    ],
    external_projects: [],
    project_entries: [],
  };

  // Verify Personal Ledger excludes business-scoped obligations & capital injections
  const pl = personalLedgerSummary({
    transactions: tables.transactions,
    personalObligations: tables.personal_obligations,
    personalRepayments: tables.personal_repayments,
    period,
    now,
  });
  assert.equal(pl.incomeMinor, 30_000_00);
  assert.equal(pl.ordinaryExpenseMinor, 0);
  assert.equal(pl.borrowedOutstandingMinor, 82_000_00);
  // Personal cash = 30k salary + 100k borrowed - 20k repayment = 110k
  assert.equal(pl.userPersonalCashMinor, 110_000_00);

  // Verify Business Summary keeps Revenue at 60k (ignores 40k capital & 50k loan),
  // puts ONLY 2k (1,500 interest + 500 fee) into P&L expenses, and puts 40k remaining loan into liabilities
  const bSum = businessSummary(businessData(tables, biz), period, { now });
  assert.equal(bSum.revenue, 60_000_00);
  assert.equal(bSum.expenses, 2_000_00);
  assert.equal(bSum.netProfit, 58_000_00);
  // Business cash = 60k sale + 40k owner capital + 50k loan - 12k repayment = 138k
  assert.equal(bSum.cashPosition, 138_000_00);
  assert.equal(bSum.liabilities.borrowedOutstandingMinor, 40_000_00);

  // Verify Global Financial Position & All Accounts Report reconcile identically with 0 delta
  const pos = calculateFinancialPosition({
    userCurrency: "NGN",
    personalTx: tables.transactions,
    businesses: [biz],
    tables,
    now,
    period,
  });
  assert.equal(pos.assets.personalOwnCashMinor, 110_000_00);
  assert.equal(pos.assets.businessCashMinor, 138_000_00);
  assert.equal(pos.liabilities.personalBorrowingPayableMinor, 82_000_00);
  assert.equal(pos.liabilities.businessBorrowingPayableMinor, 40_000_00);
  assert.equal(pos.liabilities.totalLiabilitiesMinor, 122_000_00);
  assert.equal(pos.netWorthMinor, 248_000_00 - 122_000_00);
  assert.equal(pos.reconciliationCheckMinor, 0);

  const report = buildAllAccountsReport({
    scope: "all",
    userCurrency: "NGN",
    period,
    transactions: tables.transactions,
    businesses: [biz],
    tables,
    now,
  });
  assert.equal(report.reconciliation.reconciled, true);
  assert.equal(report.position.totalLiabilitiesMinor, 122_000_00);
  assert.equal(report.operating.expenseMinor, 2_000_00);
});

test("Protected system categories cannot be deleted, archived, or change classification, while renaming is allowed", () => {
  const missing = missingSystemCategories([], null);
  assert.equal(missing.length, 8);
  const loanRecCat = missing.find((m) => m.record.systemKey === "loan_received").record;

  assert.equal(validateCategoryMutation(loanRecCat, "delete").ok, false);
  assert.equal(validateCategoryMutation(loanRecCat, "archive").ok, false);
  assert.equal(validateCategoryMutation(loanRecCat, "update", { type: "expense" }).ok, false);
  assert.equal(validateCategoryMutation(loanRecCat, "update", { classification: "operating_income" }).ok, false);
  assert.equal(validateCategoryMutation(loanRecCat, "update", { name: "Borrowed Funds" }).ok, true);

  assert.equal(isSystemCategory(loanRecCat), true);
  assert.equal(isSystemCategory({ name: "Groceries", type: "expense", isSystem: 0, systemKey: null }), false);
  assert.equal(resolveTxClassification({ type: "income", categoryId: loanRecCat.id }, new Map([[loanRecCat.id, loanRecCat]])), "loan_received");
});

test("detectTransactionIntent accurately flags plain-language loan/capital phrases", () => {
  assert.equal(detectTransactionIntent({ type: "income", note: "Borrowed 100k from Chinedu" })?.suggestedClassification, "loan_received");
  assert.equal(detectTransactionIntent({ type: "income", note: "Owner capital contribution for shop" })?.suggestedClassification, "owner_capital");
  assert.equal(detectTransactionIntent({ type: "expense", note: "Lent 50,000 to Tunde" })?.suggestedClassification, "loan_given");
  assert.equal(detectTransactionIntent({ type: "expense", note: "Paid back loan installment" })?.suggestedClassification, "principal_repayment");
  assert.equal(detectTransactionIntent({ type: "expense", note: "Bought fuel for generator" }), null);
});
