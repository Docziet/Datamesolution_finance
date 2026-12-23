// Unified Contact Identity, Cross-Workspace Debt Overview ("My Money Owed"),
// Duplicate Detection & Manual Merge, and Atomic Multi-Obligation Payment Allocation Engine.
import { allocate, agingBuckets, businessData, obligationState } from "./business.js";
import {
  allocatePersonalRepayments,
  effectivePersonalRepayments,
  personalObligationState,
} from "./ledger.js";
import { sumMinor } from "./money.js";
import { newReference } from "./ops.js";
import { diffDays } from "./periods.js";
import { normalizePhone } from "./reminders.js";

const rid = () => globalThis.crypto.randomUUID();
const isInt = Number.isSafeInteger;
const fail = (error) => ({ ok: false, error });
const iso = (d) => (d instanceof Date ? d : new Date(d)).toISOString();
const live = (a) => (a || []).filter((x) => !x.deleted);
const stamp = (o, ts = Date.now()) => ({ ...o, updatedAt: ts, deleted: 0 });

export { normalizePhone };

export function normalizeEmail(email) {
  const clean = String(email || "").trim().toLowerCase();
  if (!clean) return null;
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean) ? clean : null;
}

export function normalizeNameKey(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Resolves a contactId through any merge chain safely (with cycle guard).
 */
export function resolveCanonicalContactId(contactId, contactsById) {
  if (!contactId || !contactsById) return contactId || null;
  let cur = contactId;
  const seen = new Set();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const row = contactsById.get(cur);
    if (row?.mergedIntoContactId && contactsById.has(row.mergedIntoContactId)) {
      cur = row.mergedIntoContactId;
    } else {
      break;
    }
  }
  return cur;
}

/**
 * Automatically matches an active contact ONLY on exact normalized phone or exact normalized email.
 * Never auto-merges by display name alone.
 */
export function findMatchingContact({ phone, email }, contacts = [], contactMethods = []) {
  const normPhone = normalizePhone(phone);
  const normEmail = normalizeEmail(email);
  if (!normPhone && !normEmail) return null;

  const activeContacts = live(contacts).filter((c) => !c.mergedIntoContactId);
  const byId = new Map(live(contacts).map((c) => [c.id, c]));

  if (normPhone) {
    const methodMatch = live(contactMethods).find(
      (m) => (m.kind === "phone" || m.kind === "whatsapp") && m.normalizedValue === normPhone
    );
    if (methodMatch) {
      const targetId = resolveCanonicalContactId(methodMatch.contactId, byId);
      const target = byId.get(targetId);
      if (target && !target.mergedIntoContactId) {
        return { contact: target, matchedBy: "phone", normalizedValue: normPhone };
      }
    }
    const directPhone = activeContacts.find((c) => (c.normalizedPhone || normalizePhone(c.primaryPhone)) === normPhone);
    if (directPhone) {
      return { contact: directPhone, matchedBy: "phone", normalizedValue: normPhone };
    }
  }

  if (normEmail) {
    const methodMatch = live(contactMethods).find(
      (m) => m.kind === "email" && m.normalizedValue === normEmail
    );
    if (methodMatch) {
      const targetId = resolveCanonicalContactId(methodMatch.contactId, byId);
      const target = byId.get(targetId);
      if (target && !target.mergedIntoContactId) {
        return { contact: target, matchedBy: "email", normalizedValue: normEmail };
      }
    }
    const directEmail = activeContacts.find((c) => (c.normalizedEmail || normalizeEmail(c.primaryEmail)) === normEmail);
    if (directEmail) {
      return { contact: directEmail, matchedBy: "email", normalizedValue: normEmail };
    }
  }

  return null;
}

/**
 * Ensures a unified Contact record + normalized ContactMethod records exist for a customer or counterparty.
 * Only reuses an existing contact when exact normalized phone or email matches.
 */
