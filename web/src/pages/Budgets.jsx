import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { useAuth } from "../context/AuthContext.jsx";
import { useData } from "../lib/store.jsx";
import { usePopup } from "../context/PopupContext.jsx";
import {
  budgetPeriodReport,
  monthKeyOf,
  scopeBudgets,
  workspacePeriodStatus,
} from "../../../shared/budgets.js";
import { isSystemCategory } from "../../../shared/classification.js";
import { fmtMinor } from "../../../shared/money.js";
import StatCard from "../components/StatCard.jsx";
import SectionHubPopup from "../components/SectionHubPopup.jsx";
import EmptyState from "../components/EmptyState.jsx";
import Select from "../components/Select.jsx";
import InlineCategoryModal from "../components/InlineCategoryModal.jsx";
import Icon from "../components/Icon.jsx";
import { PageSkeleton } from "../components/Skeleton.jsx";
import { useToast } from "../components/Toast.jsx";
import { ChartTooltip, compactAxisFmt, useChartPalette } from "../components/ChartTooltip.jsx";

const kfmt = (v) => compactAxisFmt(v / 100);

export default function Budgets() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const {
    allCategories,
    transactions,
    bizExpenses,
    allBudgets,
    budgetPeriods,
    businesses,
    ready,
    setBudget,
    deleteBudget,
  } = useData();
  const { openBudgetWizard, budgetSetup } = usePopup();
  const toast = useToast();
  const palette = useChartPalette();

  const [nowAnchor] = useState(() => new Date());
  const [mode, setMode] = useState("month"); // "month" | "year"
  const [year, setYear] = useState(() => nowAnchor.getFullYear());
  const [month, setMonth] = useState(() => nowAnchor.getMonth()); // 0..11

  const initialWs = searchParams.get("ws") || "personal";
  const [workspaceId, setWorkspaceId] = useState(initialWs);

  const [catId, setCatId] = useState("");
  const [limit, setLimit] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [creatingCat, setCreatingCat] = useState(false);

  const workspaceList = useMemo(() => {
    const base = [{ id: "personal", name: "Personal", currency: user?.currency || "NGN" }];
    for (const b of businesses || []) {
      if (b.deleted || b.archived) continue;
      base.push({ id: b.id, name: b.name, currency: b.currency || user?.currency || "NGN" });
    }
    return base;
  }, [businesses, user?.currency]);

  const effectiveWsId = workspaceList.some((w) => w.id === workspaceId) ? workspaceId : "personal";
  const activeWs = workspaceList.find((w) => w.id === effectiveWsId) || workspaceList[0];

  // Auto-open monthly setup wizard when deep-linked from Notification Centre (?setup=1)
  useEffect(() => {
    if (!ready) return;
    if (searchParams.get("setup") === "1") {
      openBudgetWizard(effectiveWsId);
      const next = new URLSearchParams(searchParams);
      next.delete("setup");
      setSearchParams(next, { replace: true });
    }
  }, [ready, searchParams, setSearchParams, openBudgetWizard, effectiveWsId]);

  const scopedBudgets = useMemo(
    () => scopeBudgets(allBudgets, effectiveWsId),
    [allBudgets, effectiveWsId]
  );

  const cur = activeWs?.currency || user?.currency || "NGN";
  const mf = (m) => fmtMinor(m, cur);

  const report = useMemo(
    () =>
      budgetPeriodReport({
        budgets: allBudgets,
        transactions,
        bizExpenses,
        categories: allCategories,
        workspaceId: effectiveWsId,
        mode,
        year,
        month,
        now: nowAnchor,
      }),
    [allBudgets, transactions, bizExpenses, allCategories, effectiveWsId, mode, year, month, nowAnchor]
  );

  if (!ready) return <PageSkeleton />;

  const expenseCats = (allCategories || []).filter((c) => {
    if (c.deleted || c.archived || c.type !== "expense" || isSystemCategory(c)) return false;
    return (c.businessId || "personal") === effectiveWsId;
  });

  const existingBudget = scopedBudgets.find((b) => b.categoryId === catId);
  const currentMonthKey = monthKeyOf(year, month);
  const periodRecord =
    mode === "month"
      ? workspacePeriodStatus(budgetPeriods, effectiveWsId, currentMonthKey)
      : null;

  function selectWorkspace(id) {
    setWorkspaceId(id);
    setCatId("");
    setLimit("");
    setError("");
    const next = new URLSearchParams(searchParams);
    if (id === "personal") next.delete("ws");
    else next.set("ws", id);
    setSearchParams(next, { replace: true });
  }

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
      const name = allCategories.find((c) => c.id === catId)?.name || "Category";
      await setBudget(catId, n, effectiveWsId);
      setCatId("");
      setLimit("");
      toast.success(
        existingBudget
          ? `Updated ${activeWs.name} budget for ${name}`
          : `Budget set for ${name} (${activeWs.name})`
      );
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
          <p className="eyebrow">
            {effectiveWsId === "personal"
              ? "Personal qualifying expense budgets"
              : `${activeWs.name} business expense budgets`}{" "}
            · {report.periodLabel}
          </p>
          <h1>Budgets</h1>
        </div>
        <div className="coach-toolbar">
          <button
            type="button"
            className="btn btn--primary btn--small"
            onClick={() => openBudgetWizard(effectiveWsId)}
          >
            <Icon name="checkAll" size={15} />
            {budgetSetup?.needsSetup ? "Monthly Setup Wizard" : "Edit Month Plan"}
          </button>
          <SectionHubPopup
            compact
            eyebrow="Reporting period"
            title="Budget Period"
            triggerLabel={mode === "year" ? "Yearly" : "Monthly"}
            triggerIcon="calendar"
            triggerVariant="secondary"
            activeId={mode}
            items={[
              { id: "month", label: "Monthly", description: "Compare spend against monthly caps", icon: "calendar", tone: "income", onClick: () => setMode("month") },
              { id: "year", label: "Yearly", description: "Full-year cumulative budget tracking", icon: "trend", tone: "repayment", onClick: () => setMode("year") },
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

      {/* Workspace Switcher & Monthly Period Status */}
      <div className="budget-ws-bar">
        <SectionHubPopup
          eyebrow="Budget workspace"
          title="Switch Budget Workspace"
          triggerLabel="Switch Workspace"
          triggerIcon="business"
          triggerVariant="secondary"
          activeId={effectiveWsId}
          className="budget-ws-hub"
          items={workspaceList.map((w) => {
            const count = scopeBudgets(allBudgets, w.id).length;
            const st = mode === "month" ? workspacePeriodStatus(budgetPeriods, w.id, currentMonthKey) : null;
            const statusText =
              st?.status === "completed"
                ? `Confirmed for ${report.periodLabel}`
                : st?.status === "opted_out"
                  ? `Skipped for ${report.periodLabel}`
                  : `${w.currency} expense limits`;
            return {
              id: w.id,
              label: w.name,
              count,
              description: statusText,
              icon: w.id === "personal" ? "wallet" : "business",
              tone: w.id === "personal" ? "income" : "loan",
              onClick: () => selectWorkspace(w.id),
            };
          })}
        />

        {mode === "month" && (
          <div className="budget-period-status">
            {periodRecord?.status === "completed" ? (
              <span className="status-text status-text--pos">
                <Icon name="check" size={13} /> Confirmed for {report.periodLabel}
              </span>
            ) : periodRecord?.status === "opted_out" ? (
              <span className="status-text status-text--muted">
                Skipped for {report.periodLabel}
              </span>
            ) : (
              <button
                type="button"
                className="btn btn--ghost btn--small budget-setup-link"
                onClick={() => openBudgetWizard(effectiveWsId)}
              >
                <Icon name="clock" size={13} /> Setup pending for {report.periodLabel} →
              </button>
            )}
          </div>
        )}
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
          <h2>{existingBudget ? `Update ${activeWs.name} Limit` : `Set ${activeWs.name} Budget`}</h2>
          <p className="muted" style={{ marginTop: 0, marginBottom: 14 }}>
            {effectiveWsId === "personal"
              ? "Only genuine qualifying expenses count toward limits — transfers, loan repayments, and reversals are excluded automatically."
              : `Tracks active business expenses recorded under ${activeWs.name}. Personal spending never affects business limits.`}
          </p>
          <form className="tx-form" onSubmit={handleSaveBudget}>
            <label>
              Category
              <Select
                value={catId}
                onChange={(e) => {
                  const id = e.target.value;
                  setCatId(id);
                  const prev = scopedBudgets.find((b) => b.categoryId === id);
                  if (prev) {
                    const minor = Number.isSafeInteger(prev.monthlyLimitMinor)
                      ? prev.monthlyLimitMinor
                      : Math.round((Number(prev.monthlyLimit) || 0) * 100);
                    setLimit(String(minor / 100));
                  }
                }}
                searchable={expenseCats.length > 5}
                searchPlaceholder="Search categories…"
                actions={[
                  {
                    label: "Create new category",
                    icon: "plus",
                    accent: true,
                    onClick: () => setCreatingCat(true),
                  },
                  {
                    label: "Manage categories",
                    icon: "settings",
                    onClick: () => navigate("/categories"),
                  },
                ]}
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
              Monthly limit ({cur})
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
            {mode === "year"
              ? `${activeWs.name} Annual Performance (${year})`
              : `${activeWs.name} Budgets (${report.periodLabel})`}
          </h2>
          {items.length === 0 ? (
            <EmptyState icon="budgets" title={`No ${activeWs.name.toLowerCase()} budgets yet`}>
              Set a monthly limit for an expense category on the left or open the Monthly Setup Wizard to configure all categories at once.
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
      <InlineCategoryModal
        open={creatingCat}
        defaultType="expense"
        lockType
        businessId={effectiveWsId === "personal" ? null : effectiveWsId}
        workspaceLabel={activeWs.name}
        onClose={() => setCreatingCat(false)}
        onCreated={(created) => {
          setCatId(created.id);
        }}
      />
    </div>
  );
}
