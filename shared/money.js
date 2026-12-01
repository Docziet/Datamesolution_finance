// Money helpers for business records: INTEGER minor units (kobo / cents) — never floating point.
export function parseMoney(input) {
  if (typeof input === "number") return Number.isFinite(input) ? Math.round(input * 100) : NaN;
  const s = String(input ?? "").replace(/[₦$£€,\s]|NGN/gi, "");
  const m = s.match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!m) return NaN;
  return Number(m[1]) * 100 + Number((m[2] || "").padEnd(2, "0") || 0);
}
export function fmtMinor(minor, currency = "NGN") {
  const v = (minor || 0) / 100;
  const opts = { style: "currency", currency, minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 };
  try { return new Intl.NumberFormat("en-NG", opts).format(v); } catch { return new Intl.NumberFormat("en-NG", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(v); }
}
export const minorToInput = (minor) => String((minor || 0) / 100);
export const sumMinor = (arr, key = "amountMinor") => arr.reduce((a, x) => a + (x[key] || 0), 0);