export function ensureUnifiedContactRecords(
  input,
  { contacts = [], contactMethods = [], nowMs = Date.now() } = {}
) {
  const displayName = String(input.displayName || input.name || input.counterparty || "").trim();
  if (!displayName) return fail("Contact name is required.");
  const rawPhone = String(input.phone || input.primaryPhone || "").trim() || null;
  const rawEmail = String(input.email || input.primaryEmail || "").trim() || null;
  const normPhone = normalizePhone(rawPhone);
  const normEmail = normalizeEmail(rawEmail);

  const match = findMatchingContact({ phone: rawPhone, email: rawEmail }, contacts, contactMethods);
  if (match) {
    const existing = match.contact;
    const records = [];
    const existingMethods = live(contactMethods).filter((m) => m.contactId === existing.id);

    if (normPhone && !existingMethods.some((m) => m.kind === "phone" && m.normalizedValue === normPhone)) {
      records.push({
        table: "contact_methods",
        record: stamp(
          {
            id: rid(),
            contactId: existing.id,
            kind: "phone",
            rawValue: rawPhone,
            normalizedValue: normPhone,
            verified: 1,
            isPrimary: existing.primaryPhone ? 0 : 1,
          },
          nowMs + 1
        ),
      });
    }
    if (normEmail && !existingMethods.some((m) => m.kind === "email" && m.normalizedValue === normEmail)) {
      records.push({
        table: "contact_methods",
        record: stamp(
          {
            id: rid(),
            contactId: existing.id,
            kind: "email",
            rawValue: rawEmail,
            normalizedValue: normEmail,
            verified: 1,
            isPrimary: existing.primaryEmail ? 0 : 1,
          },
          nowMs + 2
        ),
      });
    }
    if ((!existing.primaryPhone && rawPhone) || (!existing.primaryEmail && rawEmail)) {
      records.unshift({
        table: "contacts",
        record: stamp(
          {
            ...existing,
            primaryPhone: existing.primaryPhone || rawPhone,
            normalizedPhone: existing.normalizedPhone || normPhone,
            primaryEmail: existing.primaryEmail || rawEmail,
            normalizedEmail: existing.normalizedEmail || normEmail,
          },
          nowMs
        ),
      });
    }
    return { ok: true, contact: existing, matchedBy: match.matchedBy, created: false, records };
  }

  const contactId = input.contactId || rid();
  const contactRec = stamp(
    {
      id: contactId,
      displayName: displayName.slice(0, 160),
      primaryPhone: rawPhone,
      normalizedPhone: normPhone,
      primaryEmail: rawEmail,
      normalizedEmail: normEmail,
      address: String(input.address || "").trim() || null,
      notes: String(input.notes || "").trim() || null,
      mergedIntoContactId: null,
      optOut: input.optOut ? 1 : 0,
    },
    nowMs
  );

  const records = [{ table: "contacts", record: contactRec }];
  if (normPhone && rawPhone) {
    records.push({
      table: "contact_methods",
      record: stamp(
        {
          id: rid(),
          contactId,
          kind: "phone",
          rawValue: rawPhone,
          normalizedValue: normPhone,
          verified: 1,
          isPrimary: 1,
        },
        nowMs + 1
      ),
    });
  }
  if (normEmail && rawEmail) {
    records.push({
      table: "contact_methods",
      record: stamp(
        {
          id: rid(),
          contactId,
          kind: "email",
          rawValue: rawEmail,
          normalizedValue: normEmail,
          verified: 1,
          isPrimary: 1,
        },
        nowMs + 2
      ),
    });
  }
  return { ok: true, contact: contactRec, matchedBy: null, created: true, records };
}

/**
 * Builds an atomic manual Merge / Link batch merging source contact records (or unlinked customer/obligation records)
 * into a canonical target Contact, recording full audit history.
 */
export function buildContactMerge(
  {
    targetContactId,
    sourceContactIds = [],
    customerIds = [],
    personalObligationIds = [],
    obligationIds = [],
    reason = "Manual contact merge",
  },
  tables = {},
  now = new Date()
) {
  const allContacts = live(tables.contacts);
  const contactsById = new Map(allContacts.map((c) => [c.id, c]));
  const target = contactsById.get(resolveCanonicalContactId(targetContactId, contactsById));
  if (!target) return fail("Choose a target contact to merge into.");

  const validSourceIds = [...new Set(sourceContactIds.filter((id) => id && id !== target.id && contactsById.has(id)))];
  const sourceSet = new Set(validSourceIds);
  if (validSourceIds.length === 0 && customerIds.length === 0 && personalObligationIds.length === 0 && obligationIds.length === 0) {
    return fail("Select at least one duplicate contact, customer, or debt record to link.");
  }

  const nowMs = Date.now();
  const nowIso = iso(now);
  const records = [];
  let seq = 0;

  let mergedPhone = target.primaryPhone;
  let mergedNormPhone = target.normalizedPhone || normalizePhone(target.primaryPhone);
  let mergedEmail = target.primaryEmail;
  let mergedNormEmail = target.normalizedEmail || normalizeEmail(target.primaryEmail);

  for (const srcId of validSourceIds) {
    const src = contactsById.get(srcId);
    if (!src) continue;
    if (!mergedPhone && src.primaryPhone) {
      mergedPhone = src.primaryPhone;
      mergedNormPhone = src.normalizedPhone || normalizePhone(src.primaryPhone);
    }
    if (!mergedEmail && src.primaryEmail) {
      mergedEmail = src.primaryEmail;
      mergedNormEmail = src.normalizedEmail || normalizeEmail(src.primaryEmail);
    }
    records.push({
      table: "contacts",
      record: {
        ...src,
        mergedIntoContactId: target.id,
        updatedAt: nowMs + ++seq,
      },
    });
  }

  if (mergedPhone !== target.primaryPhone || mergedEmail !== target.primaryEmail) {
    records.push({
      table: "contacts",
      record: {
        ...target,
        primaryPhone: mergedPhone,
        normalizedPhone: mergedNormPhone,
        primaryEmail: mergedEmail,
        normalizedEmail: mergedNormEmail,
        updatedAt: nowMs + ++seq,
      },
    });
  }

  for (const m of live(tables.contact_methods)) {
    if (sourceSet.has(m.contactId)) {
      records.push({
        table: "contact_methods",
        record: { ...m, contactId: target.id, isPrimary: 0, updatedAt: nowMs + ++seq },
      });
    }
  }

  const custIdSet = new Set(customerIds);
  for (const c of live(tables.customers)) {
    if (sourceSet.has(c.contactId) || custIdSet.has(c.id)) {
      records.push({
        table: "customers",
        record: { ...c, contactId: target.id, updatedAt: nowMs + ++seq },
      });
    }
  }

  const obIdSet = new Set(obligationIds);
  for (const ob of live(tables.obligations)) {
    if (sourceSet.has(ob.contactId) || obIdSet.has(ob.id) || custIdSet.has(ob.customerId)) {
      records.push({
        table: "obligations",
        record: { ...ob, contactId: target.id, updatedAt: nowMs + ++seq },
      });
    }
  }

  const pObIdSet = new Set(personalObligationIds);
  for (const po of live(tables.personal_obligations)) {
    if (sourceSet.has(po.contactId) || pObIdSet.has(po.id)) {
      records.push({
        table: "personal_obligations",
        record: { ...po, contactId: target.id, updatedAt: nowMs + ++seq },
      });
    }
  }

  for (const tx of live(tables.transactions)) {
    if (sourceSet.has(tx.contactId)) {
      records.push({
        table: "transactions",
        record: { ...tx, contactId: target.id, updatedAt: nowMs + ++seq },
      });
    }
  }

  for (const alloc of live(tables.obligation_allocations)) {
    if (sourceSet.has(alloc.contactId)) {
      records.push({
        table: "obligation_allocations",
        record: { ...alloc, contactId: target.id, updatedAt: nowMs + ++seq },
      });
    }
  }

  const summary = `Merged ${validSourceIds.length} contact(s), ${custIdSet.size} customer profile(s), and ${pObIdSet.size + obIdSet.size} obligation(s) into "${target.displayName}".`;
  records.push({
    table: "debt_audit_logs",
    record: stamp(
      {
        id: rid(),
        action: "contact.merged",
        contactId: target.id,
        workspaceId: "unified",
        entityType: "contact",
        entityId: target.id,
        beforeJson: JSON.stringify({
          sourceContactIds: validSourceIds,
          customerIds: [...custIdSet],
          personalObligationIds: [...pObIdSet],
          obligationIds: [...obIdSet],
          reason,
        }).slice(0, 3900),
        afterJson: JSON.stringify({ targetContactId: target.id, displayName: target.displayName }).slice(0, 3900),
        summary,
        createdAt: nowIso,
      },
      nowMs + ++seq
    ),
  });

  return { ok: true, targetContact: target, records, summary };
}

