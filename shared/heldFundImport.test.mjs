import test from "node:test";
import assert from "node:assert/strict";
import {
  SAMPLE_HELD_IMPORT_CSV,
  SAMPLE_VOW_IMPORT_CSV,
  analyzeHeldFundImport,
  buildHeldFundImportBatch,
  buildHeldFundImportErrorCsv,
  normalizeEntryKindAlias,
  parseCsv,
  parseSpreadsheetDate,
  parseSpreadsheetMoney,
  suggestHeldFundMapping,
} from "./heldFundImport.js";
import { buildExternalProject, projectState } from "./ledger.js";

test("parseSpreadsheetMoney handles symbols, commas, negative parens, and blanks", () => {
  assert.equal(parseSpreadsheetMoney("₦50,000.00"), 5_000_000);
  assert.equal(parseSpreadsheetMoney("N12,500"), 1_250_000);
  assert.equal(parseSpreadsheetMoney("$100.25"), 10_025);
  assert.equal(parseSpreadsheetMoney("(500)"), -50_000);
  assert.equal(parseSpreadsheetMoney("-"), 0);
  assert.equal(parseSpreadsheetMoney("N/A"), 0);
  assert.equal(parseSpreadsheetMoney(""), null);
  assert.equal(parseSpreadsheetMoney(2500.5), 250_050);
  assert.equal(parseSpreadsheetMoney("not-a-number"), null);
});

test("parseSpreadsheetDate handles Excel serials, ISO, DD/MM/YYYY, and invalid inputs", () => {
  assert.equal(parseSpreadsheetDate("2026-03-15"), "2026-03-15");
  assert.equal(parseSpreadsheetDate("15/03/2026"), "2026-03-15");
  assert.equal(parseSpreadsheetDate("03/25/2026"), "2026-03-25");
  // Excel serial 46096 = 2026-03-15
  assert.equal(parseSpreadsheetDate(46096), "2026-03-15");
  assert.equal(parseSpreadsheetDate("invalid-date"), null);
  assert.equal(parseSpreadsheetDate(""), null);
});

test("suggestHeldFundMapping auto-maps Google Sheets / Excel headers for vows and held funds", () => {
  const vowCsv = parseCsv(SAMPLE_VOW_IMPORT_CSV);
  assert.equal(vowCsv.ok, true);
  const vowMap = suggestHeldFundMapping(vowCsv.headers, "vow_roster");
  assert.equal(vowMap.order, 0);
  assert.equal(vowMap.name, 1);
  assert.equal(vowMap.phone, 2);
  assert.equal(vowMap.pledgeAmount, 3);
  assert.equal(vowMap.paidAmount, 4);
  assert.equal(vowMap.date, 5);
  assert.equal(vowMap.dueDate, 6);

  const heldCsv = parseCsv(SAMPLE_HELD_IMPORT_CSV);
  assert.equal(heldCsv.ok, true);
  const heldMap = suggestHeldFundMapping(heldCsv.headers, "fund_entries");
  assert.equal(heldMap.order, 0);
  assert.equal(heldMap.entryKind, 1);
  assert.equal(heldMap.description, 2);
  assert.equal(heldMap.amount, 3);
});

test("vow roster import preserves exact row order, creates linked payments, and detects duplicates", () => {
  const fund = buildExternalProject({
    id: "fund-imp-1",
    name: "Church Building Vows",
    sponsor: "Grace Parish",
    kind: "vow_fund",
  }).records[0].record;

  const csv = [
    "S/N,Full Name,Pledge Amount,Amount Paid,Date,Notes",
    "1,Zara First,100000,50000,2026-03-01,First row",
    "2,Aaron Second,50000,50000,2026-03-01,Paid in full",
    "3,Beta Third,75000,0,2026-03-01,Unpaid",
    "4,Zara First,100000,0,2026-03-01,Dup row",
    "5,Bad Amount,0,0,2026-03-01,Invalid",
  ].join("\r\n");

  const parsed = parseCsv(csv);
  const mapping = suggestHeldFundMapping(parsed.headers, "vow_roster");
  const analysis = analyzeHeldFundImport({
    rows: parsed.rows,
    mapping,
    mode: "vow_roster",
    project: fund,
    existingEntries: [],
  });

  assert.equal(analysis.counts.total, 5);
  assert.equal(analysis.counts.valid, 3);
  assert.equal(analysis.counts.duplicate, 1);
  assert.equal(analysis.counts.error, 1);

  const batch = buildHeldFundImportBatch({
    analysis,
    mode: "vow_roster",
    project: fund,
    existingEntries: [],
    duplicateAction: "skip",
  });

  assert.equal(batch.ok, true);
  assert.equal(batch.importedCount, 3);
  assert.equal(batch.paymentCount, 2);
  assert.equal(batch.skippedCount, 1);
  assert.equal(batch.errorRows.length, 1);

  const records = batch.records.map((r) => r.record);
  const st = projectState(fund, records);
  // Exact row order preserved even though Zara > Aaron alphabetically and all share 2026-03-01!
  assert.deepEqual(st.vowPledges.map((v) => v.name), ["Zara First", "Aaron Second", "Beta Third"]);
  assert.deepEqual(st.vowPledges.map((v) => v.status), ["partial", "paid", "unpaid"]);
  assert.equal(st.totalPledgedMinor, 22_500_000);
  assert.equal(st.totalVowCollectedMinor, 10_000_000);
  assert.equal(st.outstandingPledgeMinor, 12_500_000);

  const errCsv = buildHeldFundImportErrorCsv(batch.errorRows);
  assert.ok(errCsv.includes("Row,Order,Errors"));
  assert.ok(errCsv.includes("Vow / pledge amount must be greater than 0"));
});

test("held fund entry import preserves order and maps In/Out aliases accurately", () => {
  const fund = buildExternalProject({
    id: "held-imp-1",
    name: "Community Escrow",
    sponsor: "Youth Forum",
    kind: "third_party_fund",
  }).records[0].record;

  assert.equal(normalizeEntryKindAlias("In", "third_party_fund"), "fund_held");
  assert.equal(normalizeEntryKindAlias("Out", "third_party_fund"), "fund_disbursed");
  assert.equal(normalizeEntryKindAlias("Refund", "reimbursable_project"), "reimbursement_received");
  assert.equal(normalizeEntryKindAlias("Expense", "reimbursable_project"), "expense_paid");

  const parsed = parseCsv(SAMPLE_HELD_IMPORT_CSV);
  const mapping = suggestHeldFundMapping(parsed.headers, "fund_entries");
  const analysis = analyzeHeldFundImport({
    rows: parsed.rows,
    mapping,
    mode: "fund_entries",
    project: fund,
    existingEntries: [],
  });

  assert.equal(analysis.counts.valid, 3);
  const batch = buildHeldFundImportBatch({
    analysis,
    mode: "fund_entries",
    project: fund,
    existingEntries: [],
  });
  assert.equal(batch.ok, true);
  assert.equal(batch.importedCount, 3);

  const st = projectState(fund, batch.records.map((r) => r.record));
  assert.equal(st.totalHeldInMinor, 25_000_000);
  assert.equal(st.totalDisbursedMinor, 18_500_000);
  assert.equal(st.heldBalanceMinor, 6_500_000);
});
