import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ComposedChart, Area, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { useAuth } from "../context/AuthContext.jsx";
import { useInstall } from "../context/InstallContext.jsx";
import { useData } from "../lib/store.jsx";
import { detectAnomalies, forecastMonth, generateInsights, healthScore } from "../lib/ai/insights.js";
import { buildDashboardOverview } from "../../../shared/overview.js";
import { resolvePeriod } from "../../../shared/periods.js";
import { fmtMinor } from "../../../shared/money.js";
import StatCard from "../components/StatCard.jsx";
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
  const [presetType, setPresetType] = useState(null);

  const effectiveScope = useMemo(() => {
    if (scope === "combined" && businesses.length === 0) return "personal";
    if (scope.startsWith("business:")) {
      const id = scope.slice("business:".length);
      if (!businesses.some((b) => b.id === id)) return "personal";
    }
    return scope;
  }, [scope, businesses]);

  const period = useMemo(() => resolvePeriod(periodId, nowAnchor), [periodId, nowAnchor]);

  const overview = useMemo(
    () =>
      buildDashboardOverview({
        scope: effectiveScope,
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
            <option value="this_week">This week</option>
            <option value="this_month">This month</option>
            <option value="last_30">Last 30 days</option>
            <option value="this_quarter">This quarter</option>
            <option value="this_year">This year</option>
          </Select>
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
        </div>
        <div className="hero__actions">
          <button
            type="button"
            className="btn btn--gold btn--lg"
            onClick={() => startPersonalQuickEntry("expense")}
          >
            <Icon name="plus" size={18} stroke={2.6} /> Add transaction
          </button>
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

      <div className="stat-grid">
        <StatCard
          label={
            overview.scopeType === "business"
              ? `Revenue (${overview.periodLabel})`
              : overview.scopeType === "combined"
                ? `Combined Income (${overview.periodLabel})`
                : `Personal Income (${overview.periodLabel})`
          }
          value={mf(m.incomeMinor)}
          tone="income"
          icon="arrowDown"
          hint={
            overview.scopeType === "business"
              ? `${overview.businessSummary.salesCount} sale(s)`
              : overview.scopeType === "combined"
                ? `${overview.personalPeriod.txCount} personal · ${overview.combinedOverview.businesses.reduce((s, b) => s + b.summary.salesCount, 0)} biz sale(s)`
                : `${overview.personalPeriod.txCount} personal tx(s)`
          }
        />
        <StatCard
          label={
            overview.scopeType === "business"
              ? `Business Expenses (${overview.periodLabel})`
              : overview.scopeType === "combined"
                ? `Combined Expenses (${overview.periodLabel})`
                : `Personal Expenses (${overview.periodLabel})`
          }
          value={mf(m.expenseMinor)}
          tone="expense"
          icon="arrowUp"
          hint={
            bSum && bSum.budgetCount > 0
              ? `Monthly budget: ${bSum.pctConsumedRounded}% used`
              : undefined
          }
        />
        <StatCard
          label={overview.scopeType === "business" ? "Net Profit" : "Net Cash Flow"}
          value={mf(overview.scopeType === "business" ? m.netProfitMinor : m.netCashFlowMinor)}
          tone="net"
          icon="wallet"
          hint={
            overview.scopeType === "business"
              ? `Accounting: ${overview.business.accounting || "accrual"}`
              : overview.personalPeriod.savingsRate != null
                ? `${Math.round(overview.personalPeriod.savingsRate * 100)}% of income kept`
                : undefined
          }
        />
        <StatCard
          label={
            overview.scopeType === "business"
              ? "Customer Receivables"
              : "Receivables & Liabilities"
          }
          value={mf(m.receivablesMinor)}
          tone={m.overdueReceivablesMinor > 0 || m.liabilitiesMinor > 0 ? "savings" : "projected"}
          icon="credit"
          hint={
            overview.scopeType === "business"
              ? `Overdue: ${mf(m.overdueReceivablesMinor)}`
              : `Owe: ${mf(m.liabilitiesMinor)} · Reimb: ${mf(m.reimbursementsMinor)}`
          }
        />
      </div>

      <div className="two-col two-col--even" style={{ marginBottom: 24 }}>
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
