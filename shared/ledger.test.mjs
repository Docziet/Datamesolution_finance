import test from "node:test";
import assert from "node:assert/strict";
import {
  buildExternalProject,
  buildPersonalObligation,
  buildPersonalObligationCancel,
  buildPersonalRepayment,
  buildPersonalRepaymentReversal,
  buildProjectEntry,
  buildProjectEntryReversal,
  collectCascadeProjectEntryIds,
  collectProjectCascadeIds,
  personalLedgerSummary,
  personalObligationState,
  projectState,
  txMinor,
} from "./ledger.js";
import { normalize, validateRecord } from "./schema.js";
import { calculateFinancialPosition, generalOverview } from "./business.js";
import { resolvePeriod } from "./periods.js";

test("minor-unit personal money helpers avoid float drift and stay sync-compatible", () => {
  assert.equal(txMinor({ amount: 19.99 }), 1999);
  assert.equal(txMinor({ amount: 19.99, amountMinor: 2000 }), 2000);

  const norm = normalize("transactions", {
    id: "tx-12345678",
    type: "expense",
    amount: 1250.55,
    date: "2026-11-18T10:00:00.000Z",
    updatedAt: Date.now(),
  });
  assert.equal(norm.amountMinor, 125055);
  assert.equal(norm.amount, 1250.55);
});

test("personal borrowing & lending enforce due dates, partial repayments, reversals & cancel rules", () => {
  const now = new Date("2026-11-20T12:00:00.000Z");

  // Wednesday transaction with Monday due date -> rejected
  const badDue = buildPersonalObligation({
    kind: "lent",
    counterparty: "Tunde",
    principalMinor: 5_000_000,
    issuedDate: "2026-11-18T09:00:00.000Z",
    dueDate: "2026-11-16T09:00:00.000Z",
  });
  assert.equal(badDue.ok, false);

  // Same-day due date -> accepted
  const sameDay = buildPersonalObligation({
    kind: "lent",
    counterparty: "Tunde",
    principalMinor: 5_000_000,
    issuedDate: "2026-11-18T09:00:00.000Z",
    dueDate: "2026-11-18T09:00:00.000Z",
  });
  assert.equal(sameDay.ok, true);

  // Historical loan borrowed with future due date relative to loan date (now overdue as of Nov 20)
  const borrowedRes = buildPersonalObligation({
    kind: "borrowed",
    counterparty: "Chidi",
    principalMinor: 3_000_000,
    issuedDate: "2026-11-10T09:00:00.000Z",
    dueDate: "2026-11-15T09:00:00.000Z",
  });
  assert.equal(borrowedRes.ok, true);
  const ob = borrowedRes.records[0].record;

  // Over-repayment blocked
  const over = buildPersonalRepayment(
    { obligationId: ob.id, amountMinor: 3_500_000 },
    { obligations: [ob], repayments: [], now }
  );
  assert.equal(over.ok, false);

  // Partial repayment ₦10,000 leaves ₦20,000 overdue liability
  const rep1Res = buildPersonalRepayment(
    { obligationId: ob.id, amountMinor: 1_000_000, date: "2026-11-19T10:00:00.000Z" },
    { obligations: [ob], repayments: [], now }
  );
  assert.equal(rep1Res.ok, true);
  const rep1 = rep1Res.records[0].record;

  const st1 = personalObligationState(ob, [rep1], now);
  assert.equal(st1.repaidMinor, 1_000_000);
  assert.equal(st1.outstandingMinor, 2_000_000);
  assert.equal(st1.status, "overdue");

  // Cannot cancel obligation while repayments exist
  const cancelBlocked = buildPersonalObligationCancel(ob.id, "Mistake", {
    obligations: [ob],
    repayments: [rep1],
    now,
  });
  assert.equal(cancelBlocked.ok, false);

  // Reverse repayment, then cancel succeeds
  const revRes = buildPersonalRepaymentReversal(rep1.id, { repayments: [rep1], now });
  assert.equal(revRes.ok, true);
  const rev = revRes.records[0].record;
  const stAfterRev = personalObligationState(ob, [rep1, rev], now);
  assert.equal(stAfterRev.repaidMinor, 0);
  assert.equal(stAfterRev.outstandingMinor, 3_000_000);

  const cancelOk = buildPersonalObligationCancel(ob.id, "Duplicate entry", {
    obligations: [ob],
    repayments: [rep1, rev],
    now,
  });
  assert.equal(cancelOk.ok, true);
});

