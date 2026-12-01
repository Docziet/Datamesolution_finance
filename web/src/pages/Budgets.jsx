import { useMemo, useState } from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { useAuth } from "../context/AuthContext.jsx";
import { useData } from "../lib/store.jsx";
import { budgetPeriodReport } from "../../../shared/budgets.js";
import { fmtMinor } from "../../../shared/money.js";
import StatCard from "../components/StatCard.jsx";
import SegmentedTabs from "../components/SegmentedTabs.jsx";
import EmptyState from "../components/EmptyState.jsx";
import Select from "../components/Select.jsx";
import Icon from "../components/Icon.jsx";
import { PageSkeleton } from "../components/Skeleton.jsx";
import { useToast } from "../components/Toast.jsx";
import { ChartTooltip, compactAxisFmt, useChartPalette } from "../components/ChartTooltip.jsx";

const kfmt = (v) => compactAxisFmt(v / 100);

export default function Budgets() {
  const { user } = useAuth();
  const { categories, transactions, budgets, ready, setBudget, deleteBudget } = useData();
  const toast = useToast();
  const palette = useChartPalette();

  const [nowAnchor] = useState(() => new Date());
  const [mode, setMode] = useState("month"); // "month" | "year"
  const [year, setYear] = useState(() => nowAnchor.getFullYear());
  const [month, setMonth] = useState(() => nowAnchor.getMonth()); // 0..11

  const [catId, setCatId] = useState("");
  const [limit, setLimit] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const cur = user?.currency || "NGN";
  const mf = (m) => fmtMinor(m, cur);

  const report = useMemo(
    () =>
      budgetPeriodReport({
        budgets,
        transactions,
        categories,
        mode,
        year,
        month,
        now: nowAnchor,
      }),
    [budgets, transactions, categories, mode, year, month, nowAnchor]
  );

  if (!ready) return <PageSkeleton />;

  const expenseCats = categories.filter((c) => c.type === "expense" && !c.archived);
  const existingBudget = budgets.find((b) => b.categoryId === catId);

  function stepPeriod(dir) {
    if (mode === "year") {
      setYear((y) => y + dir);
      return;
    }
    const next = new Date(year, month + dir, 1);
    setYear(next.getFullYear());
    setMonth(next.getMonth());
  }

  function resetToCurrent() {
    setYear(nowAnchor.getFullYear());
    setMonth(nowAnchor.getMonth());
  }

  const isDefaultPeriod =
    mode === "year"
      ? year === nowAnchor.getFullYear()
      : year === nowAnchor.getFullYear() && month === nowAnchor.getMonth();

  async function handleSaveBudget(e) {
    e.preventDefault();
    if (busy) return;
    const n = Number(limit);
    if (!catId || !n || n <= 0) return setError("Pick a category and a monthly limit above 0.");
    setError("");
    setBusy(true);
    try {
      const name = categories.find((c) => c.id === catId)?.name || "Category";
      await setBudget(catId, n);
      setCatId("");
      setLimit("");
      toast.success(existingBudget ? `Updated monthly budget for ${name}` : `Budget set for ${name}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const { summary, items, monthlyBreakdown } = report;
  const chartRows = monthlyBreakdown.map((m) => ({
    label: m.label,
    budget: m.budgetMinor,
    spent: m.spentMinor,
  }));

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Qualifying expense budgets · {report.periodLabel}</p>
          <h1>Budgets</h1>
        </div>
        <div className="coach-toolbar">
          <SegmentedTabs
            label="Budget reporting period"
            value={mode}
            onChange={setMode}
            options={[
              ["month", "Monthly"],
              ["year", "Yearly"],
            ]}
          />
          <div className="period-stepper">
            <button
              type="button"
              className="btn btn--ghost btn--small"
              aria-label={mode === "year" ? "Previous year" : "Previous month"}
              onClick={() => stepPeriod(-1)}
            >
              <Icon name="chevronLeft" size={16} />
            </button>
            <strong className="period-stepper__label">{report.periodLabel}</strong>
            <button
              type="button"
              className="btn btn--ghost btn--small"
              aria-label={mode === "year" ? "Next year" : "Next month"}
              onClick={() => stepPeriod(1)}
            >
              <Icon name="chevronRight" size={16} />
            </button>
            {!isDefaultPeriod && (
              <button type="button" className="btn btn--ghost btn--small" onClick={resetToCurrent}>
                Current
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="stat-grid">
        <StatCard
          label={mode === "year" ? "Annual Budget" : "Monthly Budget"}
          value={mf(summary.totalBudgetMinor)}
          tone="net"
          icon="budgets"
          hint={`${summary.budgetCount} budgeted categor${summary.budgetCount === 1 ? "y" : "ies"}`}
        />
        <StatCard
          label="Amount Spent"
          value={mf(summary.totalSpentMinor)}
          tone="expense"
          icon="arrowUp"
          hint={`${summary.pctConsumedRounded}% consumed`}
        />
        <StatCard
          label="Remaining Budget"
          value={mf(summary.totalRemainingMinor)}
          tone={summary.totalRemainingMinor < 0 ? "expense" : "income"}
          icon="wallet"
          hint={summary.totalRemainingMinor < 0 ? "Over total budget" : "Available in period"}
        />
        <StatCard
          label="Categories Status"
          value={
            summary.budgetCount === 0
              ? "None"
              : `${summary.exceedingCount} over · ${summary.approachingCount} near`
          }
          tone={summary.exceedingCount > 0 ? "expense" : summary.approachingCount > 0 ? "savings" : "projected"}
          icon="alert"
          hint={
            summary.exceedingCount === 0 && summary.approachingCount === 0 && summary.budgetCount > 0
              ? "All categories on track"
              : `${summary.onTrackCount} on track`
          }
        />
      </div>

      <div className="two-col">
        <section className="panel">
          <h2>{existingBudget ? "Update Monthly Limit" : "Set Category Budget"}</h2>
          <p className="muted" style={{ marginTop: 0, marginBottom: 14 }}>
            Only genuine qualifying expenses count toward limits — transfers, loan repayments, and reversals are excluded automatically.
          </p>
          <form className="tx-form" onSubmit={handleSaveBudget}>
            <label>
              Category
              <Select
                value={catId}
                onChange={(e) => {
                  const id = e.target.value;
                  setCatId(id);
                  const prev = budgets.find((b) => b.categoryId === id);
                  if (prev) {
                    const minor = Number.isSafeInteger(prev.monthlyLimitMinor)
                      ? prev.monthlyLimitMinor
                      : Math.round((Number(prev.monthlyLimit) || 0) * 100);
                    setLimit(String(minor / 100));
                  }
                }}
                aria-label="Budget category"
              >
                <option value="">Choose…</option>
                {expenseCats.map((c) => (
                  <option key={c.id} value={c.id} data-color={c.color}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              Monthly limit
              <input
                type="number"
                step="0.01"
                min="0"
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
                placeholder="0"
              />
            </label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="btn btn--primary" type="submit" disabled={busy}>
              {busy ? "Saving…" : existingBudget ? "Update budget" : "Set budget"}
            </button>
          </form>
        </section>

        <section className="panel">
          <h2>
            {mode === "year" ? `Annual Category Performance (${year})` : `Category Budgets (${report.periodLabel})`}
          </h2>
          {items.length === 0 ? (
            <EmptyState icon="budgets" title="No budgets yet">
              Set a monthly limit for an expense category on the left to track monthly and yearly spending.
            </EmptyState>
          ) : (
            <ul className="budget-list">
              {items.map((b) => (
                <li key={b.id}>
                  <div className="budget__head">
                    <strong>{b.name}</strong>
                    <span className={`pill pill--${b.status}`}>
                      {b.status === "over" ? "Over budget" : b.status === "warn" ? "Approaching limit" : "On track"}
                    </span>
                    <button
                      type="button"
                      className="btn btn--ghost btn--small"
                      onClick={() => {
                        setCatId(b.categoryId);
                        setLimit(String(b.monthlyLimitMinor / 100));
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost btn--small"
                      onClick={async () => {
                        await deleteBudget(b.id);
                        toast.info(`Budget removed for ${b.name}`);
                      }}
                    >
                      Remove
                    </button>
                  </div>
                  <div className="bar bar--lg">
                    <div
                      className={`bar__fill bar__fill--${b.status}`}
                      style={{ width: `${Math.min(100, b.pct * 100)}%` }}
                    />
                  </div>
                  <div className="budget__meta">
                    <span>
                      Spent: <b>{mf(b.spentMinor)}</b> of {mf(b.limitMinor)} ({b.pctRounded}%)
                    </span>
                    <span className={b.remainingMinor < 0 ? "text-neg" : ""}>
                      {b.remainingMinor < 0
                        ? `Exceeded by ${mf(Math.abs(b.remainingMinor))}`
                        : `Remaining: ${mf(b.remainingMinor)}`}
                      {b.projectedMinor != null ? ` · pace → ${mf(b.projectedMinor)}` : ""}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {mode === "year" && items.length > 0 && (
        <section className="panel" style={{ marginTop: 24 }}>
          <div className="panel__head" style={{ flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
            <div>
              <h2 style={{ margin: 0 }}>Monthly Budget Performance ({year})</h2>
              <p className="muted" style={{ margin: "4px 0 0" }}>
                Compare each month against your combined monthly budget. Click any month to inspect its category breakdown.
              </p>
            </div>
            <div className="chart-legend" aria-hidden="true">
              <span><i className="chart-legend__dot" style={{ background: palette.income }} />Budget</span>
              <span><i className="chart-legend__dot" style={{ background: palette.expense }} />Spent</span>
            </div>
          </div>

          <div className="chart-wrap">
            <ResponsiveContainer>
              <BarChart data={chartRows} margin={{ left: -4, right: 10, top: 8, bottom: 2 }}>
                <CartesianGrid stroke={palette.grid} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" stroke={palette.axis} fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke={palette.axis} fontSize={11} width={48} tickLine={false} axisLine={false} tickFormatter={kfmt} />
                <Tooltip cursor={{ fill: palette.cursor }} content={<ChartTooltip formatter={mf} />} />
                <Bar dataKey="budget" name="Budget" fill={palette.income} radius={[5, 5, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                <Bar dataKey="spent" name="Spent" fill={palette.expense} radius={[5, 5, 0, 0]} maxBarSize={18} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="budget-year-grid">
            {monthlyBreakdown.map((m) => (
              <button
                key={m.monthIndex}
                type="button"
                className={`budget-month-tile budget-month-tile--${m.status}`}
                onClick={() => {
                  setMonth(m.monthIndex);
                  setMode("month");
                }}
              >
                <div className="budget-month-tile__top">
                  <strong>{m.label} {year}</strong>
                  <span>{m.pctRounded}%</span>
                </div>
                <div className="bar">
                  <div
                    className={`bar__fill bar__fill--${m.status}`}
                    style={{ width: `${Math.min(100, m.pct * 100)}%` }}
                  />
                </div>
                <div className="budget-month-tile__meta">
                  <span>{mf(m.spentMinor)} / {mf(m.budgetMinor)}</span>
                  {(m.overCount > 0 || m.warnCount > 0) && (
                    <span className={m.overCount > 0 ? "text-neg" : ""}>
                      {m.overCount > 0 ? `${m.overCount} over` : `${m.warnCount} near`}
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
