// Payment reminders: customizable templates, placeholder validation, WhatsApp/email links, and owner notifications.
// Customer reminders are only opened/sent after explicit user action and validation.
import { sod } from "./periods.js";
import { obligationState } from "./business.js";

const live = (a) => (a || []).filter((x) => !x.deleted);
export const DEFAULT_OFFSETS = "3,0,-3"; // days BEFORE due (positive), on the day (0), days AFTER due (negative)
export const parseOffsets = (s) =>
  [...new Set(String(s ?? DEFAULT_OFFSETS).split(",").map((x) => parseInt(x.trim(), 10)).filter(Number.isFinite))].sort(
    (a, b) => b - a
  );

const fmtDate = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
};

export const templateKind = (st) =>
  st.status === "overdue" ? "overdue" : st.daysToDue === 0 ? "due_today" : "due_soon";

export const REMINDER_TEMPLATE_META = [
  {
    id: "overdue",
    label: "Overdue debt reminder",
    description: "Used when an invoice, credit sale, or loan is past its due date.",
  },
  {
    id: "due_today",
    label: "Due today reminder",
    description: "Used when a customer payment is due on the current date.",
  },
  {
    id: "due_soon",
    label: "Upcoming payment reminder",
    description: "Used for upcoming credit or loan instalments not yet due.",
  },
  {
    id: "total_balance",
    label: "Combined balance reminder",
    description: "Used when reminding a customer about their total open balance across items.",
  },
];

export const REMINDER_PLACEHOLDERS = [
  {
    key: "customer_name",
    token: "{customer_name}",
    label: "Customer name",
    description: "Customer's full name",
    required: true,
    sample: "Chinedu Okafor",
  },
  {
    key: "business_name",
    token: "{business_name}",
    label: "Business name",
    description: "Your active business name",
    required: true,
    sample: "Apex Gadgets Ltd",
  },
  {
    key: "outstanding_balance",
    token: "{outstanding_balance}",
    label: "Outstanding balance",
    description: "Total remaining customer balance",
    required: true,
    sample: "₦45,000",
  },
  {
    key: "amount_due",
    token: "{amount_due}",
    label: "Amount due",
    description: "Amount due for the selected item or balance",
    required: true,
    sample: "₦25,000",
  },
  {
    key: "due_date",
    token: "{due_date}",
    label: "Due date",
    description: "Scheduled repayment or invoice due date",
    required: true,
    sample: "15 December 2026",
  },
  {
    key: "payment_details",
    token: "{payment_details}",
    label: "Payment details",
    description: "Business bank account or payment instructions (where applicable)",
    required: false,
    sample: "Moniepoint 6497468351 (Apex Gadgets Ltd)",
  },
];

export const ALLOWED_PLACEHOLDER_KEYS = new Set(REMINDER_PLACEHOLDERS.map((p) => p.key));

export const DEFAULT_REMINDER_TEMPLATES = {
  overdue:
    "Hello {customer_name}, this is a polite reminder from {business_name}: {amount_due} was due on {due_date} (total outstanding balance: {outstanding_balance}). Kindly arrange payment at your earliest convenience. {payment_details}",
  due_today:
    "Hello {customer_name}, a gentle reminder from {business_name} that {amount_due} is due today ({due_date}). Total outstanding balance: {outstanding_balance}. Thank you for your prompt payment. {payment_details}",
  due_soon:
    "Hello {customer_name}, this is a friendly reminder from {business_name}: {amount_due} is due on {due_date} (outstanding balance: {outstanding_balance}). Please let us know if you have any questions. {payment_details}",
  total_balance:
    "Hello {customer_name}, this is a friendly reminder from {business_name} that your total outstanding balance is {outstanding_balance} (amount due: {amount_due}, due date: {due_date}). Kindly arrange payment at your earliest convenience. {payment_details}",
};

