// Payment reminders: templates, WhatsApp/email links, and when the OWNER is notified. Customer reminders are only sent after the owner reviews them.
import { sod } from "./periods.js";
import { obligationState } from "./business.js";
const live = (a) => (a || []).filter((x) => !x.deleted);
export const DEFAULT_OFFSETS = "3,0,-3"; // days BEFORE due (positive), on the day (0), days AFTER due (negative)
export const parseOffsets = (s) => [...new Set(String(s ?? DEFAULT_OFFSETS).split(",").map((x) => parseInt(x.trim(), 10)).filter(Number.isFinite))].sort((a, b) => b - a);
const fmtDate = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
export const templateKind = (st) => (st.status === "overdue" ? "overdue" : st.daysToDue === 0 ? "due_today" : "due_soon");
export function renderReminder({ state, customer, business, sale, fmt, kind = templateKind(state) }) {
  const name = customer?.name?.split(/\s+/)[0] || "there", amount = fmt(state.outstandingMinor), what = sale ? ` for ${sale.title}` : "", due = fmtDate(state.dueDate);
  if (kind === "overdue") return `Hello ${name}, this is a polite reminder from ${business.name}: ${amount}${what} was due on ${due} and is now ${state.daysOverdue} day${state.daysOverdue === 1 ? "" : "s"} overdue. Kindly arrange payment at your earliest convenience, or let us know when we can expect it. Thank you.`;
  if (kind === "due_today") return `Hello ${name}, a gentle reminder from ${business.name} that ${amount}${what} is due today (${due}). Thank you for your prompt payment.`;
  return `Hello ${name}, this is a friendly reminder from ${business.name}: ${amount}${what} is due on ${due}${state.daysToDue > 0 ? ` (in ${state.daysToDue} day${state.daysToDue === 1 ? "" : "s"})` : ""}. Please let us know if you have any questions. Thank you.`;
}
export function normalizePhone(phone, defaultCountry = "234") {
  let d = String(phone || "").replace(/[^\d+]/g, ""); if (!d) return null;
  if (d.startsWith("+")) d = d.slice(1); else if (d.startsWith("00")) d = d.slice(2); else if (d.startsWith("0")) d = defaultCountry + d.slice(1); else if (d.length === 10) d = defaultCountry + d;
  return /^\d{10,15}$/.test(d) ? d : null;
}
export const waLink = (phone, text) => { const n = normalizePhone(phone); return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null; };
export const mailLink = (email, subject, body) => (email ? `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : null);
export function renderCustomerReminder({
  customer,
  obligations = [],
  sales = [],
  business,
  fmt,
  scope = "total",
  obligationId = null,
  paymentInstructions = "",
  now = new Date(),
}) {
  const open = (obligations || [])
    .map((o) => (o.outstandingMinor != null ? o : obligationState(o, [], now)))
    .filter((o) => o.status !== "paid" && o.status !== "cancelled" && o.outstandingMinor > 0);

  if (!open.length) {
    return { ok: false, error: "This customer has no unpaid or open balances to remind about." };
  }

  const instr = (paymentInstructions || "").trim();
  const contact = [business?.phone, business?.email].filter(Boolean).join(" · ");
  const tail = [
    instr ? `Payment instructions: ${instr}` : "",
    contact ? `Contact ${business.name}: ${contact}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  if (scope === "single" || obligationId) {
    const target = open.find((o) => o.id === obligationId) || open[0];
    if (!target) {
      return { ok: false, error: "That obligation has already been paid or cancelled." };
    }
    const sale = target.saleId ? sales.find((s) => s.id === target.saleId) : null;
    const base = renderReminder({ state: target, customer, business, sale, fmt });
    return {
      ok: true,
      kind: templateKind(target),
      obligation: target,
      amountMinor: target.outstandingMinor,
      text: tail ? `${base} ${tail}` : base,
    };
  }

  const targetObs = scope === "overdue" ? open.filter((o) => o.status === "overdue") : open;
  if (!targetObs.length) {
    return { ok: false, error: "This customer has no overdue balances." };
  }

  const totalMinor = targetObs.reduce((sum, o) => sum + o.outstandingMinor, 0);
  const firstName = customer?.name?.trim() || "there";
  const refs = targetObs
    .slice(0, 4)
    .map((o) => {
      const sale = o.saleId ? sales.find((s) => s.id === o.saleId) : null;
      const title = sale ? `${sale.title}${sale.reference ? ` (${sale.reference})` : ""}` : "Cash loan";
      return `${title}: ${fmt(o.outstandingMinor)} due ${fmtDate(o.dueDate)}`;
    })
    .join("; ");
  const hasOverdue = targetObs.some((o) => o.status === "overdue");
  const kind = hasOverdue ? "overdue" : targetObs.some((o) => o.daysToDue === 0) ? "due_today" : "due_soon";

  const text = `Hello ${firstName}, this is a friendly reminder that your outstanding balance with ${business.name} is ${fmt(totalMinor)}${refs ? ` (${refs}${targetObs.length > 4 ? `; +${targetObs.length - 4} more` : ""})` : ""}. Kindly arrange payment at your earliest convenience. Thank you.${tail ? ` ${tail}` : ""}`;

  return {
    ok: true,
    kind,
    obligation: targetObs[0],
    amountMinor: totalMinor,
    text,
  };
}

export function notificationsDue(data, now = new Date(), fmt = (m) => String(m / 100)) {
  const out = []; const customers = new Map(live(data.customers).map((c) => [c.id, c]));
  for (const ob of live(data.obligations)) {
    if (!ob.remindersEnabled) continue;
    const st = obligationState(ob, data.payments, now); if (st.status === "paid" || st.status === "cancelled") continue;
    const t = parseOffsets(ob.reminderDays).map((o) => { const d = new Date(ob.dueDate); d.setDate(d.getDate() - o); return { o, d: sod(d) }; }).filter((x) => x.d <= sod(now)).sort((a, b) => b.d - a.d)[0];
    if (!t) continue;
    const who = customers.get(ob.customerId)?.name || "A customer";
    const when = st.status === "overdue" ? `overdue by ${st.daysOverdue} day${st.daysOverdue === 1 ? "" : "s"}` : st.daysToDue === 0 ? "due today" : `due in ${st.daysToDue} day${st.daysToDue === 1 ? "" : "s"}`;
    out.push({ id: `n-${ob.id}-${t.o}`, kind: st.status === "overdue" ? "overdue" : st.daysToDue === 0 ? "due_today" : "due_soon", businessId: ob.businessId, refId: ob.id, title: `${who} owes ${fmt(st.outstandingMinor)} — ${when}`, body: `${ob.kind === "cash_loan" ? "Loan" : "Credit sale"} due ${fmtDate(ob.dueDate)}.`, createdAt: t.d.toISOString() });
  }
  return out;
}
