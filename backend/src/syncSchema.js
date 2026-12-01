// Describes which fields each synced table accepts, and validates records pushed by clients.
export const TABLES = {
  categories: { name: "string", type: ["income", "expense"], color: "string" },
  transactions: {
    categoryId: "string?",
    type: ["income", "expense", "savings"],
    amount: "number+",
    note: "string?",
    date: "date",
  },
  savings_goals: {
    title: "string",
    targetAmount: "number+",
    currentAmount: "number",
    deadline: "date?",
  },
  budgets: { categoryId: "string", monthlyLimit: "number+" },
};

export function fieldsOf(table) {
  return Object.keys(TABLES[table]);
}

export function validateRecord(table, rec) {
  if (!rec || typeof rec !== "object") return "record must be an object";
  if (typeof rec.id !== "string" || rec.id.length < 8 || rec.id.length > 64) return "invalid id";
  if (!Number.isFinite(rec.updatedAt)) return "updatedAt must be a number";
  if (rec.deleted !== 0 && rec.deleted !== 1 && rec.deleted !== undefined) return "deleted must be 0 or 1";

  for (const [field, spec] of Object.entries(TABLES[table])) {
    const v = rec[field];
    if (Array.isArray(spec)) {
      if (!spec.includes(v)) return `${field} must be one of ${spec.join("|")}`;
    } else if (spec === "string") {
      if (typeof v !== "string" || !v.trim() || v.length > 200) return `${field} must be a non-empty string`;
    } else if (spec === "string?") {
      if (v != null && (typeof v !== "string" || v.length > 500)) return `${field} must be a string`;
    } else if (spec === "number+") {
      if (!Number.isFinite(v) || v <= 0 || v > 1e12) return `${field} must be a positive number`;
    } else if (spec === "number") {
      if (!Number.isFinite(v) || v < 0 || v > 1e12) return `${field} must be a non-negative number`;
    } else if (spec === "date" || spec === "date?") {
      if (v == null && spec === "date?") continue;
      if (typeof v !== "string" || Number.isNaN(new Date(v).getTime())) return `${field} must be a valid date`;
    }
  }
  return null;
}

export function normalize(table, rec) {
  const out = {};
  for (const [field, spec] of Object.entries(TABLES[table])) {
    let v = rec[field] ?? null;
    if ((spec === "date" || spec === "date?") && v) v = new Date(v).toISOString();
    out[field] = v;
  }
  return out;
}
