import { addDays, startOfDay, daysInMonth, monthBounds, inRange } from "../dates.js";
import { effectiveTransactions, txMinor } from "../../../../shared/ledger.js";

const sum = (arr) => arr.reduce((a, t) => a + txMinor(t), 0) / 100;
const mean = (arr) => (arr.length ? arr.reduce((a, x) => a + x, 0) / arr.length : 0);
const defaultFmt = (n) => Math.round(n).toLocaleString();

export function monthSummary(txs, now = new Date()) {
  const { start, end } = monthBounds(now);
  const m = effectiveTransactions(txs).filter((t) => inRange(t, start, end));
  const income = sum(m.filter((t) => t.type === "income"));
  const expense = sum(m.filter((t) => t.type === "expense"));
  const savings = sum(m.filter((t) => t.type === "savings"));
  return { income, expense, savings, net: income - expense, savingsRate: income > 0 ? (income - expense) / income : null };
}

/** Month-end spending projection blending month-to-date pace with the last 14 days. */
export function forecastMonth(txs, now = new Date()) {
  const { start, end } = monthBounds(now);
  const totalDays = daysInMonth(now);
  const today = now.getDate();
  const exp = effectiveTransactions(txs).filter((t) => t.type === "expense");
  const monthExp = exp.filter((t) => inRange(t, start, end));
  const spent = sum(monthExp);
  const mtdRate = spent / Math.max(1, today);
  const recent = exp.filter((t) => inRange(t, addDays(startOfDay(now), -13), addDays(startOfDay(now), 1)));
  const recentRate = sum(recent) / 14;
  const rate = today >= 7 ? 0.5 * mtdRate + 0.5 * recentRate : recent.length ? recentRate : mtdRate;
  const daysLeft = totalDays - today;
  const projected = spent + rate * daysLeft;

  // chart series: cumulative actual spend, then projected line from today onward
  const series = [];
  let cum = 0;
  for (let day = 1; day <= totalDays; day++) {
    const dayStart = new Date(now.getFullYear(), now.getMonth(), day);
    const dayEnd = new Date(now.getFullYear(), now.getMonth(), day + 1);
    if (day <= today) {
      cum += sum(monthExp.filter((t) => inRange(t, dayStart, dayEnd)));
      series.push({ day, actual: Math.round(cum), projected: day === today ? Math.round(cum) : null });
    } else {
      series.push({ day, actual: null, projected: Math.round(spent + rate * (day - today)) });
    }
  }
  void end;
  return { spent, projected, daysLeft, dailyRate: rate, series };
}

export function budgetStatus(budgets, txs, categories, now = new Date()) {
  const { start, end } = monthBounds(now);
  const totalDays = daysInMonth(now);
  const active = effectiveTransactions(txs);
  return budgets.map((b) => {
    const cat = categories.find((c) => c.id === b.categoryId);
    const limitVal = Number.isSafeInteger(b.monthlyLimitMinor) ? b.monthlyLimitMinor / 100 : b.monthlyLimit;
    const spent = sum(active.filter((t) => t.type === "expense" && t.categoryId === b.categoryId && inRange(t, start, end)));
    const projected = (spent / Math.max(1, now.getDate())) * totalDays;
    const pct = limitVal > 0 ? spent / limitVal : 0;
    let status = "ok";
    if (spent > limitVal) status = "over";
    else if (pct >= 0.8 || (pct >= 0.4 && projected > limitVal * 1.05)) status = "warn";
    return { ...b, monthlyLimit: limitVal, name: cat?.name || "Category", color: cat?.color, spent, pct, projected, status };
  });
}

/** Flags unusually large purchases (z-score vs 90-day history) and weekly category spikes. */
export function detectAnomalies(txs, categories, { now = new Date(), fmt = defaultFmt } = {}) {
  const out = [];
  const name = (id) => categories.find((c) => c.id === id)?.name || "Uncategorised";
  const recentStart = addDays(startOfDay(now), -6);
  const histStart = addDays(startOfDay(now), -96);
  const byCat = {};
  for (const t of effectiveTransactions(txs)) if (t.type === "expense") (byCat[t.categoryId || "none"] ||= []).push(t);

  for (const [cid, list] of Object.entries(byCat)) {
    const hist = list.filter((t) => { const d = new Date(t.date); return d >= histStart && d < recentStart; });
    const recent = list.filter((t) => new Date(t.date) >= recentStart);
    if (hist.length < 5 || !recent.length) continue;
    const amounts = hist.map((t) => txMinor(t) / 100);
    const mu = mean(amounts);
    const sd = Math.sqrt(mean(amounts.map((a) => (a - mu) ** 2)));
    let flagged = false;
    for (const t of recent) {
      const amt = txMinor(t) / 100;
      const z = sd > 0 ? (amt - mu) / sd : 0;
      if (z > 2.5 && amt > 1.5 * mu) {
        flagged = true;
        out.push({ id: `a-${t.id}`, tone: "warn", title: "Unusually large purchase", body: `${fmt(amt)} on ${name(cid === "none" ? null : cid)}${t.note ? ` (${t.note})` : ""} is ${(amt / mu).toFixed(1)}× your typical ${name(cid === "none" ? null : cid).toLowerCase()} spend.` });
      }
    }
    const weeklyAvg = sum(hist) / (90 / 7);
    const weekly = sum(recent);
    if (!flagged && weeklyAvg > 0 && weekly > 1.6 * weeklyAvg && weekly - weeklyAvg > 0.05 * sum(hist)) {
      out.push({ id: `s-${cid}`, tone: "warn", title: `${name(cid === "none" ? null : cid)} spending is up`, body: `${fmt(weekly)} this week vs a usual ${fmt(weeklyAvg)} — ${Math.round((weekly / weeklyAvg - 1) * 100)}% higher.` });
    }
  }
  return out;
}

