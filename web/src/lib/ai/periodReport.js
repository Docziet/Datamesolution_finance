import { buckets, granularityFor, previousPeriod, inPeriod, pctChange, diffDays, sod } from "../../../../shared/periods.js";
import { effectiveTransactions, txMinor } from "../../../../shared/ledger.js";

const sumTypeMinor = (arr, type) =>
  arr.filter((t) => t.type === type).reduce((a, t) => a + txMinor(t), 0);

export function series(txs, period, gran = granularityFor(period)) {
  const active = effectiveTransactions(txs);
  return buckets(period, gran).map((b) => {
    const rows = active.filter((t) => {
      const d = new Date(t.date);
      return d >= b.start && d < b.end;
    });
    const incM = sumTypeMinor(rows, "income");
    const expM = sumTypeMinor(rows, "expense");
    return { label: b.label, income: incM / 100, expense: expM / 100, net: (incM - expM) / 100 };
  });
}

function breakdown(rows, categories, type) {
  const by = {};
  for (const t of rows) {
    if (t.type !== type) continue;
    const c = categories.find((x) => x.id === t.categoryId);
    const key = c?.id || "none";
    by[key] ||= { name: c?.name || "Uncategorised", color: c?.color || "#94A3B8", totalMinor: 0, count: 0 };
    by[key].totalMinor += txMinor(t);
    by[key].count += 1;
  }
  const list = Object.values(by).sort((a, b) => b.totalMinor - a.totalMinor);
  const totalMinor = list.reduce((a, c) => a + c.totalMinor, 0);
  return list.map((c) => ({
    name: c.name,
    color: c.color,
    total: c.totalMinor / 100,
    totalMinor: c.totalMinor,
    count: c.count,
    pct: totalMinor ? Math.round((c.totalMinor / totalMinor) * 100) : 0,
  }));
}

export function periodReport(txs, categories, period, { gran = "auto", now = new Date() } = {}) {
  const active = effectiveTransactions(txs);
  const prev = previousPeriod(period);
  const cur = active.filter((t) => inPeriod(t.date, period));
  const pre = active.filter((t) => inPeriod(t.date, prev));
  const incomeMinor = sumTypeMinor(cur, "income");
  const expenseMinor = sumTypeMinor(cur, "expense");
  const savingsMinor = sumTypeMinor(cur, "savings");
  const pIncomeMinor = sumTypeMinor(pre, "income");
  const pExpenseMinor = sumTypeMinor(pre, "expense");
  const netMinor = incomeMinor - expenseMinor;
  const income = incomeMinor / 100;
  const expense = expenseMinor / 100;
  const savings = savingsMinor / 100;
  const pIncome = pIncomeMinor / 100;
  const pExpense = pExpenseMinor / 100;
  const net = netMinor / 100;
  const elapsed = Math.max(1, Math.min(period.days, diffDays(period.start, new Date(Math.min(+sod(now) + 86_400_000, +period.end)))));
  const g = granularityFor(period, gran);
  const s = series(active, period, g);
  const peak = [...s].sort((a, b) => b.expense - a.expense)[0];
  const expenseByCategory = breakdown(cur, categories, "expense");
  return {
    period, previous: prev, gran: g, income, expense, savings, net, count: cur.length,
    incomeChangePct: pctChange(incomeMinor, pIncomeMinor),
    expenseChangePct: pctChange(expenseMinor, pExpenseMinor),
    netChangePct: pctChange(netMinor, pIncomeMinor - pExpenseMinor),
    prevIncome: pIncome, prevExpense: pExpense, prevNet: (pIncomeMinor - pExpenseMinor) / 100, prevCount: pre.length,
    savingsRate: incomeMinor > 0 ? netMinor / incomeMinor : null,
    avgDailyExpense: expense / elapsed,
    expenseByCategory,
    incomeByCategory: breakdown(cur, categories, "income"),
    topCategories: expenseByCategory.slice(0, 5),
    series: s,
    peakBucket: peak && peak.expense > 0 ? peak : null,
    biggestExpenses: cur
      .filter((t) => t.type === "expense")
      .sort((a, b) => txMinor(b) - txMinor(a))
      .slice(0, 5),
  };
}
export function narratePeriod(r, fmt) {
  if (!r.count) return `Nothing was logged for ${r.period.label.toLowerCase()}. Add transactions, or pick a different period, and your summary will appear here.`;
  const out = [`You earned ${fmt(r.income)} and spent ${fmt(r.expense)} (${r.period.label}), ${r.net >= 0 ? `leaving ${fmt(r.net)}` : `a shortfall of ${fmt(-r.net)}`}.`];
  if (r.prevCount > 0 && r.expense > 0 && r.expenseChangePct !== 0) out.push(`Spending is ${Math.abs(r.expenseChangePct)}% ${r.expenseChangePct > 0 ? "higher" : "lower"} than the previous period.`);
  if (r.topCategories[0]) out.push(`${r.topCategories[0].name} took the biggest share (${r.topCategories[0].pct}% of spending, ${fmt(r.topCategories[0].total)}).`);
  if (r.savingsRate != null) out.push(`You kept ${Math.round(r.savingsRate * 100)}% of your income.`);
  if (r.savings > 0) out.push(`${fmt(r.savings)} was set aside toward savings.`);
  return out.join(" ");
}
