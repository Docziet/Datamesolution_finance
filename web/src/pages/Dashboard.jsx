import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  BarChart,
  Bar,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import { useAuth } from "../context/AuthContext.jsx";
import { useInstall } from "../context/InstallContext.jsx";
import { useData } from "../lib/store.jsx";
import { detectAnomalies, forecastMonth, generateInsights, healthScore } from "../lib/ai/insights.js";
import { buildDashboardOverview } from "../../../shared/overview.js";
import { buildHistoryPeriodOptions, resolvePeriod } from "../../../shared/periods.js";
import { fmtMinor } from "../../../shared/money.js";
import { toInputDate } from "../lib/dates.js";
import Select from "../components/Select.jsx";
import TransactionForm from "../components/TransactionForm.jsx";
import HealthRing from "../components/HealthRing.jsx";
import InsightList from "../components/InsightList.jsx";
import TxRow from "../components/TxRow.jsx";
import EmptyState from "../components/EmptyState.jsx";
import PromoCarousel from "../components/PromoCarousel.jsx";
import { PageSkeleton } from "../components/Skeleton.jsx";
import { useToast } from "../components/Toast.jsx";
import Icon from "../components/Icon.jsx";
import { ChartTooltip, compactAxisFmt, useChartPalette } from "../components/ChartTooltip.jsx";

