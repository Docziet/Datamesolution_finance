import { suggestCategory } from "./categorize.js";
import { addDays } from "../dates.js";

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function parseDate(lower, now) {
  const noon = (d) => { const x = new Date(d); x.setHours(12, 0, 0, 0); return x; };
  let m = lower.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (m) return { date: noon(new Date(+m[1], +m[2] - 1, +m[3])), matched: m[0] };
  if (/day before yesterday/.test(lower)) return { date: noon(addDays(now, -2)), matched: "day before yesterday" };
  if (/\byesterday\b/.test(lower)) return { date: noon(addDays(now, -1)), matched: "yesterday" };
  if (/\btoday\b/.test(lower)) return { date: now, matched: "today" };
  m = lower.match(/\b(\d+)\s*days?\s*ago\b/);
  if (m) return { date: noon(addDays(now, -Number(m[1]))), matched: m[0] };
  m = lower.match(new RegExp(`\\b(last\\s+|on\\s+)?(${DAYS.join("|")})\\b`));
  if (m) {
    let diff = (now.getDay() - DAYS.indexOf(m[2]) + 7) % 7;
    if (m[1]?.trim() === "last" && diff === 0) diff = 7;
    return { date: diff === 0 ? now : noon(addDays(now, -diff)), matched: m[0] };
  }
  return { date: now, matched: "" };
}

const FILLER = /\b(spent|spend|paid|pay|bought|buy|got|received|earned|earn|saved|save|saving|put|aside|set|on|for|at|from|my|a|an|the|to|in|of|naira|ngn|me|credited|deposit|bonus|income|today|yesterday|ago|last|day|days|before|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/g;

/**
 * Natural-language quick add, fully offline.
 *   "spent 3,500 on lunch yesterday"  -> expense ₦3500, Food, yesterday
 *   "received 250k salary"            -> income ₦250000, Salary
 *   "saved 5000 for laptop"           -> savings ₦5000
 */
export function parseQuickEntry(text, { model, now = new Date() } = {}) {
  const raw = (text || "").trim();
  if (!raw) return null;
  let lower = raw.toLowerCase();

  const dateInfo = parseDate(lower, now);
  if (dateInfo.matched) lower = lower.replace(dateInfo.matched, " ");

  const m = lower.match(/(?:₦|ngn\s*|n(?=\d))?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|m|thousand|million)?\b/);
  if (!m) return null;
  const mult = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6 }[m[2]] || 1;
  const amount = parseFloat(m[1].replace(/,/g, "")) * mult;
  if (!Number.isFinite(amount) || amount <= 0) return null;

  let type = "expense";
  if (/\b(saved|save|saving|savings|put aside|set aside)\b/.test(lower)) type = "savings";
  else if (/\b(got|received|earned|earn|income|salary|paid me|credited|deposit|bonus|sold)\b/.test(lower) || /^\s*\+/.test(raw)) type = "income";

  const note = lower
    .replace(m[0], " ")
    .replace(/[₦,+]/g, " ")
    .replace(FILLER, " ")
    .replace(/\s+/g, " ")
    .trim();

  const suggestion = type !== "savings" && model ? suggestCategory(model, note || lower, type) : null;
  return {
    type,
    amount,
    date: dateInfo.date.toISOString(),
    note: note ? note.charAt(0).toUpperCase() + note.slice(1) : "",
    categoryId: suggestion && suggestion.confidence >= 0.45 ? suggestion.categoryId : null,
    confidence: suggestion?.confidence ?? 0,
  };
}
