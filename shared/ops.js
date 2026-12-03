// Record builders for business operations — used by the web screens, the AI assistant and the WhatsApp bot so validation is identical everywhere.
// Each returns { ok:true, records:[{table,record}] } or { ok:false, error }.
import { obligationState, saleState, effectivePayments, interestOf } from "./business.js";
import { sod } from "./periods.js";
import {
  DEFAULT_REMINDER_TEMPLATES,
  parseBusinessTemplates,
  serializeBusinessTemplates,
  validateTemplateSyntax,
} from "./reminders.js";
const rid = () => globalThis.crypto.randomUUID(); const isInt = Number.isSafeInteger; const fail = (error) => ({ ok: false, error });
const iso = (d) => (d instanceof Date ? d : new Date(d)).toISOString(); const live = (a) => (a || []).filter((x) => !x.deleted); const stamp = (o) => ({ ...o, updatedAt: Date.now(), deleted: 0 });
export function newReference(prefix, date = new Date()) { const d = new Date(date); return `${prefix}-${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`; }
const refTaken = (data, ref) => live(data.payments).some((p) => p.reference === ref);
export function totalOf(quantity, unitPriceMinor) { return Math.round(quantity * unitPriceMinor); }

const localDayKey = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};

export function buildBusinessUpdate(existing, patch = {}) {
  if (!existing || !existing.id) return fail("Business workspace not found.");
  const nextName = patch.name !== undefined ? String(patch.name || "").trim() : String(existing.name || "").trim();
  if (!nextName) return fail("Business name cannot be empty.");
  if (nextName.length > 120) return fail("Business name must be 120 characters or fewer.");

  const nextKind = patch.kind !== undefined ? String(patch.kind || "").trim() || "Retail & Services" : existing.kind || "Retail & Services";
  if (nextKind.length > 120) return fail("Business category must be 120 characters or fewer.");

  const nextEmail = patch.email !== undefined ? String(patch.email || "").trim() : String(existing.email || "").trim();
  if (nextEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(nextEmail)) return fail("Business email address doesn't look right.");

  const nextPhone = patch.phone !== undefined ? String(patch.phone || "").trim() : String(existing.phone || "").trim();
  if (nextPhone && !/^[+\d][\d\s()-]{6,}$/.test(nextPhone)) return fail("Business phone number doesn't look right.");

  const nextLocation = patch.location !== undefined ? String(patch.location || "").trim() : String(existing.location || "").trim();
  if (nextLocation.length > 180) return fail("Business location must be 180 characters or fewer.");

  const nextPaymentDetails =
    patch.paymentDetails !== undefined
      ? String(patch.paymentDetails || "").trim()
      : String(existing.paymentDetails || "").trim();
  if (nextPaymentDetails.length > 2000) return fail("Payment details must be 2,000 characters or fewer.");

  let nextTemplatesSerialized = existing.reminderTemplates || null;
  if (patch.reminderTemplates !== undefined) {
    if (patch.reminderTemplates === null || patch.reminderTemplates === "") {
      nextTemplatesSerialized = null;
    } else {
      const candidate =
        typeof patch.reminderTemplates === "string"
          ? parseBusinessTemplates({ reminderTemplates: patch.reminderTemplates })
          : patch.reminderTemplates;
      if (!candidate || typeof candidate !== "object") {
        return fail("Reminder templates must be a valid template object.");
      }
      for (const kind of Object.keys(candidate)) {
        if (!DEFAULT_REMINDER_TEMPLATES[kind]) continue;
        const tpl = String(candidate[kind] ?? "").trim();
        if (!tpl) continue;
        const check = validateTemplateSyntax(tpl);
        if (!check.ok) {
          return fail(check.errors[0]);
        }
      }
      nextTemplatesSerialized = serializeBusinessTemplates(candidate);
      if (nextTemplatesSerialized && nextTemplatesSerialized.length > 4000) {
        return fail("Custom templates are too long combined (maximum 4,000 characters).");
      }
    }
  }

  const record = {
    ...existing,
    ...patch,
    name: nextName,
    kind: nextKind,
    email: nextEmail || null,
    phone: nextPhone || null,
    location: nextLocation || null,
    paymentDetails: nextPaymentDetails || null,
    reminderTemplates: nextTemplatesSerialized,
    updatedAt: Math.max(Date.now(), (existing.updatedAt || 0) + 1),
    deleted: 0,
  };
  return { ok: true, records: [{ table: "businesses", record }] };
}

