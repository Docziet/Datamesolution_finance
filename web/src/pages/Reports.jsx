import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { useAuth } from "../context/AuthContext.jsx";
import { useData } from "../lib/store.jsx";
import { downloadText } from "../lib/csv.js";
import { fmtMinor } from "../../../shared/money.js";
import {
  addDays,
  buildHistoryPeriodOptions,
  monthPeriod,
  resolvePeriod,
  weekPeriod,
  yearPeriod,
} from "../../../shared/periods.js";
import {
  buildAllAccountsReport,
  DEFAULT_ACCOUNT_GROUPS,
  REPORT_SCOPES,
  REPORT_SECTION_DEFS,
} from "../../../shared/reports.js";
import StatCard from "../components/StatCard.jsx";
import EmptyState from "../components/EmptyState.jsx";
import PeriodPicker from "../components/PeriodPicker.jsx";
import SectionHubPopup from "../components/SectionHubPopup.jsx";
import InlineSelectorBar from "../components/InlineSelectorBar.jsx";
import { PageSkeleton } from "../components/Skeleton.jsx";
import { useToast } from "../components/Toast.jsx";
import Icon from "../components/Icon.jsx";
import { ChartTooltip, compactAxisFmt, useChartPalette } from "../components/ChartTooltip.jsx";
import InsightShareModal, { ShareCardButton } from "../components/InsightShareModal.jsx";
import { exportReportToPdf, exportRowsToExcel } from "../lib/exportUtils.js";

const TITLES = {
  week: "Weekly Financial Report",
  month: "Monthly Financial Report",
  year: "Yearly Financial Report",
  range: "Custom Period Report",
};

const ACCOUNT_GROUP_LABELS = [
  ["personal", "Personal accounts"],
  ["businesses", "Business accounts"],
  ["borrowing", "Loans & borrowing"],
  ["lending", "Lending"],
  ["externalProjects", "External projects"],
  ["thirdParty", "Third-party funds"],
];

function csvEsc(v) {
  return `"${String(v ?? "").replace(/"/g, '""')}"`;
}

function buildReportCSV(report, mf) {
  const lines = [];
  lines.push(["Section", "Item", "Details", "Amount"].map(csvEsc).join(","));
  lines.push(["Scope", report.scopeLabel, report.period.label, report.currency].map(csvEsc).join(","));
  lines.push(["Operating", "Income / Revenue", `${report.operating.txCount} entries`, mf(report.operating.incomeMinor)].map(csvEsc).join(","));
  lines.push(["Operating", "Ordinary Expenses", "Transfers & loan principal excluded", mf(report.operating.expenseMinor)].map(csvEsc).join(","));
  lines.push(["Operating", "Net Operating", "Income minus ordinary expenses", mf(report.operating.netOperatingMinor)].map(csvEsc).join(","));
  lines.push(["Operating", "Operating Cash Flow", "Cash in minus cash out", mf(report.operating.operatingCashFlowMinor)].map(csvEsc).join(","));
  lines.push(["Transfers", "Internal Transfers Volume", `${report.transfers.count} transfers (excluded from P&L)`, mf(report.transfers.volumeMinor)].map(csvEsc).join(","));
  lines.push(["Position", "Own Personal Cash", "Excludes third-party escrow", mf(report.position.personalOwnCashMinor)].map(csvEsc).join(","));
  lines.push(["Position", "Business Cash Position", "Active same-currency businesses", mf(report.position.businessCashMinor)].map(csvEsc).join(","));
  lines.push(["Position", "Total Receivables", "Customer + Lending + Reimbursements", mf(report.position.totalReceivablesMinor)].map(csvEsc).join(","));
  lines.push(["Position", "Total Assets", "Own cash + receivables", mf(report.position.totalAssetsMinor)].map(csvEsc).join(","));
  lines.push(["Position", "Total Liabilities", "Borrowed principal owed", mf(report.position.totalLiabilitiesMinor)].map(csvEsc).join(","));
  lines.push(["Position", "Owned Net Worth", "Assets minus liabilities", mf(report.position.netWorthMinor)].map(csvEsc).join(","));
  lines.push(["Custodial", "Third-Party Funds Held", "Excluded from owned assets & net worth", mf(report.position.thirdPartyCashHeldMinor)].map(csvEsc).join(","));

  lines.push("");
  lines.push(["Account", "Kind", "Currency", "Operating Inflow", "Operating Outflow", "Net", "Own Cash", "Receivables", "Liabilities", "Third-Party Held"].map(csvEsc).join(","));
  for (const acc of report.accounts) {
    const f = (m) => fmtMinor(m || 0, acc.currency || report.currency);
    lines.push([
      acc.name,
      acc.kind,
      acc.currency,
      f(acc.inflowMinor),
      f(acc.outflowMinor),
      f(acc.netOperatingMinor),
      f(acc.cashMinor),
      f(acc.receivableMinor),
      f(acc.liabilityMinor),
      f(acc.heldThirdPartyMinor),
    ].map(csvEsc).join(","));
  }
  return lines.join("\n");
}

function narrateReport(report, mf) {
  const op = report.operating;
  const pos = report.position;
  const parts = [
    `Scope: ${report.scopeLabel} for ${report.period.label}.`,
    `Operating income is ${mf(op.incomeMinor)} against ordinary expenses of ${mf(op.expenseMinor)}, leaving net operating ${op.netOperatingMinor >= 0 ? "surplus" : "deficit"} of ${mf(op.netOperatingMinor)}.`,
  ];
  if (report.transfers.count > 0) {
    parts.push(`${report.transfers.count} internal transfer(s) totalling ${mf(report.transfers.volumeMinor)} were kept separate so income and expenses are never double-counted.`);
  }
  if (pos.totalReceivablesMinor > 0 || pos.totalLiabilitiesMinor > 0) {
    parts.push(`Total receivables stand at ${mf(pos.totalReceivablesMinor)} and liabilities at ${mf(pos.totalLiabilitiesMinor)}.`);
  }
  if (pos.thirdPartyCashHeldMinor > 0) {
    parts.push(`Custodial third-party funds of ${mf(pos.thirdPartyCashHeldMinor)} are separated from your owned net worth (${mf(pos.netWorthMinor)}).`);
  } else {
    parts.push(`Owned net worth is ${mf(pos.netWorthMinor)}.`);
  }
  return parts.join(" ");
}

