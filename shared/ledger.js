// Deterministic personal, borrowing/lending, external project reimbursement & third-party funds ledger engine.
// All financial sums use integer minor units (kobo / cents) — never floating-point arithmetic.
import { diffDays, inPeriod } from "./periods.js";
import { sumMinor } from "./money.js";
import { newReference } from "./ops.js";
import {
  isOperatingExpenseClassification,
  isOperatingIncomeClassification,
  resolveTxClassification,
} from "./classification.js";

const rid = () => globalThis.crypto.randomUUID();
const isInt = Number.isSafeInteger;
const fail = (error) => ({ ok: false, error });
const iso = (d) => (d instanceof Date ? d : new Date(d)).toISOString();
const live = (a) => (a || []).filter((x) => !x.deleted);
const stamp = (o) => ({ ...o, updatedAt: Date.now(), deleted: 0 });

const DAY_KEY = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};

export function txMinor(tx) {
  if (!tx) return 0;
  if (Number.isSafeInteger(tx.amountMinor)) return tx.amountMinor;
  return Math.round((Number(tx.amount) || 0) * 100);
}

export function effectiveTransactions(transactions) {
  const all = live(transactions);
  const reversedIds = new Set(all.filter((t) => t.reversalOf).map((t) => t.reversalOf));
  return all.filter((t) => !t.cancelled && !t.reversalOf && !reversedIds.has(t.id));
}

export function effectivePersonalRepayments(repayments) {
  const all = live(repayments);
  const reversedIds = new Set(all.filter((r) => r.reversalOf).map((r) => r.reversalOf));
  return all.filter((r) => !r.reversalOf && !reversedIds.has(r.id));
}

export function effectiveProjectEntries(entries) {
  const all = live(entries);
  const reversedIds = new Set(all.filter((e) => e.reversalOf).map((e) => e.reversalOf));
  return all.filter((e) => !e.reversalOf && !reversedIds.has(e.id));
}

export const personalInterestOf = (ob) =>
  ob.interestMethod === "flat" && ob.interestRate > 0
    ? Math.round((ob.principalMinor * ob.interestRate) / 100)
    : 0;

export function allocatePersonalRepayments(ob, repayments) {
  let principalLeft = ob.principalMinor;
  let interestLeft = personalInterestOf(ob);
  let feeLeft = ob.feeMinor || 0;
  const rows = effectivePersonalRepayments(repayments)
    .filter((r) => r.obligationId === ob.id)
    .sort((a, b) => new Date(a.date) - new Date(b.date) || String(a.id).localeCompare(b.id));

  return rows.map((r) => {
    if (Number.isSafeInteger(r.principalMinor)) {
      const principalPart = Math.min(Math.max(0, r.principalMinor), principalLeft);
      principalLeft -= principalPart;
      const rawInt = Math.max(0, r.interestMinor ?? 0);
      const rawFee = Math.max(0, r.feeMinor ?? 0);
      interestLeft = Math.max(0, interestLeft - Math.min(rawInt, interestLeft));
      feeLeft = Math.max(0, feeLeft - Math.min(rawFee, feeLeft));
      const allocatedSum = principalPart + rawInt + rawFee;
      return {
        repayment: r,
        principalPart,
        interestPart: rawInt,
        feePart: rawFee,
        unallocated: Math.max(0, r.amountMinor - allocatedSum),
      };
    }
    const principalPart = Math.min(r.amountMinor, principalLeft);
    principalLeft -= principalPart;
    const interestPart = Math.min(r.amountMinor - principalPart, interestLeft);
    interestLeft -= interestPart;
    const feePart = Math.min(r.amountMinor - principalPart - interestPart, feeLeft);
    feeLeft -= feePart;
    return {
      repayment: r,
      principalPart,
      interestPart,
      feePart,
      unallocated: r.amountMinor - principalPart - interestPart - feePart,
    };
  });
}

export const PERSONAL_OBLIGATION_LABELS = {
  upcoming: "Upcoming",
  due_today: "Due today",
  partially_paid: "Partially paid",
  overdue: "Overdue",
  paid: "Settled",
  cancelled: "Cancelled",
};

export function personalObligationState(ob, repayments, now = new Date()) {
  const alloc = allocatePersonalRepayments(ob, repayments);
  const repaidMinor = sumMinor(alloc.map((a) => a.repayment));
  const interestMinor = personalInterestOf(ob);
  const feeMinor = ob.feeMinor || 0;
  const totalDueMinor = ob.principalMinor + interestMinor + feeMinor;
  const daysToDue = diffDays(now, ob.dueDate);

  const principalPaidMinor = sumMinor(alloc, "principalPart");
  const interestPaidMinor = sumMinor(alloc, "interestPart");
  const feePaidMinor = sumMinor(alloc, "feePart");
  const chargesPaidMinor = interestPaidMinor + feePaidMinor + sumMinor(alloc, "unallocated");

  const principalOutstandingMinor = ob.cancelledAt ? 0 : Math.max(0, ob.principalMinor - principalPaidMinor);
  const interestOutstandingMinor = ob.cancelledAt ? 0 : Math.max(0, interestMinor - interestPaidMinor);
  const feeOutstandingMinor = ob.cancelledAt ? 0 : Math.max(0, feeMinor - feePaidMinor);
  const outstandingMinor = ob.cancelledAt
    ? 0
    : principalOutstandingMinor + interestOutstandingMinor + feeOutstandingMinor;

  let status = "upcoming";
  if (ob.cancelledAt) status = "cancelled";
  else if (outstandingMinor === 0) status = "paid";
  else if (daysToDue < 0) status = "overdue";
  else if (daysToDue === 0) status = "due_today";
  else if (repaidMinor > 0) status = "partially_paid";

  return {
    ...ob,
    interestMinor,
    feeMinor,
    totalDueMinor,
    repaidMinor,
    outstandingMinor,
    principalPaidMinor,
    interestPaidMinor,
    feePaidMinor,
    chargesPaidMinor,
    principalOutstandingMinor,
    interestOutstandingMinor,
    feeOutstandingMinor,
    status,
    label: PERSONAL_OBLIGATION_LABELS[status],
    partial: repaidMinor > 0 && outstandingMinor > 0,
    daysToDue,
    daysOverdue: status === "overdue" ? -daysToDue : 0,
    lastPaymentDate: alloc.length ? alloc[alloc.length - 1].repayment.date : null,
    paymentCount: alloc.length,
  };
}

