import { useEffect, useMemo, useRef, useState } from "react";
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
import { useData } from "../lib/store.jsx";
import { detectAnomalies, forecastMonth, generateInsights, healthScore } from "../lib/ai/insights.js";
import { buildDashboardOverview } from "../../../shared/overview.js";
import { buildHistoryPeriodOptions, resolvePeriod } from "../../../shared/periods.js";
import { fmtMinor } from "../../../shared/money.js";
import { toInputDate } from "../lib/dates.js";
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
import InsightShareModal, { ShareCardButton } from "../components/InsightShareModal.jsx";
import OnboardingChecklist from "../components/OnboardingChecklist.jsx";
import PersonalizeFocusCard from "../components/PersonalizeFocusCard.jsx";
import { loadUserFocus } from "../../../shared/personalization.js";
import SectionHubPopup from "../components/SectionHubPopup.jsx";
import TransactionBreakdownModal from "../components/TransactionBreakdownModal.jsx";
import OpeningBalanceModal from "../components/OpeningBalanceModal.jsx";

export default function Dashboard() {
  const { user } = useAuth();
  const toast = useToast();
  const palette = useChartPalette();
  const {
    transactions: txs,
    categories,
    budgets,
    budgetPeriods = [],
    goals,
    businesses,
    personalObligations,
    personalRepayments,
    externalProjects,
    projectEntries,
    personalLedger,
    unifiedDebt,
    tables,
    fmt,
    model,
    ready,
    addTransaction,
    deleteTransaction,
    restoreTransaction,
  } = useData();

  const [nowAnchor] = useState(() => new Date());
  const [scope, setScope] = useState("personal"); // "personal" | "combined" | "business:<id>"
  const [periodId, setPeriodId] = useState("this_month");
  const [customFrom, setCustomFrom] = useState(() => toInputDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)));
  const [customTo, setCustomTo] = useState(() => toInputDate(new Date()));
  const [presetType, setPresetType] = useState(null);
  const [shareCard, setShareCard] = useState(null);
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const [balanceModalOpen, setBalanceModalOpen] = useState(false);
  const [openPopover, setOpenPopover] = useState(null); // null | "scope" | "period"
  const [focusOverride, setFocusOverride] = useState(null);
  const focusState =
    focusOverride && focusOverride.userId === user?.id
      ? focusOverride.state
      : loadUserFocus(user?.id);
  const setFocusState = (next) => setFocusOverride({ userId: user?.id, state: next });
  const popoverRef = useRef(null);

  async function handleDeleteTx(tx) {
    await deleteTransaction(tx.id);
    toast.info("Transaction deleted", {
      action: { label: "Undo", onClick: () => restoreTransaction(tx.id) },
    });
  }

  useEffect(() => {
    if (!openPopover) return undefined;
    const onDown = (e) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target)) setOpenPopover(null);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpenPopover(null);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [openPopover]);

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

  const goalMilestone = (() => {
    const activeGoals = goals || [];
    if (!activeGoals.length) return null;
    const totalTarget = activeGoals.reduce(
      (s, g) => s + (Number.isSafeInteger(g.targetAmountMinor) ? g.targetAmountMinor : Math.round((Number(g.targetAmount) || 0) * 100)),
      0
    );
    const totalCurrent = activeGoals.reduce(
      (s, g) => s + (Number.isSafeInteger(g.currentAmountMinor) ? g.currentAmountMinor : Math.round((Number(g.currentAmount) || 0) * 100)),
      0
    );
    const pct = totalTarget > 0 ? Math.min(100, Math.round((totalCurrent / totalTarget) * 100)) : 0;
    const completedCount = activeGoals.filter((g) => {
      const tgt = Number.isSafeInteger(g.targetAmountMinor) ? g.targetAmountMinor : Math.round((Number(g.targetAmount) || 0) * 100);
      const curG = Number.isSafeInteger(g.currentAmountMinor) ? g.currentAmountMinor : Math.round((Number(g.currentAmount) || 0) * 100);
      return tgt > 0 && curG >= tgt;
    }).length;
    return { count: activeGoals.length, totalTarget, totalCurrent, pct, completedCount };
  })();

  return (
    <div className="page">
      <header className="dash-header dash-header--compact" aria-label="Workspace and reporting period">
        <div>
          <h1 className="dash-header__title">
            {(() => {
              const hr = nowAnchor.getHours();
              const sal = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
              return `${sal}, ${user.name.split(" ")[0]}`;
            })()}
          </h1>
          <div className="dash-inline-selectors" ref={popoverRef}>
            <div className="dash-inline-wrap">
              <button
                type="button"
                className={`dash-inline-trigger ${openPopover === "scope" ? "is-open" : ""}`}
                aria-haspopup="listbox"
                aria-expanded={openPopover === "scope"}
                onClick={() => setOpenPopover((p) => (p === "scope" ? null : "scope"))}
              >
                <Icon name="wallet" size={13} />
                <span>{overview.scopeLabel}</span>
                <Icon name="chevronDown" size={13} />
              </button>
              {openPopover === "scope" && (
                <div className="dash-inline-popover" role="listbox" aria-label="Select account scope">
                  <button
                    type="button"
                    role="option"
                    aria-selected={effectiveScope === "personal"}
                    className={`dash-inline-opt ${effectiveScope === "personal" ? "is-active" : ""}`}
                    onClick={() => {
                      setScope("personal");
                      setOpenPopover(null);
                    }}
                  >
                    Personal Account
                  </button>
                  {businesses.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      role="option"
                      aria-selected={effectiveScope === `business:${b.id}`}
                      className={`dash-inline-opt ${effectiveScope === `business:${b.id}` ? "is-active" : ""}`}
                      onClick={() => {
                        setScope(`business:${b.id}`);
                        setOpenPopover(null);
                      }}
                    >
                      {b.name} ({b.currency})
                    </button>
                  ))}
                  {businesses.length > 0 && (
                    <button
                      type="button"
                      role="option"
                      aria-selected={effectiveScope === "combined"}
                      className={`dash-inline-opt ${effectiveScope === "combined" ? "is-active" : ""}`}
                      onClick={() => {
                        setScope("combined");
                        setOpenPopover(null);
                      }}
                    >
                      Combined Overview ({businesses.length + 1})
                    </button>
                  )}
                </div>
              )}
            </div>

            <span className="dash-inline-sep" aria-hidden="true">·</span>

            <div className="dash-inline-wrap">
              <button
                type="button"
                className={`dash-inline-trigger ${openPopover === "period" ? "is-open" : ""}`}
                aria-haspopup="listbox"
                aria-expanded={openPopover === "period"}
                onClick={() => setOpenPopover((p) => (p === "period" ? null : "period"))}
              >
                <Icon name="calendar" size={13} />
                <span>{overview.periodLabel}</span>
                <Icon name="chevronDown" size={13} />
              </button>
              {openPopover === "period" && (
                <div className="dash-inline-popover dash-inline-popover--right" role="listbox" aria-label="Select period">
                  {periodOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="option"
                      aria-selected={periodId === opt.id}
                      className={`dash-inline-opt ${periodId === opt.id ? "is-active" : ""}`}
                      onClick={() => {
                        setPeriodId(opt.id);
                        if (opt.id !== "custom") setOpenPopover(null);
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {periodId === "custom" && (
              <div className="dash-inline-dates">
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
      </header>

      {(() => {
        const isPersonal = overview.scopeType === "personal";
        const showNetFlowHero = isPersonal && !m.hasOpeningBalance && m.availableBalanceMinor < 0;
        const heldMinor = overview.scopeType !== "business" ? personalLedger.thirdPartyCashHeldMinor : 0;
        const heroLabel = showNetFlowHero
          ? `Net cash flow · ${overview.periodLabel}`
          : overview.scopeType === "business"
            ? `${overview.business.name} cash position`
            : overview.scopeType === "combined"
              ? "Combined cash position"
              : "Available personal balance";
        const heroValueMinor = showNetFlowHero ? m.netCashFlowMinor : m.availableBalanceMinor;
        const heroValueText =
          showNetFlowHero && heroValueMinor > 0 ? `+${mf(heroValueMinor)}` : mf(heroValueMinor);

        return (
          <section className="hero" aria-label="Financial overview balance">
            <div className="hero__top">
              <div className="hero__main">
                <p className="hero__label">{heroLabel}</p>
                <p className="hero__value tabular-nums">{heroValueText}</p>
                <div className="hero__meta-row">
                  {isPersonal && (
                    <button
                      type="button"
                      className="hero__summary-trigger"
                      onClick={() => setBreakdownOpen(true)}
                    >
                      {overview.personalPeriod.txCount} {overview.personalPeriod.txCount === 1 ? "entry" : "entries"}
                      {showNetFlowHero ? "" : ` in ${overview.periodLabel}`} · View breakdown →
                    </button>
                  )}
                  {isPersonal && (
                    <button
                      type="button"
                      className={`hero__inline-action${showNetFlowHero ? " is-emphasized" : ""}`}
                      onClick={() => setBalanceModalOpen(true)}
                    >
                      {showNetFlowHero || !m.hasOpeningBalance ? "Set starting balance" : "Calibrate balance"}
                    </button>
                  )}
                  {heldMinor > 0 && (
                    <Link to="/transactions?tab=projects" className="hero__held-link">
                      {fmtMinor(heldMinor, user?.currency)} held for others →
                    </Link>
                  )}
                </div>
              </div>
              <div className="hero__primary-actions" role="group" aria-label="Primary actions">
                <button
                  type="button"
                  className="hero-action-btn hero-action-btn--primary"
                  onClick={() => startPersonalQuickEntry("expense")}
                >
                  <Icon name="plus" size={18} stroke={2.4} />
                  <span>Add Transaction</span>
                </button>
                <div className="hero__secondary-actions">
                  <Link to="/transactions" className="hero-action-btn hero-action-btn--secondary">
                    <Icon name="transactions" size={15} />
                    <span>Ledger</span>
                  </Link>
                  <Link to="/business" className="hero-action-btn hero-action-btn--secondary">
                    <Icon name="business" size={15} />
                    <span>Business</span>
                  </Link>
                </div>
              </div>
            </div>

            <button
              type="button"
              className="hero__chips hero__chips--interactive"
              onClick={() => setBreakdownOpen(true)}
              aria-label="Open interactive transaction summary and breakdown"
            >
              <span className="hero-chip hero-chip--income">
                <i>{overview.scopeType === "business" ? "Revenue" : "Income"}</i>
                <b className="tabular-nums">{mf(m.incomeMinor)}</b>
              </span>
              <span className="hero-chip hero-chip--spent">
                <i>Expenses</i>
                <b className="tabular-nums">{mf(m.expenseMinor)}</b>
              </span>
              {showNetFlowHero ? (
                <span className="hero-chip hero-chip--saved">
                  <i>Saved</i>
                  <b className="tabular-nums">{mf(overview.personalPeriod.savingsMinor || 0)}</b>
                </span>
              ) : (
                <span className="hero-chip hero-chip--saved">
                  <i>Net cash flow</i>
                  <b className="tabular-nums">{mf(m.netCashFlowMinor)}</b>
                </span>
              )}
            </button>
          </section>
        );
      })()}

      <PersonalizeFocusCard
        userId={user?.id}
        focusState={focusState}
        onFocusChange={setFocusState}
        hasBusinesses={businesses.length > 0}
        hasVowFunds={externalProjects.some((p) => p.kind === "vow_fund")}
      />

      <OnboardingChecklist
        user={user}
        txCount={txs.length}
        budgetCount={budgets.length}
        budgetPeriodCount={budgetPeriods.length}
        goalCount={goals.length}
        projectCount={externalProjects.length}
        businessCount={businesses.length}
        obligationCount={personalObligations.length}
        focusIds={focusState.selectedIds}
        aiConversationCount={(tables.ai_conversations || []).filter((c) => !c.deleted).length}
        onAddTransaction={() => startPersonalQuickEntry("expense")}
      />

      {rec && rec.businessCount > 0 && (() => {
        const recTotal = Math.max(0, rec.totalOutstandingMinor || 0);
        const recOverdue = Math.min(recTotal, Math.max(0, rec.overdueMinor || 0));
        const recOnTime = Math.max(0, recTotal - recOverdue);
        const recOnTimePct = recTotal > 0 ? Math.round((recOnTime / recTotal) * 100) : 100;
        const recOverduePct = recTotal > 0 ? Math.max(0, 100 - recOnTimePct) : 0;
        const hasOverdue = recOverdue > 0;
        return (
          <section
            className={`dash-receivables-bar${hasOverdue ? " is-overdue" : ""}`}
            aria-label="Customer receivables summary"
          >
            <div className="dash-receivables-bar__top">
              <div className="dash-receivables-bar__heading">
                <span className="dash-receivables-bar__icon" aria-hidden="true">
                  <Icon name="credit" size={18} />
                </span>
                <div className="dash-receivables-bar__titles">
                  <span className="dash-receivables-bar__title">
                    Customer Receivables
                    {overview.scopeType === "business" && overview.business
                      ? ` · ${overview.business.name}`
                      : ""}
                  </span>
                  <span className="dash-receivables-bar__subtitle">
                    {hasOverdue
                      ? `${recOverduePct}% of open receivables are past due`
                      : recTotal > 0
                        ? "All active receivables are currently on schedule"
                        : "No overdue customer balances right now"}
                  </span>
                </div>
              </div>
              <Link to={rec.targetTo} className="dash-receivables-bar__link">
                View receivables <Icon name="chevronRight" size={14} />
              </Link>
            </div>

            <div className="recv-metrics-grid">
              <div className="recv-metric">
                <span className="recv-metric__label">Total Outstanding</span>
                <strong className="recv-metric__value">{fmtMinor(rec.totalOutstandingMinor, rec.currency)}</strong>
              </div>
              <div className={`recv-metric${hasOverdue ? " recv-metric--overdue" : " recv-metric--healthy"}`}>
                <span className="recv-metric__label">
                  {hasOverdue && <span className="recv-live-dot" aria-hidden="true" />}
                  Overdue Balance
                </span>
                <strong className="recv-metric__value">
                  {hasOverdue ? fmtMinor(rec.overdueMinor, rec.currency) : "None"}
                </strong>
              </div>
              <div className="recv-metric">
                <span className="recv-metric__label">Open Accounts</span>
                <strong className="recv-metric__value">
                  {rec.openCustomerCount} customer{rec.openCustomerCount === 1 ? "" : "s"}
                </strong>
              </div>
              {rec.otherCurrencies.slice(0, 1).map((oc) => (
                <div key={oc.currency} className="recv-metric">
                  <span className="recv-metric__label">Also in {oc.currency}</span>
                  <strong className="recv-metric__value">{fmtMinor(oc.totalOutstandingMinor, oc.currency)}</strong>
                </div>
              ))}
            </div>

            {recTotal > 0 && (
              <div className="recv-meter" aria-hidden="true">
                <div className="recv-meter__track">
                  {recOnTime > 0 && (
                    <div className="recv-meter__seg recv-meter__seg--ontime" style={{ width: `${recOnTimePct}%` }} />
                  )}
                  {recOverdue > 0 && (
                    <div className="recv-meter__seg recv-meter__seg--overdue" style={{ width: `${recOverduePct}%` }} />
                  )}
                </div>
                <div className="recv-meter__legend">
                  <span className="recv-meter__legend-item">
                    <i className="recv-meter__swatch recv-meter__swatch--ontime" />
                    Current <strong>{recOnTimePct}%</strong> ({fmtMinor(recOnTime, rec.currency)})
                  </span>
                  {hasOverdue && (
                    <span className="recv-meter__legend-item">
                      <i className="recv-meter__swatch recv-meter__swatch--overdue" />
                      Overdue <strong>{recOverduePct}%</strong>
                    </span>
                  )}
                  {rec.otherCurrencies.length > 1 && (
                    <span className="muted-text">
                      +{rec.otherCurrencies.length - 1} more currenc{rec.otherCurrencies.length - 1 === 1 ? "y" : "ies"}
                    </span>
                  )}
                </div>
              </div>
            )}
          </section>
        );
      })()}

      <section className="dash-quick-bar" aria-label="Quick financial actions">
        <SectionHubPopup
          hideActiveState
          eyebrow="Shortcuts & actions"
          title="Quick Financial Actions"
          summaryTitle="Record & explore"
          summarySubtitle="Income, expenses, sales, repayments & reports"
          triggerLabel="Quick Actions"
          triggerIcon="plus"
          triggerVariant="primary"
          items={[
            { id: "income", label: "Add Income", description: "Record money received into personal account", icon: "arrowDown", tone: "income", onClick: () => startPersonalQuickEntry("income") },
            { id: "expense", label: "Add Expense", description: "Log a personal bill or everyday spending", icon: "arrowUp", tone: "expense", onClick: () => startPersonalQuickEntry("expense") },
            { id: "sale", label: "Record Sale", description: "Add a cash or credit sale in your business", icon: "business", tone: "savings", to: `/business${bizQuery ? `${bizQuery}&tab=sales` : "?tab=sales"}` },
            { id: "repay", label: "Record Repayment", description: "Collect money owed or settle a loan", icon: "credit", tone: "loan", to: firstBiz ? `/business?ws=${firstBiz.id}&tab=credit` : "/transactions?tab=obligations" },
            { id: "summary", label: "Transaction Breakdown", description: "Inspect category mix & cash flow details", icon: "trend", tone: "repayment", onClick: () => setBreakdownOpen(true) },
            { id: "reports", label: "Open Reports", description: "Weekly, monthly & yearly financial statements", icon: "reports", tone: "held", to: "/reports" },
          ]}
        />
      </section>

      <p className="dash-section-label dash-section-label--first">Trends &amp; spending</p>
      <div className="dash-grid-analytics">
        <section className="panel" aria-label="Eight-week financial trend">
          <div className="panel__head" style={{ flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
            <div>
              <h2 style={{ marginBottom: 2 }}>8-week trend</h2>
              <p className="muted" style={{ margin: 0 }}>{overview.scopeLabel}</p>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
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
              {eightWeekHasActivity && (
                <ShareCardButton
                  ariaLabel="Share 8-week trend card"
                  onClick={() => {
                    const incTotal = overview.eightWeekTrend.reduce((s, w) => s + (w.incomeMinor || 0), 0);
                    const expTotal = overview.eightWeekTrend.reduce((s, w) => s + (w.expenseMinor || 0), 0);
                    const incLabel = overview.scopeType === "business" ? "Revenue" : "Income";
                    setShareCard({
                      eyebrow: "Weekly Trend",
                      title: "8-Week Trend",
                      subtitle: `${overview.scopeLabel} cash flow snapshot`,
                      workspaceName: overview.scopeLabel,
                      periodLabel: "Last 8 weeks",
                      metrics: [
                        { label: `Total ${incLabel}`, value: mf(incTotal), tone: "pos" },
                        { label: "Total Expenses", value: mf(expTotal), tone: "neg" },
                        { label: "Net Flow", value: mf(incTotal - expTotal), tone: incTotal - expTotal >= 0 ? "pos" : "neg" },
                      ],
                      chartMode: "bar",
                      seriesLabels: [incLabel, "Expenses"],
                      chartSeries: overview.eightWeekTrend.map((w) => ({
                        label: w.label,
                        a: w.income,
                        b: w.expense,
                      })),
                    });
                  }}
                />
              )}
            </div>
          </div>
          {!eightWeekHasActivity ? (
            <EmptyState
              compact
              icon="trend"
              title="No 8-week activity yet"
              action={
                <button type="button" className="btn btn--primary btn--small" onClick={() => startPersonalQuickEntry("expense")}>
                  <Icon name="plus" size={14} /> Log first entry
                </button>
              }
            >
              Record income or expenses in {overview.scopeLabel} to unlock your weekly trend.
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
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <Link to={overview.scopeType === "business" ? `/business${bizQuery}&tab=expenses` : "/categories"} className="link-small">
                {overview.scopeType === "business" ? "Business expenses" : "Manage categories"}
              </Link>
              {topCats.length > 0 && (
                <ShareCardButton
                  compact
                  ariaLabel="Share top categories card"
                  onClick={() =>
                    setShareCard({
                      eyebrow: "Spending Breakdown",
                      title: "Top Spending Categories",
                      subtitle: `${overview.scopeLabel} · ${overview.periodLabel}`,
                      workspaceName: overview.scopeLabel,
                      periodLabel: overview.periodLabel,
                      metrics: [
                        { label: "Total Spent", value: mf(topCatSummary?.totalExpenseMinor || 0), tone: "neg" },
                        { label: "Categories", value: String(topCats.length) },
                      ],
                      bars: topCats.slice(0, 6).map((c) => ({
                        label: c.name,
                        value: mf(c.amountMinor),
                        pct: c.pct,
                        color: c.color,
                      })),
                    })
                  }
                />
              )}
            </div>
          </div>
          {topCats.length === 0 ? (
            <EmptyState
              compact
              icon="tag"
              title={`No spending in ${overview.periodLabel}`}
              action={
                <button type="button" className="btn btn--ghost btn--small" onClick={() => startPersonalQuickEntry("expense")}>
                  <Icon name="plus" size={14} /> Add expense
                </button>
              }
            >
              Categorised expenses in {overview.scopeLabel} will appear here with amounts and shares.
            </EmptyState>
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

      <p className="dash-section-label">Alerts &amp; budget</p>
      <div className="dash-grid-split">
        <section className="panel" aria-label="Financial alerts">
          <div className="panel__head" style={{ marginBottom: 12 }}>
            <h2 style={{ margin: 0 }}>Financial Alerts ({allAlerts.length})</h2>
            <ShareCardButton
              ariaLabel="Share financial alerts card"
              onClick={() =>
                setShareCard({
                  eyebrow: "Financial Alerts",
                  title: allAlerts.length ? `${allAlerts.length} Active Alert${allAlerts.length === 1 ? "" : "s"}` : "All Clear Right Now",
                  subtitle: overview.scopeLabel,
                  workspaceName: overview.scopeLabel,
                  periodLabel: overview.periodLabel,
                  bullets: allAlerts.length
                    ? allAlerts.slice(0, 6).map((al) => ({
                        title: al.title,
                        detail: [al.detail, al.amountMinor != null ? mf(al.amountMinor) : null].filter(Boolean).join(" · "),
                        tone: al.tone,
                      }))
                    : [{ title: "Healthy standing", detail: "No overdue balances, pending reimbursements, or budget warnings.", tone: "good" }],
                })
              }
            />
          </div>
          {allAlerts.length === 0 ? (
            <EmptyState icon="check" title="All clear right now">
              No overdue balances, pending reimbursements, or budget warnings in {overview.scopeLabel}.
            </EmptyState>
          ) : (
            <ul className="alert-list">
              {allAlerts.map((al) => (
                <li key={al.id} className={`alert-row alert-row--${al.tone}`}>
                  <div className="alert-row__left">
                    <span className="alert-row__dot" aria-hidden="true" />
                    <div className="alert-row__main">
                      <strong>{al.title}</strong>
                      <span className="muted-text" style={{ textTransform: "none" }}>{al.detail}</span>
                    </div>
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
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Link to={`/business?ws=${overview.business.id}&tab=customers`} className="link-small">
                  Open Customers
                </Link>
                <ShareCardButton
                  compact
                  ariaLabel="Share business credit and loans card"
                  onClick={() =>
                    setShareCard({
                      eyebrow: "Business Credit",
                      title: `${overview.business.name} · Credit & Loans`,
                      workspaceName: overview.business.name,
                      periodLabel: overview.periodLabel,
                      metrics: [
                        { label: "Credit Sales Due", value: mf(overview.businessSummary.outstanding.creditMinor) },
                        { label: "Cash Loans Due", value: mf(overview.businessSummary.outstanding.loansMinor) },
                        { label: "Overdue Balances", value: mf(overview.businessSummary.overdue.minor), tone: overview.businessSummary.overdue.minor > 0 ? "neg" : "pos" },
                        { label: "Open Accounts", value: `${overview.businessSummary.outstanding.customers} customer(s)` },
                      ],
                    })
                  }
                />
              </div>
            </div>
            {(() => {
              const crMinor = Math.max(0, overview.businessSummary.outstanding.creditMinor || 0);
              const lnMinor = Math.max(0, overview.businessSummary.outstanding.loansMinor || 0);
              const totMinor = crMinor + lnMinor;
              const crPct = totMinor > 0 ? Math.round((crMinor / totMinor) * 100) : 0;
              const lnPct = totMinor > 0 ? Math.max(0, 100 - crPct) : 0;
              const odMinor = Math.max(0, overview.businessSummary.overdue.minor || 0);
              return (
                <>
                  {totMinor > 0 && (
                    <div className="recv-meter" style={{ marginBottom: 14 }}>
                      <div className="recv-meter__track">
                        {crMinor > 0 && <div className="recv-meter__seg recv-meter__seg--credit" style={{ width: `${crPct}%` }} />}
                        {lnMinor > 0 && <div className="recv-meter__seg recv-meter__seg--loans" style={{ width: `${lnPct}%` }} />}
                      </div>
                      <div className="recv-meter__legend">
                        <span className="recv-meter__legend-item">
                          <i className="recv-meter__swatch recv-meter__swatch--credit" />
                          Credit sales <strong>{crPct}%</strong>
                        </span>
                        <span className="recv-meter__legend-item">
                          <i className="recv-meter__swatch recv-meter__swatch--loans" />
                          Cash loans <strong>{lnPct}%</strong>
                        </span>
                      </div>
                    </div>
                  )}
                  <div className="dash-metrics-hairline">
                    <div>
                      <span>Credit sales due</span>
                      <b>{mf(crMinor)}</b>
                    </div>
                    <div>
                      <span>Cash loans due</span>
                      <b>{mf(lnMinor)}</b>
                    </div>
                    <div className={odMinor > 0 ? "recv-metric--overdue" : ""}>
                      <span className="recv-inline-label">
                        {odMinor > 0 && <span className="recv-live-dot" aria-hidden="true" />}
                        Overdue balances
                      </span>
                      <b className={odMinor > 0 ? "text-neg" : "text-pos"}>
                        {mf(odMinor)}
                      </b>
                    </div>
                    <div>
                      <span>Open accounts</span>
                      <b>{overview.businessSummary.outstanding.customers} customer(s)</b>
                    </div>
                  </div>
                </>
              );
            })()}
          </section>
        ) : (
          <section className="panel" aria-label="Monthly budget summary">
            <div className="panel__head" style={{ marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>Monthly Budget Summary</h2>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Link to="/budgets" className="link-small">Manage budgets</Link>
                {bSum && bSum.budgetCount > 0 && (
                  <ShareCardButton
                    compact
                    ariaLabel="Share monthly budget summary card"
                    onClick={() =>
                      setShareCard({
                        eyebrow: "Monthly Budget",
                        title: "Monthly Budget Summary",
                        subtitle: `${bSum.exceedingCount} exceeding · ${bSum.approachingCount} approaching · ${bSum.onTrackCount} on track`,
                        workspaceName: overview.scopeLabel,
                        periodLabel: overview.periodLabel,
                        metrics: [
                          { label: "Monthly Budget", value: mf(bSum.totalBudgetMinor) },
                          { label: "Spent", value: mf(bSum.totalSpentMinor), tone: bSum.exceedingCount > 0 ? "neg" : "default" },
                          { label: "Remaining", value: mf(bSum.totalRemainingMinor), tone: bSum.totalRemainingMinor < 0 ? "neg" : "pos" },
                          { label: "Consumed", value: `${bSum.pctConsumedRounded}%`, tone: bSum.exceedingCount > 0 ? "neg" : bSum.approachingCount > 0 ? "warn" : "pos" },
                        ],
                        bars: [
                          {
                            label: "Overall budget consumed",
                            value: `${mf(bSum.totalSpentMinor)} / ${mf(bSum.totalBudgetMinor)}`,
                            pct: Math.min(100, bSum.pctConsumedRounded),
                            color: bSum.exceedingCount > 0 ? "#ef4444" : bSum.approachingCount > 0 ? "#f5b800" : "#22c55e",
                          },
                        ],
                      })
                    }
                  />
                )}
              </div>
            </div>
            {!bSum || bSum.budgetCount === 0 ? (
              <EmptyState
                compact
                icon="budgets"
                title="No monthly budgets configured"
                action={
                  <Link to="/budgets?setup=1" className="btn btn--primary btn--small">
                    Set up budget
                  </Link>
                }
              >
                Set category limits to track percentage consumed and remaining allowance.
              </EmptyState>
            ) : (
              <div>
                <div className="dash-metrics-hairline">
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

      <p className="dash-section-label">Debts &amp; workspaces</p>
      <section className="panel biz-strip" style={{ marginBottom: 22 }} aria-label="My Money Owed and unified debt position">
        <div className="panel__head" style={{ flexWrap: "wrap", gap: 10, marginBottom: ((unifiedDebt?.totalOwedToMeMinor || 0) + (personalLedger.reimbursementReceivableMinor || 0) === 0 && (unifiedDebt?.totalIOweMinor || 0) === 0 && !hasExtendedPersonal) ? 0 : 14 }}>
          <div>
            <p className="eyebrow">Unified Debt Hub</p>
            <h2 style={{ marginBottom: 4 }}>My Money Owed — Cross-Workspace Position</h2>
            {((unifiedDebt?.totalOwedToMeMinor || 0) + (personalLedger.reimbursementReceivableMinor || 0) === 0 && (unifiedDebt?.totalIOweMinor || 0) === 0 && !hasExtendedPersonal) && (
              <p className="muted" style={{ margin: 0 }}>
                No open receivables, loans, or held funds right now. Track personal or business debts across every workspace here.
              </p>
            )}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <Link to="/owed" className="btn btn--primary btn--small">Open My Money Owed</Link>
            <Link to="/transactions?tab=obligations" className="btn btn--ghost btn--small">Loans &amp; Debts</Link>
            <ShareCardButton
              compact
              ariaLabel="Share money owed position card"
              onClick={() => {
                const openContacts = (unifiedDebt?.contacts || []).filter((c) => c.openCount > 0).slice(0, 3);
                const totalOwed = (unifiedDebt?.totalOwedToMeMinor || 0) + (personalLedger.reimbursementReceivableMinor || 0);
                setShareCard({
                  eyebrow: "Unified Debt Hub",
                  title: "My Money Owed Position",
                  subtitle: "Cross-workspace receivables and obligations",
                  workspaceName: overview.scopeLabel,
                  periodLabel: overview.periodLabel,
                  metrics: [
                    { label: "Owed to Me", value: fmtMinor(totalOwed, user?.currency), tone: "pos" },
                    { label: "Total I Owe", value: fmtMinor(unifiedDebt?.totalIOweMinor || 0, user?.currency), tone: (unifiedDebt?.totalIOweMinor || 0) > 0 ? "neg" : "default" },
                    { label: "Net Position", value: fmtMinor(unifiedDebt?.netDebtPositionMinor || 0, user?.currency), tone: (unifiedDebt?.netDebtPositionMinor || 0) >= 0 ? "pos" : "neg" },
                  ],
                  bullets: openContacts.map((c) => ({
                    title: c.displayName,
                    detail: `Owed to me: ${fmtMinor(c.receivableMinor, user?.currency)} · I owe: ${fmtMinor(c.payableMinor, user?.currency)}${c.totalOverdueMinor > 0 ? ` · Overdue ${fmtMinor(c.totalOverdueMinor, user?.currency)}` : ""}`,
                    tone: c.totalOverdueMinor > 0 ? "danger" : "info",
                  })),
                });
              }}
            />
          </div>
        </div>

        {((unifiedDebt?.totalOwedToMeMinor || 0) + (personalLedger.reimbursementReceivableMinor || 0) > 0 || (unifiedDebt?.totalIOweMinor || 0) > 0 || hasExtendedPersonal) && (
          <div className="dash-strip-open" style={{ marginBottom: 14 }}>
            <div className="dash-strip-tile--pos">
              <span>Total Owed to Me (Receivables)</span>
              <strong className="text-pos">
                {fmtMinor((unifiedDebt?.totalOwedToMeMinor || 0) + (personalLedger.reimbursementReceivableMinor || 0), user?.currency)}
              </strong>
            </div>
            <div className="dash-strip-tile--neg">
              <span>Total I Owe (Personal + Business)</span>
              <strong className={(unifiedDebt?.totalIOweMinor || 0) > 0 ? "text-neg" : ""}>
                {fmtMinor(unifiedDebt?.totalIOweMinor || 0, user?.currency)}
              </strong>
            </div>
            <div className="dash-strip-tile--net">
              <span>Net Debt Position</span>
              <strong className={(unifiedDebt?.netDebtPositionMinor || 0) >= 0 ? "text-pos" : "text-neg"}>
                {fmtMinor(unifiedDebt?.netDebtPositionMinor || 0, user?.currency)}
              </strong>
            </div>
          </div>
        )}

        {(unifiedDebt?.contacts || []).filter((c) => c.openCount > 0).length > 0 && (
          <div className="owed-list">
            {(unifiedDebt.contacts || [])
              .filter((c) => c.openCount > 0)
              .slice(0, 3)
              .map((c) => (
                <div key={c.id} className="owed-contact-row">
                  <div className="owed-contact-row__main">
                    <Link to={`/contacts/${encodeURIComponent(c.id)}`} className="owed-contact-row__name">
                      {c.displayName}
                    </Link>
                    <div className="ledger-meta-line">
                      <span>{c.workspaces?.join(", ") || "Personal Account"}</span>
                      {c.totalOverdueMinor > 0 && (
                        <>
                          <span className="ledger-meta-sep">·</span>
                          <span className="text-neg"><strong>Overdue {fmtMinor(c.totalOverdueMinor, user?.currency)}</strong></span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="owed-contact-row__figures">
                    <div>
                      <small>Owed to Me</small>
                      <strong className={c.receivableMinor > 0 ? "text-pos" : ""}>{fmtMinor(c.receivableMinor, user?.currency)}</strong>
                    </div>
                    <div>
                      <small>I Owe</small>
                      <strong className={c.payableMinor > 0 ? "text-neg" : ""}>{fmtMinor(c.payableMinor, user?.currency)}</strong>
                    </div>
                  </div>
                </div>
              ))}
          </div>
        )}

        {hasExtendedPersonal && (
          <div className="ledger-meta-line" style={{ marginTop: 10 }}>
            <span>Own personal cash: <strong>{fmtMinor(personalLedger.userPersonalCashMinor, user?.currency)}</strong></span>
            {personalLedger.thirdPartyCashHeldMinor > 0 && (
              <>
                <span className="ledger-meta-sep">·</span>
                <span>Third-party held (excluded from net worth): <strong>{fmtMinor(personalLedger.thirdPartyCashHeldMinor, user?.currency)}</strong></span>
              </>
            )}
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
          <div className="dash-strip-open">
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

      <p className="dash-section-label">Quick record &amp; forecast</p>
      <div className="dash-grid-record">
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
            onOpenBalanceModal={() => setBalanceModalOpen(true)}
            onSubmit={async (f) => {
              await addTransaction(f);
              toast.success("Transaction added");
            }}
          />
        </section>
        <section className="panel">
          <div className="panel__head" style={{ flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
            <h2 style={{ marginBottom: 0 }}>Spending forecast</h2>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              {analytics.fc.spent > 0 && (
                <div className="chart-legend" aria-hidden="true">
                  <span><i className="chart-legend__line" style={{ background: palette.expense }} />Spent</span>
                  <span><i className="chart-legend__line chart-legend__line--dashed" style={{ borderColor: palette.projected }} />Projected</span>
                </div>
              )}
              {analytics.fc.spent > 0 && (
                <ShareCardButton
                  ariaLabel="Share spending forecast card"
                  onClick={() =>
                    setShareCard({
                      eyebrow: "Forecast",
                      title: "Month-End Spending Forecast",
                      subtitle: "Blends month-to-date pace with the last 14 days",
                      workspaceName: "Personal",
                      periodLabel: nowAnchor.toLocaleDateString("en-GB", { month: "long", year: "numeric" }),
                      metrics: [
                        { label: "Spent to Date", value: fmt(analytics.fc.spent) },
                        { label: "Projected Month-End", value: fmt(analytics.fc.projected), tone: "warn" },
                        { label: "Days Remaining", value: String(analytics.fc.daysLeft) },
                      ],
                      chartMode: "line",
                      seriesLabels: ["Spent", "Projected"],
                      chartSeries: analytics.fc.series.map((p) => ({
                        label: `D${p.day}`,
                        a: p.actual,
                        b: p.projected,
                      })),
                    })
                  }
                />
              )}
            </div>
          </div>
          {analytics.fc.spent === 0 ? (
            <EmptyState
              compact
              icon="trend"
              title="No spending logged this month yet"
              action={
                <button type="button" className="btn btn--ghost btn--small" onClick={() => startPersonalQuickEntry("expense")}>
                  <Icon name="plus" size={14} /> Log an expense
                </button>
              }
            >
              Add an expense and you&apos;ll see where the month is heading.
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

      <p className="dash-section-label">Health &amp; milestones</p>
      <div className="dash-grid-split">
        <section className="panel">
          <div className="panel__head" style={{ marginBottom: 12 }}>
            <h2 style={{ margin: 0 }}>Financial health</h2>
            {analytics.health && (
              <ShareCardButton
                ariaLabel="Share financial health score card"
                onClick={() =>
                  setShareCard({
                    eyebrow: "Health Score",
                    title: "Financial Health",
                    subtitle: `${analytics.health.total}/100 · ${analytics.health.label}`,
                    workspaceName: "Personal",
                    periodLabel: nowAnchor.toLocaleDateString("en-GB", { month: "long", year: "numeric" }),
                    metrics: [
                      {
                        label: "Overall Score",
                        value: `${analytics.health.total} / 100`,
                        tone: analytics.health.total >= 80 ? "pos" : analytics.health.total >= 40 ? "warn" : "neg",
                      },
                      { label: "Rating", value: analytics.health.label },
                    ],
                    bars: analytics.health.parts.map((p) => ({
                      label: p.label,
                      value: `${p.score}/${p.max}`,
                      pct: Math.round((p.score / p.max) * 100),
                      color: analytics.health.total >= 80 ? "#22c55e" : analytics.health.total >= 60 ? "#3b82f6" : analytics.health.total >= 40 ? "#f5b800" : "#ef4444",
                    })),
                  })
                }
              />
            )}
          </div>
          <HealthRing health={analytics.health} />
        </section>
        <section className="panel">
          <div className="panel__head" style={{ marginBottom: 14 }}>
            <h2 style={{ margin: 0 }}>Progress &amp; Milestones</h2>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <Link to="/savings" className="link-small">Savings Goals</Link>
              <ShareCardButton
                compact
                ariaLabel="Share progress and milestones card"
                onClick={() =>
                  setShareCard({
                    eyebrow: "Progress & Insights",
                    title: "Progress & Milestones",
                    subtitle: "Budget discipline, savings goals, and smart insights",
                    workspaceName: "Personal",
                    periodLabel: nowAnchor.toLocaleDateString("en-GB", { month: "long", year: "numeric" }),
                    bars: [
                      {
                        label: "Monthly Budget Discipline",
                        value: bSum && bSum.budgetCount > 0 ? `${bSum.onTrackCount}/${bSum.budgetCount} on track` : "Not configured",
                        pct: bSum && bSum.budgetCount > 0 ? Math.min(100, bSum.pctConsumedRounded) : 0,
                        color: bSum?.exceedingCount > 0 ? "#ef4444" : bSum?.approachingCount > 0 ? "#f5b800" : "#22c55e",
                      },
                      {
                        label: "Savings Goal Completion",
                        value: goalMilestone ? `${goalMilestone.completedCount}/${goalMilestone.count} goals reached` : "No goals yet",
                        pct: goalMilestone ? goalMilestone.pct : 0,
                        color: "#22c55e",
                      },
                    ],
                    bullets: (analytics.insights || []).slice(0, 4).map((it) => ({
                      title: it.title,
                      detail: it.body,
                      tone: it.tone,
                    })),
                  })
                }
              />
            </div>
          </div>
          <div className="milestone-list" style={{ marginBottom: 16 }}>
            <div className="milestone-row">
              <div className="milestone-row__head">
                <strong>Monthly Budget Discipline</strong>
                <span>
                  {bSum && bSum.budgetCount > 0
                    ? `${bSum.onTrackCount}/${bSum.budgetCount} on track (${bSum.pctConsumedRounded}% used)`
                    : "No limits configured yet"}
                </span>
              </div>
              <div className="milestone-bar">
                <div
                  className={`milestone-bar__fill ${bSum?.exceedingCount > 0 ? "milestone-bar__fill--warn" : bSum?.approachingCount > 0 ? "milestone-bar__fill--gold" : "milestone-bar__fill--pos"}`}
                  style={{ width: `${bSum && bSum.budgetCount > 0 ? Math.min(100, Math.round(bSum.pctConsumed * 100)) : 0}%` }}
                />
              </div>
            </div>
            <div className="milestone-row">
              <div className="milestone-row__head">
                <strong>Savings Goal Completion</strong>
                <span>
                  {goalMilestone
                    ? `${goalMilestone.pct}% (${goalMilestone.completedCount}/${goalMilestone.count} goals reached)`
                    : "Create your first goal"}
                </span>
              </div>
              <div className="milestone-bar">
                <div
                  className="milestone-bar__fill milestone-bar__fill--pos"
                  style={{ width: `${goalMilestone ? goalMilestone.pct : 0}%` }}
                />
              </div>
            </div>
          </div>
          <InsightList items={analytics.insights} />
        </section>
      </div>

      <section className="panel" style={{ marginTop: 24 }}>
        <div className="panel__head"><h2>Recent personal activity</h2><Link to="/transactions" className="link-small">View all</Link></div>
        {txs.length === 0 ? (
          <EmptyState
            icon="transactions"
            title="No transactions yet"
            action={
              <button type="button" className="btn btn--primary btn--small" onClick={() => startPersonalQuickEntry("expense")}>
                <Icon name="plus" size={14} /> Record first entry
              </button>
            }
          >
            Use the quick add box — try &ldquo;spent 3500 on lunch yesterday&rdquo;.
          </EmptyState>
        ) : (
          <ul className="tx-list tx-list--compact-delete">
            {txs.slice(0, 6).map((t) => (
              <TxRow key={t.id} tx={t} category={cat(t.categoryId)} fmt={fmt} onDelete={handleDeleteTx} />
            ))}
          </ul>
        )}
      </section>

      <div className="dash-promo-wrap">
        <PromoCarousel />
      </div>

      <InsightShareModal
        open={Boolean(shareCard)}
        card={shareCard}
        onClose={() => setShareCard(null)}
      />

      {breakdownOpen && (
        <TransactionBreakdownModal
          transactions={txs}
          categories={categories}
          period={period}
          periodLabel={overview.periodLabel}
          scopeLabel={overview.scopeLabel}
          currency={activeCurrency}
          onClose={() => setBreakdownOpen(false)}
        />
      )}

      <OpeningBalanceModal
        open={balanceModalOpen}
        currentBalanceMinor={personalLedger.userPersonalCashMinor}
        currency={user?.currency || "NGN"}
        onClose={() => setBalanceModalOpen(false)}
        onSave={async (fields) => {
          await addTransaction(fields);
          toast.success("Starting balance updated");
        }}
      />
    </div>
  );
}
