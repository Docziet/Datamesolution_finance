import assert from "node:assert/strict";
import { buildModel, suggestCategory } from "../src/lib/ai/categorize.js";
import { parseQuickEntry } from "../src/lib/ai/parse.js";
import { forecastMonth, detectAnomalies, budgetStatus, healthScore, goalEta, monthSummary } from "../src/lib/ai/insights.js";
import { answerLocally } from "../src/lib/ai/assistant.js";
import { buildWeeklyReport } from "../src/lib/ai/report.js";
import { periodReport, series as reportSeries } from "../src/lib/ai/periodReport.js";
import { monthPeriod } from "../../shared/periods.js";

const now = new Date(2026, 9, 21, 14, 0); // Wed 21 Oct 2026
const cats = [
  { id: "food", name: "Food", type: "expense" }, { id: "transport", name: "Transport", type: "expense" },
  { id: "rent", name: "Rent", type: "expense" }, { id: "salary", name: "Salary", type: "income" },
  { id: "freelance", name: "Freelance", type: "income" },
];
const day = (n, h = 12) => new Date(2026, 9, 21 - n, h).toISOString();
let id = 0;
const T = (type, amount, note, categoryId, daysAgo) => ({ id: `t${id++}`, type, amount, note, categoryId, date: day(daysAgo) });
let ok = 0; const pass = (n) => { console.log(`  ✓ ${n}`); ok++; };
const fmt = (n) => `₦${Math.round(n).toLocaleString()}`;

// --- classifier
let model = buildModel([], cats);
assert.equal(suggestCategory(model, "lunch at the buka", "expense").categoryId, "food");
assert.equal(suggestCategory(model, "uber to school", "expense").categoryId, "transport");
assert.equal(suggestCategory(model, "monthly salary", "income").categoryId, "salary");
assert.equal(suggestCategory(model, "zzzz qqqq", "expense"), null); pass("classifier: seed keywords work on day one");
model = buildModel([T("expense", 500, "mama put special", "food", 1), T("expense", 500, "mama put special", "food", 2)], cats);
assert.equal(suggestCategory(model, "mama put", "expense").categoryId, "food"); pass("classifier: learns the user's own wording");

// regression: with the app's real, larger default category list the suggestion must still be confident
const names = [["Salary","income"],["Freelance","income"],["Gift","income"],["Food","expense"],["Transport","expense"],["Rent","expense"],["Utilities","expense"],["Entertainment","expense"],["Health","expense"],["Education","expense"],["Other","expense"]];
const full = names.map(([name, type]) => ({ id: name.toLowerCase(), name, type }));
const fullModel = buildModel([], full);
for (const [text, want] of [["lunch", "food"], ["uber", "transport"], ["nepa bill", "utilities"], ["pharmacy", "health"], ["tuition", "education"]]) {
  const sug = suggestCategory(fullModel, text, "expense");
  assert.equal(sug.categoryId, want); assert.ok(sug.confidence >= 0.45, `${text}: ${sug.confidence}`);
}
pass("classifier: confident with the full default category list");

// --- natural-language parser
let p = parseQuickEntry("spent 3,500 on lunch yesterday", { model, now });
assert.equal(p.type, "expense"); assert.equal(p.amount, 3500); assert.equal(p.categoryId, "food");
assert.equal(new Date(p.date).getDate(), 20); assert.match(p.note, /lunch/i); pass("parser: expense + category + yesterday");
p = parseQuickEntry("received 250k salary", { model, now });
assert.equal(p.type, "income"); assert.equal(p.amount, 250000); assert.equal(p.categoryId, "salary"); pass("parser: income with 'k' suffix");
p = parseQuickEntry("saved 5000 for laptop on monday", { model, now });
assert.equal(p.type, "savings"); assert.equal(p.amount, 5000); assert.equal(new Date(p.date).getDate(), 19); pass("parser: savings + weekday");
p = parseQuickEntry("₦1,200 uber 3 days ago", { model, now });
assert.equal(p.amount, 1200); assert.equal(p.categoryId, "transport"); assert.equal(new Date(p.date).getDate(), 18); pass("parser: naira sign + 'N days ago'");
assert.equal(parseQuickEntry("hello there", { model, now }), null); pass("parser: returns null without an amount");

// --- insights
const hist = [];
for (let d = 7; d < 90; d += 5) hist.push(T("expense", 1000 + (d % 3) * 100, "lunch", "food", d));
const base = [...hist, T("income", 200000, "salary", "salary", 10), T("expense", 40000, "dinner party", "food", 1), T("expense", 50000, "rent", "rent", 8)];
const an = detectAnomalies(base, cats, { now, fmt });
assert.ok(an.some((a) => /Unusually large/.test(a.title))); pass("anomaly: flags a purchase far above the usual");
assert.equal(detectAnomalies(hist, cats, { now, fmt }).length, 0); pass("anomaly: quiet when spending is normal");