export function buildPersonalObligation(input, { now = new Date() } = {}) {
  if (input.kind !== "borrowed" && input.kind !== "lent") {
    return fail("Specify whether this money was borrowed or lent.");
  }
  const counterparty = (input.counterparty || "").trim();
  if (!counterparty) {
    return fail(input.kind === "borrowed" ? "Enter the lender's name." : "Enter the borrower's name.");
  }
  if (counterparty.length > 160) return fail("Counterparty name is too long.");
  if (!isInt(input.principalMinor) || input.principalMinor <= 0) {
    return fail("Enter a principal amount above 0.");
  }
  const feeMinor = input.feeMinor == null ? 0 : input.feeMinor;
  if (!isInt(feeMinor) || feeMinor < 0) {
    return fail("Fee must be 0 or greater.");
  }
  const rate = Number(input.interestRate || 0);
  if (!Number.isFinite(rate) || rate < 0 || rate > 1000) {
    return fail("Interest rate must be between 0% and 1000%.");
  }
  if (input.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input.email.trim())) {
    return fail("That email address doesn't look right.");
  }
  if (input.phone && !/^[+\d][\d\s()-]{6,}$/.test(input.phone.trim())) {
    return fail("That phone number doesn't look right.");
  }
  const issuedDate = input.issuedDate ? iso(input.issuedDate) : iso(now);
  if (Number.isNaN(new Date(issuedDate).getTime())) return fail("Issued date isn't valid.");
  if (!input.dueDate) return fail("Set a repayment due date.");
  const dueDate = iso(input.dueDate);
  if (Number.isNaN(new Date(dueDate).getTime())) return fail("Due date isn't valid.");
  if (DAY_KEY(dueDate) < DAY_KEY(issuedDate)) {
    return fail("The due date cannot be earlier than the transaction date. Please select the transaction date or a future date.");
  }

  return {
    ok: true,
    records: [
      {
        table: "personal_obligations",
        record: stamp({
          id: input.id || rid(),
          contactId: input.contactId || null,
          workspaceId: input.workspaceId || "personal",
          kind: input.kind,
          counterparty,
          phone: (input.phone || "").trim() || null,
          email: (input.email || "").trim() || null,
          principalMinor: input.principalMinor,
          interestRate: rate || null,
          interestMethod: rate > 0 ? "flat" : "none",
          feeMinor,
          issuedDate,
          dueDate,
          remindersEnabled: input.remindersEnabled === false || input.remindersEnabled === 0 ? 0 : 1,
          optOut: input.optOut ? 1 : 0,
          notes: (input.notes || "").trim() || null,
          cancelledAt: null,
          cancelReason: null,
        }),
      },
    ],
  };
}

export function buildPersonalRepayment(input, { obligations, repayments, now = new Date() }) {
  if (!isInt(input.amountMinor) || input.amountMinor <= 0) {
    return fail("Enter a repayment amount above 0.");
  }
  const ob = live(obligations).find((o) => o.id === input.obligationId);
  if (!ob) return fail("That personal loan or borrowing record doesn't exist.");
  if (ob.cancelledAt) return fail("This record has been cancelled — no repayments can be recorded.");

  const date = input.date ? iso(input.date) : iso(now);
  if (Number.isNaN(new Date(date).getTime())) return fail("Repayment date isn't valid.");

  const st = personalObligationState(ob, repayments, now);
  if (st.outstandingMinor === 0) return fail("This balance is already fully settled.");

  const hasExplicitSplit = isInt(input.principalMinor);
  let principalMinor = null;
  let interestMinor = 0;
  let feeMinor = 0;
  let afterOutstandingMinor = st.outstandingMinor - input.amountMinor;

  if (hasExplicitSplit) {
    principalMinor = input.principalMinor;
    interestMinor = input.interestMinor == null ? 0 : input.interestMinor;
    feeMinor = input.feeMinor == null ? 0 : input.feeMinor;
    if (!isInt(principalMinor) || !isInt(interestMinor) || !isInt(feeMinor) || principalMinor < 0 || interestMinor < 0 || feeMinor < 0) {
      return fail("Principal, interest, and fee amounts must be zero or positive.");
    }
    if (principalMinor + interestMinor + feeMinor !== input.amountMinor) {
      return fail("Principal + interest + fees must equal the total repayment amount.");
    }
    if (principalMinor > st.principalOutstandingMinor) {
      return fail(`Principal repayment cannot exceed the remaining principal (${st.principalOutstandingMinor / 100}).`);
    }
    afterOutstandingMinor = Math.max(
      0,
      st.principalOutstandingMinor - principalMinor +
        Math.max(0, st.interestOutstandingMinor - Math.min(interestMinor, st.interestOutstandingMinor)) +
        Math.max(0, st.feeOutstandingMinor - Math.min(feeMinor, st.feeOutstandingMinor))
    );
  } else if (input.amountMinor > st.outstandingMinor) {
    return fail(`Repayment cannot exceed the outstanding balance (${st.outstandingMinor / 100}).`);
  }

  const ref = (input.reference || "").trim() || newReference("PRP", date);
  if (live(repayments).some((r) => r.reference === ref)) {
    return fail(`The repayment reference ${ref} is already used.`);
  }

  return {
    ok: true,
    before: st,
    afterOutstandingMinor,
    records: [
      {
        table: "personal_repayments",
        record: stamp({
          id: input.id || rid(),
          obligationId: ob.id,
          amountMinor: input.amountMinor,
          principalMinor,
          interestMinor,
          feeMinor,
          allocationGroupId: input.allocationGroupId || null,
          date,
          channel: input.channel || null,
          reference: ref,
          reversalOf: null,
          note: (input.note || "").trim() || null,
        }),
      },
    ],
  };
}

