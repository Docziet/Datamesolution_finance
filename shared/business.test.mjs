import test from "node:test";
import assert from "node:assert/strict";
import {
  businessSummary,
  calculateFinancialPosition,
  customerDirectorySummary,
  customerLedgerEntries,
  customerState,
  generalOverview,
} from "./business.js";
import { resolvePeriod } from "./periods.js";
import { buildCustomer, buildLoan, buildPayment, buildReversal, buildSale } from "./ops.js";
import { renderCustomerReminder } from "./reminders.js";
import { validateRecord } from "./schema.js";

const BUSINESS = {
  id: "biz-10000001",
  name: "Datamesolution Stores",
  kind: "Retail",
  currency: "NGN",
  accounting: "accrual",
  openingBalanceMinor: 0,
  phone: "+2348011112222",
  email: "stores@datamesolution.ng",
};

function makeEmptyData() {
  return {
    business: BUSINESS,
    customers: [],
    sales: [],
    obligations: [],
    payments: [],
    expenses: [],
    categories: [],
    channels: [],
    transfers: [],
  };
}

function applyBatch(data, records) {
  const map = {
    customers: "customers",
    sales: "sales",
    obligations: "obligations",
    payments: "payments",
    biz_expenses: "expenses",
  };
  for (const { table, record } of records) {
    const key = map[table];
    const idx = data[key].findIndex((r) => r.id === record.id);
    if (idx >= 0) data[key][idx] = record;
    else data[key].push(record);
  }
}

test("customerState calculates purchases, repayments, loans and receivables without double counting", () => {
  const data = makeEmptyData();
  const c1Res = buildCustomer(
    { id: "cust-100001", name: "Chinedu Okafor", phone: "+2348090000001", email: "chinedu@example.com" },
    { business: BUSINESS, data }
  );
  assert.equal(c1Res.ok, true);
  applyBatch(data, c1Res.records);

  const c2Res = buildCustomer(
    { id: "cust-100002", name: "Amaka Bello", phone: "+2348090000002" },
    { business: BUSINESS, data }
  );
  assert.equal(c2Res.ok, true);
  applyBatch(data, c2Res.records);

  // PRD §12 example: ₦50,000 credit sale, then ₦20,000 repayment -> ₦30,000 remaining, revenue stays ₦50,000
  const saleRes = buildSale(
    {
      id: "sale-100001",
      title: "Inverter Battery",
      quantity: 1,
      unitPriceMinor: 5_000_000,
      paidMinor: 0,
      customerId: "cust-100001",
      date: "2026-11-10T12:00:00.000Z",
      dueDate: "2026-11-25T12:00:00.000Z",
    },
    { business: BUSINESS, data }
  );
  assert.equal(saleRes.ok, true);
  applyBatch(data, saleRes.records);

  const obCredit = data.obligations.find((o) => o.saleId === "sale-100001");
  const payRes = buildPayment(
    {
      obligationId: obCredit.id,
      amountMinor: 2_000_000,
      date: "2026-11-14T12:00:00.000Z",
      channel: "Bank transfer",
    },
    { business: BUSINESS, data }
  );
  assert.equal(payRes.ok, true);
  applyBatch(data, payRes.records);

  // Separate cash loan of ₦10,000 with ₦4,000 repaid
  const loanRes = buildLoan(
    {
      id: "loan-100001",
      customerId: "cust-100001",
      principalMinor: 1_000_000,
      interestRate: 0,
      issuedDate: "2026-11-12T12:00:00.000Z",
      dueDate: "2026-11-28T12:00:00.000Z",
      notes: "Working capital support",
    },
    { business: BUSINESS, data }
  );
  assert.equal(loanRes.ok, true);
  applyBatch(data, loanRes.records);

  const loanRepay = buildPayment(
    {
      obligationId: "loan-100001",
      amountMinor: 400_000,
      date: "2026-11-15T12:00:00.000Z",
      channel: "Cash",
    },
    { business: BUSINESS, data }
  );
  assert.equal(loanRepay.ok, true);
  applyBatch(data, loanRepay.records);

  // Fully paid customer Amaka
  const paidSale = buildSale(
    {
      id: "sale-100002",
      title: "Router",
      quantity: 1,
      unitPriceMinor: 1_500_000,
      paidMinor: 1_500_000,
      customerId: "cust-100002",
      date: "2026-11-12T12:00:00.000Z",
      channel: "POS",
    },
    { business: BUSINESS, data }
  );
  assert.equal(paidSale.ok, true);
  applyBatch(data, paidSale.records);

  const now = new Date("2026-11-26T12:00:00.000Z"); // Credit sale (due Nov 25) is overdue; loan (due Nov 28) is upcoming
  const st1 = customerState(data.customers[0], data, now);
  const st2 = customerState(data.customers[1], data, now);

  assert.equal(st1.totalPurchasesMinor, 5_000_000);
  assert.equal(st1.totalPaymentsMinor, 2_400_000);
  assert.equal(st1.outstandingCreditMinor, 3_000_000);
  assert.equal(st1.totalLoansPrincipalMinor, 1_000_000);
  assert.equal(st1.loanRepaidMinor, 400_000);
  assert.equal(st1.outstandingLoanMinor, 600_000);
  assert.equal(st1.outstandingMinor, 3_600_000);
  assert.equal(st1.overdueMinor, 3_000_000);
  assert.equal(st1.totalTransactionsCount, 2);

  assert.equal(st2.totalPurchasesMinor, 1_500_000);
  assert.equal(st2.totalPaymentsMinor, 1_500_000);
  assert.equal(st2.outstandingMinor, 0);
  assert.equal(st2.hasBalance, false);

  const dir = customerDirectorySummary([st1, st2]);
  assert.equal(dir.totalCustomers, 2);
  assert.equal(dir.withOutstandingCount, 1);
  assert.equal(dir.overdueCount, 1);
  assert.equal(dir.settledCount, 1);
  assert.equal(dir.totalOutstandingMinor, 3_600_000);
  assert.equal(dir.totalOverdueMinor, 3_000_000);

  // Confirm business revenue wasn't inflated by repayment
  const summary = businessSummary(data, { start: new Date("2026-11-01"), end: new Date("2026-12-01") }, { now });
  assert.equal(summary.revenue, 6_500_000);
  assert.equal(summary.outstanding.creditMinor, 3_000_000);
  assert.equal(summary.outstanding.loansMinor, 600_000);

  // Chronological ledger entries & filters
  const allEntries = customerLedgerEntries(data.customers[0], data, { now });
  assert.equal(allEntries.length, 4); // credit sale + loan + 2 repayments
  const loansOnly = customerLedgerEntries(data.customers[0], data, { typeFilter: "loans", now });
  assert.equal(loansOnly.length, 1);
  assert.equal(loansOnly[0].remainingBalanceMinor, 600_000);
});