export function parseBusinessTemplates(business) {
  const raw = business?.reminderTemplates;
  if (!raw) return {};
  let parsed = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!parsed || typeof parsed !== "object") return {};
  const out = {};
  for (const kind of Object.keys(DEFAULT_REMINDER_TEMPLATES)) {
    const val = typeof parsed[kind] === "string" ? parsed[kind].trim() : "";
    if (val) out[kind] = val;
  }
  return out;
}

export function getTemplateForBusiness(business, kind = "overdue") {
  const safeKind = DEFAULT_REMINDER_TEMPLATES[kind] ? kind : "overdue";
  const customMap = parseBusinessTemplates(business);
  if (customMap[safeKind]) {
    return {
      kind: safeKind,
      template: customMap[safeKind],
      isCustom: customMap[safeKind] !== DEFAULT_REMINDER_TEMPLATES[safeKind],
    };
  }
  return {
    kind: safeKind,
    template: DEFAULT_REMINDER_TEMPLATES[safeKind],
    isCustom: false,
  };
}

export function serializeBusinessTemplates(map) {
  if (!map || typeof map !== "object") return null;
  const cleaned = {};
  for (const kind of Object.keys(DEFAULT_REMINDER_TEMPLATES)) {
    const v = typeof map[kind] === "string" ? map[kind].trim() : "";
    if (v && v !== DEFAULT_REMINDER_TEMPLATES[kind]) {
      cleaned[kind] = v;
    }
  }
  if (Object.keys(cleaned).length === 0) return null;
  return JSON.stringify(cleaned);
}

/**
 * Validates template syntax: non-empty, balanced single `{...}` braces, no nested/empty braces,
 * and every placeholder key is in the supported allowlist.
 */
export function validateTemplateSyntax(templateText) {
  const text = String(templateText ?? "");
  const errors = [];
  const tokens = [];

  if (!text.trim()) {
    return { ok: false, errors: ["Template message cannot be empty."], tokens: [] };
  }

  let depth = 0;
  let start = -1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "{") {
      if (depth > 0) {
        errors.push("Nested '{' braces are not allowed inside placeholders.");
      } else {
        depth = 1;
        start = i;
      }
    } else if (ch === "}") {
      if (depth === 0) {
        errors.push("Found a closing '}' without a matching opening '{'.");
      } else {
        const key = text.slice(start + 1, i).trim();
        if (!key) {
          errors.push("Empty placeholder '{}' is not allowed.");
        } else if (!/^[a-zA-Z0-9_]+$/.test(key)) {
          errors.push(`Placeholder '{${key}}' contains invalid characters.`);
        } else if (!ALLOWED_PLACEHOLDER_KEYS.has(key)) {
          errors.push(
            `Unknown placeholder '{${key}}'. Supported placeholders: ${REMINDER_PLACEHOLDERS.map((p) => p.token).join(", ")}.`
          );
        } else {
          tokens.push(key);
        }
        depth = 0;
        start = -1;
      }
    }
  }

  if (depth > 0) {
    errors.push("Found an unclosed '{' in the template. Every placeholder must end with '}'.");
  }

  return {
    ok: errors.length === 0,
    errors: [...new Set(errors)],
    tokens: [...new Set(tokens)],
  };
}

/**
 * Validates a rendered reminder message right before sending to ensure no unresolved braces,
 * broken placeholder strings, or missing required data can be dispatched.
 */