export function buildPersonalRepaymentReversal(repaymentId, { repayments, now = new Date() }, { note } = {}) {
  const all = live(repayments);
  const r = all.find((x) => x.id === repaymentId);
  if (!r) return fail("That repayment doesn't exist.");
  if (r.reversalOf) return fail("A reversal cannot itself be reversed.");
  if (all.some((x) => x.reversalOf === r.id)) return fail("This repayment has already been reversed.");
  return {
    ok: true,
    records: [
      {
        table: "personal_repayments",
        record: stamp({
          id: rid(),
          obligationId: r.obligationId,
          amountMinor: r.amountMinor,
          date: iso(now),
          channel: r.channel || null,
          reference: newReference("PRV", now),
          reversalOf: r.id,
          note: (note || "").trim() || `Reversal of ${r.reference}`,
        }),
      },
    ],
  };
}

export function buildPersonalObligationCancel(obligationId, reason, { obligations, repayments, now = new Date() }) {
  const ob = live(obligations).find((o) => o.id === obligationId);
  if (!ob) return fail("That record doesn't exist.");
  if (ob.cancelledAt) return fail("Already cancelled.");
  if (!(reason || "").trim()) return fail("Give a reason for cancelling so the audit trail is preserved.");
  if (personalObligationState(ob, repayments, now).repaidMinor > 0) {
    return fail("Repayments have been recorded against this balance. Reverse them first before cancelling.");
  }
  return {
    ok: true,
    records: [
      {
        table: "personal_obligations",
        record: {
          ...ob,
          cancelledAt: iso(now),
          cancelReason: reason.trim(),
          updatedAt: Math.max(Date.now(), (ob.updatedAt || 0) + 1),
        },
      },
    ],
  };
}

export function projectState(project, entries, now = new Date()) {
  const active = effectiveProjectEntries(entries).filter((e) => e.projectId === project.id);
  const expPaid = active.filter((e) => e.entryKind === "expense_paid" && e.status !== "cancelled");
  const reimbRec = active.filter((e) => e.entryKind === "reimbursement_received" && e.status !== "cancelled");
  const fundHeld = active.filter((e) => e.entryKind === "fund_held" && e.status !== "cancelled");
  const fundOut = active.filter((e) => e.entryKind === "fund_disbursed" && e.status !== "cancelled");
  const vowPledgedEntries = active.filter((e) => e.entryKind === "vow_pledged" && e.status !== "cancelled");
  const vowPaymentEntries = active.filter((e) => e.entryKind === "vow_payment" && e.status !== "cancelled");

  const totalExpensePaidMinor = sumMinor(expPaid, "amountMinor");
  const totalExpectedReimbursementMinor = expPaid
    .filter((e) => e.status !== "not_reimbursable")
    .reduce((sum, e) => sum + (e.expectedReimbursementMinor ?? e.amountMinor), 0);
  const totalReimbursedMinor = sumMinor(reimbRec, "amountMinor");
  const outstandingReimbursementMinor =
    project.status === "cancelled" ? 0 : Math.max(0, totalExpectedReimbursementMinor - totalReimbursedMinor);
  const nonReimbursableMinor = Math.max(0, totalExpensePaidMinor - totalExpectedReimbursementMinor);

  const totalPledgedMinor = sumMinor(vowPledgedEntries, "amountMinor");
  const totalVowCollectedMinor = sumMinor(vowPaymentEntries, "amountMinor");
  const outstandingPledgeMinor =
    project.status === "cancelled" ? 0 : Math.max(0, totalPledgedMinor - totalVowCollectedMinor);

  // Build per-person vow roster matching vow_payment entries via internal [vow:<id>] tag (or fallback exact name)
  const paymentsByPledgeId = new Map();
  const unmatchedPayments = [];
  for (const pay of vowPaymentEntries) {
    const { pledgeId } = parseVowNote(pay.notes);
    if (pledgeId) {
      if (!paymentsByPledgeId.has(pledgeId)) paymentsByPledgeId.set(pledgeId, []);
      paymentsByPledgeId.get(pledgeId).push(pay);
    } else {
      unmatchedPayments.push(pay);
    }
  }
  const vowPledges = vowPledgedEntries
    .map((p) => ({ p, meta: parseVowNote(p.notes) }))
    .sort((a, b) => {
      const hasA = Number.isInteger(a.meta.orderIndex);
      const hasB = Number.isInteger(b.meta.orderIndex);
      if (hasA && hasB && a.meta.orderIndex !== b.meta.orderIndex) {
        return a.meta.orderIndex - b.meta.orderIndex;
      }
      if (hasA !== hasB) return hasA ? -1 : 1;
      return new Date(b.p.date) - new Date(a.p.date) || String(a.p.id).localeCompare(b.p.id);
    })
    .map(({ p, meta }) => {
      const linked = [...(paymentsByPledgeId.get(p.id) || [])];
      // Legacy/unlinked fallback by case-insensitive exact name
      const normName = String(p.description || "").trim().toLowerCase();
      for (let i = unmatchedPayments.length - 1; i >= 0; i--) {
        if (normName && String(unmatchedPayments[i].description || "").trim().toLowerCase() === normName) {
          linked.push(unmatchedPayments[i]);
          unmatchedPayments.splice(i, 1);
        }
      }
      linked.sort((a, b) => new Date(b.date) - new Date(a.date));
      const paidMinor = sumMinor(linked, "amountMinor");
      const balanceMinor = Math.max(0, p.amountMinor - paidMinor);
      const pctPaid = p.amountMinor > 0 ? Math.min(100, Math.round((paidMinor / p.amountMinor) * 100)) : 0;
      const isOverdue = balanceMinor > 0 && p.dueDate && diffDays(now, p.dueDate) < 0;
      let vowStatus = "unpaid";
      if (balanceMinor === 0 && p.amountMinor > 0) vowStatus = "paid";
      else if (isOverdue) vowStatus = "overdue";
      else if (paidMinor > 0) vowStatus = "partial";
      return {
        id: p.id,
        name: p.description,
        phone: meta.phone || "",
        note: meta.text || "",
        orderIndex: meta.orderIndex,
        pledgedMinor: p.amountMinor,
        paidMinor,
        balanceMinor,
        pctPaid,
        status: vowStatus,
        date: p.date,
        dueDate: p.dueDate || null,
        reference: p.reference,
        payments: linked,
      };
    });

  // Only actual collected cash (fund_held + vow_payment) counts as held cash; unpaid vows never inflate held balance
  const totalHeldInMinor = sumMinor(fundHeld, "amountMinor") + totalVowCollectedMinor;
  const totalDisbursedMinor = sumMinor(fundOut, "amountMinor");
  const heldBalanceMinor =
    project.status === "cancelled" ? 0 : Math.max(0, totalHeldInMinor - totalDisbursedMinor);

  let reimbursementStatus = "pending_reimbursement";
  if (project.status === "cancelled") reimbursementStatus = "cancelled";
  else if (totalExpectedReimbursementMinor === 0 && totalExpensePaidMinor > 0) reimbursementStatus = "not_reimbursable";
  else if (totalExpectedReimbursementMinor > 0 && outstandingReimbursementMinor === 0) reimbursementStatus = "fully_reimbursed";
  else if (totalReimbursedMinor > 0 && outstandingReimbursementMinor > 0) reimbursementStatus = "partially_reimbursed";

  let reimbPool = totalReimbursedMinor;
  let overdueReimbursementMinor = 0;
  let overdueCount = 0;
  const reimbExpensesSorted = [...expPaid]
    .filter((e) => e.status !== "not_reimbursable")
    .sort((a, b) => new Date(a.date) - new Date(b.date) || String(a.id).localeCompare(b.id));
  for (const e of reimbExpensesSorted) {
    const expReimb = e.expectedReimbursementMinor ?? e.amountMinor;
    const covered = Math.min(expReimb, reimbPool);
    reimbPool -= covered;
    const rem = Math.max(0, expReimb - covered);
    if (project.status !== "cancelled" && rem > 0 && e.dueDate && diffDays(now, e.dueDate) < 0) {
      overdueCount += 1;
      overdueReimbursementMinor += rem;
    }
  }

  return {
    ...project,
    totalExpensePaidMinor,
    totalExpectedReimbursementMinor,
    totalReimbursedMinor,
    outstandingReimbursementMinor,
    overdueReimbursementMinor,
    nonReimbursableMinor,
    reimbursementStatus,
    totalHeldInMinor,
    totalDisbursedMinor,
    heldBalanceMinor,
    totalPledgedMinor,
    totalVowCollectedMinor,
    outstandingPledgeMinor,
    vowPledges,
    vowCount: vowPledges.length,
    overdueCount,
    entryCount: active.length,
    lastEntryDate: active.map((e) => e.date).sort().pop() || null,
  };
}

