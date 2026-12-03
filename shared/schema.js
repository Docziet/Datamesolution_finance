// Single source of truth for every synced table (server validation + migrations; web IndexedDB stores).
// Table ORDER matters: parents before children. Money in business tables = INTEGER minor units (kobo).
// Specs: "string" "text" "blob" "number" "number+" "int" "int+" "sint" "date" "flag"; "?" = optional; [..] = enum (null = optional);
// "ref:table" / "ref?:table" = id of a record in another table that must belong to the same account.
export const TABLES = {
  businesses: { name: "string", kind: "string", description: "text?", currency: "string", location: "string?", openingBalanceMinor: "sint?", fyStartMonth: "int?", phone: "string?", email: "string?", logo: "blob?", paymentDetails: "text?", reminderTemplates: "text?", accounting: ["accrual", "cash", null], archived: "flag?" },
  categories: { name: "string", type: ["income", "expense"], color: "string", icon: "string?", businessId: "ref?:businesses", archived: "flag?" },
  transactions: { categoryId: "string?", type: ["income", "expense", "savings"], amount: "number+", amountMinor: "int+?", note: "string?", date: "date", reversalOf: "ref?:transactions", cancelled: "flag?", cancelReason: "string?" },
  savings_goals: { title: "string", targetAmount: "number+", targetAmountMinor: "int+?", currentAmount: "number", currentAmountMinor: "int?", deadline: "date?" },
  budgets: { categoryId: "string", monthlyLimit: "number+", monthlyLimitMinor: "int+?" },
  customers: { businessId: "ref:businesses", name: "string", phone: "string?", email: "string?", address: "string?", reference: "string?", notes: "text?", optOut: "flag?" },
  channels: { businessId: "ref:businesses", name: "string" },
  sales: { businessId: "ref:businesses", title: "string", quantity: "number+", unitPriceMinor: "int+", totalMinor: "int+", costMinor: "int?", date: "date", customerId: "ref?:customers", channel: "string?", reference: "string?", notes: "text?", categoryId: "ref?:categories", cancelled: "flag?" },
  obligations: { businessId: "ref:businesses", customerId: "ref:customers", kind: ["credit_sale", "cash_loan"], saleId: "ref?:sales", principalMinor: "int+", interestRate: "number?", interestMethod: ["none", "flat", null], issuedDate: "date", dueDate: "date", frequency: ["one_time", "weekly", "monthly", "custom", null], installments: "int?", remindersEnabled: "flag?", reminderDays: "string?", notes: "text?", cancelledAt: "date?", cancelReason: "string?" },
  payments: { businessId: "ref:businesses", kind: ["sale", "repayment"], saleId: "ref?:sales", obligationId: "ref?:obligations", amountMinor: "int+", date: "date", channel: "string?", reference: "string", reversalOf: "ref?:payments", note: "string?" },
  biz_expenses: { businessId: "ref:businesses", title: "string", amountMinor: "int+", categoryId: "ref?:categories", date: "date", channel: "string?", supplier: "string?", description: "text?", recurring: ["none", "weekly", "monthly", "yearly", null], recurringOf: "string?", receipt: "blob?" },
  transfers: { fromWorkspace: "string", toWorkspace: "string", amountMinor: "int+", date: "date", note: "string?" },
  personal_obligations: { kind: ["borrowed", "lent"], counterparty: "string", phone: "string?", email: "string?", principalMinor: "int+", interestRate: "number?", interestMethod: ["none", "flat", null], feeMinor: "int?", issuedDate: "date", dueDate: "date", notes: "text?", cancelledAt: "date?", cancelReason: "string?" },
  personal_repayments: { obligationId: "ref:personal_obligations", amountMinor: "int+", date: "date", channel: "string?", reference: "string", reversalOf: "ref?:personal_repayments", note: "string?" },
  external_projects: { name: "string", sponsor: "string", kind: ["reimbursable_project", "third_party_fund"], currency: "string", status: ["active", "settled", "cancelled", null], notes: "text?" },
  project_entries: { projectId: "ref:external_projects", entryKind: ["expense_paid", "reimbursement_received", "fund_held", "fund_disbursed"], description: "string", amountMinor: "int+", expectedReimbursementMinor: "int?", date: "date", dueDate: "date?", sourceWorkspace: "string?", channel: "string?", reference: "string", status: ["pending_reimbursement", "partially_reimbursed", "fully_reimbursed", "not_reimbursable", "cancelled", null], attachment: "blob?", reversalOf: "ref?:project_entries", notes: "text?" },
  notifications: { kind: "string", title: "string", body: "text?", businessId: "string?", refId: "string?", read: "flag?", createdAt: "date" },
  reminder_log: { businessId: "ref:businesses", obligationId: "ref:obligations", customerId: "ref?:customers", kind: "string", channel: ["in_app", "whatsapp", "email", "manual"], message: "text", sentAt: "date" },
  ai_conversations: { workspaceId: "string", title: "string", lastMessageAt: "date", createdAt: "date" },
  ai_messages: { conversationId: "ref:ai_conversations", role: ["user", "assistant"], content: "text", provider: "string?", model: "string?", createdAt: "date" },
};
export const TABLE_NAMES = Object.keys(TABLES);
export const fieldsOf = (table) => Object.keys(TABLES[table]);
const LIMITS = { string: 200, text: 4000, blob: 400_000 };
const localDayKey = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export function sqlType(spec) {
  if (Array.isArray(spec)) return "TEXT";
  const base = spec.replace("?", "");
  if (base.startsWith("ref")) return "TEXT";
  if (["number", "number+"].includes(base)) return "REAL";
  if (["int", "int+", "sint", "flag"].includes(base)) return "INTEGER";
  return "TEXT";
}
export function refOf(spec) {
  if (typeof spec !== "string" || !spec.startsWith("ref")) return null;
  return { optional: spec.startsWith("ref?"), table: spec.split(":")[1] };
}
export function validateSyncInvariants(table, rec) {
  if (!rec || rec.deleted === 1) return null;
  if ((table === "obligations" || table === "personal_obligations") && rec.issuedDate && rec.dueDate) {
    if (localDayKey(rec.dueDate) < localDayKey(rec.issuedDate)) {
      return "The due date cannot be earlier than the transaction date. Please select the transaction date or a future date.";
    }
  }
  if (table === "project_entries" && rec.date && rec.dueDate) {
    if (localDayKey(rec.dueDate) < localDayKey(rec.date)) {
      return "The due date cannot be earlier than the transaction date. Please select the transaction date or a future date.";
    }
  }
  if (table === "transfers" && rec.fromWorkspace && rec.toWorkspace && rec.fromWorkspace === rec.toWorkspace) {
    return "Source and destination workspaces must be different.";
  }
  return null;
}
export function validateRecord(table, rec) {
  if (!rec || typeof rec !== "object") return "record must be an object";
  if (typeof rec.id !== "string" || rec.id.length < 8 || rec.id.length > 64) return "invalid id";
  if (!Number.isFinite(rec.updatedAt)) return "updatedAt must be a number";
  if (rec.deleted !== 0 && rec.deleted !== 1 && rec.deleted !== undefined) return "deleted must be 0 or 1";
  for (const [field, spec] of Object.entries(TABLES[table])) {
    const v = rec[field]; const missing = v === undefined || v === null;
    if (Array.isArray(spec)) { if (missing && spec.includes(null)) continue; if (!spec.includes(v)) return `${field} must be one of ${spec.filter(Boolean).join("|")}`; continue; }
    const optional = spec.includes("?"); const base = spec.replace("?", "");
    if (missing) { if (optional) continue; return `${field} is required`; }
    if (base.startsWith("ref")) { if (typeof v !== "string" || v.length < 8 || v.length > 64) return `${field} must be a record id`; continue; }
    switch (base) {
      case "string": case "text": case "blob":
        if (typeof v !== "string" || v.length > LIMITS[base]) return `${field} must be text up to ${LIMITS[base]} characters`;
        if (!optional && base === "string" && !v.trim()) return `${field} must not be empty`; break;
      case "number+": if (!Number.isFinite(v) || v <= 0 || v > 1e12) return `${field} must be a positive number`; break;
      case "number": if (!Number.isFinite(v) || v < 0 || v > 1e12) return `${field} must be a non-negative number`; break;
      case "int+": if (!Number.isSafeInteger(v) || v <= 0 || v > 1e13) return `${field} must be a positive whole number (minor units)`; break;
      case "int": if (!Number.isSafeInteger(v) || v < 0 || v > 1e13) return `${field} must be a whole number`; break;
      case "sint": if (!Number.isSafeInteger(v) || Math.abs(v) > 1e13) return `${field} must be a whole number`; break;
      case "flag": if (v !== 0 && v !== 1) return `${field} must be 0 or 1`; break;
      case "date": if (typeof v !== "string" || Number.isNaN(new Date(v).getTime())) return `${field} must be a valid date`; break;
      default: return `unknown field type for ${field}`;
    }
  }
  return validateSyncInvariants(table, rec);
}
export function normalize(table, rec) {
  const out = {};
  for (const [field, spec] of Object.entries(TABLES[table])) {
    let v = rec[field] ?? null; const base = Array.isArray(spec) ? "enum" : spec.replace("?", "");
    if (base === "date" && v) v = new Date(v).toISOString();
    if (base === "flag" && v != null) v = v ? 1 : 0;
    out[field] = v;
  }
  if (table === "transactions") {
    if (out.amountMinor == null && Number.isFinite(out.amount)) out.amountMinor = Math.round(out.amount * 100);
    if (out.amountMinor != null) out.amount = out.amountMinor / 100;
  } else if (table === "budgets") {
    if (out.monthlyLimitMinor == null && Number.isFinite(out.monthlyLimit)) out.monthlyLimitMinor = Math.round(out.monthlyLimit * 100);
    if (out.monthlyLimitMinor != null) out.monthlyLimit = out.monthlyLimitMinor / 100;
  } else if (table === "savings_goals") {
    if (out.targetAmountMinor == null && Number.isFinite(out.targetAmount)) out.targetAmountMinor = Math.round(out.targetAmount * 100);
    if (out.currentAmountMinor == null && Number.isFinite(out.currentAmount)) out.currentAmountMinor = Math.round(out.currentAmount * 100);
    if (out.targetAmountMinor != null) out.targetAmount = out.targetAmountMinor / 100;
    if (out.currentAmountMinor != null) out.currentAmount = out.currentAmountMinor / 100;
  } else if (table === "external_projects" && !out.status) {
    out.status = "active";
  } else if (table === "project_entries" && !out.sourceWorkspace) {
    out.sourceWorkspace = "personal";
  }
  return out;
}