test("credit sale and cash loan due-date validation handles past, same-day, future and historical dates", () => {
  const data = makeEmptyData();
  const cRes = buildCustomer({ id: "cust-200001", name: "Tola Musa" }, { business: BUSINESS, data });
  applyBatch(data, cRes.records);

  // Wednesday transaction with Monday due date -> rejected
  const badSale = buildSale(
    {
      title: "POS Terminal",
      quantity: 1,
      unitPriceMinor: 2_000_000,
      paidMinor: 0,
      customerId: "cust-200001",
      date: "2026-11-18T12:00:00.000Z",
      dueDate: "2026-11-16T12:00:00.000Z",
    },
    { business: BUSINESS, data }
  );
  assert.equal(badSale.ok, false);
  assert.match(badSale.error, /cannot be earlier than the transaction date/);

  const badLoan = buildLoan(
    {
      customerId: "cust-200001",
      principalMinor: 1_000_000,
      issuedDate: "2026-11-18T12:00:00.000Z",
      dueDate: "2026-11-16T12:00:00.000Z",
    },
    { business: BUSINESS, data }
  );
  assert.equal(badLoan.ok, false);
  assert.match(badLoan.error, /cannot be earlier than the transaction date/);

  // Same-day due date -> accepted
  const sameDay = buildSale(
    {
      title: "Same Day Order",
      quantity: 1,
      unitPriceMinor: 500_000,
      paidMinor: 0,
      customerId: "cust-200001",
      date: "2026-11-18T12:00:00.000Z",
      dueDate: "2026-11-18T12:00:00.000Z",
    },
    { business: BUSINESS, data }
  );
  assert.equal(sameDay.ok, true);

  // Historical transaction (valid relative to issuedDate) -> accepted even though in the past vs today
  const historicalLoan = buildLoan(
    {
      customerId: "cust-200001",
      principalMinor: 1_000_000,
      issuedDate: "2025-03-10T12:00:00.000Z",
      dueDate: "2025-03-15T12:00:00.000Z",
    },
    { business: BUSINESS, data }
  );
  assert.equal(historicalLoan.ok, true);

  // Backend schema check rejects past due date relative to issuedDate
  const syncErr = validateRecord("obligations", {
    id: "ob-99999999",
    businessId: BUSINESS.id,
    customerId: "cust-200001",
    kind: "cash_loan",
    principalMinor: 500_000,
    issuedDate: "2026-11-18T12:00:00.000Z",
    dueDate: "2026-11-16T12:00:00.000Z",
    updatedAt: Date.now(),
    deleted: 0,
  });
  assert.match(String(syncErr), /cannot be earlier than the transaction date/);
});