const VOW_TAG_RE = /\[vow:([^\]]+)\]\s*/gi;
const PHONE_TAG_RE = /\[phone:([^\]]+)\]\s*/gi;
const ORD_TAG_RE = /\[ord:(\d+)\]\s*/gi;

export function isThirdPartyKind(kind) {
  return kind === "third_party_fund" || kind === "vow_fund";
}

export function encodeVowPledgeNote({ phone = "", note = "", orderIndex = null } = {}) {
  const parts = [];
  const parsedExisting = parseVowNote(note);
  const ord = Number.isInteger(orderIndex) && orderIndex >= 0
    ? orderIndex
    : parsedExisting.orderIndex;
  const p = String(phone || parsedExisting.phone || "").trim();
  const n = String(parsedExisting.text || "").trim();
  if (Number.isInteger(ord) && ord >= 0) {
    parts.push(`[ord:${String(ord).padStart(4, "0")}]`);
  }
  if (p) parts.push(`[phone:${p}]`);
  if (n) parts.push(n);
  return parts.join(" ").trim() || null;
}

export function encodeVowPaymentNote(pledgeId, note = "") {
  const clean = String(note || "").replace(VOW_TAG_RE, "").trim();
  const tag = pledgeId ? `[vow:${String(pledgeId).trim()}]` : "";
  return [tag, clean].filter(Boolean).join(" ").trim() || null;
}

export function parseVowNote(rawNote) {
  const src = String(rawNote || "");
  let pledgeId = null;
  let phone = null;
  let orderIndex = null;
  const text = src
    .replace(ORD_TAG_RE, (_, ord) => {
      if (orderIndex === null) {
        const parsed = Number.parseInt(ord, 10);
        if (Number.isInteger(parsed) && parsed >= 0) orderIndex = parsed;
      }
      return "";
    })
    .replace(VOW_TAG_RE, (_, id) => {
      if (!pledgeId) pledgeId = id.trim();
      return "";
    })
    .replace(PHONE_TAG_RE, (_, ph) => {
      if (!phone) phone = ph.trim();
      return "";
    })
    .trim();
  return { pledgeId, phone, orderIndex, text };
}

export function buildExternalProject(input) {
  const name = (input.name || "").trim();
  const sponsor = (input.sponsor || "").trim();
  if (!name) return fail("Enter a project, fund, or vow name.");
  if (!sponsor) return fail("Enter the person, group, or organisation responsible.");
  if (
    input.kind !== "reimbursable_project" &&
    input.kind !== "third_party_fund" &&
    input.kind !== "vow_fund"
  ) {
    return fail("Choose reimbursable project, third-party fund, or vow / pledge fund.");
  }
  return {
    ok: true,
    records: [
      {
        table: "external_projects",
        record: stamp({
          id: input.id || rid(),
          name,
          sponsor,
          kind: input.kind,
          currency: (input.currency || "NGN").trim() || "NGN",
          status: input.status || "active",
          notes: (input.notes || "").trim() || null,
        }),
      },
    ],
  };
}

