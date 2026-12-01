import { addDays, startOfDay, weekBounds, monthBounds, inRange } from "../dates.js";
import { monthSummary, forecastMonth, budgetStatus, goalEta, healthScore, generateInsights } from "./insights.js";

const sum = (arr) => arr.reduce((a, t) => a + t.amount, 0);

function detectPeriod(q, now) {
  const today = startOfDay(now);
  if (/\byesterday\b/.test(q)) return { label: "yesterday", start: addDays(today, -1), end: today };
  if (/\btoday\b/.test(q)) return { label: "today", start: today, end: addDays(today, 1) };
  if (/last week/.test(q)) { const w = weekBounds(addDays(now, -7)); return { label: "last week", ...w }; }
  if (/this week|\bweek\b/.test(q)) return { label: "this week", ...weekBounds(now) };
  if (/last month/.test(q)) return { label: "last month", ...monthBounds(new Date(now.getFullYear(), now.getMonth() - 1, 1)) };
  if (/this year|\byear\b/.test(q)) return { label: "this year", start: new Date(now.getFullYear(), 0, 1), end: new Date(now.getFullYear() + 1, 0, 1) };
  return { label: "this month", ...monthBounds(now) };
}

/**
 * Offline question answering: intent matching over the user's local data.
 * Not a language model — it answers the common money questions instantly with no network.
 */
export function answerLocally(question, { txs, categories, budgets, goals }, { now = new Date(), fmt }) {
  const q = question.toLowerCase();
  const period = detectPeriod(q, now);
  const inP = txs.filter((t) => inRange(t, period.start, period.end));
  const cat = categories.find((c) => new RegExp(`\\b${c.name.toLowerCase()}\\b`).test(q));

  if (/health|score|how am i doing|how.*doing/.test(q)) {
    const h = healthScore({ txs, budgets, goals, categories }, now);
    if (!h) return "Log at least five transactions and I'll score your financial health.";
    return `Your financial health score is ${h.total}/100 (${h.label}). ` + h.parts.map((p) => `${p.label}: ${p.score}/${p.max}`).join(" · ");
  }
  if (/forecast|project|end of (the )?month|overspend|will i (run|have|be)/.test(q)) {
    const f = forecastMonth(txs, now);
    if (!f.spent) return "No spending logged this month yet, so there's nothing to project.";
    return `You've spent ${fmt(f.spent)} so far this month. At about ${fmt(f.dailyRate)}/day, you're heading for roughly ${fmt(f.projected)} by month end (${f.daysLeft} days left).`;
  }
  if (/budget/.test(q)) {
    const st = budgetStatus(budgets, txs, categories, now);
    if (!st.length) return "You haven't set any budgets yet. Add one on the Budgets page and I'll track it.";
    return st.map((b) => `${b.name}: ${fmt(b.spent)} of ${fmt(b.monthlyLimit)} (${Math.round(b.pct * 100)}%${b.status === "over" ? " — over!" : b.status === "warn" ? " — at risk" : ""})`).join("\n");
  }
  if (/goal|how long|eta|when will i/.test(q)) {
    if (!goals.length) return "You don't have any savings goals yet. Create one on the Savings page.";
    return goals.map((g) => {
      const e = goalEta(g, txs, now);
      if (e.reached) return `${g.title}: reached 🎉`;
      if (!e.date) return `${g.title}: ${fmt(g.currentAmount)} of ${fmt(g.targetAmount)} — add contributions and I can estimate a date.`;
      return `${g.title}: ${fmt(g.currentAmount)} of ${fmt(g.targetAmount)}; at ~${fmt(e.monthly)}/month, about ${e.date.toLocaleDateString(undefined, { month: "long", year: "numeric" })}.`;
    }).join("\n");
  }
  if (/biggest|largest|highest|most expensive/.test(q)) {
    const top = [...inP.filter((t) => t.type === "expense")].sort((a, b) => b.amount - a.amount)[0];
    if (!top) return `No expenses logged ${period.label}.`;
    const c = categories.find((x) => x.id === top.categoryId)?.name || "Uncategorised";
    return `Your biggest expense ${period.label} was ${fmt(top.amount)} on ${c}${top.note ? ` (${top.note})` : ""}.`;
  }
  if (/tip|advice|improve|reduce|cut|save more|suggest/.test(q)) {
    const ins = generateInsights({ txs, categories, budgets, goals }, { now, fmt }).slice(0, 3);
    return ins.length ? ins.map((i) => `• ${i.title}: ${i.body}`).join("\n") : "Log a few more transactions and I'll have personalised suggestions.";
  }
  if (/earn|income|made|received|salary/.test(q) && !/spen/.test(q)) {
    return `You've received ${fmt(sum(inP.filter((t) => t.type === "income")))} ${period.label}.`;
  }
  if (/\bsav(e|ed|ing|ings)\b/.test(q)) {
    const s = sum(inP.filter((t) => t.type === "savings"));
    const ms = monthSummary(txs, now);
    return `You've set aside ${fmt(s)} ${period.label}.` + (ms.savingsRate != null ? ` This month you're keeping ${Math.round(ms.savingsRate * 100)}% of your income.` : "");
  }
  if (/balance|net|left/.test(q)) {
    const inc = sum(inP.filter((t) => t.type === "income"));
    const exp = sum(inP.filter((t) => t.type === "expense"));
    return `${period.label[0].toUpperCase() + period.label.slice(1)}: ${fmt(inc)} in, ${fmt(exp)} out — net ${fmt(inc - exp)}.`;
  }
  if (/spen|spent|expense|cost|paid/.test(q)) {
    const exp = inP.filter((t) => t.type === "expense" && (!cat || t.categoryId === cat.id));
    if (!exp.length) return `No ${cat ? cat.name.toLowerCase() + " " : ""}spending logged ${period.label}.`;
    let text = `You spent ${fmt(sum(exp))}${cat ? ` on ${cat.name}` : ""} ${period.label}.`;
    if (!cat) {
      const by = {};
      for (const t of exp) { const n = categories.find((c) => c.id === t.categoryId)?.name || "Uncategorised"; by[n] = (by[n] || 0) + t.amount; }
      const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 3);
      text += " Top categories: " + top.map(([n, v]) => `${n} ${fmt(v)}`).join(", ") + ".";
    }
    return text;
  }
  return "I can answer things like “How much did I spend on food this week?”, “What's my biggest expense this month?”, “Will I overspend this month?”, “How are my budgets?”, or “When will I reach my goal?”";
}

