import test from "node:test";
import assert from "node:assert/strict";
import { validateRecord } from "./schema.js";
import {
  buildExternalProject,
  buildProjectEntry,
  buildVowGroupSummaries,
  isThirdPartyKind,
  normalizeGroupKey,
  parseVowNote,
  projectState,
} from "./ledger.js";
import { buildProjectSharePayload } from "./phase1.js";

test("vow_fund, vow_pledged, and vow_payment pass sync schema validation", () => {
  const projRes = buildExternalProject({
    name: "Building Harvest Vows 2026",
    sponsor: "Youth Fellowship",
    kind: "vow_fund",
    currency: "NGN",
    notes: "Public vow collection fund",
  });
  assert.equal(projRes.ok, true);
  const proj = projRes.records[0].record;
  assert.equal(isThirdPartyKind(proj.kind), true);
  assert.equal(validateRecord("external_projects", proj), null);

  const pledgeRes = buildProjectEntry(
    {
      projectId: proj.id,
      entryKind: "vow_pledged",
      description: "Grace Okafor",
      phone: "08012345678",
      amountMinor: 5000000,
      date: "2026-12-01T10:00:00.000Z",
      notes: "Harvest pledge",
    },
    { projects: [proj], entries: [] }
  );
  assert.equal(pledgeRes.ok, true);
  const pledge = pledgeRes.records[0].record;
  assert.equal(pledge.status, "pledge_unpaid");
  assert.equal(pledge.reference.startsWith("VOW-"), true);
  assert.equal(validateRecord("project_entries", pledge), null);

  const partRes = buildProjectEntry(
    {
      projectId: proj.id,
      entryKind: "vow_payment",
      description: "Grace Okafor",
      pledgeId: pledge.id,
      amountMinor: 2000000,
      date: "2026-12-05T10:00:00.000Z",
      notes: "First installment",
    },
    { projects: [proj], entries: [pledge] }
  );
  assert.equal(partRes.ok, true);
  const partPay = partRes.records[0].record;
  assert.equal(partPay.status, "pledge_partial");
  assert.equal(partPay.reference.startsWith("VPY-"), true);
  assert.equal(validateRecord("project_entries", partPay), null);

  const fullRes = buildProjectEntry(
    {
      projectId: proj.id,
      entryKind: "vow_payment",
      description: "Grace Okafor",
      pledgeId: pledge.id,
      amountMinor: 3000000,
      date: "2026-12-10T10:00:00.000Z",
      notes: "Balance cleared",
    },
    { projects: [proj], entries: [pledge, partPay] }
  );
  assert.equal(fullRes.ok, true);
  const fullPay = fullRes.records[0].record;
  assert.equal(fullPay.status, "pledge_paid");
  assert.equal(validateRecord("project_entries", fullPay), null);
});

