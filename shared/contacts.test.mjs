import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAllocationBatch,
  buildContactMerge,
  buildUnifiedDebtOverview,
  calculateMultiObligationAllocation,
  ensureUnifiedContactRecords,
  findMatchingContact,
} from "./contacts.js";

test("Unified contacts auto-match ONLY on exact normalized phone or email, never by display name alone", () => {
  const c1 = ensureUnifiedContactRecords(
    { displayName: "Amina Bello", phone: "+234 803 111 2222", email: "amina@example.com" },
    { contacts: [], contactMethods: [] }
  );
  assert.equal(c1.ok, true);
  assert.equal(c1.created, true);

  const contacts = [c1.records[0].record];
  const methods = c1.records.slice(1).map((r) => r.record);

  // Local 080 format matches +234 normalized phone
  const phoneMatch = findMatchingContact({ phone: "08031112222" }, contacts, methods);
  assert.equal(phoneMatch?.matchedBy, "phone");
  assert.equal(phoneMatch?.contact.id, contacts[0].id);

  // Case-insensitive email matches
  const emailMatch = findMatchingContact({ email: "AMINA@EXAMPLE.COM" }, contacts, methods);
  assert.equal(emailMatch?.matchedBy, "email");

  // Same name with no shared phone/email does NOT auto-merge
  const nameOnly = ensureUnifiedContactRecords(
    { displayName: "Amina Bello", phone: null, email: null },
    { contacts, contactMethods: methods }
  );
  assert.equal(nameOnly.created, true);
  assert.notEqual(nameOnly.contact.id, contacts[0].id);
});

test("buildUnifiedDebtOverview consolidates cross-workspace receivables & payables and calculates net contact position", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  const contactId = "ct-ade-01";
  const tables = {
    contacts: [
      {
        id: contactId,
        displayName: "Adeyemi Stores",
        primaryPhone: "08023334444",
        normalizedPhone: "2348023334444",
        primaryEmail: "ade@stores.ng",
        normalizedEmail: "ade@stores.ng",
        mergedIntoContactId: null,
        optOut: 0,
        deleted: 0,
      },
    ],
    contact_methods: [
      { id: "cm-1", contactId, kind: "phone", rawValue: "08023334444", normalizedValue: "2348023334444", deleted: 0 },
    ],
    customers: [
      { id: "cu-1", businessId: "biz-1", contactId, name: "Adeyemi Stores", phone: "08023334444", deleted: 0 },
      { id: "cu-2", businessId: "biz-2", contactId: null, name: "Adeyemi Stores", phone: "+2348023334444", deleted: 0 },
      // Same name, NO phone/email -> kept separate with duplicate suggestion
      { id: "cu-3", businessId: "biz-2", contactId: null, name: "Adeyemi Stores", phone: null, deleted: 0 },
    ],
    sales: [],
    obligations: [
      {
        id: "ob-b1",
        businessId: "biz-1",
        customerId: "cu-1",
        contactId,
        kind: "credit_sale",
        principalMinor: 40_000_00,
        issuedDate: "2026-11-01T00:00:00Z",
        dueDate: "2026-11-20T00:00:00Z", // overdue
        deleted: 0,
      },
      {
        id: "ob-b2",
        businessId: "biz-2",
        customerId: "cu-2",
        kind: "cash_loan",
        principalMinor: 25_000_00,
        issuedDate: "2026-11-25T00:00:00Z",
        dueDate: "2026-12-10T00:00:00Z",
        deleted: 0,
      },
    ],
    payments: [],
    personal_obligations: [
      // I borrowed 15,000 personally from Adeyemi Stores (phone match)
      {
        id: "pob-borrow-ade",
        workspaceId: "personal",
        kind: "borrowed",
        counterparty: "Adeyemi",
        phone: "08023334444",
        principalMinor: 15_000_00,
        issuedDate: "2026-11-15T00:00:00Z",
        dueDate: "2026-12-20T00:00:00Z",
        deleted: 0,
      },
    ],
    personal_repayments: [],
    biz_expenses: [],
    transfers: [],
    project_entries: [],
  };
  const businesses = [
    { id: "biz-1", name: "Main Shop", currency: "NGN", archived: 0, deleted: 0 },
    { id: "biz-2", name: "Depot", currency: "NGN", archived: 0, deleted: 0 },
  ];

  const ov = buildUnifiedDebtOverview({ userCurrency: "NGN", businesses, tables, now });
  assert.equal(ov.totalOwedToMeMinor, 65_000_00);
  assert.equal(ov.totalIOweMinor, 15_000_00);
  assert.equal(ov.netDebtPositionMinor, 50_000_00);
  assert.equal(ov.overdueOwedToMeMinor, 40_000_00);

  const ade = ov.contacts.find((c) => c.contactId === contactId);
  assert.ok(ade);
  assert.equal(ade.receivableMinor, 65_000_00);
  assert.equal(ade.payableMinor, 15_000_00);
  assert.equal(ade.netPositionMinor, 50_000_00);
  assert.equal(ade.obligations.length, 3);
  assert.equal(ade.workspaces.length, 3); // Main Shop, Depot, Personal Account

  // Soft duplicate warning suggested for the unlinked "Adeyemi Stores" without auto-merging
  assert.equal(ov.duplicateSuggestions.length, 1);
  assert.equal(ov.duplicateSuggestions[0].contacts.length, 2);

  // Test manual merge with audit trail
  const mergeRes = buildContactMerge(
    { targetContactId: contactId, customerIds: ["cu-3"], reason: "Same person verified offline" },
    tables,
    now
  );
  assert.equal(mergeRes.ok, true);
  assert.ok(mergeRes.records.some((r) => r.table === "customers" && r.record.id === "cu-3" && r.record.contactId === contactId));
  assert.ok(mergeRes.records.some((r) => r.table === "debt_audit_logs" && r.record.action === "contact.merged"));
});