/**
 * Aggregates every customer credit sale, cash loan, and personal/business borrowing or lending record
 * across all authorized workspaces into unified counterparty profiles + global "My Money Owed" summaries.
 */
export function buildUnifiedDebtOverview({
  userCurrency = "NGN",
  businesses = [],
  tables = {},
  now = new Date(),
} = {}) {
  const primaryCurr = (userCurrency || "NGN").toUpperCase();
  const activeBusinesses = (businesses || []).filter((b) => !b.archived && !b.deleted);
  const bizById = new Map(activeBusinesses.map((b) => [b.id, b]));
  const allContacts = live(tables.contacts);
  const contactsById = new Map(allContacts.map((c) => [c.id, c]));
  const allMethods = live(tables.contact_methods);
  const allSales = live(tables.sales);
  const saleById = new Map(allSales.map((s) => [s.id, s]));

  // Map phone / email -> canonical persisted contactId if any exists
  const phoneToContactId = new Map();
  const emailToContactId = new Map();
  for (const c of allContacts) {
    if (c.mergedIntoContactId) continue;
    const np = c.normalizedPhone || normalizePhone(c.primaryPhone);
    const ne = c.normalizedEmail || normalizeEmail(c.primaryEmail);
    if (np && !phoneToContactId.has(np)) phoneToContactId.set(np, c.id);
    if (ne && !emailToContactId.has(ne)) emailToContactId.set(ne, c.id);
  }
  for (const m of allMethods) {
    const cid = resolveCanonicalContactId(m.contactId, contactsById);
    const c = contactsById.get(cid);
    if (!c || c.mergedIntoContactId) continue;
    if ((m.kind === "phone" || m.kind === "whatsapp") && m.normalizedValue && !phoneToContactId.has(m.normalizedValue)) {
      phoneToContactId.set(m.normalizedValue, c.id);
    } else if (m.kind === "email" && m.normalizedValue && !emailToContactId.has(m.normalizedValue)) {
      emailToContactId.set(m.normalizedValue, c.id);
    }
  }

  // Group builder by deterministic unified entity key:
  // 1) Explicit or exact phone/email matched contact:<contactId>
  // 2) Exact phone match across unpersisted records phone:<normPhone>
  // 3) Exact email match across unpersisted records email:<normEmail>
  // 4) Unlinked fallback cust:<customerId> or pob:<nameKey>:<workspaceId>
  const groups = new Map();
  const ensureGroup = ({
    contactId = null,
    displayName = "Unnamed contact",
    phone = null,
    email = null,
    address = null,
    fallbackKey,
  }) => {
    const resolvedCid = contactId ? resolveCanonicalContactId(contactId, contactsById) : null;
    const normPhone = normalizePhone(phone);
    const normEmail = normalizeEmail(email);

    const matchedCid =
      (resolvedCid && contactsById.get(resolvedCid) && !contactsById.get(resolvedCid).mergedIntoContactId
        ? resolvedCid
        : null) ||
      (normPhone ? phoneToContactId.get(normPhone) : null) ||
      (normEmail ? emailToContactId.get(normEmail) : null) ||
      null;

    const key = matchedCid
      ? `contact:${matchedCid}`
      : normPhone
        ? `phone:${normPhone}`
        : normEmail
          ? `email:${normEmail}`
          : fallbackKey;

    if (!groups.has(key)) {
      const persisted = matchedCid ? contactsById.get(matchedCid) : null;
      groups.set(key, {
        key,
        contactId: persisted?.id || null,
        isPersistedContact: Boolean(persisted),
        displayName: persisted?.displayName || displayName,
        phone: persisted?.primaryPhone || phone || null,
        normalizedPhone: persisted?.normalizedPhone || normPhone,
        email: persisted?.primaryEmail || email || null,
        normalizedEmail: persisted?.normalizedEmail || normEmail,
        address: persisted?.address || address || null,
        optOut: Boolean(persisted?.optOut),
        linkedCustomers: [],
        obligations: [],
        paymentsHistory: [],
        workspaceIds: new Set(),
        workspaceNames: new Set(),
        methods: matchedCid ? allMethods.filter((m) => resolveCanonicalContactId(m.contactId, contactsById) === matchedCid) : [],
      });
    } else {
      const g = groups.get(key);
      if (!g.phone && phone) g.phone = phone;
      if (!g.normalizedPhone && normPhone) g.normalizedPhone = normPhone;
      if (!g.email && email) g.email = email;
      if (!g.normalizedEmail && normEmail) g.normalizedEmail = normEmail;
      if (!g.address && address) g.address = address;
    }
    return groups.get(key);
  };

  // Pre-seed persisted active contacts so merged/linked contacts always appear cleanly
  for (const c of allContacts) {
    if (c.mergedIntoContactId) continue;
    ensureGroup({
      contactId: c.id,
      displayName: c.displayName,
      phone: c.primaryPhone,
      email: c.primaryEmail,
      address: c.address,
      fallbackKey: `contact:${c.id}`,
    });
  }

  const allReceivableStates = [];
  const allPayableStates = [];
  const workspaceTotals = new Map();
  const ensureWsBucket = (wsId, wsName, currency) => {
    if (!workspaceTotals.has(wsId)) {
      workspaceTotals.set(wsId, {
        workspaceId: wsId,
        workspaceName: wsName,
        currency: (currency || primaryCurr).toUpperCase(),
        receivableMinor: 0,
        payableMinor: 0,
        overdueReceivableMinor: 0,
        overduePayableMinor: 0,
        openCount: 0,
      });
    }
    return workspaceTotals.get(wsId);
  };
  ensureWsBucket("personal", "Personal Account", primaryCurr);
  for (const b of activeBusinesses) ensureWsBucket(b.id, b.name, b.currency || primaryCurr);

  // 1. Business customer obligations (receivables)
  for (const biz of activeBusinesses) {
    const bData = businessData(tables, biz);
    const bizCurr = (biz.currency || primaryCurr).toUpperCase();
    const custMap = new Map(bData.customers.map((c) => [c.id, c]));

    for (const c of bData.customers) {
      const g = ensureGroup({
        contactId: c.contactId,
        displayName: c.name,
        phone: c.phone,
        email: c.email,
        address: c.address,
        fallbackKey: `cust:${c.id}`,
      });
      g.linkedCustomers.push({ ...c, businessName: biz.name, currency: bizCurr });
      g.workspaceIds.add(biz.id);
      g.workspaceNames.add(biz.name);
      if (c.optOut) g.optOut = true;
    }

    for (const ob of bData.obligations) {
      const cust = custMap.get(ob.customerId);
      const st = obligationState(ob, bData.payments, now);
      const sale = ob.saleId ? saleById.get(ob.saleId) : null;
      const g = ensureGroup({
        contactId: ob.contactId || cust?.contactId,
        displayName: cust?.name || "Customer",
        phone: cust?.phone,
        email: cust?.email,
        address: cust?.address,
        fallbackKey: cust ? `cust:${cust.id}` : `bizob:${ob.id}`,
      });
      g.workspaceIds.add(biz.id);
      g.workspaceNames.add(biz.name);

      const unifiedOb = {
        id: ob.id,
        obligationType: "business",
        direction: "receivable",
        workspaceId: biz.id,
        workspaceName: biz.name,
        currency: bizCurr,
        kind: ob.kind,
        label: sale ? `${sale.title} (Credit Sale)` : ob.kind === "cash_loan" ? "Cash Loan Given" : "Credit Sale",
        reference: sale?.reference || null,
        customerId: ob.customerId,
        issuedDate: ob.issuedDate,
        dueDate: ob.dueDate,
        principalMinor: st.principalMinor,
        interestMinor: st.interestMinor,
        feeMinor: 0,
        totalDueMinor: st.totalDueMinor,
        repaidMinor: st.repaidMinor,
        outstandingMinor: st.outstandingMinor,
        principalOutstandingMinor: st.principalOutstandingMinor,
        interestOutstandingMinor: st.interestOutstandingMinor,
        feeOutstandingMinor: 0,
        status: st.status,
        statusLabel: st.label,
        daysToDue: st.daysToDue,
        daysOverdue: st.daysOverdue,
        remindersEnabled: ob.remindersEnabled !== 0,
        notes: ob.notes || null,
        sourceRecord: ob,
      };
      g.obligations.push(unifiedOb);

      if (st.status !== "cancelled" && st.outstandingMinor > 0) {
        allReceivableStates.push(st);
        const wb = ensureWsBucket(biz.id, biz.name, bizCurr);
        wb.receivableMinor += st.outstandingMinor;
        if (st.status === "overdue") wb.overdueReceivableMinor += st.outstandingMinor;
        wb.openCount += 1;
      }

      const allocs = allocate(ob, bData.payments);
      for (const a of allocs) {
        g.paymentsHistory.push({
          id: a.payment.id,
          obligationId: ob.id,
          obligationType: "business",
          direction: "receivable",
          workspaceId: biz.id,
          workspaceName: biz.name,
          currency: bizCurr,
          date: a.payment.date,
          amountMinor: a.payment.amountMinor,
          principalMinor: a.principalPart,
          interestMinor: a.interestPart,
          feeMinor: a.payment.feeMinor || 0,
          channel: a.payment.channel || null,
          reference: a.payment.reference,
          note: a.payment.note || null,
          allocationGroupId: a.payment.allocationGroupId || null,
        });
      }
    }
  }

  // 2. Personal & Business-scoped personal_obligations (borrowed = payable, lent = receivable)
  const allPersonalObs = live(tables.personal_obligations);
  const allPersonalReps = live(tables.personal_repayments);
  for (const ob of allPersonalObs) {
    const wsId = ob.workspaceId || "personal";
    const biz = wsId !== "personal" ? bizById.get(wsId) : null;
    if (wsId !== "personal" && !biz) continue; // ignore archived/deleted business workspaces

    const wsName = biz ? biz.name : "Personal Account";
    const curr = (biz?.currency || primaryCurr).toUpperCase();
    const st = personalObligationState(ob, allPersonalReps, now);
    const direction = ob.kind === "borrowed" ? "payable" : "receivable";

    const g = ensureGroup({
      contactId: ob.contactId,
      displayName: ob.counterparty,
      phone: ob.phone,
      email: ob.email,
      fallbackKey: `pob:${normalizeNameKey(ob.counterparty)}`,
    });
    g.workspaceIds.add(wsId);
    g.workspaceNames.add(wsName);
    if (ob.optOut) g.optOut = true;

    const unifiedOb = {
      id: ob.id,
      obligationType: "personal",
      direction,
      workspaceId: wsId,
      workspaceName: wsName,
      currency: curr,
      kind: ob.kind,
      label: ob.kind === "borrowed" ? `Loan Received (${wsName})` : `Loan Given (${wsName})`,
      reference: null,
      customerId: null,
      issuedDate: ob.issuedDate,
      dueDate: ob.dueDate,
      principalMinor: st.principalMinor,
      interestMinor: st.interestMinor,
      feeMinor: st.feeMinor,
      totalDueMinor: st.totalDueMinor,
      repaidMinor: st.repaidMinor,
      outstandingMinor: st.outstandingMinor,
      principalOutstandingMinor: st.principalOutstandingMinor,
      interestOutstandingMinor: st.interestOutstandingMinor,
      feeOutstandingMinor: st.feeOutstandingMinor,
      status: st.status,
      statusLabel: st.label,
      daysToDue: st.daysToDue,
      daysOverdue: st.daysOverdue,
      remindersEnabled: ob.remindersEnabled !== 0,
      notes: ob.notes || null,
      sourceRecord: ob,
    };
    g.obligations.push(unifiedOb);

    if (st.status !== "cancelled" && st.outstandingMinor > 0) {
      const wb = ensureWsBucket(wsId, wsName, curr);
      if (direction === "receivable") {
        allReceivableStates.push(st);
        wb.receivableMinor += st.outstandingMinor;
        if (st.status === "overdue") wb.overdueReceivableMinor += st.outstandingMinor;
      } else {
        allPayableStates.push(st);
        wb.payableMinor += st.outstandingMinor;
        if (st.status === "overdue") wb.overduePayableMinor += st.outstandingMinor;
      }
      wb.openCount += 1;
    }

    const allocs = allocatePersonalRepayments(ob, allPersonalReps);
    for (const a of allocs) {
      g.paymentsHistory.push({
        id: a.repayment.id,
        obligationId: ob.id,
        obligationType: "personal",
        direction,
        workspaceId: wsId,
        workspaceName: wsName,
        currency: curr,
        date: a.repayment.date,
        amountMinor: a.repayment.amountMinor,
        principalMinor: a.principalPart,
        interestMinor: a.interestPart,
        feeMinor: a.feePart,
        channel: a.repayment.channel || null,
        reference: a.repayment.reference,
        note: a.repayment.note || null,
        allocationGroupId: a.repayment.allocationGroupId || null,
      });
    }
  }

  // Finalize per-contact summaries
  const contactsSummary = [];
  for (const g of groups.values()) {
    const activeObs = g.obligations.filter((o) => o.status !== "cancelled");
    const openObs = activeObs
      .filter((o) => o.outstandingMinor > 0)
      .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate) || new Date(a.issuedDate) - new Date(b.issuedDate));

    const receivableObs = openObs.filter((o) => o.direction === "receivable");
    const payableObs = openObs.filter((o) => o.direction === "payable");

    const receivableMinor = sumMinor(receivableObs.filter((o) => o.currency === primaryCurr), "outstandingMinor");
    const payableMinor = sumMinor(payableObs.filter((o) => o.currency === primaryCurr), "outstandingMinor");
    const overdueReceivableMinor = sumMinor(
      receivableObs.filter((o) => o.currency === primaryCurr && o.status === "overdue"),
      "outstandingMinor"
    );
    const overduePayableMinor = sumMinor(
      payableObs.filter((o) => o.currency === primaryCurr && o.status === "overdue"),
      "outstandingMinor"
    );
    const totalOverdueMinor = overdueReceivableMinor + overduePayableMinor;
    const maxDaysOverdue = openObs.reduce((mx, o) => Math.max(mx, o.daysOverdue || 0), 0);
    const earliestDueDate = openObs[0]?.dueDate || null;
    const allDates = [
      ...g.obligations.map((o) => o.issuedDate),
      ...g.paymentsHistory.map((p) => p.date),
    ].filter(Boolean);
    const lastActivityDate = allDates.sort().pop() || null;

    if (activeObs.length === 0 && g.linkedCustomers.length === 0 && !g.isPersistedContact) continue;

    contactsSummary.push({
      id: g.contactId || g.key,
      key: g.key,
      contactId: g.contactId,
      isPersistedContact: g.isPersistedContact,
      displayName: g.displayName,
      phone: g.phone,
      normalizedPhone: g.normalizedPhone,
      email: g.email,
      normalizedEmail: g.normalizedEmail,
      address: g.address,
      optOut: g.optOut,
      methods: g.methods,
      linkedCustomers: g.linkedCustomers,
      workspaces: [...g.workspaceNames],
      workspaceIds: [...g.workspaceIds],
      obligations: g.obligations.sort(
        (a, b) => new Date(a.dueDate) - new Date(b.dueDate) || new Date(b.issuedDate) - new Date(a.issuedDate)
      ),
      openObligations: openObs,
      openReceivables: receivableObs,
      openPayables: payableObs,
      paymentsHistory: g.paymentsHistory.sort((a, b) => new Date(b.date) - new Date(a.date)),
      receivableMinor,
      payableMinor,
      netPositionMinor: receivableMinor - payableMinor,
      overdueReceivableMinor,
      overduePayableMinor,
      totalOverdueMinor,
      maxDaysOverdue,
      earliestDueDate,
      lastActivityDate,
      openCount: openObs.length,
      settledCount: activeObs.filter((o) => o.outstandingMinor === 0).length,
      totalCount: activeObs.length,
    });
  }

  contactsSummary.sort(
    (a, b) =>
      b.totalOverdueMinor - a.totalOverdueMinor ||
      Math.max(b.receivableMinor, b.payableMinor) - Math.max(a.receivableMinor, a.payableMinor) ||
      a.displayName.localeCompare(b.displayName)
  );

  // Detect soft duplicate suggestions (same normalized name without shared verified phone/email, or multiple groups with same name)
  const duplicateSuggestions = [];
  const byName = new Map();
  for (const c of contactsSummary) {
    const nk = normalizeNameKey(c.displayName);
    if (!nk) continue;
    (byName.get(nk) || (() => { const arr = []; byName.set(nk, arr); return arr; })()).push(c);
  }
  for (const [nameKey, arr] of byName.entries()) {
    if (arr.length > 1) {
      duplicateSuggestions.push({
        id: `dup-${nameKey}`,
        reason: `Same name "${arr[0].displayName}" appears in ${arr.length} unlinked records`,
        contacts: arr,
      });
    }
  }

  const wsList = Array.from(workspaceTotals.values());
  const sameCurrencyWs = wsList.filter((w) => w.currency === primaryCurr);
  const totalOwedToMeMinor = sumMinor(sameCurrencyWs, "receivableMinor");
  const totalIOweMinor = sumMinor(sameCurrencyWs, "payableMinor");
  const overdueOwedToMeMinor = sumMinor(sameCurrencyWs, "overdueReceivableMinor");
  const overdueIOweMinor = sumMinor(sameCurrencyWs, "overduePayableMinor");

  return {
    currency: primaryCurr,
    totalOwedToMeMinor,
    totalIOweMinor,
    netDebtPositionMinor: totalOwedToMeMinor - totalIOweMinor,
    overdueOwedToMeMinor,
    overdueIOweMinor,
    totalOverdueMinor: overdueOwedToMeMinor + overdueIOweMinor,
    activeContactsOwingCount: contactsSummary.filter((c) => c.receivableMinor > 0).length,
    activeLendersCount: contactsSummary.filter((c) => c.payableMinor > 0).length,
    agingReceivables: agingBuckets(allReceivableStates),
    agingPayables: agingBuckets(allPayableStates),
    byWorkspace: wsList,
    contacts: contactsSummary,
    duplicateSuggestions,
  };
}