test("unpaid vows never inflate held balance, and part/full payments track accurately", () => {
  const now = new Date("2026-12-20T12:00:00.000Z");
  const proj = buildExternalProject({
    name: "December Thanksgiving Vows",
    sponsor: "Chapel Committee",
    kind: "vow_fund",
    currency: "NGN",
  }).records[0].record;

  const pledge1 = buildProjectEntry(
    {
      projectId: proj.id,
      entryKind: "vow_pledged",
      description: "Chidi Eze",
      phone: "08020001111",
      amountMinor: 10000000,
      date: "2026-12-01T09:00:00.000Z",
      dueDate: "2026-12-10T00:00:00.000Z",
      notes: "Main vow",
    },
    { projects: [proj], entries: [], now }
  ).records[0].record;

  const s1 = projectState(proj, [pledge1], now);
  assert.equal(s1.totalPledgedMinor, 10000000);
  assert.equal(s1.totalVowCollectedMinor, 0);
  assert.equal(s1.outstandingPledgeMinor, 10000000);
  assert.equal(s1.heldBalanceMinor, 0);
  assert.equal(s1.vowPledges[0].status, "overdue");

  const pay1 = buildProjectEntry(
    {
      projectId: proj.id,
      entryKind: "vow_payment",
      description: "Chidi Eze",
      pledgeId: pledge1.id,
      amountMinor: 4000000,
      date: "2026-12-12T09:00:00.000Z",
      notes: "Transfer part payment",
    },
    { projects: [proj], entries: [pledge1], now }
  ).records[0].record;

  const s2 = projectState(proj, [pledge1, pay1], now);
  assert.equal(s2.totalVowCollectedMinor, 4000000);
  assert.equal(s2.outstandingPledgeMinor, 6000000);
  assert.equal(s2.heldBalanceMinor, 4000000);
  assert.equal(s2.vowPledges[0].status, "overdue");
  assert.equal(s2.vowPledges[0].pctPaid, 40);

  // Before due date, the same part-paid vow is "partial"
  const s2BeforeDue = projectState(proj, [pledge1, pay1], new Date("2026-12-09T12:00:00.000Z"));
  assert.equal(s2BeforeDue.vowPledges[0].status, "partial");

  // Reject overpayment beyond remaining balance
  const overRes = buildProjectEntry(
    {
      projectId: proj.id,
      entryKind: "vow_payment",
      description: "Chidi Eze",
      pledgeId: pledge1.id,
      amountMinor: 6500000,
      date: "2026-12-15T09:00:00.000Z",
    },
    { projects: [proj], entries: [pledge1, pay1], now }
  );
  assert.equal(overRes.ok, false);
  assert.match(overRes.error, /exceeds/i);

  // Reject disbursement greater than actually collected held cash
  const disbOver = buildProjectEntry(
    {
      projectId: proj.id,
      entryKind: "fund_disbursed",
      description: "Committee payout",
      amountMinor: 5000000,
      date: "2026-12-16T09:00:00.000Z",
    },
    { projects: [proj], entries: [pledge1, pay1], now }
  );
  assert.equal(disbOver.ok, false);
  assert.match(disbOver.error, /exceeds available funds held/i);

  const pay2 = buildProjectEntry(
    {
      projectId: proj.id,
      entryKind: "vow_payment",
      description: "Chidi Eze",
      pledgeId: pledge1.id,
      amountMinor: 6000000,
      date: "2026-12-18T09:00:00.000Z",
    },
    { projects: [proj], entries: [pledge1, pay1], now }
  ).records[0].record;

  const disb = buildProjectEntry(
    {
      projectId: proj.id,
      entryKind: "fund_disbursed",
      description: "Handed over to treasurer",
      amountMinor: 10000000,
      date: "2026-12-19T09:00:00.000Z",
    },
    { projects: [proj], entries: [pledge1, pay1, pay2], now }
  ).records[0].record;

  const s3 = projectState(proj, [pledge1, pay1, pay2, disb], now);
  assert.equal(s3.totalVowCollectedMinor, 10000000);
  assert.equal(s3.outstandingPledgeMinor, 0);
  assert.equal(s3.heldBalanceMinor, 0);
  assert.equal(s3.vowPledges[0].status, "paid");
});

test("duplicate person names stay isolated by pledgeId and share payload strips internal tags", () => {
  const now = new Date("2026-12-20T12:00:00.000Z");
  const proj = buildExternalProject({
    name: "Alumni Hall Vows",
    sponsor: "Alumni Association",
    kind: "vow_fund",
    currency: "NGN",
  }).records[0].record;

  const pA = buildProjectEntry(
    {
      projectId: proj.id,
      entryKind: "vow_pledged",
      description: "John Ade",
      phone: "08011111111",
      amountMinor: 5000000,
      date: "2026-12-01T09:00:00.000Z",
      notes: "Class of 2012",
    },
    { projects: [proj], entries: [], now }
  ).records[0].record;

  const pB = buildProjectEntry(
    {
      projectId: proj.id,
      entryKind: "vow_pledged",
      description: "John Ade",
      phone: "08022222222",
      amountMinor: 8000000,
      date: "2026-12-01T10:00:00.000Z",
      notes: "Class of 2015",
    },
    { projects: [proj], entries: [pA], now }
  ).records[0].record;

  const payB = buildProjectEntry(
    {
      projectId: proj.id,
      entryKind: "vow_payment",
      description: "John Ade",
      pledgeId: pB.id,
      amountMinor: 8000000,
      date: "2026-12-04T10:00:00.000Z",
      notes: "Paid cash at meeting",
    },
    { projects: [proj], entries: [pA, pB], now }
  ).records[0].record;

  const state = projectState(proj, [pA, pB, payB], now);
  const rowA = state.vowPledges.find((v) => v.id === pA.id);
  const rowB = state.vowPledges.find((v) => v.id === pB.id);
  assert.equal(rowA.paidMinor, 0);
  assert.equal(rowA.status, "unpaid");
  assert.equal(rowB.paidMinor, 8000000);
  assert.equal(rowB.status, "paid");

  assert.equal(parseVowNote(pA.notes).phone, "08011111111");
  assert.equal(parseVowNote(pA.notes).text, "Class of 2012");
  assert.equal(parseVowNote(payB.notes).pledgeId, pB.id);
  assert.equal(parseVowNote(payB.notes).text, "Paid cash at meeting");

  const payload = buildProjectSharePayload(
    { ...proj, ...state },
    [pA, pB, payB],
    { includeEntries: true, includeNotes: true }
  );
  assert.equal(payload.kindLabel, "Vow / Pledge Fund");
  assert.equal(payload.summary.totalPledgedMinor, 13000000);
  assert.equal(payload.summary.outstandingPledgeMinor, 5000000);
  assert.equal(payload.entries.length, 3);
  for (const row of payload.entries) {
    assert.equal(String(row.notes || "").includes("[vow:"), false);
    assert.equal(String(row.notes || "").includes("[phone:"), false);
  }
});