export function buildProjectEntry(input, { projects, entries, now = new Date() }) {
  const project = live(projects).find((p) => p.id === input.projectId);
  if (!project) return fail("Choose an external project or third-party fund.");
  if (project.status === "cancelled") return fail("This project has been cancelled.");

  const validKinds = [
    "expense_paid",
    "reimbursement_received",
    "fund_held",
    "fund_disbursed",
    "vow_pledged",
    "vow_payment",
  ];
  if (!validKinds.includes(input.entryKind)) return fail("Unsupported project entry kind.");

  const description = (input.description || "").trim();
  if (!description) {
    return fail(
      input.entryKind === "vow_pledged" || input.entryKind === "vow_payment"
        ? "Enter the person's full name."
        : "Enter a short description."
    );
  }
  if (!isInt(input.amountMinor) || input.amountMinor <= 0) return fail("Enter an amount above 0.");

  const date = input.date ? iso(input.date) : iso(now);
  if (Number.isNaN(new Date(date).getTime())) return fail("Date isn't valid.");

  let dueDate = null;
  if (input.dueDate) {
    dueDate = iso(input.dueDate);
    if (Number.isNaN(new Date(dueDate).getTime())) return fail("Due date isn't valid.");
    if (DAY_KEY(dueDate) < DAY_KEY(date)) {
      return fail("The due date cannot be earlier than the transaction date. Please select the transaction date or a future date.");
    }
  }

  const st = projectState(project, entries, now);
  let expectedReimbursementMinor = input.expectedReimbursementMinor ?? null;
  let status = input.status || null;
  let notes = (input.notes || "").trim() || null;

  if (input.entryKind === "expense_paid") {
    if (status === "not_reimbursable") {
      expectedReimbursementMinor = 0;
    } else {
      expectedReimbursementMinor = expectedReimbursementMinor == null ? input.amountMinor : expectedReimbursementMinor;
      if (!isInt(expectedReimbursementMinor) || expectedReimbursementMinor < 0 || expectedReimbursementMinor > input.amountMinor) {
        return fail("Expected reimbursement must be between 0 and the amount paid.");
      }
      status = expectedReimbursementMinor === 0 ? "not_reimbursable" : "pending_reimbursement";
    }
  } else if (input.entryKind === "reimbursement_received") {
    if (st.outstandingReimbursementMinor <= 0) {
      return fail("There is no outstanding reimbursement receivable on this project.");
    }
    if (input.amountMinor > st.outstandingReimbursementMinor) {
      return fail(`Reimbursement exceeds outstanding receivable (${st.outstandingReimbursementMinor / 100}).`);
    }
    expectedReimbursementMinor = null;
    status = input.amountMinor === st.outstandingReimbursementMinor ? "fully_reimbursed" : "partially_reimbursed";
  } else if (input.entryKind === "fund_disbursed") {
    if (input.amountMinor > st.heldBalanceMinor) {
      return fail(`Disbursement exceeds available funds held (${st.heldBalanceMinor / 100}).`);
    }
    expectedReimbursementMinor = null;
  } else if (input.entryKind === "vow_pledged") {
    expectedReimbursementMinor = null;
    status = "pledge_unpaid";
    notes = encodeVowPledgeNote({
      phone: input.phone,
      note: input.notes,
      orderIndex: Number.isInteger(input.orderIndex) ? input.orderIndex : null,
    });
  } else if (input.entryKind === "vow_payment") {
    expectedReimbursementMinor = null;
    const pledgeId = input.pledgeId || parseVowNote(input.notes).pledgeId;
    if (pledgeId) {
      const target = st.vowPledges.find((p) => p.id === pledgeId);
      if (!target) return fail("Selected vow pledge was not found.");
      if (target.balanceMinor <= 0) {
        return fail(`${target.name}'s vow is already paid in full.`);
      }
      if (input.amountMinor > target.balanceMinor) {
        return fail(`Payment exceeds ${target.name}'s remaining vow balance (${target.balanceMinor / 100}).`);
      }
      status = input.amountMinor === target.balanceMinor ? "pledge_paid" : "pledge_partial";
      notes = encodeVowPaymentNote(pledgeId, input.notes);
    } else {
      status = "pledge_paid";
    }
  } else {
    expectedReimbursementMinor = null;
  }

  const refPrefix = input.entryKind === "vow_pledged" ? "VOW" : input.entryKind === "vow_payment" ? "VPY" : "PRJ";
  const ref = (input.reference || "").trim() || newReference(refPrefix, date);
  if (live(entries).some((e) => e.reference === ref)) {
    return fail(`Reference ${ref} is already used.`);
  }

  return {
    ok: true,
    records: [
      {
        table: "project_entries",
        record: stamp({
          id: input.id || rid(),
          projectId: project.id,
          entryKind: input.entryKind,
          description,
          amountMinor: input.amountMinor,
          expectedReimbursementMinor,
          date,
          dueDate,
          sourceWorkspace: input.sourceWorkspace || "personal",
          channel: input.channel || null,
          reference: ref,
          status,
          attachment: input.attachment || null,
          reversalOf: null,
          notes,
        }),
      },
    ],
  };
}

export function buildProjectEntryReversal(entryId, { entries, now = new Date() }, { note } = {}) {
  const all = live(entries);
  const e = all.find((x) => x.id === entryId);
  if (!e) return fail("That project entry doesn't exist.");
  if (e.reversalOf) return fail("A reversal cannot itself be reversed.");
  if (all.some((x) => x.reversalOf === e.id)) return fail("This entry has already been reversed.");
  return {
    ok: true,
    records: [
      {
        table: "project_entries",
        record: stamp({
          id: rid(),
          projectId: e.projectId,
          entryKind: e.entryKind,
          description: `Reversal: ${e.description}`.slice(0, 190),
          amountMinor: e.amountMinor,
          expectedReimbursementMinor: e.expectedReimbursementMinor ?? null,
          date: iso(now),
          dueDate: null,
          sourceWorkspace: e.sourceWorkspace || "personal",
          channel: e.channel || null,
          reference: newReference("PRV", now),
          status: "cancelled",
          attachment: null,
          reversalOf: e.id,
          notes: (note || "").trim() || `Reversal of ${e.reference}`,
        }),
      },
    ],
  };
}