export function goalEta(goal, txs, now = new Date()) {
  const targetVal = Number.isSafeInteger(goal.targetAmountMinor) ? goal.targetAmountMinor / 100 : goal.targetAmount;
  const currentVal = Number.isSafeInteger(goal.currentAmountMinor) ? goal.currentAmountMinor / 100 : goal.currentAmount;
  const remaining = targetVal - currentVal;
  if (remaining <= 0) return { reached: true };
  const since = addDays(startOfDay(now), -90);
  const saved = sum(effectiveTransactions(txs).filter((t) => t.type === "savings" && new Date(t.date) >= since));
  const monthly = saved / 3;
  if (monthly <= 0) return { reached: false, monthly: 0, date: null };
  const months = remaining / monthly;
  return { reached: false, monthly, months, date: addDays(now, Math.ceil(months * 30)) };
}

/** 0–100 score from savings rate (40), budget adherence (25), logging consistency (15), saving habit (20). */
export function healthScore({ txs, budgets, goals, categories }, now = new Date()) {
  const active = effectiveTransactions(txs);
  if (active.length < 5) return null;
  const ms = monthSummary(active, now);
  const parts = [];

  let savings = 0;
  if (ms.savingsRate != null) savings = Math.max(0, Math.min(1, ms.savingsRate / 0.2)) * 40;
  parts.push({ label: "Savings rate", score: Math.round(savings), max: 40 });

  let adherence = 15;
  if (budgets.length) {
    const st = budgetStatus(budgets, active, categories, now);
    adherence = (st.reduce((a, b) => a + (b.status === "ok" ? 1 : b.status === "warn" ? 0.5 : 0), 0) / st.length) * 25;
  }
  parts.push({ label: "Budget adherence", score: Math.round(adherence), max: 25 });

  const days = new Set(active.filter((t) => inRange(t, addDays(startOfDay(now), -13), addDays(startOfDay(now), 1))).map((t) => new Date(t.date).toDateString()));
  parts.push({ label: "Consistent logging", score: Math.round(Math.min(1, days.size / 7) * 15), max: 15 });

  const savedRecently = active.some((t) => t.type === "savings" && new Date(t.date) >= addDays(startOfDay(now), -30));
  const habit = savedRecently ? 20 : goals.length ? 6 : 10;
  parts.push({ label: "Saving habit", score: habit, max: 20 });

  const total = parts.reduce((a, p) => a + p.score, 0);
  const label = total >= 80 ? "Excellent" : total >= 60 ? "Good" : total >= 40 ? "Fair" : "Needs attention";
  return { total, label, parts };
}

/** Prioritised, plain-language insights combining every analysis above. */
export function generateInsights({ txs, categories, budgets, goals }, { now = new Date(), fmt = defaultFmt } = {}) {
  const active = effectiveTransactions(txs);
  const items = [];
  items.push(...detectAnomalies(active, categories, { now, fmt }));

  for (const b of budgetStatus(budgets, active, categories, now)) {
    if (b.status === "over") items.push({ id: `b-${b.id}`, tone: "warn", title: `Over budget: ${b.name}`, body: `${fmt(b.spent)} spent of a ${fmt(b.monthlyLimit)} limit (${Math.round(b.pct * 100)}%).` });
    else if (b.status === "warn") items.push({ id: `b-${b.id}`, tone: "warn", title: `${b.name} budget at risk`, body: `At this pace you'll spend about ${fmt(b.projected)} against a ${fmt(b.monthlyLimit)} limit.` });
  }

  const ms = monthSummary(active, now);
  const fc = forecastMonth(active, now);
  if (ms.income > 0 && fc.projected > ms.income) {
    items.push({ id: "fc", tone: "warn", title: "Projected to outspend income", body: `You're on track to spend about ${fmt(fc.projected)} this month against ${fmt(ms.income)} earned.` });
  } else if (fc.spent > 0) {
    items.push({ id: "fc", tone: "info", title: "Month-end forecast", body: `${fmt(fc.spent)} spent so far; about ${fmt(fc.projected)} by month end at your current pace.` });
  }

  if (ms.savingsRate != null) {
    if (ms.savingsRate >= 0.2) items.push({ id: "sr", tone: "good", title: "Strong savings rate", body: `You're keeping ${Math.round(ms.savingsRate * 100)}% of this month's income.` });
    else if (ms.savingsRate < 0.05 && ms.income > 0) items.push({ id: "sr", tone: "warn", title: "Low savings rate", body: `Only ${Math.max(0, Math.round(ms.savingsRate * 100))}% of income is left this month. Aim for 10–20%.` });
  }

  for (const g of goals) {
    const eta = goalEta(g, active, now);
    if (eta.reached) items.push({ id: `g-${g.id}`, tone: "good", title: `Goal reached: ${g.title}`, body: "You hit your target — nice work." });
    else if (eta.date) items.push({ id: `g-${g.id}`, tone: "info", title: `${g.title}: on pace`, body: `At ~${fmt(eta.monthly)}/month you'd reach ${fmt(g.targetAmount)} around ${eta.date.toLocaleDateString(undefined, { month: "short", year: "numeric" })}.` });
  }

  const rank = { warn: 0, good: 1, info: 2 };
  return items.sort((a, b) => rank[a.tone] - rank[b.tone]);
}