test("buildVowGroupSummaries groups multiple vow funds under one church/group with accurate central rollups", () => {
  const now = new Date("2026-12-20T12:00:00.000Z");

  // Campaign 1: Building Vows under "Grace Parish"
  const building = buildExternalProject({
    name: "Church Building Vows",
    sponsor: "Grace Parish",
    kind: "vow_fund",
    currency: "NGN",
  }).records[0].record;

  const bPledge = buildProjectEntry(
    {
      projectId: building.id,
      entryKind: "vow_pledged",
      description: "Adaeze Nwosu",
      amountMinor: 10000000,
      date: "2026-12-01T09:00:00.000Z",
    },
    { projects: [building], entries: [], now }
  ).records[0].record;

  const bPay = buildProjectEntry(
    {
      projectId: building.id,
      entryKind: "vow_payment",
      description: "Adaeze Nwosu",
      pledgeId: bPledge.id,
      amountMinor: 6000000,
      date: "2026-12-05T09:00:00.000Z",
    },
    { projects: [building], entries: [bPledge], now }
  ).records[0].record;

  // Campaign 2: Burial Pledge under "grace  parish" (different case/spacing should merge cleanly!)
  const burial = buildExternalProject({
    name: "Burial Pledge",
    sponsor: "grace  parish",
    kind: "vow_fund",
    currency: "NGN",
  }).records[0].record;

  const burPledge = buildProjectEntry(
    {
      projectId: burial.id,
      entryKind: "vow_pledged",
      description: "Adaeze Nwosu",
      amountMinor: 5000000,
      date: "2026-12-10T09:00:00.000Z",
      dueDate: "2026-12-15T00:00:00.000Z",
    },
    { projects: [burial], entries: [], now }
  ).records[0].record;

  // Non-vow project should be ignored by vow group summary
  const regularHeld = buildExternalProject({
    name: "Sister Escrow",
    sponsor: "Grace Parish",
    kind: "third_party_fund",
    currency: "NGN",
  }).records[0].record;

  const rows = [
    projectState(building, [bPledge, bPay], now),
    projectState(burial, [burPledge], now),
    projectState(regularHeld, [], now),
  ];

  // Saved empty group bookmark should appear with 0 funds without inflating totals
  const summary = buildVowGroupSummaries(rows, [
    { name: "Grace Parish", note: "Main branch" },
    { name: "Youth Fellowship", note: "Ready for harvest" },
  ]);

  assert.equal(normalizeGroupKey("  Grace   Parish "), "grace parish");
  assert.equal(summary.groups.length, 2);
  assert.equal(summary.totals.groupCount, 2);
  assert.equal(summary.totals.fundCount, 2);
  assert.equal(summary.totals.totalPledgedMinor, 15000000);
  assert.equal(summary.totals.totalCollectedMinor, 6000000);
  assert.equal(summary.totals.outstandingMinor, 9000000);
  assert.equal(summary.totals.heldBalanceMinor, 6000000);
  assert.equal(summary.totals.pctCollected, 40);
  assert.equal(summary.totals.overdueCount, 1);

  const grace = summary.groups.find((g) => g.key === "grace parish");
  assert.equal(grace.name, "Grace Parish");
  assert.equal(grace.note, "Main branch");
  assert.equal(grace.fundCount, 2);
  assert.equal(grace.vowCount, 2);
  assert.equal(grace.partialCount, 1);
  assert.equal(grace.overdueCount, 1);
  // Overdue vow appears first in the central people roster and carries campaign metadata
  assert.equal(grace.allVows[0].fundName, "Burial Pledge");
  assert.equal(grace.allVows[0].status, "overdue");
  assert.equal(grace.allVows[1].fundName, "Church Building Vows");
  assert.equal(grace.allVows[1].status, "partial");

  const youth = summary.groups.find((g) => g.key === "youth fellowship");
  assert.equal(youth.fundCount, 0);
  assert.equal(youth.totalPledgedMinor, 0);
  assert.equal(youth.note, "Ready for harvest");
});

