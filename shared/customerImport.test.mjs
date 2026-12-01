import test from "node:test";
import assert from "node:assert/strict";
import {
  SAMPLE_CUSTOMER_CSV,
  analyzeCustomerImport,
  buildCustomerImportBatch,
  buildImportErrorCsv,
  parseCsv,
  phoneMatchKey,
  suggestColumnMapping,
} from "./customerImport.js";
import { validateRecord } from "./schema.js";

const BUSINESS = {
  id: "biz-import-001",
  name: "Datame Stores",
  currency: "NGN",
};

test("sample CSV template parses, auto-maps, validates, and builds sync-valid customer records only", () => {
  const parsed = parseCsv(SAMPLE_CUSTOMER_CSV);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.headers, ["Full Name", "Phone Number", "Email", "Address", "Notes"]);
  assert.equal(parsed.rows.length, 3);

  const mapping = suggestColumnMapping(parsed.headers);
  assert.deepEqual(mapping, ["name", "phone", "email", "address", "notes"]);

  const analysis = analyzeCustomerImport({
    headers: parsed.headers,
    rows: parsed.rows,
    columnMapping: mapping,
    existingCustomers: [],
  });
  assert.equal(analysis.summary.validCount, 3);
  assert.equal(analysis.summary.duplicateCount, 0);
  assert.equal(analysis.summary.invalidCount, 0);

  const batch = buildCustomerImportBatch({
    analyzedRows: analysis.analyzedRows,
    business: BUSINESS,
    existingCustomers: [],
  });
  assert.equal(batch.summary.importedCount, 3);
  assert.equal(batch.summary.failedCount, 0);
  assert.equal(batch.records.length, 3);
  assert.ok(batch.records.every((r) => r.table === "customers"));
  for (const { record } of batch.records) {
    assert.equal(validateRecord("customers", record), null);
  }
});

test("parseCsv and suggestColumnMapping handle BOM, semicolons, quoted commas, escaped quotes, and aliases", () => {
  const csv = [
    "\uFEFFCustomer Name;WhatsApp;E-Mail;Location;Remarks",
    '"Kola ""Chief"" Ade";+234 802 333 4444;kola@example.com;"Plot 5, Allen Ave";VIP client',
    "Bisi Ojo;08051112233;;Ikeja;\"Line 1\nLine 2\"",
  ].join("\n");

  const parsed = parseCsv(csv);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.delimiter, ";");
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].cells[0], 'Kola "Chief" Ade');
  assert.equal(parsed.rows[1].cells[4], "Line 1\nLine 2");

  const mapping = suggestColumnMapping(parsed.headers);
  assert.deepEqual(mapping, ["name", "phone", "email", "address", "notes"]);

  const badQuote = parseCsv('Full Name,Phone\n"Unclosed,08012345678');
  assert.equal(badQuote.ok, false);
  assert.match(badQuote.error, /Unclosed quote/);
});

test("duplicate detection flags existing matches (including 080 vs +234) and in-file duplicates without silent overwrites", () => {
  assert.equal(phoneMatchKey("08012345678"), phoneMatchKey("+234 801 234 5678"));

  const existingCustomers = [
    {
      id: "cust-existing-1",
      businessId: BUSINESS.id,
      name: "Chinedu Okafor",
      phone: "+2348012345678",
      email: "chinedu@example.com",
      address: "14 Broad Street, Lagos",
      notes: "Original note",
      deleted: 0,
    },
    {
      id: "cust-existing-2",
      businessId: BUSINESS.id,
      name: "Ngozi Eze",
      phone: "08090001111",
      email: "ngozi@example.com",
      address: null,
      notes: null,
      deleted: 0,
    },
  ];

  const csv = [
    "Full Name,Phone Number,Email,Address,Notes",
    "Chinedu O.,08012345678,,Marina Lagos,", // row 2: phone matches existing Chinedu
    "Ngozi Branch,08077778888,ngozi@example.com,Abuja,", // row 3: email matches Ngozi -> can import_new if confirmed
    "Seyi Ade,+2348030001122,seyi@example.com,Yaba,", // row 4: brand new valid
    "Seyi Ade,+2348030001122,seyi@example.com,Yaba,", // row 5: exact duplicate of row 4 inside CSV
    ",08011112222,bad-email,,Missing name", // row 6: invalid missing name & email
    "Bad Phone,abc123,valid@example.com,,Bad phone", // row 7: invalid phone
  ].join("\r\n");

  const parsed = parseCsv(csv);
  assert.equal(parsed.ok, true);
  const mapping = suggestColumnMapping(parsed.headers);
  const analysis = analyzeCustomerImport({
    headers: parsed.headers,
    rows: parsed.rows,
    columnMapping: mapping,
    existingCustomers,
  });

  assert.equal(analysis.summary.totalRows, 6);
  assert.equal(analysis.summary.validCount, 1);
  assert.equal(analysis.summary.duplicateCount, 3);
  assert.equal(analysis.summary.invalidCount, 2);

  const row2 = analysis.analyzedRows.find((r) => r.rowNumber === 2);
  assert.equal(row2.status, "duplicate");
  assert.equal(row2.existingCustomer.id, "cust-existing-1");
  assert.match(row2.matchReasons.join(","), /Same phone number/);

  const row5 = analysis.analyzedRows.find((r) => r.rowNumber === 5);
  assert.equal(row5.status, "duplicate");
  assert.equal(row5.duplicateSource, "in_file");
  assert.equal(row5.duplicateOfRowNumber, 4);

  // Default batch (no duplicate confirmations) skips all 3 duplicates, imports Seyi, fails 2 invalid rows
  const safeBatch = buildCustomerImportBatch({
    analyzedRows: analysis.analyzedRows,
    resolutions: {},
    business: BUSINESS,
    existingCustomers,
  });
  assert.equal(safeBatch.summary.importedCount, 1);
  assert.equal(safeBatch.summary.updatedCount, 0);
  assert.equal(safeBatch.summary.skippedCount, 3);
  assert.equal(safeBatch.summary.failedCount, 2);

  // Explicit confirmations: update row 2, import_new row 3, skip row 5
  const confirmedBatch = buildCustomerImportBatch({
    analyzedRows: analysis.analyzedRows,
    resolutions: { 2: "update", 3: "import_new", 5: "skip" },
    business: BUSINESS,
    existingCustomers,
  });
  assert.equal(confirmedBatch.summary.importedCount, 2); // row 3 + row 4
  assert.equal(confirmedBatch.summary.updatedCount, 1); // row 2 updated
  assert.equal(confirmedBatch.summary.skippedCount, 1); // row 5 skipped
  assert.equal(confirmedBatch.summary.failedCount, 2); // rows 6, 7

  // Confirm updating row 2 preserved Chinedu's existing email & notes when CSV cells were blank
  const updatedRec = confirmedBatch.updatedRows[0].customer;
  assert.equal(updatedRec.id, "cust-existing-1");
  assert.equal(updatedRec.email, "chinedu@example.com");
  assert.equal(updatedRec.notes, "Original note");
  assert.equal(updatedRec.address, "Marina Lagos");

  const errorCsv = buildImportErrorCsv(confirmedBatch.failedRows);
  assert.match(errorCsv, /Row Number,Full Name,Phone Number,Email,Errors/);
  assert.match(errorCsv, /Missing full name/);
  assert.match(errorCsv, /Invalid phone number/);
});