test("external project reimbursements and third-party held funds maintain strict accounting separation", () => {
  const now = new Date("2026-11-20T12:00:00.000Z");

  const projRes = buildExternalProject({
    name: "Abuja Field Logistics",
    sponsor: "Apex NGO",
    kind: "reimbursable_project",
  });
  assert.equal(projRes.ok, true);
  const proj = projRes.records[0].record;

  // Pay ₦20,000 on behalf of organisation -> creates ₦20,000 receivable, ₦0 personal expense
  const expRes = buildProjectEntry(
    {
      projectId: proj.id,
      entryKind: "expense_paid",
      description: "Fuel & dispatch",
      amountMinor: 2_000_000,
      date: "2026-11-18T10:00:00.000Z",
      dueDate: "2026-11-25T10:00:00.000Z",
    },
    { projects: [proj], entries: [], now }
  );
  assert.equal(expRes.ok, true);
  const exp = expRes.records[0].record;

  // Partial reimbursement ₦10,000 -> leaves ₦10,000 receivable, ₦0 personal income
  const r1Res = buildProjectEntry(
    {
      projectId: proj.id,
      entryKind: "reimbursement_received",
      description: "First tranche",
      amountMinor: 1_000_000,
      date: "2026-11-19T10:00:00.000Z",
    },
    { projects: [proj], entries: [exp], now }
  );
  assert.equal(r1Res.ok, true);
  const r1 = r1Res.records[0].record;

  // Over-reimbursement ₦15,000 rejected (only ₦10,000 outstanding)
  const overReimb = buildProjectEntry(
    {
      projectId: proj.id,
      entryKind: "reimbursement_received",
      description: "Excess",
      amountMinor: 1_500_000,
      date: "2026-11-20T10:00:00.000Z",
    },
    { projects: [proj], entries: [exp, r1], now }
  );
  assert.equal(overReimb.ok, false);

  // Third-party fund: Hold ₦50,000 for sibling, disburse ₦30,000 -> ₦20,000 held balance
  const tpRes = buildExternalProject({
    name: "Sister's Building Escrow",
    sponsor: "Adaeze",
    kind: "third_party_fund",
  });
  const tp = tpRes.records[0].record;
  const heldRes = buildProjectEntry(
    {
      projectId: tp.id,
      entryKind: "fund_held",
      description: "Deposit received for materials",
      amountMinor: 5_000_000,
      date: "2026-11-18T10:00:00.000Z",
    },
    { projects: [proj, tp], entries: [exp, r1], now }
  );
  const held = heldRes.records[0].record;

  const disbRes = buildProjectEntry(
    {
      projectId: tp.id,
      entryKind: "fund_disbursed",
      description: "Cement vendor payment",
      amountMinor: 3_000_000,
      date: "2026-11-19T10:00:00.000Z",
    },
    { projects: [proj, tp], entries: [exp, r1, held], now }
  );
  assert.equal(disbRes.ok, true);
  const disb = disbRes.records[0].record;

  // Over-disbursement blocked
  const overDisb = buildProjectEntry(
    {
      projectId: tp.id,
      entryKind: "fund_disbursed",
      description: "Too much",
      amountMinor: 2_500_000,
      date: "2026-11-20T10:00:00.000Z",
    },
    { projects: [proj, tp], entries: [exp, r1, held, disb], now }
  );
  assert.equal(overDisb.ok, false);

  // Verify full ledger summary separation with ₦100k income, ₦20k personal expense, ₦30k borrowed (₦10k repaid)
  const borRes = buildPersonalObligation({
    kind: "borrowed",
    counterparty: "Microbank",
    principalMinor: 3_000_000,
    issuedDate: "2026-11-18T09:00:00.000Z",
    dueDate: "2026-11-30T09:00:00.000Z",
  });
  const bor = borRes.records[0].record;
  const borRep = buildPersonalRepayment(
    { obligationId: bor.id, amountMinor: 1_000_000, date: "2026-11-19T12:00:00.000Z" },
    { obligations: [bor], repayments: [], now }
  ).records[0].record;

  const summary = personalLedgerSummary({
    transactions: [
      { id: "tx-1", type: "income", amount: 100000, amountMinor: 10_000_000, date: "2026-11-18T08:00:00.000Z", deleted: 0 },
      { id: "tx-2", type: "expense", amount: 20000, amountMinor: 2_000_000, date: "2026-11-18T09:00:00.000Z", deleted: 0 },
    ],
    personalObligations: [bor],
    personalRepayments: [borRep],
    externalProjects: [proj, tp],
    projectEntries: [exp, r1, held, disb],
    transfers: [],
    now,
  });

  // Personal income & expense remain pure (₦100k income, ₦20k ordinary expense)
  assert.equal(summary.incomeMinor, 10_000_000);
  assert.equal(summary.ordinaryExpenseMinor, 2_000_000);
  assert.equal(summary.netCashFlowMinor, 8_000_000);
  // Receivables & liabilities
  assert.equal(summary.reimbursementReceivableMinor, 1_000_000); // ₦10k remaining
  assert.equal(summary.borrowedOutstandingMinor, 2_000_000); // ₦20k remaining
  assert.equal(summary.thirdPartyCashHeldMinor, 2_000_000); // ₦20k held for sister
  // User personal cash = 100k - 20k + 30k(bor) - 10k(repay) - 20k(proj) + 10k(reimb) = ₦90,000
  assert.equal(summary.userPersonalCashMinor, 9_000_000);
  // Physical total cash on hand = 90k own + 20k third-party = ₦110,000
  assert.equal(summary.totalCashOnHandMinor, 11_000_000);

  // Reverse the ₦10k reimbursement -> receivable returns to ₦20k
  const r1Rev = buildProjectEntryReversal(r1.id, { entries: [exp, r1], now }).records[0].record;
  const stProj = projectState(proj, [exp, r1, r1Rev], now);
  assert.equal(stProj.outstandingReimbursementMinor, 2_000_000);
});