export function personalLedgerSummary({
  transactions = [],
  categories = [],
  personalObligations = [],
  personalRepayments = [],
  externalProjects = [],
  projectEntries = [],
  transfers = [],
  period = null,
  now = new Date(),
}) {
  const inP = (d) => (!period ? true : inPeriod(d, period));
  const catMap = new Map(live(categories).map((c) => [c.id, c]));
  const effTx = effectiveTransactions(transactions).filter(
    (t) => (t.workspaceId || "personal") === "personal"
  );

  const sumTx = (predicate, filterPeriod) =>
    effTx
      .filter((t) => predicate(t) && (filterPeriod ? inP(t.date) : true))
      .reduce((acc, t) => acc + txMinor(t), 0);

  const isOpInc = (t) =>
    t.type === "income" && isOperatingIncomeClassification(resolveTxClassification(t, catMap));
  const isOpExp = (t) =>
    t.type === "expense" && isOperatingExpenseClassification(resolveTxClassification(t, catMap));
  const isFinIn = (t) =>
    t.type === "income" && !isOperatingIncomeClassification(resolveTxClassification(t, catMap)) && !t.obligationId;
  const isFinOut = (t) =>
    t.type === "expense" && !isOperatingExpenseClassification(resolveTxClassification(t, catMap)) && !t.obligationId;

  const incomeMinor = sumTx(isOpInc, true);
  const ordinaryExpenseMinor = sumTx(isOpExp, true);
  const savingsAllocatedMinor = sumTx((t) => t.type === "savings", true);
  const netCashFlowMinor = incomeMinor - ordinaryExpenseMinor;

  const financingInPeriodMinor = sumTx(isFinIn, true);
  const financingOutPeriodMinor = sumTx(isFinOut, true);
  const financingInAllMinor = sumTx(isFinIn, false);
  const financingOutAllMinor = sumTx(isFinOut, false);

  const liveTr = live(transfers);
  const transfersInMinor = sumMinor(liveTr.filter((t) => t.toWorkspace === "personal" && inP(t.date)));
  const transfersOutMinor = sumMinor(liveTr.filter((t) => t.fromWorkspace === "personal" && inP(t.date)));
  const allTransfersInMinor = sumMinor(liveTr.filter((t) => t.toWorkspace === "personal"));
  const allTransfersOutMinor = sumMinor(liveTr.filter((t) => t.fromWorkspace === "personal"));

  // Only personal-scoped obligations belong to personal ledger (business borrowings live on business workspace)
  const scopedPersonalObs = live(personalObligations).filter(
    (o) => (o.workspaceId || "personal") === "personal"
  );
  const obStates = scopedPersonalObs.map((o) => personalObligationState(o, personalRepayments, now));
  const activeBorrowed = obStates.filter((o) => o.kind === "borrowed" && o.status !== "cancelled");
  const activeLent = obStates.filter((o) => o.kind === "lent" && o.status !== "cancelled");

  const effRep = effectivePersonalRepayments(personalRepayments);
  const obById = new Map(obStates.map((o) => [o.id, o]));

  const borrowedInPeriodMinor = sumMinor(activeBorrowed.filter((o) => inP(o.issuedDate)), "principalMinor");
  const lentOutInPeriodMinor = sumMinor(activeLent.filter((o) => inP(o.issuedDate)), "principalMinor");
  const borrowedRepaidInPeriodMinor = sumMinor(
    effRep.filter((r) => obById.get(r.obligationId)?.kind === "borrowed" && inP(r.date))
  );
  const lentRepaidInPeriodMinor = sumMinor(
    effRep.filter((r) => obById.get(r.obligationId)?.kind === "lent" && inP(r.date))
  );

  const borrowedAllMinor = sumMinor(activeBorrowed, "principalMinor");
  const lentAllMinor = sumMinor(activeLent, "principalMinor");
  const borrowedRepaidAllMinor = sumMinor(
    effRep.filter((r) => obById.get(r.obligationId)?.kind === "borrowed")
  );
  const lentRepaidAllMinor = sumMinor(
    effRep.filter((r) => obById.get(r.obligationId)?.kind === "lent")
  );

  const borrowedPrincipalOutstandingMinor = sumMinor(activeBorrowed, "principalOutstandingMinor");
  const borrowedOutstandingMinor = sumMinor(activeBorrowed, "outstandingMinor");
  const borrowedChargesOutstandingMinor = Math.max(0, borrowedOutstandingMinor - borrowedPrincipalOutstandingMinor);
  const borrowedOverdueMinor = sumMinor(
    activeBorrowed.filter((o) => o.status === "overdue"),
    "outstandingMinor"
  );
  const lentPrincipalOutstandingMinor = sumMinor(activeLent, "principalOutstandingMinor");
  const lentOutstandingMinor = sumMinor(activeLent, "outstandingMinor");
  const lentChargesOutstandingMinor = Math.max(0, lentOutstandingMinor - lentPrincipalOutstandingMinor);
  const lentOverdueMinor = sumMinor(
    activeLent.filter((o) => o.status === "overdue"),
    "outstandingMinor"
  );

  const borrowedAllocsPeriod = activeBorrowed.flatMap((ob) =>
    allocatePersonalRepayments(ob, personalRepayments).filter((a) => inP(a.repayment.date))
  );
  const borrowedAllocsAll = activeBorrowed.flatMap((ob) => allocatePersonalRepayments(ob, personalRepayments));
  const lentAllocsPeriod = activeLent.flatMap((ob) =>
    allocatePersonalRepayments(ob, personalRepayments).filter((a) => inP(a.repayment.date))
  );
  const lentAllocsAll = activeLent.flatMap((ob) => allocatePersonalRepayments(ob, personalRepayments));

  const sumCharges = (allocs) =>
    allocs.reduce((s, a) => s + a.interestPart + a.feePart + a.unallocated, 0);
  const borrowedPrincipalRepaidInPeriodMinor = sumMinor(borrowedAllocsPeriod, "principalPart");
  const borrowedInterestFeePaidInPeriodMinor = sumCharges(borrowedAllocsPeriod);
  const borrowedInterestFeePaidAllMinor = sumCharges(borrowedAllocsAll);
  const lentPrincipalRepaidInPeriodMinor = sumMinor(lentAllocsPeriod, "principalPart");
  const lentInterestFeeReceivedInPeriodMinor = sumCharges(lentAllocsPeriod);
  const lentInterestFeeReceivedAllMinor = sumCharges(lentAllocsAll);

  const projStates = live(externalProjects).map((p) => projectState(p, projectEntries, now));
  const effProjEnt = effectiveProjectEntries(projectEntries).filter((e) => e.status !== "cancelled");
  const projExpPersonalAll = effProjEnt.filter(
    (e) => e.entryKind === "expense_paid" && (e.sourceWorkspace || "personal") === "personal"
  );
  const projReimbPersonalAll = effProjEnt.filter(
    (e) => e.entryKind === "reimbursement_received" && (e.sourceWorkspace || "personal") === "personal"
  );

  const projectPaidInPeriodMinor = sumMinor(projExpPersonalAll.filter((e) => inP(e.date)));
  const reimbursedInPeriodMinor = sumMinor(projReimbPersonalAll.filter((e) => inP(e.date)));

  const thirdPartyHeldInPeriodMinor = sumMinor(
    effProjEnt.filter((e) => (e.entryKind === "fund_held" || e.entryKind === "vow_payment") && inP(e.date))
  );
  const thirdPartyDisbursedInPeriodMinor = sumMinor(
    effProjEnt.filter((e) => e.entryKind === "fund_disbursed" && inP(e.date))
  );

  const reimbursementReceivableMinor = sumMinor(projStates, "outstandingReimbursementMinor");
  const reimbursementOverdueMinor = sumMinor(projStates, "overdueReimbursementMinor");
  const nonReimbursableProjectCostMinor = sumMinor(projStates, "nonReimbursableMinor");
  const thirdPartyHeldBalanceMinor = sumMinor(projStates, "heldBalanceMinor");
  const earmarkedSavingsAllTimeMinor = sumTx((t) => t.type === "savings", false);

  const userPersonalCashMinor =
    sumTx(isOpInc, false) -
    sumTx(isOpExp, false) +
    financingInAllMinor -
    financingOutAllMinor +
    allTransfersInMinor -
    allTransfersOutMinor +
    borrowedAllMinor -
    borrowedRepaidAllMinor -
    lentAllMinor +
    lentRepaidAllMinor -
    sumMinor(projExpPersonalAll) +
    sumMinor(projReimbPersonalAll);

  return {
    incomeMinor,
    ordinaryExpenseMinor,
    savingsAllocatedMinor,
    earmarkedSavingsAllTimeMinor,
    netCashFlowMinor,
    financingInPeriodMinor,
    financingOutPeriodMinor,
    transfersInMinor,
    transfersOutMinor,
    allTransfersInMinor,
    allTransfersOutMinor,
    borrowedAllMinor,
    borrowedRepaidAllMinor,
    borrowedInPeriodMinor,
    borrowedRepaidInPeriodMinor,
    borrowedPrincipalRepaidInPeriodMinor,
    borrowedInterestFeePaidInPeriodMinor,
    borrowedInterestFeePaidAllMinor,
    borrowedPrincipalOutstandingMinor,
    borrowedChargesOutstandingMinor,
    lentAllMinor,
    lentRepaidAllMinor,
    lentOutInPeriodMinor,
    lentRepaidInPeriodMinor,
    lentPrincipalRepaidInPeriodMinor,
    lentInterestFeeReceivedInPeriodMinor,
    lentInterestFeeReceivedAllMinor,
    lentPrincipalOutstandingMinor,
    lentChargesOutstandingMinor,
    borrowedOutstandingMinor,
    borrowedOverdueMinor,
    lentOutstandingMinor,
    lentOverdueMinor,
    projectPaidInPeriodMinor,
    reimbursedInPeriodMinor,
    reimbursementReceivableMinor,
    reimbursementOverdueMinor,
    nonReimbursableProjectCostMinor,
    thirdPartyHeldInPeriodMinor,
    thirdPartyDisbursedInPeriodMinor,
    thirdPartyHeldBalanceMinor,
    userPersonalCashMinor,
    thirdPartyCashHeldMinor: thirdPartyHeldBalanceMinor,
    totalCashOnHandMinor: userPersonalCashMinor + thirdPartyHeldBalanceMinor,
    obligations: obStates,
    projects: projStates,
  };
}

