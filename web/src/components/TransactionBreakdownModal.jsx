import { useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fmtMinor } from "../../../shared/money.js";
import { buildTransactionBreakdown } from "../../../shared/phase1.js";
import { ChartTooltip, compactAxisFmt, useChartPalette } from "./ChartTooltip.jsx";
import EmptyState from "./EmptyState.jsx";
import Icon from "./Icon.jsx";

export default function TransactionBreakdownModal({
  transactions = [],
  categories = [],
  period,
  periodLabel = "",
  scopeLabel = "Personal Account",
  currency = "NGN",
  onClose,
}) {
  const palette = useChartPalette();
  const mf = (m) => fmtMinor(m, currency);
  const chartFmt = (val) => fmtMinor(Math.round((Number(val) || 0) * 100), currency);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const data = useMemo(
    () => buildTransactionBreakdown({ transactions, categories, period, currency, scopeLabel }),
    [transactions, categories, period, currency, scopeLabel]
  );

  const catOf = (id) => categories.find((c) => c.id === id);

  return (
    <div
      className="modal-backdrop modal-backdrop--sheet-mobile"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        className="modal-card tx-breakdown-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tx-breakdown-title"
      >
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="modal-card__head">
          <div>
            <p className="eyebrow" style={{ marginBottom: 2 }}>
              Transaction Breakdown &amp; Insights · {scopeLabel}
            </p>
            <h2 id="tx-breakdown-title" style={{ margin: 0 }}>{periodLabel || "Selected period"}</h2>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <Link to="/transactions" className="btn btn--primary btn--small" onClick={onClose}>
              Open Ledger
            </Link>
            <button type="button" className="btn btn--ghost btn--small" aria-label="Close transaction breakdown" onClick={onClose}>
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>

        <div className="txb-metrics">
          <div>
            <span>Transactions</span>
            <strong className="tabular-nums">{data.count}</strong>
            <small>{data.incomeCount} in · {data.expenseCount} out</small>
          </div>
          <div>
            <span>Total Income</span>
            <strong className="text-pos tabular-nums">{mf(data.incomeMinor)}</strong>
            {data.prevComparison && (
              <small>Prior: {mf(data.prevComparison.incomeMinor)}</small>
            )}
          </div>
          <div>
            <span>Total Expenses</span>
            <strong className="text-neg tabular-nums">{mf(data.expenseMinor)}</strong>
            {data.prevComparison && (
              <small>Prior: {mf(data.prevComparison.expenseMinor)}</small>
            )}
          </div>
          <div>
            <span>Total Volume</span>
            <strong className="tabular-nums">{mf(data.totalVolumeMinor)}</strong>
            <small>Avg: {mf(data.avgTxMinor)} / entry</small>
          </div>
        </div>

        {data.insights.length > 0 && (
          <div className="txb-section">
            <p className="eyebrow" style={{ marginBottom: 8 }}>Data-grounded insights</p>
            <div className="txb-insights">
              {data.insights.map((ins, i) => (
                <div key={i} className={`txb-insight txb-insight--${ins.tone}`}>
                  <strong>{ins.title}</strong>
                  <span>{ins.detail}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {data.trend.length > 0 ? (
          <div className="txb-section">
            <p className="eyebrow" style={{ marginBottom: 8 }}>Daily activity trend</p>
            <div style={{ height: 190 }}>
              <ResponsiveContainer>
                <BarChart data={data.trend} margin={{ left: -8, right: 6, top: 6, bottom: 0 }} barGap={4}>
                  <CartesianGrid stroke={palette.grid} strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" stroke={palette.axis} fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke={palette.axis} fontSize={11} width={44} tickLine={false} axisLine={false} tickFormatter={compactAxisFmt} />
                  <Tooltip cursor={{ fill: palette.cursor }} content={<ChartTooltip formatter={chartFmt} />} />
                  <Bar dataKey="income" name="Income" fill={palette.income} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                  <Bar dataKey="expense" name="Expenses" fill={palette.expense} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : (
          <EmptyState compact icon="trend" title="No transactions in this period">
            Add income or expenses to view daily trends, category shares, and comparisons.
          </EmptyState>
        )}

        <div className="txb-grid">
          <div className="txb-section">
            <p className="eyebrow" style={{ marginBottom: 8 }}>Categories</p>
            {data.topCategories.length === 0 ? (
              <p className="muted-text" style={{ margin: 0 }}>No categorised expenses.</p>
            ) : (
              <ul className="top-cats">
                {data.topCategories.slice(0, 5).map((c) => (
                  <li key={c.id} className="top-cat-row">
                    <div className="top-cat-row__head">
                      <div className="top-cat-row__label">
                        <i className="dot" style={{ background: c.color }} />
                        <span className="top-cat-row__name">{c.name}</span>
                        <span className="top-cat-row__count">{c.count}</span>
                      </div>
                      <div className="top-cat-row__values">
                        <strong>{mf(c.amountMinor)}</strong>
                        <span>{c.pct}%</span>
                      </div>
                    </div>
                    <div className="top-cat-row__track">
                      <div className="top-cat-row__fill" style={{ width: `${Math.max(4, c.pct)}%`, background: c.color }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="txb-section">
            <p className="eyebrow" style={{ marginBottom: 8 }}>Payment channels</p>
            {data.channels.length === 0 ? (
              <p className="muted-text" style={{ margin: 0 }}>No payment channel data yet.</p>
            ) : (
              <div className="txb-channels">
                {data.channels.map((ch) => (
                  <div key={ch.channel} className="txb-channel-row">
                    <span>{ch.channel} <small className="muted-text">({ch.count})</small></span>
                    <strong>{mf(ch.amountMinor)} · {ch.pct}%</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {data.recent.length > 0 && (
          <div className="txb-section">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <p className="eyebrow" style={{ margin: 0 }}>Recent in period</p>
              <Link to="/transactions" className="link-small" onClick={onClose}>View full ledger →</Link>
            </div>
            <div className="txb-recent">
              {data.recent.slice(0, 6).map((t) => {
                const c = catOf(t.categoryId);
                const minor = Number.isSafeInteger(t.amountMinor) ? t.amountMinor : Math.round((Number(t.amount) || 0) * 100);
                return (
                  <div key={t.id} className="txb-recent-row">
                    <div>
                      <strong>{t.note || c?.name || t.type}</strong>
                      <small className="muted-text">
                        {new Date(t.date).toLocaleDateString()} · {c?.name || "Uncategorised"}
                      </small>
                    </div>
                    <b className={`tabular-nums ${t.type === "income" ? "text-pos" : "text-neg"}`}>
                      {t.type === "income" ? "+" : "-"}{mf(minor)}
                    </b>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
