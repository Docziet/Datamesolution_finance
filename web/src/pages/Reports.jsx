import { useMemo, useState } from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell } from "recharts";
import { useData } from "../lib/store.jsx";
import { periodReport, narratePeriod, series } from "../lib/ai/periodReport.js";
import { transactionsCSV, downloadText } from "../lib/csv.js";
import { resolvePeriod, weekPeriod, monthPeriod, addDays, inPeriod } from "../../../shared/periods.js";
import StatCard from "../components/StatCard.jsx";
import EmptyState from "../components/EmptyState.jsx";
import PeriodPicker from "../components/PeriodPicker.jsx";
import SegmentedTabs from "../components/SegmentedTabs.jsx";
import { PageSkeleton } from "../components/Skeleton.jsx";
import { useToast } from "../components/Toast.jsx";
import Icon from "../components/Icon.jsx";
import { ChartTooltip, compactAxisFmt, useChartPalette } from "../components/ChartTooltip.jsx";

const TITLES = { week: "Weekly summary", month: "Monthly summary", range: "Period insights" };

export default function Reports() {
  const { transactions, categories, fmt, ready } = useData();
  const toast = useToast();
  const palette = useChartPalette();
  const [view, setView] = useState("week");
  const [ref, setRef] = useState(new Date());
  const [range, setRange] = useState({ preset: "last_30", from: "", to: "", gran: "auto" });
  const period = useMemo(() => (view === "week" ? weekPeriod(ref, 0) : view === "month" ? monthPeriod(ref, 0) : resolvePeriod(range.preset, new Date(), range)), [view, ref, range]);
  const r = useMemo(() => periodReport(transactions, categories, period, { gran: view === "range" ? range.gran : "auto" }), [transactions, categories, period, view, range.gran]);
  const trend = useMemo(() => {
    if (view === "week") return series(transactions, { start: addDays(period.start, -49), end: period.end, days: 56 }, "week");
    if (view === "month") return series(transactions, { start: monthPeriod(ref, -5).start, end: period.end, days: 180 }, "month");
    return r.series;
  }, [view, transactions, period, ref, r.series]);
  if (!ready) return <PageSkeleton />;
  const shift = (n) => setRef(view === "week" ? addDays(ref, n * 7) : new Date(ref.getFullYear(), ref.getMonth() + n, 1));
  const trendTitle = view === "week" ? "8-week trend" : view === "month" ? "6-month trend" : "Income vs expenses over time";
  const comparing = view === "range" ? "the previous period" : view === "week" ? "last week" : "last month";
  function exportPeriod() {
    const rows = transactions.filter((t) => inPeriod(t.date, period));
    downloadText(`datamesolution-finance-report-${period.start.toISOString().slice(0, 10)}-to-${addDays(period.end, -1).toISOString().slice(0, 10)}.csv`, transactionsCSV(rows, categories));
    toast.success(`Exported ${rows.length} transaction${rows.length === 1 ? "" : "s"} for ${period.label}`);
  }
  return (
    <div className="page">
      <div className="page__header">
        <div><p className="eyebrow">Reports &amp; insights</p><h1>{TITLES[view]}</h1></div>
        <SegmentedTabs label="Report view" value={view} onChange={setView} options={[["week", "Weekly"], ["month", "Monthly"], ["range", "Custom range"]]} />
      </div>
      {view !== "range" ? (
        <div className="week-nav no-print" style={{ marginBottom: 20 }}>
          <button className="btn btn--ghost btn--small" onClick={() => shift(-1)}>← Previous</button>
          <span className="week-nav__label">{period.label}</span>
          <button className="btn btn--ghost btn--small" onClick={() => shift(1)}>Next →</button>
          <button className="btn btn--ghost btn--small" onClick={exportPeriod}><Icon name="download" size={14} /> Export CSV</button>
          <button className="btn btn--ghost btn--small" onClick={() => window.print()}>Print / PDF</button>
        </div>
      ) : (
        <div className="panel period-panel" style={{ marginBottom: 20 }}>
          <PeriodPicker value={range} onChange={setRange} />
          <div className="week-nav no-print">
            <span className="week-nav__label">{period.label} · {period.days} day{period.days === 1 ? "" : "s"}</span>
            <button className="btn btn--ghost btn--small" onClick={exportPeriod}><Icon name="download" size={14} /> Export CSV</button>
            <button className="btn btn--ghost btn--small" onClick={() => window.print()}>Print / PDF</button>
          </div>
        </div>
      )}
      <section className="panel narrative"><h2>Summary</h2><p>{narratePeriod(r, fmt)}</p><p className="muted">Generated on your device from your own data — available offline.</p></section>
      <div className="stat-grid" style={{ marginTop: 24 }}>
        <StatCard label="Income" value={fmt(r.income)} changePct={r.incomeChangePct} tone="income" icon="arrowDown" compare={comparing} />
        <StatCard label="Expenses" value={fmt(r.expense)} changePct={r.expenseChangePct} tone="expense" icon="arrowUp" compare={comparing} invert />
        <StatCard label="Net" value={fmt(r.net)} changePct={r.netChangePct} tone="net" icon="wallet" compare={comparing} />
        <StatCard label="Transactions" value={r.count} tone="projected" icon="transactions" hint={view === "range" ? `${fmt(r.avgDailyExpense)} average spend per day` : undefined} />
      </div>
      <div className="two-col two-col--even">
        <section className="panel"><h2>Top spending categories</h2>
          {r.topCategories.length === 0 ? <EmptyState icon="reports" title="No expenses in this period">Spending by category will appear here.</EmptyState> : (
            <div className="chart-wrap">
              <ResponsiveContainer>
                <BarChart data={r.topCategories} layout="vertical" margin={{ left: 4, right: 14, top: 6, bottom: 2 }}>
                  <CartesianGrid stroke={palette.grid} strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" stroke={palette.axis} fontSize={11} tickLine={false} axisLine={false} tickFormatter={compactAxisFmt} />
                  <YAxis type="category" dataKey="name" stroke={palette.axis} fontSize={12} width={98} tickLine={false} axisLine={false} />
                  <Tooltip cursor={{ fill: palette.cursor }} content={<ChartTooltip formatter={fmt} showPct />} />
                  <Bar
                    dataKey="total"
                    name="Spent"
                    barSize={18}
                    radius={[0, 7, 7, 0]}
                    background={{ fill: palette.track, radius: 7 }}
                    isAnimationActive={false}
                  >
                    {r.topCategories.map((c) => <Cell key={c.name} fill={c.color || palette.brand} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
        <section className="panel">
          <div className="panel__head" style={{ flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
            <h2 style={{ marginBottom: 0 }}>{trendTitle}</h2>
            <div className="chart-legend" aria-hidden="true">
              <span><i className="chart-legend__dot" style={{ background: palette.income }} />Income</span>
              <span><i className="chart-legend__dot" style={{ background: palette.expense }} />Expenses</span>
            </div>
          </div>
          <div className="chart-wrap">
            <ResponsiveContainer>
              <BarChart data={trend} margin={{ left: -4, right: 8, top: 8, bottom: 2 }} barGap={6}>
                <defs>
                  <linearGradient id="repIncomeGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#22c55e" />
                    <stop offset="100%" stopColor="#15803d" />
                  </linearGradient>
                  <linearGradient id="repExpenseGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f87171" />
                    <stop offset="100%" stopColor="#dc2626" />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke={palette.grid} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" stroke={palette.axis} fontSize={11} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                <YAxis stroke={palette.axis} fontSize={11} width={46} tickLine={false} axisLine={false} tickFormatter={compactAxisFmt} />
                <Tooltip cursor={{ fill: palette.cursor }} content={<ChartTooltip formatter={fmt} />} />
                <Bar dataKey="income" name="Income" fill="url(#repIncomeGrad)" radius={[6, 6, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                <Bar dataKey="expense" name="Expenses" fill="url(#repExpenseGrad)" radius={[6, 6, 0, 0]} maxBarSize={24} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>
      {view !== "week" && (
        <div className="two-col two-col--even">
          <section className="panel"><h2>Where your money went</h2>
            {r.expenseByCategory.length === 0 ? <EmptyState icon="budgets" title="No spending to break down">Add expenses to see their share by category.</EmptyState> : (
              <div className="donut">
                <div className="donut__chart">
                  <ResponsiveContainer>
                    <PieChart>
                      <Pie
                        data={r.expenseByCategory}
                        dataKey="total"
                        nameKey="name"
                        innerRadius={60}
                        outerRadius={92}
                        paddingAngle={3}
                        cornerRadius={5}
                        stroke={palette.donutStroke}
                        strokeWidth={2}
                        isAnimationActive={false}
                      >
                        {r.expenseByCategory.map((c) => <Cell key={c.name} fill={c.color} />)}
                      </Pie>
                      <Tooltip content={<ChartTooltip formatter={fmt} showPct />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="donut__center" aria-hidden="true">
                    <span>Total spent</span>
                    <b>{compactAxisFmt(r.expense)}</b>
                  </div>
                </div>
                <ul className="donut__legend">
                  {r.expenseByCategory.slice(0, 7).map((c) => (
                    <li key={c.name}>
                      <i className="dot" style={{ background: c.color }} />
                      <span>{c.name}</span>
                      <b>{c.pct}%</b>
                      <em>{fmt(c.total)}</em>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
          <section className="panel"><h2>Highlights</h2>
            <ul className="highlights">
              <li><span>Average spend per day</span><b>{fmt(r.avgDailyExpense)}</b></li><li><span>Savings rate</span><b>{r.savingsRate == null ? "—" : `${Math.round(r.savingsRate * 100)}%`}</b></li>
              <li><span>Set aside for savings</span><b>{fmt(r.savings)}</b></li><li><span>Heaviest {r.gran}</span><b>{r.peakBucket ? `${r.peakBucket.label} · ${fmt(r.peakBucket.expense)}` : "—"}</b></li>
              <li><span>Previous period</span><b>{fmt(r.prevIncome)} in · {fmt(r.prevExpense)} out</b></li>
            </ul>
            <h3 className="subhead">Biggest expenses</h3>
            {r.biggestExpenses.length === 0 ? <p className="muted">None in this period.</p> : <ul className="highlights">{r.biggestExpenses.map((t) => <li key={t.id}><span>{t.note || categories.find((c) => c.id === t.categoryId)?.name || "Expense"} <small>{new Date(t.date).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</small></span><b>{fmt(t.amount)}</b></li>)}</ul>}
          </section>
        </div>
      )}
    </div>
  );
}