export function buildCustomer(input, { business, data }) {
  const name = (input.name || "").trim();
  const phone = (input.phone || "").trim();
  const email = (input.email || "").trim();
  if (!name) return fail("A customer needs a name."); if (name.length > 120) return fail("That name is too long.");
  const dup = live(data.customers).find((c) => c.id !== input.id && c.name.toLowerCase() === name.toLowerCase() && (c.phone || "") === phone);
  if (dup) return fail(`You already have a customer called “${dup.name}”${dup.phone ? ` with that phone number` : ""}.`);
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("That email address doesn't look right.");
  if (phone && !/^[+\d][\d\s()-]{6,}$/.test(phone)) return fail("That phone number doesn't look right.");
  return { ok: true, records: [{ table: "customers", record: stamp({ id: input.id || rid(), businessId: business.id, name, phone: phone || null, email: email || null, address: (input.address || "").trim() || null, reference: (input.reference || "").trim() || null, notes: (input.notes || "").trim() || null, optOut: input.optOut ? 1 : 0 }) }] };
}
export function buildSale(input, { business, data, now = new Date() }) {
  const title = (input.title || "").trim(); if (!title) return fail("Say what was sold.");
  const quantity = Number(input.quantity); if (!(quantity > 0) || quantity > 1e9) return fail("Quantity must be more than 0.");
  if (!isInt(input.unitPriceMinor) || input.unitPriceMinor <= 0) return fail("Enter a unit price above 0.");
  const total = totalOf(quantity, input.unitPriceMinor); if (!isInt(total) || total <= 0) return fail("The sale total must be above 0.");
  if (input.costMinor != null && (!isInt(input.costMinor) || input.costMinor < 0)) return fail("Cost must be a valid amount.");
  const date = input.date ? iso(input.date) : iso(now); if (Number.isNaN(new Date(date).getTime())) return fail("That date isn't valid.");
  const paid = input.paidMinor == null ? total : input.paidMinor;
  if (!isInt(paid) || paid < 0) return fail("Enter a valid amount received.");
  if (paid > total) return fail(`The customer can't pay more than the sale total (${total / 100}).`);
  const credit = total - paid;
  if (credit > 0) {
    if (!input.customerId) return fail("Choose a customer — part of this sale is on credit, so we need to know who owes it.");
    if (!live(data.customers).some((c) => c.id === input.customerId)) return fail("That customer doesn't belong to this business.");
    if (!input.dueDate) return fail("Set a due date for the balance.");
    if (Number.isNaN(new Date(input.dueDate).getTime())) return fail("Due date isn't valid.");
    if (localDayKey(input.dueDate) < localDayKey(date)) {
      return fail("The due date cannot be earlier than the transaction date. Please select the transaction date or a future date.");
    }
  }
  if (input.customerId && !live(data.customers).some((c) => c.id === input.customerId)) return fail("That customer doesn't belong to this business.");
  const saleId = input.id || rid();
  const records = [{ table: "sales", record: stamp({ id: saleId, businessId: business.id, title, quantity, unitPriceMinor: input.unitPriceMinor, totalMinor: total, costMinor: input.costMinor ?? null, date, customerId: input.customerId || null, channel: paid > 0 ? input.channel || null : null, reference: (input.reference || "").trim() || newReference("SL", date), notes: (input.notes || "").trim() || null, categoryId: input.categoryId || null, cancelled: 0 }) }];
  if (credit > 0) records.push({ table: "obligations", record: stamp({ id: input.obligationId || rid(), businessId: business.id, customerId: input.customerId, kind: "credit_sale", saleId, principalMinor: credit, interestRate: input.interestRate || null, interestMethod: input.interestRate > 0 ? "flat" : "none", issuedDate: date, dueDate: iso(input.dueDate), frequency: "one_time", installments: 1, remindersEnabled: input.remindersEnabled === false ? 0 : 1, reminderDays: input.reminderDays || "3,0,-3", notes: null, cancelledAt: null, cancelReason: null }) });
  if (paid > 0) {
    const ref = input.paymentReference || newReference("PAY", date); if (refTaken(data, ref)) return fail(`The payment reference ${ref} is already used.`);
    records.push({ table: "payments", record: stamp({ id: input.paymentId || rid(), businessId: business.id, kind: "sale", saleId, obligationId: null, amountMinor: paid, date, channel: input.channel || null, reference: ref, reversalOf: null, note: null }) });
  }
  return { ok: true, records, saleId, totalMinor: total, creditMinor: credit };
}
export function buildExpense(input, { business, data, now = new Date() }) {
  const title = (input.title || "").trim(); if (!title) return fail("Say what the expense was for.");
  if (!isInt(input.amountMinor) || input.amountMinor <= 0) return fail("Enter an amount above 0.");
  const date = input.date ? iso(input.date) : iso(now); if (Number.isNaN(new Date(date).getTime())) return fail("That date isn't valid.");
  if (input.categoryId && !live(data.categories).some((c) => c.id === input.categoryId)) return fail("That category doesn't belong to this business.");
  return { ok: true, records: [{ table: "biz_expenses", record: stamp({ id: input.id || rid(), businessId: business.id, title, amountMinor: input.amountMinor, categoryId: input.categoryId || null, date, channel: input.channel || null, supplier: (input.supplier || "").trim() || null, description: (input.description || "").trim() || null, recurring: input.recurring || "none", recurringOf: input.recurringOf || null, receipt: input.receipt || null }) }] };
}
export function dueRecurring(data, now = new Date()) {
  const exp = live(data.expenses), out = [];
  for (const t of exp.filter((e) => e.recurring && e.recurring !== "none" && !e.recurringOf)) {
    const copies = exp.filter((e) => e.recurringOf === t.id).map((e) => e.date).sort(); const next = new Date(copies.length ? copies[copies.length - 1] : t.date);
    if (t.recurring === "weekly") next.setDate(next.getDate() + 7); else if (t.recurring === "monthly") next.setMonth(next.getMonth() + 1); else next.setFullYear(next.getFullYear() + 1);
    if (sod(next) <= sod(now)) out.push({ template: t, dueDate: next.toISOString() });
  }
  return out;
}
export function buildRecurringInstance(due, { business, data }) { const t = due.template; return buildExpense({ title: t.title, amountMinor: t.amountMinor, categoryId: t.categoryId, date: due.dueDate, channel: t.channel, supplier: t.supplier, description: t.description, recurring: "none", recurringOf: t.id }, { business, data }); }
export function buildLoan(input, { business, data, now = new Date() }) {
  if (!input.customerId || !live(data.customers).some((c) => c.id === input.customerId)) return fail("Choose who the loan is for.");
  if (!isInt(input.principalMinor) || input.principalMinor <= 0) return fail("Enter the amount lent.");
  const issued = input.issuedDate ? iso(input.issuedDate) : iso(now);
  if (Number.isNaN(new Date(issued).getTime())) return fail("Loan date isn't valid.");
  if (!input.dueDate) return fail("Set a repayment due date.");
  if (Number.isNaN(new Date(input.dueDate).getTime())) return fail("Due date isn't valid.");
  if (localDayKey(input.dueDate) < localDayKey(issued)) {
    return fail("The due date cannot be earlier than the transaction date. Please select the transaction date or a future date.");
  }
  const rate = Number(input.interestRate || 0); if (!(rate >= 0 && rate <= 1000)) return fail("Interest must be between 0% and 1000%.");
  const freq = input.frequency || "one_time"; const n = Math.max(1, Math.floor(input.installments || 1)); if (freq !== "one_time" && n < 2) return fail("A weekly or monthly plan needs at least 2 instalments.");
  return { ok: true, records: [{ table: "obligations", record: stamp({ id: input.id || rid(), businessId: business.id, customerId: input.customerId, kind: "cash_loan", saleId: null, principalMinor: input.principalMinor, interestRate: rate || null, interestMethod: rate > 0 ? "flat" : "none", issuedDate: issued, dueDate: iso(input.dueDate), frequency: freq, installments: freq === "one_time" ? 1 : n, remindersEnabled: input.remindersEnabled === false ? 0 : 1, reminderDays: input.reminderDays || "3,0,-3", notes: (input.notes || "").trim() || null, cancelledAt: null, cancelReason: null }) }] };
}
export function buildPayment(input, { business, data, now = new Date() }) {
  if (!isInt(input.amountMinor) || input.amountMinor <= 0) return fail("Enter an amount above 0.");
  const date = input.date ? iso(input.date) : iso(now); const ref = (input.reference || "").trim() || newReference(input.obligationId ? "RP" : "PAY", date);
  if (refTaken(data, ref)) return fail(`The payment reference ${ref} is already used.`);
  if (input.obligationId) {
    const ob = live(data.obligations).find((o) => o.id === input.obligationId);
    if (!ob) return fail("That credit or loan doesn't exist."); if (ob.cancelledAt) return fail("This has been cancelled — no more payments can be recorded.");
    const st = obligationState(ob, data.payments, now);
    if (st.outstandingMinor === 0) return fail("This is already fully paid.");
    if (input.amountMinor > st.outstandingMinor) return fail(`That is more than the outstanding balance of ${st.outstandingMinor / 100}.`);
    return { ok: true, before: st, afterOutstandingMinor: st.outstandingMinor - input.amountMinor, records: [{ table: "payments", record: stamp({ id: input.id || rid(), businessId: business.id, kind: "repayment", saleId: null, obligationId: ob.id, amountMinor: input.amountMinor, date, channel: input.channel || null, reference: ref, reversalOf: null, note: (input.note || "").trim() || null }) }] };
  }
  return fail("Choose the credit or loan this payment is for.");
}
export function buildReversal(paymentId, { business, data, now = new Date() }, { note } = {}) {
  const all = live(data.payments); const p = all.find((x) => x.id === paymentId);
  if (!p) return fail("That payment doesn't exist."); if (p.reversalOf) return fail("A reversal cannot itself be reversed."); if (all.some((x) => x.reversalOf === p.id)) return fail("This payment has already been reversed.");
  return { ok: true, records: [{ table: "payments", record: stamp({ id: rid(), businessId: business.id, kind: p.kind, saleId: p.saleId || null, obligationId: p.obligationId || null, amountMinor: p.amountMinor, date: iso(now), channel: p.channel || null, reference: newReference("RV", now), reversalOf: p.id, note: (note || "").trim() || `Reversal of ${p.reference}` }) }] };
}
export function buildObligationCancel(obligationId, reason, { business, data, now = new Date() }) {
  const ob = live(data.obligations).find((o) => o.id === obligationId);
  if (!ob) return fail("That credit or loan doesn't exist."); if (ob.cancelledAt) return fail("Already cancelled."); if (!(reason || "").trim()) return fail("Give a reason for cancelling — it is kept in the history.");
  if (obligationState(ob, data.payments, now).repaidMinor > 0) return fail("Payments have been recorded against this. Reverse them first, then cancel.");
  return { ok: true, records: [{ table: "obligations", record: { ...ob, cancelledAt: iso(now), cancelReason: reason.trim(), updatedAt: Math.max(Date.now(), (ob.updatedAt || 0) + 1) } }] };
}
export function buildSaleCancel(saleId, reason, { business, data, now = new Date() }) {
  const sale = live(data.sales).find((s) => s.id === saleId);
  if (!sale) return fail("That sale doesn't exist."); if (sale.cancelled) return fail("Already cancelled."); if (!(reason || "").trim()) return fail("Give a reason for cancelling — it is kept in the history.");
  if (effectivePayments(data.payments).some((p) => p.saleId === saleId)) return fail("Payments have been recorded for this sale. Reverse them first, then cancel the sale.");
  const st = saleState(sale, data.payments, data.obligations, now);
  const records = [{ table: "sales", record: { ...sale, cancelled: 1, notes: `${sale.notes ? sale.notes + " · " : ""}Cancelled: ${reason.trim()}`.slice(0, 3900), updatedAt: Math.max(Date.now(), (sale.updatedAt || 0) + 1) } }];
  if (st.obligation && !st.obligation.cancelledAt) {
    if (st.obligation.repaidMinor > 0) return fail("Repayments have been recorded for this sale. Reverse them first, then cancel the sale.");
    records.push({ table: "obligations", record: { ...live(data.obligations).find((o) => o.id === st.obligation.id), cancelledAt: iso(now), cancelReason: `Sale cancelled: ${reason.trim()}`, updatedAt: Math.max(Date.now(), (st.obligation.updatedAt || 0) + 1) } });
  }
  return { ok: true, records };
}
export { interestOf };