export function normalizeGroupKey(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

const VOW_STATUS_RANK = { overdue: 0, partial: 1, unpaid: 2, paid: 3 };

/**
 * Rolls up multiple vow_fund records under their saved group / church name (project.sponsor),
 * giving a central summary view as well as drill-down links to every individual vow campaign.
 * Pure, deterministic, and strictly isolated from personal cash, net worth, and business workspaces.
 */
export function buildVowGroupSummaries(projectRows = [], savedGroups = []) {
  const map = new Map();

  const ensureGroup = (rawName, note = "", explicitlySaved = false) => {
    const cleanName = String(rawName || "").trim();
    const key = normalizeGroupKey(cleanName);
    if (!key) return null;
    if (!map.has(key)) {
      map.set(key, {
        key,
        name: cleanName,
        note: String(note || "").trim(),
        explicitlySaved: Boolean(explicitlySaved),
        funds: [],
        allVows: [],
        totalPledgedMinor: 0,
        totalCollectedMinor: 0,
        outstandingMinor: 0,
        totalDisbursedMinor: 0,
        heldBalanceMinor: 0,
        paidCount: 0,
        partialCount: 0,
        overdueCount: 0,
        unpaidCount: 0,
        nameVotes: new Map(),
      });
    }
    const g = map.get(key);
    if (explicitlySaved) {
      g.explicitlySaved = true;
      g.name = cleanName;
      if (String(note || "").trim()) g.note = String(note || "").trim();
    } else if (!g.explicitlySaved) {
      const nextCount = (g.nameVotes.get(cleanName) || 0) + 1;
      g.nameVotes.set(cleanName, nextCount);
      const currentCount = g.nameVotes.get(g.name) || 0;
      if (nextCount > currentCount) g.name = cleanName;
    }
    return g;
  };

  for (const item of savedGroups || []) {
    if (typeof item === "string") {
      ensureGroup(item, "", true);
    } else if (item && item.name) {
      ensureGroup(item.name, item.note || "", true);
    }
  }

  for (const p of projectRows || []) {
    if (!p || p.deleted || p.kind !== "vow_fund") continue;
    const g = ensureGroup(p.sponsor, "", false);
    if (!g) continue;
    g.funds.push(p);
    g.totalPledgedMinor += Number(p.totalPledgedMinor) || 0;
    g.totalCollectedMinor += Number(p.totalVowCollectedMinor) || 0;
    g.outstandingMinor += Number(p.outstandingPledgeMinor) || 0;
    g.totalDisbursedMinor += Number(p.totalDisbursedMinor) || 0;
    g.heldBalanceMinor += Number(p.heldBalanceMinor) || 0;
    for (const v of p.vowPledges || []) {
      if (v.status === "paid") g.paidCount += 1;
      else if (v.status === "partial") g.partialCount += 1;
      else if (v.status === "overdue") g.overdueCount += 1;
      else g.unpaidCount += 1;
      g.allVows.push({
        ...v,
        fundId: p.id,
        fundName: p.name,
        fundStatus: p.status || "active",
      });
    }
  }

  const groups = Array.from(map.values())
    .map((g) => {
      const funds = g.funds
        .slice()
        .sort((a, b) => new Date(b.lastEntryDate || b.createdAt || b.updatedAt || 0) - new Date(a.lastEntryDate || a.createdAt || a.updatedAt || 0));
      const allVows = g.allVows
        .slice()
        .sort(
          (a, b) =>
            (VOW_STATUS_RANK[a.status] ?? 9) - (VOW_STATUS_RANK[b.status] ?? 9) ||
            new Date(b.date || 0) - new Date(a.date || 0)
        );
      const pctCollected =
        g.totalPledgedMinor > 0
          ? Math.min(100, Math.round((g.totalCollectedMinor / g.totalPledgedMinor) * 100))
          : 0;
      const activeFundCount = funds.filter((f) => f.status !== "settled" && f.status !== "cancelled").length;
      const settledFundCount = funds.filter((f) => f.status === "settled").length;
      return {
        key: g.key,
        name: g.name,
        note: g.note,
        explicitlySaved: g.explicitlySaved,
        funds,
        fundCount: funds.length,
        activeFundCount,
        settledFundCount,
        totalPledgedMinor: g.totalPledgedMinor,
        totalCollectedMinor: g.totalCollectedMinor,
        outstandingMinor: g.outstandingMinor,
        totalDisbursedMinor: g.totalDisbursedMinor,
        heldBalanceMinor: g.heldBalanceMinor,
        pctCollected,
        vowCount: allVows.length,
        paidCount: g.paidCount,
        partialCount: g.partialCount,
        overdueCount: g.overdueCount,
        unpaidCount: g.unpaidCount,
        allVows,
      };
    })
    .sort(
      (a, b) =>
        b.outstandingMinor - a.outstandingMinor ||
        b.totalPledgedMinor - a.totalPledgedMinor ||
        b.fundCount - a.fundCount ||
        a.name.localeCompare(b.name)
    );

  const totalPledgedMinor = groups.reduce((s, g) => s + g.totalPledgedMinor, 0);
  const totalCollectedMinor = groups.reduce((s, g) => s + g.totalCollectedMinor, 0);
  const outstandingMinor = groups.reduce((s, g) => s + g.outstandingMinor, 0);
  const totalDisbursedMinor = groups.reduce((s, g) => s + g.totalDisbursedMinor, 0);
  const heldBalanceMinor = groups.reduce((s, g) => s + g.heldBalanceMinor, 0);
  const fundCount = groups.reduce((s, g) => s + g.fundCount, 0);
  const vowCount = groups.reduce((s, g) => s + g.vowCount, 0);
  const overdueCount = groups.reduce((s, g) => s + g.overdueCount, 0);

  return {
    groups,
    groupOptions: groups.map((g) => g.name),
    totals: {
      groupCount: groups.length,
      fundCount,
      totalPledgedMinor,
      totalCollectedMinor,
      outstandingMinor,
      totalDisbursedMinor,
      heldBalanceMinor,
      pctCollected:
        totalPledgedMinor > 0
          ? Math.min(100, Math.round((totalCollectedMinor / totalPledgedMinor) * 100))
          : 0,
      vowCount,
      overdueCount,
    },
  };
}

/**
 * Returns every live project_entry ID belonging to a given held fund / vow / project.
 * Used for complete deletion so no orphaned entries remain in IndexedDB or cloud sync.
 */
export function collectProjectCascadeIds(projectId, entries = []) {
  if (!projectId) return [];
  const ids = new Set();
  for (const e of entries || []) {
    if (!e || e.deleted) continue;
    if (e.projectId === projectId) ids.add(e.id);
  }
  return [...ids];
}

/**
 * Returns an entry ID plus any linked reversals and, for a vow_pledged entry,
 * any vow_payment entries tagged with [vow:<entryId>] (and their reversals).
 */
export function collectCascadeProjectEntryIds(entryId, entries = []) {
  const active = (entries || []).filter((e) => e && !e.deleted);
  const target = active.find((e) => e.id === entryId);
  if (!target) return { allIds: [], linkedPaymentIds: [], linkedReversalIds: [] };

  const linkedPaymentIds = new Set();
  if (target.entryKind === "vow_pledged") {
    for (const e of active) {
      if (e.id === entryId || e.projectId !== target.projectId || e.entryKind !== "vow_payment") continue;
      const { pledgeId } = parseVowNote(e.notes);
      if (pledgeId === entryId) linkedPaymentIds.add(e.id);
    }
  }

  const primaryIds = new Set([entryId, ...linkedPaymentIds]);
  const linkedReversalIds = new Set();
  for (const e of active) {
    if (e.reversalOf && primaryIds.has(e.reversalOf) && !primaryIds.has(e.id)) {
      linkedReversalIds.add(e.id);
    }
  }

  return {
    allIds: [...primaryIds, ...linkedReversalIds],
    linkedPaymentIds: [...linkedPaymentIds],
    linkedReversalIds: [...linkedReversalIds],
  };
}