test("renderCustomerReminder supports total balance or single obligation and blocks settled accounts", () => {
  const data = makeEmptyData();
  const cRes = buildCustomer({ id: "cust-300001", name: "Chinedu" }, { business: BUSINESS, data });
  applyBatch(data, cRes.records);

  const sale = buildSale(
    {
      id: "sale-300001",
      title: "Solar Panel",
      quantity: 1,
      unitPriceMinor: 4_500_000,
      paidMinor: 0,
      customerId: "cust-300001",
      date: "2026-11-01T12:00:00.000Z",
      dueDate: "2026-11-10T12:00:00.000Z",
    },
    { business: BUSINESS, data }
  );
  applyBatch(data, sale.records);

  const fmt = (m) => `₦${(m / 100).toLocaleString()}`;
  const now = new Date("2026-11-15T12:00:00.000Z");
  const custSt = customerState(data.customers[0], data, now);

  const totalRem = renderCustomerReminder({
    customer: custSt,
    obligations: custSt.obligations,
    sales: data.sales,
    business: BUSINESS,
    fmt,
    scope: "total",
    paymentInstructions: "Moniepoint 6497468351",
    now,
  });
  assert.equal(totalRem.ok, true);
  assert.equal(totalRem.amountMinor, 4_500_000);
  assert.match(totalRem.text, /₦45,000/);
  assert.match(totalRem.text, /Moniepoint 6497468351/);

  // Pay off in full -> reminder blocked
  const payFull = buildPayment(
    {
      obligationId: custSt.obligations[0].id,
      amountMinor: 4_500_000,
      date: "2026-11-15T12:00:00.000Z",
    },
    { business: BUSINESS, data }
  );
  applyBatch(data, payFull.records);

  const settledSt = customerState(data.customers[0], data, now);
  const blocked = renderCustomerReminder({
    customer: settledSt,
    obligations: settledSt.obligations,
    sales: data.sales,
    business: BUSINESS,
    fmt,
    scope: "total",
    now,
  });
  assert.equal(blocked.ok, false);

  // Reverse the payment -> balance opens again -> reminder allowed
  const rev = buildReversal(payFull.records[0].record.id, { business: BUSINESS, data, now });
  assert.equal(rev.ok, true);
  applyBatch(data, rev.records);
  const reopenedSt = customerState(data.customers[0], data, now);
  const allowedAgain = renderCustomerReminder({
    customer: reopenedSt,
    obligations: reopenedSt.obligations,
    sales: data.sales,
    business: BUSINESS,
    fmt,
    scope: "total",
    now,
  });
  assert.equal(allowedAgain.ok, true);
  assert.equal(allowedAgain.amountMinor, 4_500_000);
});

test("calculateFinancialPosition separates multi-currency accounts and excludes internal transfers from net worth and P&L", () => {
  const now = new Date("2026-11-26T12:00:00.000Z");
  const period = resolvePeriod("this_month", now);
  const bizNgn = {
    id: "biz-ngn-01",
    name: "Local Shop",
    kind: "Retail",
    currency: "NGN",
    accounting: "accrual",
    openingBalanceMinor: 1_000_000, // ₦10,000 opening cash
    deleted: 0,
  };
  const bizUsd = {
    id: "biz-usd-01",
    name: "USD Export Desk",
    kind: "Services",
    currency: "USD",
    accounting: "accrual",
    openingBalanceMinor: 50_000, // $500 opening cash
    deleted: 0,
  };
  const personalTx = [
    { id: "ptx-1", type: "income", amount: 80_000, amountMinor: 8_000_000, date: "2026-11-05T10:00:00.000Z", deleted: 0 },
  ];
  // Transfer ₦30,000 from Personal -> Local Shop (NGN)
  const transfers = [
    { id: "tr-1", fromWorkspace: "personal", toWorkspace: "biz-ngn-01", amountMinor: 3_000_000, date: "2026-11-10T10:00:00.000Z", deleted: 0 },
  ];

  const ov = generalOverview({
    personalTx,
    businesses: [bizNgn, bizUsd],
    tables: { transfers },
    period,
    now,
    userCurrency: "NGN",
  });

  // Personal income & business profit remain uninflated by internal transfer
  assert.equal(ov.personal.income, 8_000_000);
  assert.equal(ov.personal.balance, 5_000_000); // ₦80k - ₦30k = ₦50k
  assert.equal(ov.combined.businessProfit, 0);
  // NGN Cash = ₦50k personal + (₦10k opening + ₦30k transfer) business = ₦90k (USD $500 NOT blindly summed into NGN!)
  assert.equal(ov.combined.cash, 9_000_000);
  assert.equal(ov.hasMixedCurrencies, true);
  assert.deepEqual(ov.currencies.sort(), ["NGN", "USD"]);
  assert.equal(ov.position.byCurrency.NGN.assets.totalOwnCashMinor, 9_000_000);
  assert.equal(ov.position.byCurrency.USD.assets.totalOwnCashMinor, 50_000);
  assert.equal(ov.position.reconciliationCheckMinor, 0);
});