export function validateRenderedReminder({ text, values = {}, tokens = [] }) {
  const msg = String(text ?? "");
  const errors = [];

  if (!msg.trim()) {
    errors.push("Reminder message cannot be empty.");
  }

  for (const key of tokens) {
    if (key === "payment_details") continue;
    const v = String(values[key] ?? "").trim();
    if (!v) {
      const meta = REMINDER_PLACEHOLDERS.find((p) => p.key === key);
      errors.push(`Missing value for ${meta ? meta.label.toLowerCase() : key} (${`{${key}}`}).`);
    }
  }

  if (/\{[^}]*\}/.test(msg)) {
    const leftover = msg.match(/\{[^}]*\}/g) || [];
    errors.push(`Unresolved placeholder(s) in message: ${leftover.join(", ")}.`);
  } else if (msg.includes("{") || msg.includes("}")) {
    errors.push("Message contains an unclosed '{' or '}' brace.");
  }

  if (/\b(?:undefined|NaN)\b/i.test(msg) || /Invalid Date/i.test(msg)) {
    errors.push("Message contains invalid or missing values.");
  }

  return {
    ok: errors.length === 0,
    errors: [...new Set(errors)],
  };
}

function interpolateTemplate(templateText, values) {
  const syntax = validateTemplateSyntax(templateText);
  if (!syntax.ok) {
    return {
      ok: false,
      text: templateText,
      errors: syntax.errors,
      tokens: syntax.tokens,
    };
  }

  const errors = [];
  const paymentVal = String(values.payment_details ?? "").trim();

  // Handle {payment_details} cleanly when optional ("where applicable") or inline
  let working = String(templateText);
  if (syntax.tokens.includes("payment_details")) {
    if (paymentVal) {
      working = working.replace(/\{payment_details\}/g, (_match, offset, full) => {
        const before = full.slice(Math.max(0, offset - 40), offset).trimEnd();
        const alreadyLabeled =
          /(?:payment\s+details|payment\s+instructions|pay\s+to|transfer\s+to|bank|account)\s*:?\s*$/i.test(before) ||
          before.endsWith(":");
        return alreadyLabeled ? paymentVal : `Payment details: ${paymentVal}`;
      });
    } else {
      // Remove optional label+placeholder on its own line or trailing sentence cleanly; reject broken mid-sentence blanks
      working = working
        .replace(/(?:^|\n)\s*(?:payment\s+details|payment\s+instructions)\s*:?\s*\{payment_details\}\s*\.?\s*(?=\n|$)/gi, "")
        .replace(/(?:payment\s+details|payment\s+instructions)\s*:?\s*\{payment_details\}\s*\.?\s*$/gi, "")
        .replace(/(?:^|[.!?]\s*|\n\s*)\{payment_details\}\s*\.?\s*(?=\n|$)/g, (m) => (m.startsWith("\n") ? "\n" : ""));

      if (working.includes("{payment_details}")) {
        errors.push(
          "Payment details are missing for {payment_details}. Add payment details in Business Profile or remove {payment_details}."
        );
      }
    }
  }

  const rendered = working
    .replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => {
      if (key === "payment_details") return paymentVal;
      const val = String(values[key] ?? "").trim();
      return val || match;
    })
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const renderedCheck = validateRenderedReminder({
    text: rendered,
    values,
    tokens: syntax.tokens,
  });

  const allErrors = [...new Set([...errors, ...renderedCheck.errors])];
  return {
    ok: allErrors.length === 0,
    text: rendered,
    errors: allErrors,
    tokens: syntax.tokens,
  };
}

export function previewTemplateWithSample({
  template,
  businessName = "",
  paymentDetails = "",
  customerName = "Chinedu Okafor",
  amountDue = "₦25,000",
  outstandingBalance = "₦45,000",
  dueDate = "15 December 2026",
}) {
  const values = {
    customer_name: String(customerName || "").trim(),
    business_name: String(businessName || "").trim(),
    amount_due: String(amountDue || "").trim(),
    outstanding_balance: String(outstandingBalance || "").trim(),
    due_date: String(dueDate || "").trim(),
    payment_details: String(paymentDetails || "").trim(),
  };
  return interpolateTemplate(template, values);
}