test("backend sync schema validation rejects past due dates relative to transaction dates", () => {
  const errBiz = validateRecord("obligations", {
    id: "ob-12345678",
    businessId: "biz-12345678",
    customerId: "cust-12345678",
    kind: "credit_sale",
    principalMinor: 50000,
    issuedDate: "2026-11-18T10:00:00.000Z",
    dueDate: "2026-11-16T10:00:00.000Z",
    updatedAt: Date.now(),
    deleted: 0,
  });
  assert.match(errBiz || "", /earlier than the transaction date/i);

  const errPersonal = validateRecord("personal_obligations", {
    id: "pob-12345678",
    kind: "lent",
    counterparty: "Bola",
    principalMinor: 50000,
    issuedDate: "2026-11-18T10:00:00.000Z",
    dueDate: "2026-11-16T10:00:00.000Z",
    updatedAt: Date.now(),
    deleted: 0,
  });
  assert.match(errPersonal || "", /earlier than the transaction date/i);

  const okSameDay = validateRecord("personal_obligations", {
    id: "pob-12345679",
    kind: "lent",
    counterparty: "Bola",
    principalMinor: 50000,
    issuedDate: "2026-11-18T10:00:00.000Z",
    dueDate: "2026-11-18T22:00:00.000Z",
    updatedAt: Date.now(),
    deleted: 0,
  });
  assert.equal(okSameDay, null);
});


