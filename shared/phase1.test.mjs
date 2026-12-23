import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildProjectSharePayload,
  buildProjectWhatsAppText,
  buildTransactionBreakdown,
  buildWhatsAppPresets,
  evaluateBudgetReminderPolicy,
} from "./phase1.js";
import { resolvePeriod } from "./periods.js";

describe("Phase 1 shared pure logic", () => {
  it("buildProjectSharePayload respects privacy toggles and strips attachments/internal IDs", () => {
    const project = {
      id: "proj_secret_123",
      name: "Client Event Logistics",
      kind: "reimbursable_project",
      sponsor: "Acme Corp",
      currency: "NGN",
      status: "active",
      reimbursementStatus: "pending_reimbursement",
      notes: "CONFIDENTIAL margin note",
      totalExpensePaidMinor: 5000000,
      totalExpectedReimbursementMinor: 5000000,
      totalReimbursedMinor: 1000000,
      outstandingReimbursementMinor: 4000000,
      createdAt: "2026-12-01T10:00:00.000Z",
    };
    const entries = [
      {
        id: "ent_1",
        entryKind: "expense_paid",
        description: "Venue deposit",
        amountMinor: 5000000,
        date: "2026-12-02T10:00:00.000Z",
        channel: "Bank transfer",
        reference: "REF-SECRET-99",
        notes: "Internal memo",
        attachment: "data:image/png;base64,AAAABBBB",
      },
    ];

    const safe = buildProjectSharePayload(project, entries, {
      includeAmounts: true,
      includeNotes: false,
      includeReferences: false,
      includeEntries: true,
      includeSponsor: false,
    });

    assert.equal(safe.notes, null);
    assert.equal(safe.sponsor, null);
    assert.equal(safe.id, undefined);
    assert.equal(safe.entries.length, 1);
    assert.equal(safe.entries[0].reference, null);
    assert.equal(safe.entries[0].notes, null);
    assert.equal(safe.entries[0].attachment, undefined);
    assert.equal(safe.summary.outstandingReimbursementMinor, 4000000);

    const wa = buildProjectWhatsAppText(safe, "https://example.com/share/abc");
    assert.ok(wa.includes("Client Event Logistics"));
    assert.ok(!wa.includes("CONFIDENTIAL"));
    assert.ok(!wa.includes("REF-SECRET-99"));
  });

  it("evaluateBudgetReminderPolicy suppresses prompts during active snooze and resets when expired", () => {
    const now = new Date("2026-12-10T10:00:00.000Z");
    const activeSnooze = {
      monthKey: "2026-12",
      status: "snoozed",
      snoozeUntil: "2026-12-13T10:00:00.000Z",
    };
    assert.equal(
      evaluateBudgetReminderPolicy({ needsSetup: true, monthKey: "2026-12", reminderState: activeSnooze, now }).shouldPrompt,
      false
    );
    // Next month resets automatically
    assert.equal(
      evaluateBudgetReminderPolicy({ needsSetup: true, monthKey: "2027-01", reminderState: activeSnooze, now }).shouldPrompt,
      true
    );
    // Expired snooze re-prompts
    assert.equal(
      evaluateBudgetReminderPolicy({
        needsSetup: true,
        monthKey: "2026-12",
        reminderState: activeSnooze,
        now: new Date("2026-12-14T10:00:00.000Z"),
      }).shouldPrompt,
      true
    );
    // Already resolved month never prompts
    assert.equal(
      evaluateBudgetReminderPolicy({ needsSetup: false, monthKey: "2026-12", reminderState: null, now }).shouldPrompt,
      false
    );
  });

  it("buildWhatsAppPresets creates editable presets for debts and repayments", () => {
    const presets = buildWhatsAppPresets({
      name: "Ada",
      senderName: "Chidozie",
      currency: "NGN",
      receivableMinor: 2500000,
      overdueMinor: 1000000,
      lastAmountMinor: 500000,
      lastRef: "PAY-42",
    });
    assert.equal(presets.length, 6);
    const reminder = presets.find((p) => p.id === "repayment_reminder");
    assert.ok(reminder.text.includes("Ada"));
    assert.ok(reminder.text.includes("25,000"));
    assert.ok(reminder.text.includes("overdue"));
  });

  it("buildTransactionBreakdown computes real-data metrics and insights", () => {
    const now = new Date("2026-12-15T12:00:00.000Z");
    const period = resolvePeriod("this_month", now);
    const txs = [
      { id: "1", type: "income", amountMinor: 10000000, date: "2026-12-03T12:00:00.000Z", channel: "Bank transfer" },
      { id: "2", type: "expense", amountMinor: 3500000, categoryId: "cat_food", date: "2026-12-05T12:00:00.000Z", channel: "POS" },
      { id: "3", type: "expense", amountMinor: 1500000, categoryId: "cat_fuel", date: "2026-12-08T12:00:00.000Z", channel: "Bank transfer" },
    ];
    const cats = [
      { id: "cat_food", name: "Food", color: "#ef4444" },
      { id: "cat_fuel", name: "Fuel", color: "#f59e0b" },
    ];
    const b = buildTransactionBreakdown({ transactions: txs, categories: cats, period, currency: "NGN" });
    assert.equal(b.count, 3);
    assert.equal(b.incomeMinor, 10000000);
    assert.equal(b.expenseMinor, 5000000);
    assert.equal(b.netCashFlowMinor, 5000000);
    assert.equal(b.topCategories[0].name, "Food");
    assert.equal(b.topCategories[0].pct, 70);
    assert.ok(b.insights.some((i) => i.title.includes("Positive net cash flow")));
  });
});