export function buildReminderPreview({
  state,
  customer,
  business,
  sale,
  fmt,
  kind = templateKind(state),
  templateOverride = null,
  paymentInstructions,
  customerOutstandingMinor = null,
}) {
  const { template, isCustom } = templateOverride
    ? { template: templateOverride, isCustom: templateOverride !== DEFAULT_REMINDER_TEMPLATES[kind] }
    : getTemplateForBusiness(business, kind);

  const amountDueMinor = state?.outstandingMinor;
  const totalBalanceMinor = customerOutstandingMinor != null ? customerOutstandingMinor : amountDueMinor;
  const rawPayment = (
    paymentInstructions !== undefined ? String(paymentInstructions || "") : String(business?.paymentDetails || "")
  ).trim();

  const values = {
    customer_name: (customer?.name || "").trim(),
    business_name: (business?.name || "").trim(),
    amount_due: Number.isFinite(amountDueMinor) && amountDueMinor > 0 ? fmt(amountDueMinor) : "",
    outstanding_balance: Number.isFinite(totalBalanceMinor) && totalBalanceMinor > 0 ? fmt(totalBalanceMinor) : "",
    due_date: fmtDate(state?.dueDate),
    payment_details: rawPayment,
  };

  const result = interpolateTemplate(template, values);
  const itemSuffix =
    !isCustom && sale?.title && !result.text.includes(sale.title)
      ? ` (Ref: ${sale.title})`
      : "";
  const finalText = itemSuffix && result.ok ? `${result.text}${itemSuffix}` : result.text;

  return {
    ok: result.ok,
    kind,
    template,
    isCustomTemplate: isCustom,
    text: finalText,
    errors: result.errors,
    values,
  };
}

export function renderReminder({
  state,
  customer,
  business,
  sale,
  fmt,
  kind = templateKind(state),
  templateOverride = null,
  paymentInstructions,
  customerOutstandingMinor = null,
}) {
  return buildReminderPreview({
    state,
    customer,
    business,
    sale,
    fmt,
    kind,
    templateOverride,
    paymentInstructions,
    customerOutstandingMinor,
  }).text;
}

export function normalizePhone(phone, defaultCountry = "234") {
  let d = String(phone || "").replace(/[^\d+]/g, "");
  if (!d) return null;
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = defaultCountry + d.slice(1);
  else if (d.length === 10) d = defaultCountry + d;
  return /^\d{10,15}$/.test(d) ? d : null;
}