const f = forecastMonth(base, now);
assert.ok(f.projected >= f.spent && f.series.length === 31 && f.series[20].actual != null && f.series[25].projected != null); pass("forecast: projection and chart series");

const bs = budgetStatus([{ id: "b1", categoryId: "food", monthlyLimit: 30000 }], base, cats, now)[0];
assert.equal(bs.status, "over"); pass("budget: detects an exceeded budget");

const h = healthScore({ txs: base, budgets: [], goals: [], categories: cats }, now);
assert.ok(h.total >= 0 && h.total <= 100 && h.parts.length === 4); pass("health score within 0–100");
assert.equal(healthScore({ txs: [], budgets: [], goals: [], categories: cats }, now), null); pass("health score needs enough data");

const eta = goalEta({ targetAmount: 100000, currentAmount: 10000 }, [T("savings", 30000, "", null, 20)], now);
assert.ok(eta.date && Math.round(eta.monthly) === 10000); pass("goal ETA from saving pace");

// --- offline assistant
const data = { txs: base, categories: cats, budgets: [], goals: [] };
assert.match(answerLocally("how much did I spend on food this month?", data, { now, fmt }), /₦/); pass("assistant: spend by category");
assert.match(answerLocally("will I overspend this month?", data, { now, fmt }), /month end/); pass("assistant: forecast intent");
assert.match(answerLocally("what's my biggest expense", data, { now, fmt }), /50,000|40,000/); pass("assistant: biggest expense");
assert.match(answerLocally("blah", data, { now, fmt }), /I can answer/); pass("assistant: graceful fallback");

// --- weekly report
const r = buildWeeklyReport(base, cats, now);
assert.ok(r.expense >= 40000 && r.topCategories[0]); pass("weekly report computed on-device");

// --- periodReport: minor-unit accuracy & exclusion of reversed / cancelled transactions
const pMonth = monthPeriod(now, 0);
const mixedTxs = [
  { id: "p1", type: "income", amount: 100.1, amountMinor: 10010, categoryId: "salary", note: "Bonus 1", date: day(2) },
  { id: "p2", type: "income", amount: 200.2, amountMinor: 20020, categoryId: "salary", note: "Bonus 2", date: day(1) },
  { id: "p3", type: "expense", amount: 50.1, amountMinor: 5010, categoryId: "food", note: "Market", date: day(1) },
  // Reversed pair + cancelled transaction should be excluded from periodReport & series
  { id: "p4", type: "expense", amount: 999, amountMinor: 99900, categoryId: "food", note: "Mistake", date: day(1) },
  { id: "p5", type: "expense", amount: 999, amountMinor: 99900, categoryId: "food", note: "Reversal", date: day(1), reversalOf: "p4" },
  { id: "p6", type: "income", amount: 500, amountMinor: 50000, categoryId: "salary", note: "Void", date: day(1), cancelled: 1 },
];
const pr = periodReport(mixedTxs, cats, pMonth, { now });
assert.equal(pr.income, 300.3);
assert.equal(pr.expense, 50.1);
assert.equal(pr.net, 250.2);
assert.equal(pr.count, 3);
const serTotalExp = Math.round(reportSeries(mixedTxs, pMonth, "day").reduce((s, x) => s + x.expense, 0) * 100);
assert.equal(serTotalExp, 5010);
pass("periodReport uses minor units and excludes reversed/cancelled entries");

import { buildAiContext } from "../src/lib/ai/assistant.js";

const mockDebt = {
  currency: "NGN",
  totalOwedToMeMinor: 6500000,
  totalIOweMinor: 1500000,
  netDebtPositionMinor: 5000000,
  overdueOwedToMeMinor: 4000000,
  overdueIOweMinor: 0,
  byWorkspace: [{ workspaceName: "Main Shop", receivableMinor: 6500000, payableMinor: 0 }],
  contacts: [
    { displayName: "Adeyemi Stores", receivableMinor: 6500000, overdueReceivableMinor: 4000000, payableMinor: 1500000, overduePayableMinor: 0, totalOverdueMinor: 4000000, maxDaysOverdue: 12, workspaces: ["Main Shop"] },
  ],
};
assert.match(answerLocally("who owes me the most?", { ...data, unifiedDebt: mockDebt }, { now, fmt }), /Adeyemi Stores/);
assert.match(answerLocally("how much am I owed?", { ...data, unifiedDebt: mockDebt }, { now, fmt }), /65,000/);
const ctxWithDebt = buildAiContext({ ...data, unifiedDebt: mockDebt }, { now, currency: "NGN" });
assert.equal(ctxWithDebt.debtPosition.totalOwedToMe, 65000);
assert.equal(ctxWithDebt.debtPosition.netDebtPosition, 50000);
pass("assistant answers cross-workspace debt queries and includes debtPosition in AI context");

console.log(`\n${ok} checks passed`);