test("generalOverview excludes reversed personal transactions and keeps third-party funds separate", () => {
  const now = new Date("2026-11-20T12:00:00.000Z");
  const period = resolvePeriod("this_month", now);
  const ov = generalOverview({
    personalTx: [
      { id: "tx-a", type: "income", amount: 50000, amountMinor: 5_000_000, date: "2026-11-18T08:00:00.000Z", deleted: 0 },
      { id: "tx-b", type: "expense", amount: 15000, amountMinor: 1_500_000, date: "2026-11-18T09:00:00.000Z", deleted: 0 },
      { id: "tx-b-rev", type: "expense", amount: 15000, amountMinor: 1_500_000, reversalOf: "tx-b", date: "2026-11-18T10:00:00.000Z", deleted: 0 },
    ],
    businesses: [],
    tables: {
      transfers: [],
      personal_obligations: [
        { id: "pob-1", kind: "lent", counterparty: "Amaka", principalMinor: 1_000_000, issuedDate: "2026-11-18T08:00:00.000Z", dueDate: "2026-11-25T08:00:00.000Z", deleted: 0 },
      ],
      personal_repayments: [],
      external_projects: [
        { id: "prj-1", name: "Escrow", sponsor: "Kola", kind: "third_party_fund", currency: "NGN", status: "active", deleted: 0 },
      ],
      project_entries: [
        { id: "pe-1", projectId: "prj-1", entryKind: "fund_held", description: "Client deposit", amountMinor: 2_500_000, date: "2026-11-18T09:00:00.000Z", reference: "PRJ-1", deleted: 0 },
      ],
    },
    period,
    now,
  });

  assert.equal(ov.personal.income, 5_000_000);
  assert.equal(ov.personal.expenses, 0);
  assert.equal(ov.personal.lentOutstanding, 1_000_000);
  assert.equal(ov.personal.thirdPartyHeld, 2_500_000);
  // Own balance = ₦50,000 income - ₦10,000 lent = ₦40,000 (does NOT include ₦25,000 third-party escrow)
  assert.equal(ov.personal.balance, 4_000_000);
  assert.equal(ov.personal.totalCashOnHand, 6_500_000);
});