export const waLink = (phone, text) => {
  const n = normalizePhone(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
};

export const mailLink = (email, subject, body) =>
  email ? `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : null;

export function renderCustomerReminder({
  customer,
  obligations = [],
  sales = [],
  business,
  fmt,
  scope = "total",
  obligationId = null,
  paymentInstructions,
  templateOverride = null,
  now = new Date(),
}) {
  const open = (obligations || [])
    .map((o) => (o.outstandingMinor != null ? o : obligationState(o, [], now)))
    .filter((o) => o.status !== "paid" && o.status !== "cancelled" && o.outstandingMinor > 0);

  if (!open.length) {
    return { ok: false, error: "This customer has no unpaid or open balances to remind about." };
  }

  const totalCustomerOutstandingMinor = open.reduce((sum, o) => sum + o.outstandingMinor, 0);
  const resolvedInstructions =
    paymentInstructions !== undefined ? String(paymentInstructions || "") : String(business?.paymentDetails || "");

  if (scope === "single" || obligationId) {
    const target = open.find((o) => o.id === obligationId) || open[0];
    if (!target) {
      return { ok: false, error: "That obligation has already been paid or cancelled." };
    }
    const sale = target.saleId ? sales.find((s) => s.id === target.saleId) : null;
    const preview = buildReminderPreview({
      state: target,
      customer,
      business,
      sale,
      fmt,
      templateOverride,
      paymentInstructions: resolvedInstructions,
      customerOutstandingMinor: totalCustomerOutstandingMinor,
    });
    return {
      ok: preview.ok,
      error: preview.errors[0] || null,
      errors: preview.errors,
      kind: preview.kind,
      obligation: target,
      amountMinor: target.outstandingMinor,
      text: preview.text,
      isCustomTemplate: preview.isCustomTemplate,
      values: preview.values,
    };
  }

  const targetObs = scope === "overdue" ? open.filter((o) => o.status === "overdue") : open;
  if (!targetObs.length) {
    return { ok: false, error: "This customer has no overdue balances." };
  }

  const totalMinor = targetObs.reduce((sum, o) => sum + o.outstandingMinor, 0);
  const sortedByDue = [...targetObs].sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
  const earliestDue = sortedByDue[0];
  const customMap = parseBusinessTemplates(business);
  const templateKey =
    scope === "overdue" && customMap.overdue
      ? "overdue"
      : customMap.total_balance
        ? "total_balance"
        : scope === "overdue"
          ? "overdue"
          : "total_balance";

  const { template, isCustom } = templateOverride
    ? { template: templateOverride, isCustom: templateOverride !== DEFAULT_REMINDER_TEMPLATES[templateKey] }
    : getTemplateForBusiness(business, templateKey);

  const values = {
    customer_name: (customer?.name || "").trim(),
    business_name: (business?.name || "").trim(),
    outstanding_balance: fmt(totalCustomerOutstandingMinor),
    amount_due: fmt(totalMinor),
    due_date: fmtDate(earliestDue?.dueDate),
    payment_details: resolvedInstructions.trim(),
  };

  const result = interpolateTemplate(template, values);
  const refs = targetObs
    .slice(0, 4)
    .map((o) => {
      const sale = o.saleId ? sales.find((s) => s.id === o.saleId) : null;
      const title = sale ? `${sale.title}${sale.reference ? ` (${sale.reference})` : ""}` : "Cash loan";
      return `${title}: ${fmt(o.outstandingMinor)} due ${fmtDate(o.dueDate)}`;
    })
    .join("; ");

  const finalText =
    !isCustom && refs && targetObs.length > 1 && result.ok
      ? `${result.text} Items: ${refs}${targetObs.length > 4 ? `; +${targetObs.length - 4} more` : ""}.`
      : result.text;

  return {
    ok: result.ok,
    error: result.errors[0] || null,
    errors: result.errors,
    kind: templateKey,
    obligation: earliestDue,
    amountMinor: totalMinor,
    text: finalText,
    isCustomTemplate: isCustom,
    values,
  };
}

export function notificationsDue(data, now = new Date(), fmt = (m) => String(m / 100)) {
  const out = [];
  const customers = new Map(live(data.customers).map((c) => [c.id, c]));
  for (const ob of live(data.obligations)) {
    if (!ob.remindersEnabled) continue;
    const st = obligationState(ob, data.payments, now);
    if (st.status === "paid" || st.status === "cancelled") continue;
    const t = parseOffsets(ob.reminderDays)
      .map((o) => {
        const d = new Date(ob.dueDate);
        d.setDate(d.getDate() - o);
        return { o, d: sod(d) };
      })
      .filter((x) => x.d <= sod(now))
      .sort((a, b) => b.d - a.d)[0];
    if (!t) continue;
    const who = customers.get(ob.customerId)?.name || "A customer";
    const when =
      st.status === "overdue"
        ? `overdue by ${st.daysOverdue} day${st.daysOverdue === 1 ? "" : "s"}`
        : st.daysToDue === 0
          ? "due today"
          : `due in ${st.daysToDue} day${st.daysToDue === 1 ? "" : "s"}`;
    out.push({
      id: `n-${ob.id}-${t.o}`,
      kind: st.status === "overdue" ? "overdue" : st.daysToDue === 0 ? "due_today" : "due_soon",
      businessId: ob.businessId,
      refId: ob.id,
      title: `${who} owes ${fmt(st.outstandingMinor)} — ${when}`,
      body: `${ob.kind === "cash_loan" ? "Loan" : "Credit sale"} due ${fmtDate(ob.dueDate)}.`,
      createdAt: t.d.toISOString(),
    });
  }
  return out;
}
