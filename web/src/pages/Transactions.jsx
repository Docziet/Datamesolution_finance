import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useData } from "../lib/store.jsx";
import { effectiveTransactions, txMinor } from "../../../shared/ledger.js";
import { buildHistoryPeriodOptions, inPeriod, resolvePeriod } from "../../../shared/periods.js";
import { fmtMinor } from "../../../shared/money.js";
import { useAuth } from "../context/AuthContext.jsx";
import TransactionForm from "../components/TransactionForm.jsx";
import TxRow from "../components/TxRow.jsx";
import EmptyState from "../components/EmptyState.jsx";
import Icon from "../components/Icon.jsx";
import Select from "../components/Select.jsx";
import SectionHubPopup from "../components/SectionHubPopup.jsx";
import PersonalObligationsPanel from "../components/PersonalObligationsPanel.jsx";
import ExternalProjectsPanel from "../components/ExternalProjectsPanel.jsx";
import PersonalAuditPanel from "../components/PersonalAuditPanel.jsx";
import { PageSkeleton } from "../components/Skeleton.jsx";
import { useToast } from "../components/Toast.jsx";
import { exportReportToPdf, exportRowsToCsv, exportRowsToExcel } from "../lib/exportUtils.js";

const VALID_TABS = ["ledger", "obligations", "projects", "audit"];
const PAGE_SIZE = 20;