test("calculateFinancialPosition audit: borrowing, lending, savings earmarks, principal vs charges, third-party escrow & net worth reconciliation", () => {
  const now = new Date("2026-11-25T12:00:00.000Z");
  const personalTx = [
    { id: "tx-inc", type: "income", amount: 100_000, amountMinor: 10_000_000, date: "2026-11-01T10:00:00.000Z", deleted: 0 },
    { id: "tx-sav", type: "savings", amount: 25_000, amountMinor: 2_500_000, date: "2026-11-02T10:00:00.000Z", deleted: 0 },
  ];

  // Baseline: ₦100k cash (of which ₦25k earmarked savings -> MUST NOT double count as ₦125k!)
  const basePos = calculateFinancialPosition({ userCurrency: "NGN", personalTx, now });
  assert.equal(basePos.assets.personalOwnCashMinor, 10_000_000);
  assert.equal(basePos.assets.earmarkedSavingsMinor, 2_500_000);
  assert.equal(basePos.assets.totalAssetsMinor, 10_000_000);
  assert.equal(basePos.netWorthMinor, 10_000_000);
  assert.equal(basePos.reconciliationCheckMinor, 0);

  // Borrow ₦50,000 with 10% flat interest (₦55,000 contractual payoff) -> cash +₦50k, principal liability ₦50k + ₦5k interest
  const bor = buildPersonalObligation({
    id: "bor-1",
    kind: "borrowed",
    counterparty: "Partner Bank",
    principalMinor: 5_000_000,
    interestRate: 10,
    issuedDate: "2026-11-05T10:00:00.000Z",
    dueDate: "2026-12-05T10:00:00.000Z",
  }).records[0].record;

  const afterBorrow = calculateFinancialPosition({
    userCurrency: "NGN",
    personalTx,
    tables: { personal_obligations: [bor], personal_repayments: [] },
    now,
  });
  assert.equal(afterBorrow.assets.personalOwnCashMinor, 15_000_000);
  assert.equal(afterBorrow.liabilities.personalBorrowingPrincipalMinor, 5_000_000);
  assert.equal(afterBorrow.liabilities.personalBorrowingChargesMinor, 500_000);
  assert.equal(afterBorrow.liabilities.totalLiabilitiesMinor, 5_500_000);

  // Repay ₦20,000 loan principal -> cash drops ₦20k (₦130k), principal liability drops ₦20k (₦30k)
  const repBor = buildPersonalRepayment(
    { obligationId: "bor-1", amountMinor: 2_000_000, date: "2026-11-10T10:00:00.000Z" },
    { obligations: [bor], repayments: [], now }
  ).records[0].record;

  // Lend ₦30,000 and collect ₦12,000 repayment -> cash -18k net, receivable +18k
  const lent = buildPersonalObligation({
    id: "lent-1",
    kind: "lent",
    counterparty: "Femi",
    principalMinor: 3_000_000,
    issuedDate: "2026-11-06T10:00:00.000Z",
    dueDate: "2026-11-15T10:00:00.000Z", // overdue as of Nov 25
  }).records[0].record;
  const repLent = buildPersonalRepayment(
    { obligationId: "lent-1", amountMinor: 1_200_000, date: "2026-11-12T10:00:00.000Z" },
    { obligations: [lent], repayments: [], now }
  ).records[0].record;

  // Hold ₦40,000 third-party escrow, disburse ₦15,000 -> ₦25,000 custodial cash & liability, 0 net worth change
  const tp = buildExternalProject({
    id: "tp-audit",
    name: "Client Escrow",
    sponsor: "Client X",
    kind: "third_party_fund",
  }).records[0].record;
  const e1 = buildProjectEntry(
    { projectId: "tp-audit", entryKind: "fund_held", description: "In", amountMinor: 4_000_000, date: "2026-11-08T10:00:00.000Z" },
    { projects: [tp], entries: [], now }
  ).records[0].record;
  const e2 = buildProjectEntry(
    { projectId: "tp-audit", entryKind: "fund_disbursed", description: "Out", amountMinor: 1_500_000, date: "2026-11-09T10:00:00.000Z" },
    { projects: [tp], entries: [e1], now }
  ).records[0].record;

  const finalPos = calculateFinancialPosition({
    userCurrency: "NGN",
    personalTx,
    tables: {
      personal_obligations: [bor, lent],
      personal_repayments: [repBor, repLent],
      external_projects: [tp],
      project_entries: [e1, e2],
    },
    now,
  });

  // Own cash: 100k + 50k - 20k - 30k + 12k = ₦112,000
  assert.equal(finalPos.assets.personalOwnCashMinor, 11_200_000);
  // Lending receivable: 30k - 12k = ₦18,000 (overdue)
  assert.equal(finalPos.assets.personalLendingReceivableMinor, 1_800_000);
  assert.equal(finalPos.assets.personalLendingOverdueMinor, 1_800_000);
  // Total own assets = 112k + 18k = ₦130,000
  assert.equal(finalPos.assets.totalAssetsMinor, 13_000_000);
  // Third-party cash held = ₦25,000 -> physical cash = ₦137,000
  assert.equal(finalPos.assets.thirdPartyCashHeldMinor, 2_500_000);
  assert.equal(finalPos.assets.totalPhysicalCashMinor, 13_700_000);
  // Liabilities = ₦35,000 (30k principal + 5k interest); Net worth = 130k - 35k = ₦95,000
  assert.equal(finalPos.liabilities.totalLiabilitiesMinor, 3_500_000);
  assert.equal(finalPos.netWorthMinor, 9_500_000);
  assert.equal(finalPos.reconciliationCheckMinor, 0);
});

