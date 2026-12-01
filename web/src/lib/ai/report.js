import { addDays, weekBounds, inRange } from "../dates.js";

const sum = (arr, type) => arr.filter((t) => t.type === type).reduce((a, t) => a + t.amount, 0);
const pct = (curr, prev) => (prev === 0 ? (curr === 0 ? 0 : 100) : Math.round(((curr - prev) / Math.abs(prev)) * 100));

/** Weekly report computed on-device from local data — works with no connection. */
export function buildWeeklyReport(txs, categories, ref = new Date()) {
  const { start, end } = weekBounds(ref);
  const prevStart = addDays(start, -7);
  const week = txs.filter((t) => inRange(t, start, end));
  const prev = txs.filter((t) => inRange(t, prevStart, start));

  const income = sum(week, "income");
  const expense = sum(week, "expense");
  const byCat = {};
  for (const t of week) {
    if (t.type !== "expense") continue;
    const n = categories.find((c) => c.id === t.categoryId)?.name || "Uncategorised";
    byCat[n] = (byCat[n] || 0) + t.amount;
  }
  const topCategories = Object.entries(byCat).map(([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total).slice(0, 5);

  return {
    start, end: addDays(end, -1),
    income, expense, savings: sum(week, "savings"), net: income - expense,
    incomeChangePct: pct(income, sum(prev, "income")),
    expenseChangePct: pct(expense, sum(prev, "expense")),
    netChangePct: pct(income - expense, sum(prev, "income") - sum(prev, "expense")),
    topCategories, count: week.length,
  };
}

/** Last N weeks of income vs expense for the trend chart. */
export function weeklyTrend(txs, weeks = 8, ref = new Date()) {
  const { start } = weekBounds(ref);
  const out = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const s = addDays(start, -7 * i);
    const e = addDays(s, 7);
    const w = txs.filter((t) => inRange(t, s, e));
    out.push({ label: s.toLocaleDateString(undefined, { month: "short", day: "numeric" }), income: sum(w, "income"), expense: sum(w, "expense") });
  }
  return out;
}

/** Plain-language summary of a report (the "narrative" shown above the numbers). */
export function narrate(r, fmt) {
  if (!r.count) return "Nothing was logged this week. Add a few transactions and your summary will appear here.";
  const parts = [];
  parts.push(`You earned ${fmt(r.income)} and spent ${fmt(r.expense)}, leaving ${r.net >= 0 ? fmt(r.net) : `a shortfall of ${fmt(-r.net)}`}.`);
  if (r.expense > 0 && r.expenseChangePct !== 0) parts.push(`Spending is ${Math.abs(r.expenseChangePct)}% ${r.expenseChangePct > 0 ? "higher" : "lower"} than last week.`);
  if (r.topCategories[0]) parts.push(`${r.topCategories[0].name} was your biggest category at ${fmt(r.topCategories[0].total)}.`);
  if (r.savings > 0) parts.push(`You also set aside ${fmt(r.savings)} toward savings.`);
  return parts.join(" ");
}