export default function Reports() {
  const { user } = useAuth();
  const {
    transactions,
    allCategories,
    businesses,
    tables,
    ready,
  } = useData();
  const toast = useToast();
  const palette = useChartPalette();

  const [nowAnchor] = useState(() => new Date());
  const [scope, setScope] = useState("all");
  const [view, setView] = useState("month");
  const [ref, setRef] = useState(() => new Date());
  const [range, setRange] = useState({ preset: "this_month", from: "", to: "", gran: "auto" });
  const [accountGroups, setAccountGroups] = useState(() => ({ ...DEFAULT_ACCOUNT_GROUPS }));
  const [sections, setSections] = useState(() =>
    Object.fromEntries(REPORT_SECTION_DEFS.map((s) => [s.id, true]))
  );
  const [customizeOpen, setCustomizeOpen] = useState(true);
  const [shareCard, setShareCard] = useState(null);

  const periodOptions = useMemo(() => {
    const dates = [
      ...transactions.map((t) => t.date),
      ...(tables.sales || []).map((s) => s.date),
      ...(tables.biz_expenses || []).map((e) => e.date),
      ...(tables.personal_obligations || []).map((o) => o.issuedDate),
      ...(tables.project_entries || []).map((e) => e.date),
      ...(tables.transfers || []).map((t) => t.date),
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
  }, [transactions, tables.sales, tables.biz_expenses, tables.personal_obligations, tables.project_entries, tables.transfers, nowAnchor]);

  const period = useMemo(() => {
    if (view === "week") return weekPeriod(ref, 0);
    if (view === "month") return monthPeriod(ref, 0);
    if (view === "year") return yearPeriod(ref.getFullYear());
    return resolvePeriod(range.preset, nowAnchor, range);
  }, [view, ref, range, nowAnchor]);

  const activeScope = useMemo(() => {
    if (scope.startsWith("business:")) {
      const id = scope.slice("business:".length);
      if (!businesses.some((b) => b.id === id)) return "all";
    }
    return scope;
  }, [scope, businesses]);

  const report = useMemo(
    () =>
      buildAllAccountsReport({
        scope: activeScope,
        accountGroups,
        userCurrency: user?.currency || "NGN",
        period,
        gran: view === "range" ? range.gran : view === "week" ? "day" : view === "month" ? "week" : "month",
        transactions,
        categories: allCategories,
        businesses,
        tables,
        now: nowAnchor,
      }),
    [activeScope, accountGroups, user?.currency, period, view, range.gran, transactions, allCategories, businesses, tables, nowAnchor]
  );

  if (!ready) return <PageSkeleton />;

  const cur = report.currency || user?.currency || "NGN";
  const mf = (m) => fmtMinor(m || 0, cur);
  const chartFmt = (val) => fmtMinor(Math.round((Number(val) || 0) * 100), cur);

  const shift = (n) => {
    if (view === "week") setRef(addDays(ref, n * 7));
    else if (view === "month") setRef(new Date(ref.getFullYear(), ref.getMonth() + n, 1));
    else if (view === "year") setRef(new Date(ref.getFullYear() + n, 0, 1));
  };

  const comparing =
    view === "week"
      ? "previous week"
      : view === "month"
        ? "previous month"
        : view === "year"
          ? "previous year"
          : "previous period";

  const trendSeries = report.series.map((b) => ({
    ...b,
    incomeDisplay: b.income,
    expenseDisplay: b.expense,
  }));

  function toggleSection(id) {
    setSections((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function toggleGroup(key) {
    setAccountGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function exportReport() {
    const slugScope = activeScope.replace(/[^a-z0-9_-]+/gi, "-");
    const file = `datamesolution-report-${slugScope}-${new Date().toISOString().slice(0, 10)}.csv`;
    downloadText(file, buildReportCSV(report, mf));
    toast.success(`Exported ${report.scopeLabel} report (${report.period.label}) to CSV`);
  }

  function buildStatementRows() {
    const summaryRows = [
      ["Income / Revenue", `${report.operating.txCount} entries`, mf(report.operating.incomeMinor)],
      ["Ordinary Expenses", "Transfers & loan principal excluded", mf(report.operating.expenseMinor)],
      ["Net Operating", "Income minus ordinary expenses", mf(report.operating.netOperatingMinor)],
      ["Operating Cash Flow", "Cash in minus cash out", mf(report.operating.operatingCashFlowMinor)],
      ["Internal Transfers", `${report.transfers.count} transfers (excluded from P&L)`, mf(report.transfers.volumeMinor)],
      ["Total Assets", "Own cash + receivables", mf(report.position.totalAssetsMinor)],
      ["Total Liabilities", "Borrowed principal owed", mf(report.position.totalLiabilitiesMinor)],
      ["Owned Net Worth", "Assets minus liabilities", mf(report.position.netWorthMinor)],
      ["Third-Party Funds Held", "Excluded from owned assets & net worth", mf(report.position.thirdPartyCashHeldMinor)],
    ];
    const accountRows = (report.accounts || []).map((acc) => {
      const f = (m) => fmtMinor(m || 0, acc.currency || report.currency);
      return [
        acc.name,
        acc.kind,
        acc.currency,
        f(acc.inflowMinor),
        f(acc.outflowMinor),
        f(acc.netOperatingMinor),
        f(acc.cashMinor),
        f(acc.receivableMinor),
        f(acc.liabilityMinor),
        f(acc.thirdPartyHeldMinor),
      ];
    });
    return { summaryRows, accountRows };
  }

  function exportReportExcel() {
    const { summaryRows, accountRows } = buildStatementRows();
    const slugScope = activeScope.replace(/[^a-z0-9_-]+/gi, "-");
    exportRowsToExcel({
      filename: `datamesolution-report-${slugScope}-${new Date().toISOString().slice(0, 10)}.xlsx`,
      sheetName: report.scopeLabel.slice(0, 31),
      summaryRows: [
        ["Datamesolution Finance Statement", report.scopeLabel, report.period.label],
        ["Currency", report.currency, new Date().toLocaleDateString()],
        ...summaryRows,
      ],
      headers: ["Account", "Kind", "Currency", "Inflow", "Outflow", "Net Operating", "Own Cash", "Receivables", "Liabilities", "Third-Party Held"],
      rows: accountRows,
    });
    toast.success(`Exported ${report.scopeLabel} report to Excel`);
  }

  async function exportReportPdf() {
    const { accountRows } = buildStatementRows();
    const slugScope = activeScope.replace(/[^a-z0-9_-]+/gi, "-");
    await exportReportToPdf({
      filename: `datamesolution-report-${slugScope}-${new Date().toISOString().slice(0, 10)}.pdf`,
      title: TITLES[view],
      subtitle: `${report.scopeLabel} · ${report.period.label} (${report.currency})`,
      summaryPairs: [
        ["Income / Revenue", mf(report.operating.incomeMinor)],
        ["Ordinary Expenses", mf(report.operating.expenseMinor)],
        ["Net Operating", mf(report.operating.netOperatingMinor)],
        ["Owned Net Worth", mf(report.position.netWorthMinor)],
        ["Receivables", mf(report.position.totalReceivablesMinor)],
        ["Third-Party Held", mf(report.position.thirdPartyCashHeldMinor)],
      ],
      headers: ["Account", "Kind", "Curr.", "Inflow", "Outflow", "Net", "Own Cash", "Receiv.", "Liab.", "Held"],
      rows: accountRows,
    });
    toast.success(`Exported ${report.scopeLabel} report to PDF`);
  }

  const reportActionItems = [
    { id: "customize", label: customizeOpen ? "Hide Filters" : "Customize Filters", description: "Toggle report sections & account groups", icon: "sliders", tone: "transfer", onClick: () => setCustomizeOpen((v) => !v) },
    { id: "pdf", label: "Export PDF", description: "Formatted financial statement", icon: "reports", tone: "repayment", onClick: exportReportPdf },
    { id: "excel", label: "Export Excel", description: "Multi-row workbook with summary totals", icon: "download", tone: "income", onClick: exportReportExcel },
    { id: "csv", label: "Export CSV", description: "Raw tabular report for spreadsheets", icon: "download", tone: "loan", onClick: exportReport },
    { id: "print", label: "Print Report", description: "Send clean view to printer or PDF", icon: "print", tone: "held", onClick: () => window.print() },
  ];

  const reportViewItems = [
    { id: "week", label: "Weekly", description: "7-day breakdown & cash flow trend", icon: "calendar", tone: "income", onClick: () => setView("week") },
    { id: "month", label: "Monthly", description: "Full month statement & comparisons", icon: "calendar", tone: "repayment", onClick: () => setView("month") },
    { id: "year", label: "Yearly", description: "Annual performance & category mix", icon: "calendar", tone: "savings", onClick: () => setView("year") },
    { id: "range", label: "Custom / Presets", description: "Pick any date range or saved preset", icon: "sliders", tone: "transfer", onClick: () => setView("range") },
  ];

  const workspaceName = (ws) => {
    if (ws === "personal") return "Personal Account";
    return businesses.find((b) => b.id === ws)?.name || ws;
  };

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Consolidated &amp; Scoped Financial Statements</p>
          <h1>{TITLES[view]}</h1>
          <InlineSelectorBar
            items={[
              {
                id: "scope",
                icon: "wallet",
                value: activeScope,
                ariaLabel: "Report account scope",
                options: [
                  ...REPORT_SCOPES.slice(0, 3).map((s) => ({ value: s.id, label: s.label })),
                  ...businesses.map((b) => ({
                    value: `business:${b.id}`,
                    label: `${b.name} (${b.currency})`,
                  })),
                  ...REPORT_SCOPES.slice(3).map((s) => ({ value: s.id, label: s.label })),
                ],
                onChange: setScope,
              },
            ]}
          />
        </div>
        <div className="report-header-actions no-print">
          <SectionHubPopup
            compact
            eyebrow="Report cadence"
            title="Choose Report View"
            triggerLabel="Report View"
            triggerIcon="calendar"
            triggerVariant="primary"
            activeId={view}
            items={reportViewItems}
          />
        </div>
      </div>

      {/* Period navigation & exports */}
      {view !== "range" ? (
        <div className="week-nav week-nav--bar no-print" style={{ marginBottom: 16 }}>
          <div className="week-nav__pager">
            <button type="button" className="btn btn--ghost btn--small" onClick={() => shift(-1)}>← Previous</button>
            <span className="week-nav__label">{period.label}</span>
            <button type="button" className="btn btn--ghost btn--small" onClick={() => shift(1)}>Next →</button>
          </div>
          <SectionHubPopup
            compact
            hideActiveState
            eyebrow="Report tools"
            title="Export & Filters"
            triggerLabel="Export & Filters"
            triggerIcon="download"
            triggerVariant="secondary"
            items={reportActionItems}
            className="week-nav__actions"
          />
        </div>
      ) : (
        <div className="panel period-panel no-print" style={{ marginBottom: 16 }}>
          <PeriodPicker value={range} onChange={setRange} presets={periodOptions} />
          <div className="week-nav week-nav--bar">
            <span className="week-nav__label">
              {period.label}
              {!period.isAllTime ? ` · ${period.days} day${period.days === 1 ? "" : "s"}` : ""}
            </span>
            <SectionHubPopup
              compact
              hideActiveState
              eyebrow="Report tools"
              title="Export & Filters"
              triggerLabel="Export & Filters"
              triggerIcon="download"
              triggerVariant="secondary"
              items={reportActionItems}
              className="week-nav__actions"
            />
          </div>
        </div>
      )}

      {/* Scope Banner */}
      <section className="panel report-scope-banner" aria-label="Selected report scope">
        <div className="report-scope-banner__copy">
          <div className="report-scope-banner__title">
            <strong>{report.scopeLabel}</strong>
            <span className="report-scope-badge">{report.period.label}</span>
            <span className="report-scope-badge report-scope-badge--muted">{cur}</span>
          </div>
          <p className="muted" style={{ margin: "4px 0 0" }}>{report.scopeDescription}</p>
          {report.otherCurrencyBusinesses.length > 0 && activeScope === "all" && (
            <p className="muted-text" style={{ margin: "6px 0 0" }}>
              Separate currency workspace(s) excluded from {cur} consolidation to avoid FX distortion:{" "}
              {report.otherCurrencyBusinesses.map((b) => `${b.name} (${b.currency})`).join(", ")}. Choose them in the scope menu for native currency reports.
            </p>
          )}
        </div>
        <div className={`report-reconcile-pill ${report.reconciliation.reconciled ? "report-reconcile-pill--ok" : ""}`}>
          <Icon name={report.reconciliation.reconciled ? "check" : "alert"} size={15} />
          <span>{report.reconciliation.reconciled ? "Ledgers reconciled" : "Check reconciliation"}</span>
        </div>
      </section>

      {/* Account group & Section inclusion controls */}
      {customizeOpen && (
        <section className="panel report-controls no-print" aria-label="Customize report sections and account groups">
          {activeScope === "all" && (
            <div className="report-controls__group">
              <span className="report-controls__label">Include account groups:</span>
              <div className="report-checks">
                {ACCOUNT_GROUP_LABELS.map(([key, label]) => (
                  <label key={key} className="checkbox-inline">
                    <input
                      type="checkbox"
                      checked={Boolean(accountGroups[key])}
                      onChange={() => toggleGroup(key)}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <div className="report-controls__group">
            <span className="report-controls__label">Report sections:</span>
            <div className="report-checks">
              {REPORT_SECTION_DEFS.map((sec) => (
                <label key={sec.id} className="checkbox-inline">
                  <input
                    type="checkbox"
                    checked={Boolean(sections[sec.id])}
                    onChange={() => toggleSection(sec.id)}
                  />
                  <span>{sec.label}</span>
                </label>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Section 1: Summary & Cash Flow */}
      {sections.summary && (
        <>
          <section className="panel narrative" style={{ marginBottom: 20 }}>
            <div className="panel__head" style={{ marginBottom: 10 }}>
              <h2 style={{ margin: 0 }}>Executive Summary</h2>
              <ShareCardButton
                ariaLabel="Share executive summary card"
                onClick={() =>
                  setShareCard({
                    eyebrow: "Executive Summary",
                    title: TITLES[view],
                    subtitle: `${report.scopeLabel} · ${report.period.label}`,
                    workspaceName: report.scopeLabel,
                    periodLabel: report.period.label,
                    metrics: [
                      { label: activeScope.startsWith("business") ? "Sales Revenue" : "Operating Income", value: mf(report.operating.incomeMinor), tone: "pos" },
                      { label: "Ordinary Expenses", value: mf(report.operating.expenseMinor), tone: "neg" },
                      { label: "Net Operating", value: mf(report.operating.netOperatingMinor), tone: report.operating.netOperatingMinor >= 0 ? "pos" : "neg" },
                      { label: "Operating Cash Flow", value: mf(report.operating.operatingCashFlowMinor) },
                    ],
                    bullets: [narrateReport(report, mf)],
                  })
                }
              />
            </div>
            <p>{narrateReport(report, mf)}</p>
            <p className="muted">
              Calculated deterministically from personal, business, transfer, loan, reimbursement, and custodial ledgers — available offline.
            </p>
          </section>

          <div className="stat-grid" style={{ marginBottom: 24 }}>
            <StatCard
              label={activeScope.startsWith("business") ? "Sales Revenue" : "Operating Income"}
              value={mf(report.operating.incomeMinor)}
              changePct={period.isAllTime ? undefined : report.operating.incomeChangePct}
              tone="income"
              icon="arrowDown"
              compare={comparing}
            />
            <StatCard
              label="Ordinary Expenses"
              value={mf(report.operating.expenseMinor)}
              changePct={period.isAllTime ? undefined : report.operating.expenseChangePct}
              tone="expense"
              icon="arrowUp"
              compare={comparing}
              invert
            />
            <StatCard
              label="Net Operating"
              value={mf(report.operating.netOperatingMinor)}
              changePct={period.isAllTime ? undefined : report.operating.netChangePct}
              tone="net"
              icon="wallet"
              compare={comparing}
            />
            <StatCard
              label="Operating Cash Flow"
              value={mf(report.operating.operatingCashFlowMinor)}
              tone="projected"
              icon="trend"
              hint={`${report.operating.txCount} operating entries · ${mf(report.operating.avgDailyExpenseMinor)}/day spend`}
            />
          </div>
        </>
      )}

      {/* Section 2: Assets, Third-Party Funds & Net Worth */}
      {sections.assets_net_worth && (
        <section className="panel" style={{ marginBottom: 24 }} aria-label="Assets, third-party funds and net worth">
          <div className="panel__head" style={{ flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
            <div>
              <h2 style={{ marginBottom: 2 }}>Total Assets, Liabilities &amp; Net Worth</h2>
              <p className="muted" style={{ margin: 0 }}>
                Owned cash + receivables minus liabilities. Earmarked savings remain inside owned cash (no double-counting).
              </p>
            </div>
            <ShareCardButton
              ariaLabel="Share balance sheet and net worth card"
              onClick={() =>
                setShareCard({
                  eyebrow: "Balance Sheet",
                  title: "Assets, Liabilities & Net Worth",
                  subtitle: report.scopeLabel,
                  workspaceName: report.scopeLabel,
                  periodLabel: report.period.label,
                  metrics: [
                    { label: "Owned Available Cash", value: mf(report.position.totalOwnCashMinor) },
                    { label: "Total Receivables", value: mf(report.position.totalReceivablesMinor) },
                    { label: "Total Liabilities", value: mf(report.position.totalLiabilitiesMinor), tone: report.position.totalLiabilitiesMinor > 0 ? "neg" : "default" },
                    { label: "Owned Net Worth", value: mf(report.position.netWorthMinor), tone: report.position.netWorthMinor >= 0 ? "pos" : "neg" },
                  ],
                  bullets:
                    report.position.thirdPartyCashHeldMinor > 0
                      ? [
                          {
                            title: "Third-Party Custodial Funds Excluded",
                            detail: `Held for others: ${mf(report.position.thirdPartyCashHeldMinor)} · Physical cash on hand: ${mf(report.position.totalPhysicalCashMinor)}`,
                            tone: "info",
                          },
                        ]
                      : [],
                })
              }
            />
          </div>

          <div className="report-position-grid">
            <div className="report-pos-card">
              <span>Owned Available Cash</span>
              <strong>{mf(report.position.totalOwnCashMinor)}</strong>
              <small>
                Personal: {mf(report.position.personalOwnCashMinor)} · Business: {mf(report.position.businessCashMinor)}
              </small>
            </div>
            <div className="report-pos-card">
              <span>Total Receivables (Owned)</span>
              <strong>{mf(report.position.totalReceivablesMinor)}</strong>
              <small>
                Customers: {mf(report.position.customerReceivablesMinor)} · Lent/Reimb: {mf(report.position.personalLendingReceivableMinor + report.position.reimbursementsReceivableMinor)}
              </small>
            </div>
            <div className="report-pos-card">
              <span>Total Liabilities (Borrowed)</span>
              <strong className={report.position.totalLiabilitiesMinor > 0 ? "text-neg" : ""}>
                {mf(report.position.totalLiabilitiesMinor)}
              </strong>
              <small>
                Overdue debt: {mf(report.position.borrowedOverdueMinor)}
              </small>
            </div>
            <div className="report-pos-card report-pos-card--highlight">
              <span>Owned Net Worth</span>
              <strong>{mf(report.position.netWorthMinor)}</strong>
              <small>
                Total Assets {mf(report.position.totalAssetsMinor)} − Liabilities {mf(report.position.totalLiabilitiesMinor)}
              </small>
            </div>
          </div>

          {(report.position.thirdPartyCashHeldMinor > 0 || activeScope === "third_party" || activeScope === "external_projects") && (
            <div className="report-custodial-note" role="status">
              <div>
                <strong>Third-Party Custodial Funds (Excluded from Owned Assets &amp; Net Worth)</strong>
                <p className="muted" style={{ margin: "2px 0 0" }}>
                  Money held on behalf of others: <b>{mf(report.position.thirdPartyCashHeldMinor)}</b> · Total physical cash on hand (owned + held):{" "}
                  <b>{mf(report.position.totalPhysicalCashMinor)}</b>
                </p>
              </div>
              <Link to="/transactions?tab=projects" className="btn btn--ghost btn--small">
                Manage Held Funds
              </Link>
            </div>
          )}
        </section>
      )}

      {/* Section 3: Receivables, Borrowing, Lending & Reimbursements */}
      {sections.receivables_liabilities && (
        <div className="two-col two-col--even" style={{ marginBottom: 24 }}>
          <section className="panel" aria-label="Receivables breakdown">
            <div className="panel__head" style={{ marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>Receivables &amp; Money Owed to You</h2>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Link to={businesses[0] ? `/business?ws=${businesses[0].id}&tab=credit` : "/transactions?tab=obligations"} className="link-small">
                  Open Receivables
                </Link>
                <ShareCardButton
                  compact
                  ariaLabel="Share receivables breakdown card"
                  onClick={() =>
                    setShareCard({
                      eyebrow: "Receivables",
                      title: "Receivables & Money Owed to You",
                      workspaceName: report.scopeLabel,
                      periodLabel: report.period.label,
                      metrics: [
                        { label: "Total Receivables", value: mf(report.position.totalReceivablesMinor), tone: "pos" },
                        { label: "Customer Overdue", value: mf(report.position.customerOverdueMinor), tone: report.position.customerOverdueMinor > 0 ? "neg" : "pos" },
                      ],
                      bullets: [
                        { title: "Customer credit sales due", detail: mf(report.position.customerCreditReceivableMinor) },
                        { title: "Customer cash loans due", detail: mf(report.position.customerLoanReceivableMinor) },
                        {
                          title: "Personal lending owed to you",
                          detail: `${mf(report.position.personalLendingReceivableMinor)}${report.position.personalLendingOverdueMinor > 0 ? ` (${mf(report.position.personalLendingOverdueMinor)} overdue)` : ""}`,
                          tone: report.position.personalLendingOverdueMinor > 0 ? "warn" : "info",
                        },
                        {
                          title: "Pending project reimbursements",
                          detail: `${mf(report.position.reimbursementsReceivableMinor)}${report.position.reimbursementsOverdueMinor > 0 ? ` (${mf(report.position.reimbursementsOverdueMinor)} overdue)` : ""}`,
                          tone: report.position.reimbursementsOverdueMinor > 0 ? "warn" : "info",
                        },
                      ],
                    })
                  }
                />
              </div>
            </div>
            <ul className="highlights">
              <li>
                <span>Customer credit sales due</span>
                <b>{mf(report.position.customerCreditReceivableMinor)}</b>
              </li>
              <li>
                <span>Customer cash loans due</span>
                <b>{mf(report.position.customerLoanReceivableMinor)}</b>
              </li>
              <li>
                <span>Customer overdue portion</span>
                <b className={report.position.customerOverdueMinor > 0 ? "text-neg" : ""}>
                  {mf(report.position.customerOverdueMinor)}
                </b>
              </li>
              <li>
                <span>Personal lending owed to you</span>
                <b>
                  {mf(report.position.personalLendingReceivableMinor)}
                  {report.position.personalLendingOverdueMinor > 0 && (
                    <small className="text-neg"> ({mf(report.position.personalLendingOverdueMinor)} overdue)</small>
                  )}
                </b>
              </li>
              <li>
                <span>Pending project reimbursements</span>
                <b>
                  {mf(report.position.reimbursementsReceivableMinor)}
                  {report.position.reimbursementsOverdueMinor > 0 && (
                    <small className="text-neg"> ({mf(report.position.reimbursementsOverdueMinor)} overdue)</small>
                  )}
                </b>
              </li>
            </ul>
          </section>

          <section className="panel" aria-label="Borrowing and non-operating principal movements">
            <div className="panel__head" style={{ marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>Loans, Borrowing &amp; Principal Flows ({report.period.label})</h2>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Link to="/owed" className="link-small">My Money Owed</Link>
                <ShareCardButton
                  compact
                  ariaLabel="Share loans and principal flows card"
                  onClick={() =>
                    setShareCard({
                      eyebrow: "Principal Flows",
                      title: "Loans, Borrowing & Principal Flows",
                      workspaceName: report.scopeLabel,
                      periodLabel: report.period.label,
                      metrics: [
                        { label: "Borrowed in Period", value: mf(report.movements.borrowedInPeriodMinor) },
                        { label: "Borrowed Repaid", value: mf(report.movements.borrowedRepaidInPeriodMinor), tone: "pos" },
                        { label: "Borrowing Balance Owed", value: mf(report.position.borrowedLiabilityMinor), tone: report.position.borrowedLiabilityMinor > 0 ? "neg" : "pos" },
                        { label: "Lent Out in Period", value: mf(report.movements.lentOutInPeriodMinor) },
                      ],
                      bullets: [
                        { title: "Lending principal repaid in period", detail: mf(report.movements.lentRepaidInPeriodMinor) },
                        { title: "Reimbursable outlays / reimbursed", detail: `${mf(report.movements.projectPaidInPeriodMinor)} out · ${mf(report.movements.reimbursedInPeriodMinor)} back` },
                      ],
                    })
                  }
                />
              </div>
            </div>
            <ul className="highlights">
              <li>
                <span>Loan principal borrowed in period</span>
                <b>{mf(report.movements.borrowedInPeriodMinor)}</b>
              </li>
              <li>
                <span>Borrowed principal repaid in period</span>
                <b>{mf(report.movements.borrowedRepaidInPeriodMinor)}</b>
              </li>
              <li>
                <span>Total borrowing balance owed (Personal + Business)</span>
                <b className={report.position.borrowedLiabilityMinor > 0 ? "text-neg" : ""}>
                  {mf(report.position.borrowedLiabilityMinor)}
                </b>
              </li>
              <li>
                <span>Personal money lent out in period</span>
                <b>{mf(report.movements.lentOutInPeriodMinor)}</b>
              </li>
              <li>
                <span>Lending principal repaid in period</span>
                <b>{mf(report.movements.lentRepaidInPeriodMinor)}</b>
              </li>
              <li>
                <span>Reimbursable outlays / reimbursed in period</span>
                <b>
                  {mf(report.movements.projectPaidInPeriodMinor)} out · {mf(report.movements.reimbursedInPeriodMinor)} back
                </b>
              </li>
            </ul>
          </section>
        </div>
      )}

      {/* Section 4: Internal Transfers */}
      {sections.transfers && (
        <section className="panel" style={{ marginBottom: 24 }} aria-label="Internal transfers">
          <div className="panel__head" style={{ flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
            <div>
              <h2 style={{ marginBottom: 2 }}>Internal Transfers ({report.transfers.count})</h2>
              <p className="muted" style={{ margin: 0 }}>
                Transfers move cash between your own accounts and are strictly excluded from Income, Revenue, and Expenses.
              </p>
            </div>
            <strong style={{ fontVariantNumeric: "tabular-nums" }}>{mf(report.transfers.volumeMinor)} volume</strong>
          </div>
          {report.transfers.items.length === 0 ? (
            <EmptyState icon="transactions" title="No internal transfers in this period">
              Owner capital injections and transfers between Personal and Business workspaces appear here.
            </EmptyState>
          ) : (
            <ul className="ledger-list">
              {report.transfers.items.map((t) => (
                <li key={t.id} className="ledger-row ledger-row--transfer">
                  <div>
                    <strong>{workspaceName(t.fromWorkspace)} → {workspaceName(t.toWorkspace)}</strong>
                    <span className="muted-text">
                      {new Date(t.date).toLocaleDateString()} {t.note ? `· ${t.note}` : ""}
                    </span>
                  </div>
                  <div className="ledger-row__right">
                    <b>{mf(t.amountMinor)}</b>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Section 5: Categories & Trends */}
      {sections.categories_trends && (
        <>
          <div className="two-col two-col--even">
            <section className="panel">
              <div className="panel__head" style={{ marginBottom: 12 }}>
                <h2 style={{ margin: 0 }}>Top spending categories</h2>
                {report.topCategories.length > 0 && (
                  <ShareCardButton
                    ariaLabel="Share top spending categories card"
                    onClick={() => {
                      const totalExp = report.topCategories.reduce((s, c) => s + (Number(c.total) || 0), 0) || 1;
                      setShareCard({
                        eyebrow: "Category Ranking",
                        title: "Top Spending Categories",
                        subtitle: report.scopeLabel,
                        workspaceName: report.scopeLabel,
                        periodLabel: report.period.label,
                        metrics: [
                          { label: "Total Expenses", value: mf(report.operating.expenseMinor), tone: "neg" },
                          { label: "Categories", value: String(report.topCategories.length) },
                        ],
                        bars: report.topCategories.slice(0, 6).map((c) => ({
                          label: c.name,
                          value: mf(c.totalMinor != null ? c.totalMinor : Math.round((Number(c.total) || 0) * 100)),
                          pct: c.pct != null ? c.pct : Math.round(((Number(c.total) || 0) / totalExp) * 100),
                          color: c.color || "#393185",
                        })),
                      });
                    }}
                  />
                )}
              </div>
              {report.topCategories.length === 0 ? (
                <EmptyState icon="reports" title="No expenses in this period">
                  Spending by category will appear here.
                </EmptyState>
              ) : (
                <div className="chart-wrap">
                  <ResponsiveContainer>
                    <BarChart data={report.topCategories} layout="vertical" margin={{ left: 4, right: 14, top: 6, bottom: 2 }}>
                      <CartesianGrid stroke={palette.grid} strokeDasharray="3 3" horizontal={false} />
                      <XAxis type="number" stroke={palette.axis} fontSize={11} tickLine={false} axisLine={false} tickFormatter={compactAxisFmt} />
                      <YAxis type="category" dataKey="name" stroke={palette.axis} fontSize={12} width={98} tickLine={false} axisLine={false} />
                      <Tooltip cursor={{ fill: palette.cursor }} content={<ChartTooltip formatter={chartFmt} showPct />} />
                      <Bar
                        dataKey="total"
                        name="Spent"
                        barSize={18}
                        radius={[0, 7, 7, 0]}
                        background={{ fill: palette.track, radius: 7 }}
                        isAnimationActive={false}
                      >
                        {report.topCategories.map((c) => <Cell key={c.name} fill={c.color || palette.brand} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            <section className="panel">
              <div className="panel__head" style={{ flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                <h2 style={{ marginBottom: 0 }}>Income vs expenses trend</h2>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <div className="chart-legend" aria-hidden="true">
                    <span><i className="chart-legend__dot" style={{ background: palette.income }} />Income</span>
                    <span><i className="chart-legend__dot" style={{ background: palette.expense }} />Expenses</span>
                  </div>
                  {trendSeries.length > 0 && (
                    <ShareCardButton
                      ariaLabel="Share income vs expenses trend card"
                      onClick={() =>
                        setShareCard({
                          eyebrow: "Cash Flow Trend",
                          title: "Income vs Expenses Trend",
                          subtitle: report.scopeLabel,
                          workspaceName: report.scopeLabel,
                          periodLabel: report.period.label,
                          metrics: [
                            { label: "Income", value: mf(report.operating.incomeMinor), tone: "pos" },
                            { label: "Expenses", value: mf(report.operating.expenseMinor), tone: "neg" },
                            { label: "Net Operating", value: mf(report.operating.netOperatingMinor), tone: report.operating.netOperatingMinor >= 0 ? "pos" : "neg" },
                          ],
                          chartMode: "bar",
                          seriesLabels: ["Income", "Expenses"],
                          chartSeries: trendSeries.map((b) => ({
                            label: b.label,
                            a: b.incomeDisplay,
                            b: b.expenseDisplay,
                          })),
                        })
                      }
                    />
                  )}
                </div>
              </div>
              <div className="chart-wrap">
                <ResponsiveContainer>
                  <BarChart data={trendSeries} margin={{ left: -4, right: 8, top: 8, bottom: 2 }} barGap={6}>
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
                    <Tooltip cursor={{ fill: palette.cursor }} content={<ChartTooltip formatter={chartFmt} />} />
                    <Bar dataKey="incomeDisplay" name="Income" fill="url(#repIncomeGrad)" radius={[6, 6, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                    <Bar dataKey="expenseDisplay" name="Expenses" fill="url(#repExpenseGrad)" radius={[6, 6, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          <div className="two-col two-col--even" style={{ marginBottom: 24 }}>
            <section className="panel">
              <div className="panel__head" style={{ marginBottom: 12 }}>
                <h2 style={{ margin: 0 }}>Where your money went</h2>
                {report.categories.length > 0 && (
                  <ShareCardButton
                    ariaLabel="Share where your money went card"
                    onClick={() =>
                      setShareCard({
                        eyebrow: "Expense Share",
                        title: "Where Your Money Went",
                        subtitle: report.scopeLabel,
                        workspaceName: report.scopeLabel,
                        periodLabel: report.period.label,
                        metrics: [
                          { label: "Total Spent", value: mf(report.operating.expenseMinor), tone: "neg" },
                          { label: "Top Share", value: `${report.categories[0]?.pct ?? 0}%` },
                        ],
                        bars: report.categories.slice(0, 6).map((c) => ({
                          label: c.name,
                          value: mf(c.totalMinor),
                          pct: c.pct,
                          color: c.color,
                        })),
                      })
                    }
                  />
                )}
              </div>
              {report.categories.length === 0 ? (
                <EmptyState icon="budgets" title="No spending to break down">
                  Add expenses to see their share by category.
                </EmptyState>
              ) : (
                <div className="donut">
                  <div className="donut__chart">
                    <ResponsiveContainer>
                      <PieChart>
                        <Pie
                          data={report.categories}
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
                          {report.categories.map((c) => <Cell key={c.name} fill={c.color} />)}
                        </Pie>
                        <Tooltip content={<ChartTooltip formatter={chartFmt} showPct />} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="donut__center" aria-hidden="true">
                      <span>Total spent</span>
                      <b>{compactAxisFmt(report.operating.expenseMinor / 100)}</b>
                    </div>
                  </div>
                  <ul className="donut__legend">
                    {report.categories.slice(0, 7).map((c) => (
                      <li key={c.name}>
                        <i className="dot" style={{ background: c.color }} />
                        <span>{c.name}</span>
                        <b>{c.pct}%</b>
                        <em>{mf(c.totalMinor)}</em>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            <section className="panel">
              <div className="panel__head" style={{ marginBottom: 12 }}>
                <h2 style={{ margin: 0 }}>Highlights &amp; Biggest Expenses</h2>
                <ShareCardButton
                  ariaLabel="Share highlights and biggest expenses card"
                  onClick={() =>
                    setShareCard({
                      eyebrow: "Report Highlights",
                      title: "Highlights & Biggest Expenses",
                      subtitle: report.scopeLabel,
                      workspaceName: report.scopeLabel,
                      periodLabel: report.period.label,
                      metrics: [
                        { label: "Avg Spend / Day", value: mf(report.operating.avgDailyExpenseMinor) },
                        { label: "Surplus Rate", value: report.operating.savingsRate == null ? "—" : `${Math.round(report.operating.savingsRate * 100)}%` },
                        { label: "Savings Allocated", value: mf(report.operating.savingsAllocatedMinor), tone: "pos" },
                      ],
                      bullets: report.biggestExpenses.slice(0, 5).map((e) => ({
                        title: e.label,
                        detail: `${mf(e.amountMinor)} · ${e.workspace} · ${new Date(e.date).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`,
                        tone: "warn",
                      })),
                    })
                  }
                />
              </div>
              <ul className="highlights">
                <li><span>Average spend per day</span><b>{mf(report.operating.avgDailyExpenseMinor)}</b></li>
                <li><span>Operating surplus rate</span><b>{report.operating.savingsRate == null ? "—" : `${Math.round(report.operating.savingsRate * 100)}%`}</b></li>
                <li><span>Personal savings allocated</span><b>{mf(report.operating.savingsAllocatedMinor)}</b></li>
                {!period.isAllTime && (
                  <li><span>Previous period</span><b>{mf(report.operating.prevIncomeMinor)} in · {mf(report.operating.prevExpenseMinor)} out</b></li>
                )}
              </ul>
              <h3 className="subhead">Biggest expenses</h3>
              {report.biggestExpenses.length === 0 ? (
                <p className="muted">None in this period.</p>
              ) : (
                <ul className="highlights">
                  {report.biggestExpenses.map((e) => (
                    <li key={e.id}>
                      <span>
                        {e.label} <small>{e.workspace} · {new Date(e.date).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</small>
                      </span>
                      <b>{mf(e.amountMinor)}</b>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}

      {/* Section 6: Account Ledger Reconciliation */}
      {sections.reconciliation && (
        <section className="panel" aria-label="Account ledger reconciliation">
          <div className="panel__head" style={{ flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
            <div>
              <h2 style={{ marginBottom: 2 }}>Account Ledger Reconciliation ({report.accounts.length})</h2>
              <p className="muted" style={{ margin: 0 }}>
                Every account subtotal reconciles with the consolidated cash, receivables, liabilities, and custodial positions above.
              </p>
            </div>
            <span className={`pill pill--${report.reconciliation.reconciled ? "ok" : "warn"}`}>
              {report.reconciliation.reconciled ? "Reconciled · Delta 0" : `Delta ${mf(report.reconciliation.balanceEquationDeltaMinor)}`}
            </span>
          </div>

          {report.accounts.length === 0 ? (
            <EmptyState icon="reports" title="No accounts selected">
              Enable at least one account group or pick a different scope above.
            </EmptyState>
          ) : (
            <div className="report-table-wrap">
              <table className="report-table">
                <thead>
                  <tr>
                    <th>Account</th>
                    <th>Classification</th>
                    <th>Inflow / Income</th>
                    <th>Outflow / Expense</th>
                    <th>Own Cash</th>
                    <th>Receivables</th>
                    <th>Liabilities</th>
                    <th>Third-Party Held</th>
                  </tr>
                </thead>
                <tbody>
                  {report.accounts.map((acc) => {
                    const af = (m) => fmtMinor(m || 0, acc.currency || cur);
                    return (
                      <tr key={acc.id}>
                        <td>
                          <strong>{acc.name}</strong>
                          <small>{acc.currency}</small>
                        </td>
                        <td>{acc.kind}</td>
                        <td>{af(acc.inflowMinor)}</td>
                        <td>{af(acc.outflowMinor)}</td>
                        <td><b>{af(acc.cashMinor)}</b></td>
                        <td>{af(acc.receivableMinor)}</td>
                        <td className={acc.liabilityMinor > 0 ? "text-neg" : ""}>{af(acc.liabilityMinor)}</td>
                        <td>{af(acc.heldThirdPartyMinor)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <InsightShareModal
        open={Boolean(shareCard)}
        card={shareCard}
        onClose={() => setShareCard(null)}
      />
    </div>
  );
}