/**
 * Computes deterministic FIFO or manual multi-obligation payment allocations for a contact/direction,
 * with strict principal/interest/fee splits and zero overpayment guarantees.
 */
export function calculateMultiObligationAllocation({
  obligations = [],
  totalAmountMinor,
  strategy = "fifo", // "fifo" | "manual"
  manualAllocations = [], // [{ obligationId, obligationType, amountMinor, principalMinor?, interestMinor?, feeMinor? }]
  explicitSplit = null, // optional { principalMinor, interestMinor, feeMinor } when settling single or proportional
}) {
  if (!isInt(totalAmountMinor) || totalAmountMinor <= 0) {
    return fail("Enter a payment amount above 0.");
  }

  const open = (obligations || [])
    .filter((o) => o.status !== "cancelled" && o.outstandingMinor > 0)
    .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate) || new Date(a.issuedDate) - new Date(b.issuedDate) || String(a.id).localeCompare(b.id));

  if (open.length === 0) {
    return fail("There are no open unpaid obligations selected for allocation.");
  }

  const maxAllocatableMinor = sumMinor(open, "outstandingMinor");
  const extraInterest = explicitSplit?.interestMinor || 0;
  const extraFee = explicitSplit?.feeMinor || 0;

  if (explicitSplit) {
    const p = explicitSplit.principalMinor ?? 0;
    const i = explicitSplit.interestMinor ?? 0;
    const f = explicitSplit.feeMinor ?? 0;
    if (!isInt(p) || !isInt(i) || !isInt(f) || p < 0 || i < 0 || f < 0) {
      return fail("Principal, interest, and fee amounts must be zero or positive.");
    }
    if (p + i + f !== totalAmountMinor) {
      return fail("Principal + interest + fee must equal the total payment amount.");
    }
    const maxPrincipal = sumMinor(open, "principalOutstandingMinor");
    if (p > maxPrincipal) {
      return fail(`Principal payment (${p / 100}) exceeds total remaining principal (${maxPrincipal / 100}).`);
    }
  } else if (totalAmountMinor > maxAllocatableMinor) {
    return fail(`Payment amount (${totalAmountMinor / 100}) exceeds total open balance (${maxAllocatableMinor / 100}).`);
  }

  const plan = [];

  if (strategy === "manual") {
    if (!Array.isArray(manualAllocations) || manualAllocations.length === 0) {
      return fail("Enter allocation amounts for at least one obligation.");
    }
    const byId = new Map(open.map((o) => [`${o.obligationType}:${o.id}`, o]));
    let sumTotal = 0;
    for (const item of manualAllocations) {
      if (!item.amountMinor || item.amountMinor <= 0) continue;
      if (!isInt(item.amountMinor)) return fail("Allocated amounts must be whole minor units.");
      const target = byId.get(`${item.obligationType}:${item.obligationId}`) || open.find((o) => o.id === item.obligationId);
      if (!target) return fail("One of the selected obligations is already settled or unavailable.");

      const pVal = isInt(item.principalMinor) ? item.principalMinor : null;
      const iVal = isInt(item.interestMinor) ? item.interestMinor : 0;
      const fVal = isInt(item.feeMinor) ? item.feeMinor : 0;

      if (pVal != null) {
        if (pVal < 0 || iVal < 0 || fVal < 0 || pVal + iVal + fVal !== item.amountMinor) {
          return fail("Each split line must have principal + interest + fee equal to its allocated amount.");
        }
        if (pVal > target.principalOutstandingMinor) {
          return fail(`Principal allocated to "${target.label}" exceeds its remaining principal.`);
        }
      } else if (item.amountMinor > target.outstandingMinor) {
        return fail(`Allocated amount for "${target.label}" exceeds its remaining balance.`);
      }

      const principalPart = pVal != null ? pVal : Math.min(item.amountMinor, target.principalOutstandingMinor);
      const remAfterP = item.amountMinor - principalPart;
      const interestPart = pVal != null ? iVal : Math.min(remAfterP, target.interestOutstandingMinor || 0);
      const feePart = pVal != null ? fVal : Math.max(0, remAfterP - interestPart);

      sumTotal += item.amountMinor;
      plan.push({
        obligation: target,
        amountMinor: item.amountMinor,
        principalMinor: principalPart,
        interestMinor: interestPart,
        feeMinor: feePart,
        beforeOutstandingMinor: target.outstandingMinor,
        afterOutstandingMinor: Math.max(0, target.outstandingMinor - (principalPart + Math.min(interestPart, target.interestOutstandingMinor || 0) + Math.min(feePart, target.feeOutstandingMinor || 0))),
      });
    }
    if (sumTotal !== totalAmountMinor) {
      return fail("Sum of manual allocations must equal the total payment amount.");
    }
    if (plan.length === 0) return fail("Allocate at least one obligation above 0.");
    return { ok: true, strategy: "manual", totalAmountMinor, allocations: plan };
  }

  // FIFO allocation
  let remaining = explicitSplit ? explicitSplit.principalMinor : totalAmountMinor;
  let remainingInt = explicitSplit ? extraInterest : 0;
  let remainingFee = explicitSplit ? extraFee : 0;

  for (const ob of open) {
    if (remaining <= 0 && remainingInt <= 0 && remainingFee <= 0) break;

    if (explicitSplit) {
      const pTake = Math.min(remaining, ob.principalOutstandingMinor);
      remaining -= pTake;
      const isLast = remaining === 0;
      const iTake = isLast ? remainingInt : 0;
      const fTake = isLast ? remainingFee : 0;
      if (isLast) {
        remainingInt = 0;
        remainingFee = 0;
      }
      const amt = pTake + iTake + fTake;
      if (amt <= 0) continue;
      plan.push({
        obligation: ob,
        amountMinor: amt,
        principalMinor: pTake,
        interestMinor: iTake,
        feeMinor: fTake,
        beforeOutstandingMinor: ob.outstandingMinor,
        afterOutstandingMinor: Math.max(0, ob.principalOutstandingMinor - pTake + (ob.interestOutstandingMinor || 0) + (ob.feeOutstandingMinor || 0)),
      });
    } else {
      const take = Math.min(remaining, ob.outstandingMinor);
      if (take <= 0) continue;
      remaining -= take;
      const principalPart = Math.min(take, ob.principalOutstandingMinor);
      const remAfterP = take - principalPart;
      const interestPart = Math.min(remAfterP, ob.interestOutstandingMinor || 0);
      const feePart = Math.max(0, remAfterP - interestPart);
      plan.push({
        obligation: ob,
        amountMinor: take,
        principalMinor: principalPart,
        interestMinor: interestPart,
        feeMinor: feePart,
        beforeOutstandingMinor: ob.outstandingMinor,
        afterOutstandingMinor: ob.outstandingMinor - take,
      });
    }
  }

  if (remaining > 0 || remainingInt > 0 || remainingFee > 0) {
    return fail("Payment amount exceeds allocatable obligation balances.");
  }

  return { ok: true, strategy: "fifo", totalAmountMinor, allocations: plan };
}