export default function Transactions() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const {
    transactions,
    allTransactions,
    personalObligations,
    externalProjects,
    categories,
    model,
    fmt,
    ready,
    addTransaction,
    updateTransaction,
    reverseTransaction,
    deleteTransaction,
    restoreTransaction,
  } = useData();
  const toast = useToast();

  const tabParam = searchParams.get("tab") || "ledger";
  const tab = VALID_TABS.includes(tabParam) ? tabParam : "ledger";
  const setTab = (next) => setSearchParams(next === "ledger" ? {} : { tab: next });

  const [nowAnchor] = useState(() => new Date());
  const [periodId, setPeriodId] = useState("all_time");
  const [type, setType] = useState("");
  const [cat, setCat] = useState("");
  const [q, setQ] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);
  const [showReversals, setShowReversals] = useState(false);
  const [editing, setEditing] = useState(null);
  const [reversing, setReversing] = useState(null);
  const [reverseReason, setReverseReason] = useState("");
  const [reverseBusy, setReverseBusy] = useState(false);

  const catOf = (id) => categories.find((c) => c.id === id);

  const periodOptions = useMemo(
    () =>
      buildHistoryPeriodOptions(
        allTransactions.map((t) => t.date),
        { now: nowAnchor, includeAllTime: true, includeCustom: true }
      ),
    [allTransactions, nowAnchor]
  );

  const activePeriod = useMemo(
    () => resolvePeriod(periodId, nowAnchor, { from: fromDate, to: toDate }),
    [periodId, nowAnchor, fromDate, toDate]
  );

  const reversedIds = useMemo(
    () => new Set(allTransactions.filter((t) => t.reversalOf).map((t) => t.reversalOf)),
    [allTransactions]
  );

  const sourceList = showReversals ? allTransactions : transactions;
  const rows = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const useExplicitDates = periodId === "custom" || Boolean(fromDate || toDate);
    const fromMs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null;
    const toMs = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : null;
    return sourceList.filter((t) => {
      if (type && t.type !== type) return false;
      if (cat && t.categoryId !== cat) return false;
      if (useExplicitDates) {
        const ms = new Date(t.date).getTime();
        if (fromMs != null && ms < fromMs) return false;
        if (toMs != null && ms > toMs) return false;
      } else if (periodId !== "all_time") {
        if (!inPeriod(t.date, activePeriod)) return false;
      }
      if (ql) {
        const hay = `${t.note || ""} ${catOf(t.categoryId)?.name || ""}`.toLowerCase();
        if (!hay.includes(ql)) return false;
      }
      return true;
    });
  }, [sourceList, type, cat, q, periodId, activePeriod, fromDate, toDate, categories]); // eslint-disable-line react-hooks/exhaustive-deps

  const periodTotals = useMemo(() => {
    const cleanRows = effectiveTransactions(rows);
    let incomeMinor = 0;
    let expenseMinor = 0;
    let savingsMinor = 0;
    for (const t of cleanRows) {
      const m = txMinor(t);
      if (t.type === "income") incomeMinor += m;
      else if (t.type === "expense") expenseMinor += m;
      else if (t.type === "savings") savingsMinor += m;
    }
    return {
      incomeMinor,
      expenseMinor,
      savingsMinor,
      netCashFlowMinor: incomeMinor - expenseMinor,
      activeCount: cleanRows.length,
    };
  }, [rows]);

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const startIdx = (currentPage - 1) * PAGE_SIZE;
  const pagedRows = useMemo(() => rows.slice(startIdx, startIdx + PAGE_SIZE), [rows, startIdx]);

  if (!ready) return <PageSkeleton />;

  function clearAllFilters() {
    setPeriodId("all_time");
    setType("");
    setCat("");
    setQ("");
    setFromDate("");
    setToDate("");
    setPage(1);
  }

  function buildLedgerExportData() {
    const headers = ["Date", "Type", "Category", "Amount", "Note", "ReversalOf"];
    const bodyRows = rows.map((t) => [
      new Date(t.date).toISOString().slice(0, 10),
      t.type,
      categories.find((c) => c.id === t.categoryId)?.name || "",
      fmtMinor(txMinor(t), user?.currency || "NGN"),
      t.note || "",
      t.reversalOf || "",
    ]);
    return { headers, bodyRows };
  }

  function exportCSV() {
    const { headers, bodyRows } = buildLedgerExportData();
    exportRowsToCsv({
      filename: `datamesolution-ledger-${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows: bodyRows,
    });
    toast.success(`Exported ${rows.length} ledger entr${rows.length === 1 ? "y" : "ies"} to CSV`);
  }

  function exportExcel() {
    const { headers, bodyRows } = buildLedgerExportData();
    const curCode = user?.currency || "NGN";
    exportRowsToExcel({
      filename: `datamesolution-ledger-${new Date().toISOString().slice(0, 10)}.xlsx`,
      sheetName: "Ledger",
      summaryRows: [
        ["Income", fmtMinor(periodTotals.incomeMinor, curCode)],
        ["Expenses", fmtMinor(periodTotals.expenseMinor, curCode)],
        ["Net Cash Flow", fmtMinor(periodTotals.netCashFlowMinor, curCode)],
      ],
      headers,
      rows: bodyRows,
    });
    toast.success(`Exported ${rows.length} ledger entr${rows.length === 1 ? "y" : "ies"} to Excel`);
  }

  async function exportPdf() {
    const { headers, bodyRows } = buildLedgerExportData();
    const curCode = user?.currency || "NGN";
    await exportReportToPdf({
      filename: `datamesolution-ledger-${new Date().toISOString().slice(0, 10)}.pdf`,
      title: "Financial Ledger Export",
      subtitle: `${rows.length} record${rows.length === 1 ? "" : "s"} · Period: ${activePeriod?.label || "All time"}`,
      summaryPairs: [
        { label: "Total Income", value: fmtMinor(periodTotals.incomeMinor, curCode) },
        { label: "Total Expenses", value: fmtMinor(periodTotals.expenseMinor, curCode) },
        { label: "Net Cash Flow", value: fmtMinor(periodTotals.netCashFlowMinor, curCode) },
        { label: "Active Entries", value: String(periodTotals.activeCount) },
      ],
      headers,
      rows: bodyRows,
    });
    toast.success(`Exported ${rows.length} ledger entr${rows.length === 1 ? "y" : "ies"} to PDF`);
  }

  async function handleDelete(tx) {
    await deleteTransaction(tx.id);
    if (editing?.id === tx.id) setEditing(null);
    toast.info("Transaction deleted", { action: { label: "Undo", onClick: () => restoreTransaction(tx.id) } });
  }

  async function confirmReverse(e) {
    e.preventDefault();
    if (!reversing || reverseBusy) return;
    setReverseBusy(true);
    try {
      await reverseTransaction(reversing.id, reverseReason);
      toast.info("Reversal entry recorded (original preserved in audit trail)");
      if (editing?.id === reversing.id) setEditing(null);
      setReversing(null);
      setReverseReason("");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setReverseBusy(false);
    }
  }

  const filtered = Boolean(periodId !== "all_time" || type || cat || q.trim() || fromDate || toDate);
  const cur = user?.currency || "NGN";

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">First-Class Financial Ledger</p>
          <h1>Ledger</h1>
          <p className="muted" style={{ margin: "4px 0 0", fontSize: 13 }}>
            {tab === "ledger"
              ? "Your own personal income, expenses, savings, and transfers."
              : tab === "obligations"
                ? "Money you borrowed or lent out — with part repayments and due dates."
                : tab === "projects"
                  ? "Church vows, held funds, and reimbursable projects kept separate from your own cash."
                  : "Complete record history and balance checks for your account."}
          </p>
        </div>
        {tab === "ledger" && (
          <SectionHubPopup
            compact
            hideActiveState
            eyebrow="Ledger exports"
            title="Export Personal Ledger"
            triggerLabel="Export"
            triggerIcon="download"
            triggerVariant="secondary"
            items={[
              { id: "pdf", label: "Export PDF", description: `Formatted statement for ${rows.length} record${rows.length === 1 ? "" : "s"}`, icon: "reports", tone: "repayment", disabled: !rows.length, onClick: exportPdf },
              { id: "excel", label: "Export Excel", description: "Spreadsheet with summary & line items", icon: "download", tone: "income", disabled: !rows.length, onClick: exportExcel },
              { id: "csv", label: "Export CSV", count: rows.length, description: "Raw rows for external tools or backups", icon: "download", tone: "transfer", disabled: !rows.length, onClick: exportCSV },
            ]}
          />
        )}
      </div>

      <div style={{ marginBottom: 22 }}>
        <SectionHubPopup
          eyebrow="Ledger section"
          title="Open Ledger Section"
          triggerLabel="Switch / Record"
          triggerIcon="sliders"
          triggerVariant="primary"
          activeId={tab}
          items={[
            {
              id: "ledger",
              label: "Personal Ledger",
              count: transactions.length,
              description: "Record income, expenses, savings & transfers",
              icon: "transactions",
              tone: "income",
              onClick: () => setTab("ledger"),
            },
            {
              id: "obligations",
              label: "Borrowing & Lending",
              count: personalObligations.length,
              description: "Track loans given, borrowed & repayments",
              icon: "credit",
              tone: "loan",
              onClick: () => setTab("obligations"),
            },
            {
              id: "projects",
              label: "Projects, Vows & Held Funds",
              count: externalProjects.length,
              description: "Third-party funds, church pledges & vows",
              icon: "shield",
              tone: "held",
              onClick: () => setTab("projects"),
            },
            {
              id: "audit",
              label: "Audit Trail",
              description: "Review complete history & reversal entries",
              icon: "clock",
              tone: "transfer",
              onClick: () => setTab("audit"),
            },
          ]}
        />
      </div>

      {tab === "ledger" && (
        <div className="two-col">
          <section className="panel" id="tx-form-panel">
            <h2>{editing ? "Edit transaction" : "Add transaction"}</h2>
            <TransactionForm
              key={editing?.id || "new"}
              categories={categories}
              model={model}
              fmt={fmt}
              initial={editing || undefined}
              onSubmit={async (f) => {
                if (editing) {
                  await updateTransaction(editing.id, f);
                  setEditing(null);
                  toast.success("Transaction updated");
                } else {
                  await addTransaction(f);
                  toast.success("Transaction added");
                }
              }}
              onCancel={() => setEditing(null)}
            />
          </section>
          <section className="panel">
            <div className="panel__head" style={{ flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
              <h2 style={{ margin: 0 }}>History ({rows.length})</h2>
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={showReversals}
                  onChange={(e) => {
                    setShowReversals(e.target.checked);
                    setPage(1);
                  }}
                />
                <span>Include reversed entries</span>
              </label>
            </div>
            <div className="filters">
              <span className="filters__searchwrap">
                <Icon name="search" size={16} />
                <input
                  className="filters__search"
                  placeholder="Search notes or categories…"
                  aria-label="Search transactions"
                  value={q}
                  onChange={(e) => {
                    setQ(e.target.value);
                    setPage(1);
                  }}
                />
              </span>
              <Select
                value={periodId}
                onChange={(e) => {
                  const next = e.target.value;
                  setPeriodId(next);
                  if (next !== "custom") {
                    setFromDate("");
                    setToDate("");
                  }
                  setPage(1);
                }}
                aria-label="Filter by period"
              >
                {periodOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </Select>
              <Select
                value={type}
                onChange={(e) => {
                  setType(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by type"
              >
                <option value="">All types</option>
                <option value="income">Income</option>
                <option value="expense">Expense</option>
                <option value="savings">Savings</option>
              </Select>
              <Select
                value={cat}
                onChange={(e) => {
                  setCat(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by category"
              >
                <option value="">All categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id} data-color={c.color}>
                    {c.name}
                  </option>
                ))}
              </Select>
              {(periodId === "custom" || fromDate || toDate) && (
                <div className="filters__dates">
                  <input
                    type="date"
                    className="filters__date"
                    aria-label="From date"
                    title="From date"
                    value={fromDate}
                    onChange={(e) => {
                      setPeriodId("custom");
                      setFromDate(e.target.value);
                      setPage(1);
                    }}
                  />
                  <input
                    type="date"
                    className="filters__date"
                    aria-label="To date"
                    title="To date"
                    value={toDate}
                    onChange={(e) => {
                      setPeriodId("custom");
                      setToDate(e.target.value);
                      setPage(1);
                    }}
                  />
                </div>
              )}
              {filtered && (
                <button type="button" className="btn btn--ghost btn--small filters__clear" onClick={clearAllFilters}>
                  Clear
                </button>
              )}
            </div>

            <div className="ledger-period-summary" aria-label="Filtered ledger totals">
              <div>
                <span>Income</span>
                <b className="text-pos">{fmtMinor(periodTotals.incomeMinor, cur)}</b>
              </div>
              <div>
                <span>Expenses</span>
                <b className="text-neg">{fmtMinor(periodTotals.expenseMinor, cur)}</b>
              </div>
              <div>
                <span>Net cash flow</span>
                <b className={periodTotals.netCashFlowMinor < 0 ? "text-neg" : ""}>
                  {fmtMinor(periodTotals.netCashFlowMinor, cur)}
                </b>
              </div>
              <div>
                <span>Savings</span>
                <b>{fmtMinor(periodTotals.savingsMinor, cur)}</b>
              </div>
            </div>
            {rows.length === 0 ? (
              filtered ? (
                <EmptyState
                  icon="search"
                  title="No transactions match"
                  action={
                    <button
                      type="button"
                      className="btn btn--ghost btn--small"
                      onClick={clearAllFilters}
                    >
                      Clear filters
                    </button>
                  }
                >
                  Try a different search, category, or date range.
                </EmptyState>
              ) : (
                <EmptyState icon="transactions" title="No transactions yet">
                  Add your first income or expense using the form.
                </EmptyState>
              )
            ) : (
              <>
                <div className="tx-list__head" aria-hidden="true">
                  <span />
                  <span>Transaction</span>
                  <span>Category</span>
                  <span>Amount</span>
                  <span />
                </div>
                <ul className="tx-list tx-list--actions">
                  {pagedRows.map((t) => (
                    <TxRow
                      key={t.id}
                      tx={t}
                      category={catOf(t.categoryId)}
                      fmt={fmt}
                      isReversed={reversedIds.has(t.id)}
                      onEdit={(tx) => {
                        setEditing(tx);
                        document
                          .getElementById("tx-form-panel")
                          ?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                      onReverse={(tx) => {
                        setReversing(tx);
                        setReverseReason("");
                      }}
                      onDelete={handleDelete}
                    />
                  ))}
                </ul>
                {totalPages > 1 && (
                  <nav className="pagination-bar" aria-label="Transaction pages">
                    <span className="pagination-bar__info">
                      Showing {startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, rows.length)} of {rows.length}
                    </span>
                    <div className="pagination-bar__controls">
                      <button
                        type="button"
                        className="btn btn--ghost btn--small"
                        disabled={currentPage <= 1}
                        onClick={() => setPage(Math.max(1, currentPage - 1))}
                      >
                        Previous
                      </button>
                      <span className="pagination-bar__page">
                        Page {currentPage} of {totalPages}
                      </span>
                      <button
                        type="button"
                        className="btn btn--ghost btn--small"
                        disabled={currentPage >= totalPages}
                        onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
                      >
                        Next
                      </button>
                    </div>
                  </nav>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {tab === "obligations" && <PersonalObligationsPanel />}
      {tab === "projects" && <ExternalProjectsPanel />}
      {tab === "audit" && <PersonalAuditPanel />}

      {reversing && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Reverse posted transaction"
          onClick={() => setReversing(null)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__head">
              <div>
                <p className="eyebrow">Audit-safe correction</p>
                <h2 style={{ margin: 0 }}>Reverse Transaction</h2>
              </div>
              <button
                type="button"
                className="btn btn--ghost btn--small"
                aria-label="Close reversal dialog"
                onClick={() => setReversing(null)}
              >
                <Icon name="x" size={16} />
              </button>
            </div>
            <p className="modal-card__lead">
              Creates a linked reversal entry for{" "}
              <strong>{reversing.note || reversing.type}</strong> ({fmt(reversing.amount)}) while preserving the original record in your audit history.
            </p>
            <form className="tx-form" onSubmit={confirmReverse}>
              <label>
                Reason for reversal (optional)
                <input
                  value={reverseReason}
                  onChange={(e) => setReverseReason(e.target.value)}
                  placeholder="e.g. Entered wrong amount or duplicate post"
                  autoFocus
                />
              </label>
              <div className="modal-card__foot">
                <button type="button" className="btn btn--ghost" onClick={() => setReversing(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn--primary" disabled={reverseBusy}>
                  {reverseBusy ? "Reversing…" : "Confirm Reversal"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