/** Compact, note-free summary sent to the online AI coach (privacy: no raw transactions). */
export function buildAiContext({ txs, categories, budgets, goals }, { now = new Date(), currency = "NGN" } = {}) {
  const { start, end } = monthBounds(now);
  const byCat = {};
  for (const t of txs) if (t.type === "expense" && inRange(t, start, end)) {
    const n = categories.find((c) => c.id === t.categoryId)?.name || "Uncategorised";
    byCat[n] = Math.round((byCat[n] || 0) + t.amount);
  }
  const prev = monthBounds(new Date(now.getFullYear(), now.getMonth() - 1, 1));
  const prevExp = sum(txs.filter((t) => t.type === "expense" && inRange(t, prev.start, prev.end)));
  const f = forecastMonth(txs, now);
  const h = healthScore({ txs, budgets, goals, categories }, now);
  return {
    currency,
    thisMonth: (({ income, expense, savings, net }) => ({ income, expense, savings, net }))(monthSummary(txs, now)),
    lastMonthExpense: Math.round(prevExp),
    expenseByCategoryThisMonth: byCat,
    forecast: { spentSoFar: Math.round(f.spent), projectedMonthEnd: Math.round(f.projected), daysLeft: f.daysLeft },
    budgets: budgetStatus(budgets, txs, categories, now).map((b) => ({ category: b.name, limit: b.monthlyLimit, spent: Math.round(b.spent), status: b.status })),
    goals: goals.map((g) => ({ title: g.title, target: g.targetAmount, saved: g.currentAmount })),
    healthScore: h ? { total: h.total, label: h.label } : null,
    transactionCount: txs.length,
  };
}