/**
 * Generates atomic payment/repayment + obligation_allocations + debt_audit_logs records
 * from a validated multi-obligation allocation plan (works both offline & online).
 */
export function buildAllocationBatch(
  {
    contactId = null,
    obligations = [],
    totalAmountMinor,
    strategy = "fifo",
    manualAllocations = [],
    explicitSplit = null,
    date,
    channel = null,
    reference = null,
    note = null,
  },
  now = new Date()
) {
  const calc = calculateMultiObligationAllocation({
    obligations,
    totalAmountMinor,
    strategy,
    manualAllocations,
    explicitSplit,
  });
  if (!calc.ok) return calc;

  const payDate = date ? iso(date) : iso(now);
  if (Number.isNaN(new Date(payDate).getTime())) return fail("Payment date is not valid.");

  const groupId = rid();
  const baseRef = (reference || "").trim() || newReference("ALL", payDate);
  const nowMs = Date.now();
  const records = [];
  let seq = 0;

  calc.allocations.forEach((a, idx) => {
    const ob = a.obligation;
    const itemRef = calc.allocations.length === 1 ? baseRef : `${baseRef}-${idx + 1}`;
    let paymentId = null;
    let personalRepaymentId = null;

    if (ob.obligationType === "business") {
      paymentId = rid();
      records.push({
        table: "payments",
        record: stamp(
          {
            id: paymentId,
            businessId: ob.workspaceId,
            kind: "repayment",
            saleId: null,
            obligationId: ob.id,
            amountMinor: a.amountMinor,
            principalMinor: a.principalMinor,
            interestMinor: a.interestMinor,
            feeMinor: a.feeMinor,
            allocationGroupId: groupId,
            date: payDate,
            channel: channel || null,
            reference: itemRef,
            reversalOf: null,
            note: (note || "").trim() || null,
          },
          nowMs + ++seq
        ),
      });
    } else {
      personalRepaymentId = rid();
      records.push({
        table: "personal_repayments",
        record: stamp(
          {
            id: personalRepaymentId,
            obligationId: ob.id,
            amountMinor: a.amountMinor,
            principalMinor: a.principalMinor,
            interestMinor: a.interestMinor,
            feeMinor: a.feeMinor,
            allocationGroupId: groupId,
            date: payDate,
            channel: channel || null,
            reference: itemRef,
            reversalOf: null,
            note: (note || "").trim() || null,
          },
          nowMs + ++seq
        ),
      });
    }

    records.push({
      table: "obligation_allocations",
      record: stamp(
        {
          id: rid(),
          allocationGroupId: groupId,
          contactId: contactId || null,
          paymentId,
          personalRepaymentId,
          obligationType: ob.obligationType,
          obligationId: ob.id,
          workspaceId: ob.workspaceId,
          amountMinor: a.amountMinor,
          principalMinor: a.principalMinor,
          interestMinor: a.interestMinor,
          feeMinor: a.feeMinor,
          strategy: calc.strategy,
          date: payDate,
          reversalOf: null,
          note: (note || "").trim() || null,
        },
        nowMs + ++seq
      ),
    });
  });

  records.push({
    table: "debt_audit_logs",
    record: stamp(
      {
        id: rid(),
        action: `allocation.${calc.strategy}`,
        contactId: contactId || null,
        workspaceId: "unified",
        entityType: "allocation_group",
        entityId: groupId,
        beforeJson: JSON.stringify(
          calc.allocations.map((a) => ({
            obligationId: a.obligation.id,
            beforeOutstandingMinor: a.beforeOutstandingMinor,
          }))
        ).slice(0, 3900),
        afterJson: JSON.stringify(
          calc.allocations.map((a) => ({
            obligationId: a.obligation.id,
            allocatedMinor: a.amountMinor,
            principalMinor: a.principalMinor,
            interestMinor: a.interestMinor,
            feeMinor: a.feeMinor,
            afterOutstandingMinor: a.afterOutstandingMinor,
          }))
        ).slice(0, 3900),
        summary: `Allocated ${totalAmountMinor / 100} across ${calc.allocations.length} obligation(s) via ${calc.strategy.toUpperCase()}`,
        createdAt: iso(now),
      },
      nowMs + ++seq
    ),
  });

  return {
    ok: true,
    allocationGroupId: groupId,
    strategy: calc.strategy,
    allocations: calc.allocations,
    records,
  };
}