test("collectProjectCascadeIds and collectCascadeProjectEntryIds handle held funds, vows, linked payments, and reversals cleanly", () => {
  const entries = [
    { id: "p-1", projectId: "fund-a", entryKind: "vow_pledged", notes: "", deleted: 0 },
    { id: "pay-1", projectId: "fund-a", entryKind: "vow_payment", notes: "[vow:p-1] Part payment", deleted: 0 },
    { id: "rev-1", projectId: "fund-a", entryKind: "vow_payment", reversalOf: "pay-1", notes: "Reversal", deleted: 0 },
    { id: "p-2", projectId: "fund-a", entryKind: "vow_pledged", notes: "", deleted: 0 },
    { id: "pay-2", projectId: "fund-a", entryKind: "vow_payment", notes: "[vow:p-2] Full", deleted: 0 },
    { id: "dead-1", projectId: "fund-a", entryKind: "vow_payment", notes: "[vow:p-1] Old", deleted: 1 },
    { id: "other-1", projectId: "fund-b", entryKind: "fund_held", notes: "", deleted: 0 },
  ];

  // Deleting entire held fund captures every live child entry across that fund only
  const fundIds = collectProjectCascadeIds("fund-a", entries);
  assert.deepEqual(fundIds.sort(), ["p-1", "p-2", "pay-1", "pay-2", "rev-1"]);

  // Deleting vow pledge p-1 cascades to linked payment pay-1 and its reversal rev-1, leaving p-2/pay-2/fund-b untouched
  const pledgeCascade = collectCascadeProjectEntryIds("p-1", entries);
  assert.deepEqual(pledgeCascade.linkedPaymentIds, ["pay-1"]);
  assert.deepEqual(pledgeCascade.linkedReversalIds, ["rev-1"]);
  assert.deepEqual(pledgeCascade.allIds.sort(), ["p-1", "pay-1", "rev-1"]);

  // Deleting a single payment only removes that payment and its reversal, keeping the vow pledge
  const payCascade = collectCascadeProjectEntryIds("pay-1", entries);
  assert.deepEqual(payCascade.linkedPaymentIds, []);
  assert.deepEqual(payCascade.allIds.sort(), ["pay-1", "rev-1"]);
});

test("projectState preserves exact [ord:XXXX] spreadsheet row order across tied dates while stripping internal tags", async () => {
  const { encodeVowPledgeNote, parseVowNote } = await import("./ledger.js");
  const fund = buildExternalProject({
    id: "vow-ord-fund",
    name: "Building Vows",
    sponsor: "Grace Parish",
    kind: "vow_fund",
  }).records[0].record;

  const encoded = encodeVowPledgeNote({ phone: "08031234567", note: "Harvest Sunday", orderIndex: 2 });
  assert.equal(encoded, "[ord:0002] [phone:08031234567] Harvest Sunday");
  const parsed = parseVowNote(encoded);
  assert.equal(parsed.orderIndex, 2);
  assert.equal(parsed.phone, "08031234567");
  assert.equal(parsed.text, "Harvest Sunday");

  const sameDate = "2026-03-01T08:00:00.000Z";
  const entries = [
    buildProjectEntry({
      id: "zzz-first",
      projectId: fund.id,
      entryKind: "vow_pledged",
      description: "First Person",
      amountMinor: 5000000,
      date: sameDate,
      orderIndex: 1,
      notes: "Row one",
    }, { projects: [fund], entries: [] }).records[0].record,
    buildProjectEntry({
      id: "aaa-second",
      projectId: fund.id,
      entryKind: "vow_pledged",
      description: "Second Person",
      amountMinor: 3000000,
      date: sameDate,
      orderIndex: 2,
      notes: "Row two",
    }, { projects: [fund], entries: [] }).records[0].record,
    buildProjectEntry({
      id: "mmm-third",
      projectId: fund.id,
      entryKind: "vow_pledged",
      description: "Third Person",
      amountMinor: 2000000,
      date: sameDate,
      orderIndex: 3,
      notes: "Row three",
    }, { projects: [fund], entries: [] }).records[0].record,
  ];

  const st = projectState(fund, entries);
  assert.deepEqual(st.vowPledges.map((v) => v.name), ["First Person", "Second Person", "Third Person"]);
  assert.deepEqual(st.vowPledges.map((v) => v.orderIndex), [1, 2, 3]);
  assert.deepEqual(st.vowPledges.map((v) => v.note), ["Row one", "Row two", "Row three"]);
});