test("Multi-obligation FIFO and Manual allocations prevent overpayment and record audit-logged batches", () => {
  const obligations = [
    {
      id: "ob-old",
      obligationType: "business",
      workspaceId: "biz-1",
      label: "Old Invoice",
      issuedDate: "2026-11-01T00:00:00Z",
      dueDate: "2026-11-10T00:00:00Z",
      outstandingMinor: 30_000_00,
      principalOutstandingMinor: 30_000_00,
      interestOutstandingMinor: 0,
      feeOutstandingMinor: 0,
      status: "overdue",
    },
    {
      id: "ob-new",
      obligationType: "personal",
      workspaceId: "personal",
      label: "Recent Loan Given",
      issuedDate: "2026-11-20T00:00:00Z",
      dueDate: "2026-12-20T00:00:00Z",
      outstandingMinor: 50_000_00,
      principalOutstandingMinor: 50_000_00,
      interestOutstandingMinor: 0,
      feeOutstandingMinor: 0,
      status: "upcoming",
    },
  ];

  // Reject overpayment
  const over = calculateMultiObligationAllocation({ obligations, totalAmountMinor: 90_000_00, strategy: "fifo" });
  assert.equal(over.ok, false);

  // FIFO 45,000 -> clears 30,000 old invoice + 15,000 on recent loan
  const batch = buildAllocationBatch(
    {
      contactId: "ct-1",
      obligations,
      totalAmountMinor: 45_000_00,
      strategy: "fifo",
      channel: "Bank transfer",
      date: "2026-12-03T12:00:00Z",
    },
    new Date("2026-12-03T12:00:00Z")
  );
  assert.equal(batch.ok, true);
  assert.equal(batch.allocations.length, 2);
  assert.equal(batch.allocations[0].obligation.id, "ob-old");
  assert.equal(batch.allocations[0].amountMinor, 30_000_00);
  assert.equal(batch.allocations[0].afterOutstandingMinor, 0);
  assert.equal(batch.allocations[1].obligation.id, "ob-new");
  assert.equal(batch.allocations[1].amountMinor, 15_000_00);
  assert.equal(batch.allocations[1].afterOutstandingMinor, 35_000_00);
  assert.ok(batch.records.some((r) => r.table === "payments" && r.record.obligationId === "ob-old"));
  assert.ok(batch.records.some((r) => r.table === "personal_repayments" && r.record.obligationId === "ob-new"));
  assert.equal(batch.records.filter((r) => r.table === "obligation_allocations").length, 2);
  assert.equal(batch.records.filter((r) => r.table === "debt_audit_logs").length, 1);

  // Manual override respecting exact obligation amounts
  const manual = calculateMultiObligationAllocation({
    obligations,
    totalAmountMinor: 25_000_00,
    strategy: "manual",
    manualAllocations: [
      { obligationId: "ob-old", obligationType: "business", amountMinor: 5_000_00 },
      { obligationId: "ob-new", obligationType: "personal", amountMinor: 20_000_00 },
    ],
  });
  assert.equal(manual.ok, true);
  assert.equal(manual.allocations[0].afterOutstandingMinor, 25_000_00);
  assert.equal(manual.allocations[1].afterOutstandingMinor, 30_000_00);
});