export default function Dashboard() {
  const { user } = useAuth();
  const { installed, triggerInstall } = useInstall();
  const toast = useToast();
  const palette = useChartPalette();
  const {
    transactions: txs,
    categories,
    budgets,
    goals,
    businesses,
    personalObligations,
    personalRepayments,
    externalProjects,
    projectEntries,
    personalLedger,
    tables,
    fmt,
    model,
    ready,
    addTransaction,
  } = useData();

  const [nowAnchor] = useState(() => new Date());
  const [scope, setScope] = useState("personal"); // "personal" | "combined" | "business:<id>"
  const [periodId, setPeriodId] = useState("this_month");
  const [customFrom, setCustomFrom] = useState(() => toInputDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)));
  const [customTo, setCustomTo] = useState(() => toInputDate(new Date()));
  const [presetType, setPresetType] = useState(null);

  const periodOptions = useMemo(() => {
    const dates = [
      ...txs.map((t) => t.date),
      ...(tables.sales || []).map((s) => s.date),
      ...(tables.biz_expenses || []).map((e) => e.date),
      ...personalObligations.map((o) => o.issuedDate),
      ...projectEntries.map((e) => e.date),
    ];
    return buildHistoryPeriodOptions(dates, {
      now: nowAnchor,
      includeAllTime: true,
      includeCustom: true,
      extraPresets: [
        { id: "last_30", label: "Last 30 days" },
        { id: "this_quarter", label: "This quarter" },
      ],
    });
  }, [txs, tables.sales, tables.biz_expenses, personalObligations, projectEntries, nowAnchor]);

  const effectiveScope = useMemo(() => {
    if (scope === "combined" && businesses.length === 0) return "personal";
    if (scope.startsWith("business:")) {
      const id = scope.slice("business:".length);
      if (!businesses.some((b) => b.id === id)) return "personal";
    }
    return scope;
  }, [scope, businesses]);

  const period = useMemo(
    () => resolvePeriod(periodId, nowAnchor, { from: customFrom, to: customTo }),
    [periodId, nowAnchor, customFrom, customTo]
  );

  const overview = useMemo(
    () =>
      buildDashboardOverview({
        scope: effectiveScope,
        userCurrency: user?.currency || "NGN",
        period,
        transactions: txs,
        categories,
        budgets,
        personalObligations,
        personalRepayments,
        externalProjects,
        projectEntries,
        businesses,
        tables,
        now: nowAnchor,
      }),
    [
      effectiveScope,
      user?.currency,
      period,
      txs,
      categories,
      budgets,
      personalObligations,
      personalRepayments,
      externalProjects,
      projectEntries,
      businesses,
      tables,
      nowAnchor,
    ]
  );

  const analytics = useMemo(() => {
    const anomalies =
      effectiveScope === "personal" || effectiveScope === "combined"
        ? detectAnomalies(txs, categories, { now: nowAnchor, fmt }).map((item) => ({
            id: item.id,
            kind: "unusual_spending",
            tone: "warn",
            title: item.title,
            amountMinor: null,
            detail: item.body,
            to: "/transactions",
            actionLabel: "Inspect",
          }))
        : [];
    return {
      fc: forecastMonth(txs, nowAnchor),
      insights: generateInsights({ txs, categories, budgets, goals }, { now: nowAnchor, fmt }),
      health: healthScore({ txs, budgets, goals, categories }, nowAnchor),
      anomalies,
    };
  }, [effectiveScope, txs, categories, budgets, goals, nowAnchor, fmt]);

  if (!ready) return <PageSkeleton />;

  const activeCurrency = overview.currency || user?.currency || "NGN";
  const mf = (m) => fmtMinor(m, activeCurrency);
  const chartFmt = (val) => fmtMinor(Math.round((Number(val) || 0) * 100), activeCurrency);
  const cat = (id) => categories.find((c) => c.id === id);
  const allAlerts = [...overview.alerts, ...analytics.anomalies];

  const hasExtendedPersonal =
    personalObligations.length > 0 ||
    externalProjects.length > 0 ||
    personalLedger.borrowedOutstandingMinor > 0 ||
    personalLedger.lentOutstandingMinor > 0 ||
    personalLedger.reimbursementReceivableMinor > 0 ||
    personalLedger.thirdPartyCashHeldMinor > 0;

  const firstBiz = overview.business || businesses[0] || null;
  const bizQuery = firstBiz ? `?ws=${firstBiz.id}` : "";

  function startPersonalQuickEntry(nextType) {
    if (effectiveScope.startsWith("business:")) {
      setScope("personal");
    }
    setPresetType({ type: nextType, seq: Date.now() });
    const el = document.getElementById("quick-add-input");
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    el?.focus({ preventScroll: true });
  }

  const m = overview.metrics;
  const bSum = overview.budgetSummary?.summary || null;
  const rec = overview.customerReceivablesSummary;
  const eightWeekHasActivity = overview.eightWeekTrend.some(
    (w) => w.incomeMinor > 0 || w.expenseMinor > 0
  );
  const topCatSummary = overview.topCategoriesSummary;
  const topCats = topCatSummary?.items || [];

  return (
    <div className="page">
      <div className="dash-scope-bar" aria-label="Workspace and reporting period">
        <div className="dash-scope-bar__meta">
          <span className="eyebrow" style={{ margin: 0 }}>
            {overview.scopeLabel} · {overview.periodLabel}
          </span>
        </div>
        <div className="dash-scope-bar__controls">
          <Select
            value={effectiveScope}
            onChange={(e) => setScope(e.target.value)}
            aria-label="Dashboard workspace scope"
          >
            <option value="personal">Personal Account</option>
            {businesses.map((b) => (
              <option key={b.id} value={`business:${b.id}`}>
                Business: {b.name} ({b.currency})
              </option>
            ))}
            {businesses.length > 0 && (
              <option value="combined">Combined Overview ({businesses.length + 1} workspaces)</option>
            )}
          </Select>
          <Select
            value={periodId}
            onChange={(e) => setPeriodId(e.target.value)}
            aria-label="Dashboard reporting period"
          >
            {periodOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>{opt.label}</option>
            ))}
          </Select>
          {periodId === "custom" && (
            <div className="filters__dates">
              <input
                type="date"
                className="filters__date"
                aria-label="Dashboard from date"
                value={customFrom}
                max={customTo || undefined}
                onChange={(e) => setCustomFrom(e.target.value)}
              />
              <input
                type="date"
                className="filters__date"
                aria-label="Dashboard to date"
                value={customTo}
                min={customFrom || undefined}
                onChange={(e) => setCustomTo(e.target.value)}
              />
            </div>
          )}
        </div>
      </div>

      <section className="hero" aria-label="Financial overview balance">
        <div className="hero__main">
          <p className="eyebrow eyebrow--light">
            {overview.scopeLabel} · {overview.periodLabel}
          </p>
          <h1 className="hero__greet">Hello, {user.name.split(" ")[0]}</h1>
          <p className="hero__label">
            {overview.scopeType === "business"
              ? `${overview.business.name} cash position`
              : overview.scopeType === "combined"
                ? "Combined cash position (Personal + Businesses)"
                : "Own personal cash balance"}
            {overview.scopeType !== "business" && personalLedger.thirdPartyCashHeldMinor > 0
              ? ` · Excludes ${fmtMinor(personalLedger.thirdPartyCashHeldMinor, user?.currency)} held for others`
              : ""}
          </p>
          <p className="hero__value">{mf(m.availableBalanceMinor)}</p>
          <div className="hero__chips">
            <span className="hero-chip hero-chip--income">
              <i>{overview.scopeType === "business" ? "Revenue" : "Income"}</i>
              <b>{mf(m.incomeMinor)}</b>
            </span>
            <span className="hero-chip hero-chip--spent">
              <i>Expenses</i>
              <b>{mf(m.expenseMinor)}</b>
            </span>
            <span className="hero-chip hero-chip--saved">
              <i>Net cash flow</i>
              <b>{mf(m.netCashFlowMinor)}</b>
            </span>
          </div>
          {overview.scopeType === "personal" && (
            <p className="hero__sub" style={{ marginTop: 12 }}>
              <span>
                {overview.personalPeriod.txCount} personal transaction
                {overview.personalPeriod.txCount === 1 ? "" : "s"} in {overview.periodLabel}
              </span>
              <span>Excludes business entries, own-account transfers &amp; loan principal</span>
            </p>
          )}
        </div>
        <div className="hero__actions">
          <button
            type="button"
            className="btn btn--gold btn--lg"
            onClick={() => startPersonalQuickEntry("expense")}
          >
            <Icon name="plus" size={18} stroke={2.6} /> Add transaction
          </button>
          <Link className="btn btn--ghost-dark btn--lg" to="/transactions">
            <Icon name="wallet" size={18} /> Personal Ledger
          </Link>
          <Link className="btn btn--ghost-dark btn--lg" to="/business">
            <Icon name="business" size={18} /> Business Hub
          </Link>
          <Link className="btn btn--ghost-dark btn--lg" to="/coach">
            <Icon name="coach" size={18} /> Ask AI Coach
          </Link>
          {!installed && (
            <button
              type="button"
              className="btn btn--ghost-dark btn--lg mobile-install-cta"
              onClick={triggerInstall}
            >
              <Icon name="download" size={18} /> Install App
            </button>
          )}
        </div>
      </section>

      {rec && rec.businessCount > 0 && (
        <section className="dash-receivables-bar" aria-label="Customer receivables summary">
          <div className="dash-receivables-bar__main">
            <span className="dash-receivables-bar__icon" aria-hidden="true">
              <Icon name="credit" size={16} />
            </span>
            <div className="dash-receivables-bar__copy">
              <span className="dash-receivables-bar__title">
                Customer Receivables
                {overview.scopeType === "business" && overview.business
                  ? ` · ${overview.business.name}`
                  : ""}
              </span>
              <div className="dash-receivables-bar__figures">
                <span>
                  Outstanding:{" "}
                  <strong>{fmtMinor(rec.totalOutstandingMinor, rec.currency)}</strong>
                </span>
                {rec.overdueMinor > 0 && (
                  <span className="dash-receivables-bar__overdue">
                    Overdue: <strong>{fmtMinor(rec.overdueMinor, rec.currency)}</strong>
                  </span>
                )}
                {rec.openCustomerCount > 0 && (
                  <span className="muted-text">
                    {rec.openCustomerCount} customer{rec.openCustomerCount === 1 ? "" : "s"} owing
                  </span>
                )}
                {rec.otherCurrencies.map((oc) => (
                  <span key={oc.currency} className="muted-text">
                    +{fmtMinor(oc.totalOutstandingMinor, oc.currency)} ({oc.currency})
                  </span>
                ))}
              </div>
            </div>
          </div>
          <Link to={rec.targetTo} className="btn btn--ghost btn--small dash-receivables-bar__link">
            View receivables <Icon name="chevronRight" size={14} />
          </Link>
        </section>
      )}

      <section className="quick-actions" aria-label="Quick financial actions">
        <button type="button" className="btn btn--ghost btn--small" onClick={() => startPersonalQuickEntry("income")}>
          <Icon name="arrowDown" size={14} /> Add Income
        </button>
        <button type="button" className="btn btn--ghost btn--small" onClick={() => startPersonalQuickEntry("expense")}>
          <Icon name="arrowUp" size={14} /> Add Expense
        </button>
        <Link to={`/business${bizQuery ? `${bizQuery}&tab=sales` : "?tab=sales"}`} className="btn btn--ghost btn--small">
          <Icon name="business" size={14} /> Record Sale
        </Link>
        <Link to={`/business${bizQuery ? `${bizQuery}&tab=customers` : "?tab=customers"}`} className="btn btn--ghost btn--small">
          <Icon name="users" size={14} /> Add Customer
        </Link>
        <Link
          to={firstBiz ? `/business?ws=${firstBiz.id}&tab=credit` : "/transactions?tab=obligations"}
          className="btn btn--ghost btn--small"
        >
          <Icon name="credit" size={14} /> Record Repayment
        </Link>
        <Link to="/transactions?tab=obligations" className="btn btn--ghost btn--small">
          <Icon name="wallet" size={14} /> Borrowed / Lent
        </Link>
        <Link to="/transactions?tab=projects" className="btn btn--ghost btn--small">
          <Icon name="plus" size={14} /> Reimbursement
        </Link>
        <Link to="/reports" className="btn btn--ghost btn--small">
          <Icon name="reports" size={14} /> View Reports
        </Link>
      </section>

      <div className="two-col two-col--even" style={{ marginTop: 0, marginBottom: 24 }}>
        <section className="panel" aria-label="Eight-week financial trend">
          <div className="panel__head" style={{ flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
            <div>
              <h2 style={{ marginBottom: 2 }}>8-week trend</h2>
              <p className="muted" style={{ margin: 0 }}>{overview.scopeLabel}</p>
            </div>
            {eightWeekHasActivity && (
              <div className="chart-legend" aria-hidden="true">
                <span>
                  <i className="chart-legend__dot" style={{ background: palette.income }} />
                  {overview.scopeType === "business" ? "Revenue" : "Income"}
                </span>
                <span>
                  <i className="chart-legend__dot" style={{ background: palette.expense }} />
                  Expenses
                </span>
              </div>
            )}
          </div>
          {!eightWeekHasActivity ? (
            <EmptyState icon="trend" title="No 8-week activity yet">
              Record income or expenses in {overview.scopeLabel} to see your weekly trend.
            </EmptyState>
          ) : (
            <div className="chart-wrap">
              <ResponsiveContainer>
                <BarChart data={overview.eightWeekTrend} margin={{ left: -4, right: 8, top: 8, bottom: 2 }} barGap={5}>
                  <CartesianGrid stroke={palette.grid} strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="label"
                    stroke={palette.axis}
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    stroke={palette.axis}
                    fontSize={11}
                    width={46}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={compactAxisFmt}
                  />
                  <Tooltip cursor={{ fill: palette.cursor }} content={<ChartTooltip formatter={chartFmt} />} />
                  <Bar
                    dataKey="income"
                    name={overview.scopeType === "business" ? "Revenue" : "Income"}
                    fill={palette.income}
                    radius={[5, 5, 0, 0]}
                    maxBarSize={22}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="expense"
                    name="Expenses"
                    fill={palette.expense}
                    radius={[5, 5, 0, 0]}
                    maxBarSize={22}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="panel top-cats-panel" aria-label="Top categories">
          <div className="panel__head" style={{ flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
            <div>
              <h2 style={{ marginBottom: 2 }}>Top categories</h2>
              <p className="muted" style={{ margin: 0 }}>
                {overview.scopeLabel} · {overview.periodLabel}
                {topCatSummary?.totalExpenseMinor > 0 ? ` · ${mf(topCatSummary.totalExpenseMinor)} spent` : ""}
              </p>
            </div>
            <Link to={overview.scopeType === "business" ? `/business${bizQuery}&tab=expenses` : "/categories"} className="link-small">
              {overview.scopeType === "business" ? "Business expenses" : "Manage categories"}
            </Link>
          </div>
          {topCats.length === 0 ? (
            <div className="top-cats__empty">
              <strong>No categorised spending in {overview.periodLabel}</strong>
              <p className="muted" style={{ margin: "4px 0 0" }}>
                Expenses logged in {overview.scopeLabel} for this period will appear here with amounts and shares.
              </p>
            </div>
          ) : (
            <ul className="top-cats" aria-label="Top spending categories list">
              {topCats.map((c) => (
                <li key={c.id + c.name} className="top-cat-row">
                  <div className="top-cat-row__head">
                    <div className="top-cat-row__label">
                      <i className="dot" style={{ background: c.color }} aria-hidden="true" />
                      <span className="top-cat-row__name">{c.name}</span>
                      <span className="top-cat-row__count">
                        {c.count} {c.count === 1 ? "entry" : "entries"}
                      </span>
                    </div>
                    <div className="top-cat-row__values">
                      <strong>{mf(c.amountMinor)}</strong>
                      <span>{c.pct}%</span>
                    </div>
                  </div>
                  <div className="top-cat-row__track" aria-hidden="true">
                    <div
                      className="top-cat-row__fill"
                      style={{
                        width: `${Math.max(4, Math.min(100, c.pctExact))}%`,
                        background: c.color,
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="two-col two-col--even" style={{ marginTop: 0, marginBottom: 24 }}>
        <section className="panel" aria-label="Financial alerts">
          <div className="panel__head" style={{ marginBottom: 12 }}>
            <h2 style={{ margin: 0 }}>Financial Alerts ({allAlerts.length})</h2>
          </div>
          {allAlerts.length === 0 ? (
            <EmptyState icon="check" title="All clear right now">
              No overdue balances, pending reimbursements, or budget warnings in {overview.scopeLabel}.
            </EmptyState>
          ) : (
            <ul className="alert-list">
              {allAlerts.map((al) => (
                <li key={al.id} className={`alert-row alert-row--${al.tone}`}>
                  <div className="alert-row__main">
                    <strong>{al.title}</strong>
                    <span className="muted-text" style={{ textTransform: "none" }}>{al.detail}</span>
                  </div>
                  <div className="alert-row__right">
                    {al.amountMinor != null && (
                      <b className={al.tone === "danger" ? "text-neg" : ""}>{mf(al.amountMinor)}</b>
                    )}
                    <Link to={al.to} className="btn btn--ghost btn--small">
                      {al.actionLabel}
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {overview.scopeType === "business" ? (
          <section className="panel" aria-label="Business receivables summary">
            <div className="panel__head" style={{ marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>{overview.business.name} · Credit &amp; Loans</h2>
              <Link to={`/business?ws=${overview.business.id}&tab=customers`} className="link-small">
                Open Customers
              </Link>
            </div>
            <div className="budget-dash-metrics">
              <div>
                <span>Credit sales due</span>
                <b>{mf(overview.businessSummary.outstanding.creditMinor)}</b>
              </div>
              <div>
                <span>Cash loans due</span>
                <b>{mf(overview.businessSummary.outstanding.loansMinor)}</b>
              </div>
              <div>
                <span>Overdue balances</span>
                <b className={overview.businessSummary.overdue.minor > 0 ? "text-neg" : ""}>
                  {mf(overview.businessSummary.overdue.minor)}
                </b>
              </div>
              <div>
                <span>Open accounts</span>
                <b>{overview.businessSummary.outstanding.customers} customer(s)</b>
              </div>
            </div>
          </section>
        ) : (
          <section className="panel" aria-label="Monthly budget summary">
            <div className="panel__head" style={{ marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>Monthly Budget Summary</h2>
              <Link to="/budgets" className="link-small">Manage budgets</Link>
            </div>
            {!bSum || bSum.budgetCount === 0 ? (
              <EmptyState icon="budgets" title="No monthly budgets configured">
                Set category limits in Budgets to track percentage consumed and remaining allowance.
              </EmptyState>
            ) : (
              <div>
                <div className="budget-dash-metrics">
                  <div>
                    <span>Monthly Budget</span>
                    <b>{mf(bSum.totalBudgetMinor)}</b>
                  </div>
                  <div>
                    <span>Spent</span>
                    <b>{mf(bSum.totalSpentMinor)}</b>
                  </div>
                  <div>
                    <span>Remaining</span>
                    <b className={bSum.totalRemainingMinor < 0 ? "text-neg" : ""}>
                      {mf(bSum.totalRemainingMinor)}
                    </b>
                  </div>
                  <div>
                    <span>Consumed</span>
                    <b className={bSum.exceedingCount > 0 ? "text-neg" : ""}>
                      {bSum.pctConsumedRounded}%
                    </b>
                  </div>
                </div>
                <div className="bar bar--lg" style={{ marginTop: 14 }}>
                  <div
                    className={`bar__fill bar__fill--${
                      bSum.exceedingCount > 0 ? "over" : bSum.approachingCount > 0 ? "warn" : "ok"
                    }`}
                    style={{ width: `${Math.min(100, bSum.pctConsumed * 100)}%` }}
                  />
                </div>
                <p className="muted" style={{ marginTop: 10 }}>
                  {bSum.exceedingCount} exceeding limit · {bSum.approachingCount} approaching limit · {bSum.onTrackCount} on track
                </p>
              </div>
            )}
          </section>
        )}
      </div>

      <PromoCarousel />

      <section className="panel biz-strip" style={{ marginBottom: 24 }} aria-label="Personal obligations and external funds">
        <div className="panel__head" style={{ flexWrap: "wrap", gap: 10 }}>
          <div>
            <p className="eyebrow">Personal obligations &amp; external funds</p>
            <h2 style={{ marginBottom: 4 }}>
              {hasExtendedPersonal
                ? "Borrowing, lending, reimbursements & held funds"
                : "Keep borrowing, lending, reimbursements & third-party funds separate"}
            </h2>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link to="/transactions?tab=obligations" className="btn btn--ghost btn--small">Borrowing &amp; Lending</Link>
            <Link to="/transactions?tab=projects" className="btn btn--primary btn--small">Projects &amp; Held Funds</Link>
          </div>
        </div>
        {hasExtendedPersonal && (
          <div className="biz-strip__grid">
            <div>
              <span>Own personal cash</span>
              <b>{fmtMinor(personalLedger.userPersonalCashMinor, user?.currency)}</b>
            </div>
            <div>
              <span>You owe (borrowed)</span>
              <b className={personalLedger.borrowedOutstandingMinor > 0 ? "text-neg" : ""}>
                {fmtMinor(personalLedger.borrowedOutstandingMinor, user?.currency)}
              </b>
            </div>
            <div>
              <span>Owed to you (lent + reimbursements)</span>
              <b>{fmtMinor(personalLedger.lentOutstandingMinor + personalLedger.reimbursementReceivableMinor, user?.currency)}</b>
            </div>
            <div>
              <span>Third-party held (not yours)</span>
              <b>{fmtMinor(personalLedger.thirdPartyCashHeldMinor, user?.currency)}</b>
            </div>
          </div>
        )}
      </section>

      {businesses.length > 0 && overview.combinedOverview && (
        <section className="panel biz-strip" style={{ marginBottom: 24 }} aria-label="Business overview strip">
          <div className="panel__head">
            <div>
              <p className="eyebrow">Multi-business snapshot</p>
              <h2 style={{ marginBottom: 4 }}>
                {businesses.length} active workspace{businesses.length === 1 ? "" : "s"} ({overview.periodLabel})
              </h2>
            </div>
            <Link to="/business" className="btn btn--primary btn--small">Open Business Hub</Link>
          </div>
          <div className="biz-strip__grid">
            <div>
              <span>Business profit</span>
              <b>{fmtMinor(overview.combinedOverview.combined.businessProfit, user?.currency)}</b>
            </div>
            <div>
              <span>Outstanding credit &amp; loans</span>
              <b>{fmtMinor(overview.combinedOverview.combined.outstandingCredit, user?.currency)}</b>
            </div>
            <div>
              <span>Overdue receivables</span>
              <b className={overview.combinedOverview.combined.overdue > 0 ? "text-neg" : ""}>
                {fmtMinor(overview.combinedOverview.combined.overdue, user?.currency)}
              </b>
            </div>
            <div>
              <span>Combined cash position</span>
              <b>{fmtMinor(overview.combinedOverview.combined.cash, user?.currency)}</b>
            </div>
          </div>
        </section>
      )}

      <div className="two-col">
        <section className="panel">
          <div className="panel__head">
            <h2>Add personal transaction</h2>
            <Link to="/categories" className="link-small">Manage categories</Link>
          </div>
          <TransactionForm
            categories={categories}
            model={model}
            fmt={fmt}
            presetType={presetType}
            onSubmit={async (f) => {
              await addTransaction(f);
              toast.success("Transaction added");
            }}
          />
        </section>
        <section className="panel">
          <div className="panel__head" style={{ flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
            <h2 style={{ marginBottom: 0 }}>Spending forecast</h2>
            {analytics.fc.spent > 0 && (
              <div className="chart-legend" aria-hidden="true">
                <span><i className="chart-legend__line" style={{ background: palette.expense }} />Spent</span>
                <span><i className="chart-legend__line chart-legend__line--dashed" style={{ borderColor: palette.projected }} />Projected</span>
              </div>
            )}
          </div>
          {analytics.fc.spent === 0 ? (
            <EmptyState icon="trend" title="No spending logged this month yet">
              Add an expense and you'll see where the month is heading.
            </EmptyState>
          ) : (
            <div className="chart-wrap">
              <ResponsiveContainer>
                <ComposedChart data={analytics.fc.series} margin={{ left: -4, right: 10, top: 10, bottom: 2 }}>
                  <defs>
                    <linearGradient id="spendFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={palette.expense} stopOpacity={0.28} />
                      <stop offset="85%" stopColor={palette.expense} stopOpacity={0.03} />
                      <stop offset="100%" stopColor={palette.expense} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke={palette.grid} strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="day"
                    stroke={palette.axis}
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={18}
                  />
                  <YAxis
                    stroke={palette.axis}
                    fontSize={11}
                    width={46}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={compactAxisFmt}
                  />
                  <Tooltip
                    cursor={{ stroke: palette.grid, strokeWidth: 1.5 }}
                    content={<ChartTooltip formatter={fmt} labelFormatter={(d) => `Day ${d}`} />}
                  />
                  <Area
                    type="monotone"
                    dataKey="actual"
                    name="Spent"
                    stroke={palette.expense}
                    strokeWidth={2.75}
                    fill="url(#spendFill)"
                    dot={false}
                    activeDot={{ r: 5, fill: palette.expense, stroke: "var(--white)", strokeWidth: 2 }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="projected"
                    name="Projected"
                    stroke={palette.projected}
                    strokeWidth={2.4}
                    strokeDasharray="6 5"
                    dot={false}
                    activeDot={{ r: 5, fill: palette.projected, stroke: "var(--white)", strokeWidth: 2 }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
          <p className="muted">Projection blends your month-to-date pace with the last 14 days — computed on your device.</p>
        </section>
      </div>

      <div className="two-col two-col--even">
        <section className="panel"><h2>Financial health</h2><HealthRing health={analytics.health} /></section>
        <section className="panel"><h2>Insights</h2><InsightList items={analytics.insights} /></section>
      </div>

      <section className="panel" style={{ marginTop: 24 }}>
        <div className="panel__head"><h2>Recent personal activity</h2><Link to="/transactions" className="link-small">View all</Link></div>
        {txs.length === 0 ? (
          <EmptyState icon="transactions" title="No transactions yet">
            Use the quick add box — try “spent 3500 on lunch yesterday”.
          </EmptyState>
        ) : (
          <ul className="tx-list">
            {txs.slice(0, 6).map((t) => <TxRow key={t.id} tx={t} category={cat(t.categoryId)} fmt={fmt} />)}
          </ul>
        )}
      </section>
    </div>
  );
}
