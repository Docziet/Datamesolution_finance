import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useAuth } from "../context/AuthContext.jsx";
import { useData } from "../lib/store.jsx";
import { useToast } from "../components/Toast.jsx";
import { PageSkeleton } from "../components/Skeleton.jsx";
import StatCard from "../components/StatCard.jsx";
import EmptyState from "../components/EmptyState.jsx";
import Icon from "../components/Icon.jsx";
import Select from "../components/Select.jsx";
import { ChartTooltip, compactAxisFmt, useChartPalette } from "../components/ChartTooltip.jsx";
import { ContactAllocationModal } from "./UnifiedContactProfile.jsx";
import { fmtMinor } from "../../../shared/money.js";
import WhatsAppActionModal from "../components/WhatsAppActionModal.jsx";

export default function MyMoneyOwed() {
  const { user } = useAuth();
  const {
    unifiedDebt,
    businesses,
    loading,
    addPersonalObligation,
    allocateContactPayment,
    mergeUnifiedContacts,
  } = useData();
  const toast = useToast();
  const palette = useChartPalette();

  const cur = unifiedDebt?.currency || user?.currency || "NGN";
  const fmt = (m, c = cur) => fmtMinor(m, c);

  const [query, setQuery] = useState("");
  const [wsFilter, setWsFilter] = useState("all");
  const [dirFilter, setDirFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("open");

  const [allocTarget, setAllocTarget] = useState(null);
  const [allocDir, setAllocDir] = useState("receivable");
  const [waTarget, setWaTarget] = useState(null);
  const [showNewDebt, setShowNewDebt] = useState(false);
  const [newKind, setNewKind] = useState("borrowed");
  const [newWs, setNewWs] = useState("personal");
  const [newCounterparty, setNewCounterparty] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPrincipal, setNewPrincipal] = useState("");
  const [newInterest, setNewInterest] = useState("");
  const [newFee, setNewFee] = useState("");
  const [newDueDate, setNewDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
  });
  const [newNotes, setNewNotes] = useState("");
  const [linkLedgerTx, setLinkLedgerTx] = useState(true);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveErr, setSaveErr] = useState("");

  const [mergeSuggestion, setMergeSuggestion] = useState(null);
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [mergeBusy, setMergeBusy] = useState(false);

  const contacts = useMemo(() => unifiedDebt?.contacts || [], [unifiedDebt]);

  const filteredContacts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return contacts.filter((c) => {
      if (q) {
        const hay = `${c.displayName} ${c.phone || ""} ${c.email || ""} ${(c.workspaces || []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (wsFilter !== "all" && !(c.workspaceIds || []).includes(wsFilter)) {
        return false;
      }
      if (dirFilter === "receivable" && c.receivableMinor <= 0) return false;
      if (dirFilter === "payable" && c.payableMinor <= 0) return false;

      if (statusFilter === "open" && c.openCount === 0) return false;
      if (statusFilter === "overdue" && c.totalOverdueMinor <= 0) return false;
      if (statusFilter === "partial") {
        const hasPartial = (c.openObligations || []).some((o) => o.repaidMinor > 0 && o.outstandingMinor > 0);
        if (!hasPartial) return false;
      }
      if (statusFilter === "settled" && (c.openCount > 0 || c.settledCount === 0)) return false;

      return true;
    });
  }, [contacts, query, wsFilter, dirFilter, statusFilter]);

  const agingData = useMemo(() => {
    const recv = unifiedDebt?.agingReceivables || [];
    const pay = unifiedDebt?.agingPayables || [];
    return recv.map((r, i) => ({
      bucket: r.label,
      "Owed to Me": (r.minor || 0) / 100,
      "I Owe": (pay[i]?.minor || 0) / 100,
    }));
  }, [unifiedDebt]);

  async function handleCreateDebt(e) {
    e.preventDefault();
    setSaveErr("");
    if (!newCounterparty.trim()) {
      setSaveErr("Counterparty name is required.");
      return;
    }
    const principalNum = Number(newPrincipal);
    if (!Number.isFinite(principalNum) || principalNum <= 0) {
      setSaveErr("Enter a valid principal amount above 0.");
      return;
    }
    const principalMinor = Math.round(principalNum * 100);
    const interestNum = Math.max(0, Number(newInterest || 0));
    const feeMinor = Math.round(Math.max(0, Number(newFee || 0)) * 100);
    const interestRate = principalNum > 0 && interestNum > 0 ? Number(((interestNum / principalNum) * 100).toFixed(6)) : 0;
    setSaveBusy(true);
    try {
      await addPersonalObligation({
        kind: newKind,
        workspaceId: newWs,
        counterparty: newCounterparty.trim(),
        phone: newPhone.trim() || null,
        email: newEmail.trim() || null,
        principalMinor,
        interestRate,
        feeMinor,
        dueDate: new Date(`${newDueDate}T12:00:00`).toISOString(),
        notes: newNotes.trim() || null,
        linkLedgerTransaction: newWs === "personal" && linkLedgerTx,
      });
      toast.success(
        newKind === "borrowed" ? "Loan received recorded under your liabilities." : "Loan given recorded under your receivables."
      );
      setShowNewDebt(false);
      setNewCounterparty("");
      setNewPhone("");
      setNewEmail("");
      setNewPrincipal("");
      setNewInterest("");
      setNewFee("");
      setNewNotes("");
    } catch (err) {
      setSaveErr(err?.message || "Could not record loan.");
    } finally {
      setSaveBusy(false);
    }
  }

  async function confirmSuggestionMerge() {
    if (!mergeSuggestion || !mergeTargetId) return;
    const targetGroup = mergeSuggestion.contacts.find((c) => c.id === mergeTargetId);
    const sourceGroups = mergeSuggestion.contacts.filter((c) => c.id !== mergeTargetId);
    if (!targetGroup || !sourceGroups.length) return;
    setMergeBusy(true);
    try {
      await mergeUnifiedContacts({
        targetGroup,
        sourceGroups,
        reason: `Merged duplicate name group "${targetGroup.displayName}" from My Money Owed`,
      });
      toast.success(`Merged ${sourceGroups.length + 1} records into ${targetGroup.displayName}.`);
      setMergeSuggestion(null);
    } catch (err) {
      toast.error(err?.message || "Merge failed.");
    } finally {
      setMergeBusy(false);
    }
  }

  if (loading) return <PageSkeleton />;

  const suggestions = unifiedDebt?.duplicateSuggestions || [];

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Cross-Workspace Debt Hub</p>
          <h1>My Money Owed</h1>
        </div>
        <div className="hero__actions">
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => {
              setSaveErr("");
              setShowNewDebt(true);
            }}
          >
            <Icon name="plus" size={16} /> Record Loan / Debt
          </button>
        </div>
      </div>

      <section className="stat-grid" aria-label="Cross-workspace debt totals">
        <StatCard
          label="Total Owed to Me"
          value={fmt(unifiedDebt?.totalOwedToMeMinor || 0)}
          tone="pos"
          icon="arrowDown"
          hint={`${unifiedDebt?.activeContactsOwingCount || 0} active debtor(s)`}
          active={dirFilter === "receivable"}
          onClick={() => setDirFilter((d) => (d === "receivable" ? "all" : "receivable"))}
        />
        <StatCard
          label="Total I Owe"
          value={fmt(unifiedDebt?.totalIOweMinor || 0)}
          tone="neg"
          icon="arrowUp"
          hint={`${unifiedDebt?.activeLendersCount || 0} active lender(s)`}
          active={dirFilter === "payable"}
          onClick={() => setDirFilter((d) => (d === "payable" ? "all" : "payable"))}
        />
        <StatCard
          label="Net Debt Position"
          value={fmt(unifiedDebt?.netDebtPositionMinor || 0)}
          tone={(unifiedDebt?.netDebtPositionMinor || 0) >= 0 ? "brand" : "neg"}
          icon="wallet"
          hint={(unifiedDebt?.netDebtPositionMinor || 0) >= 0 ? "More owed to you" : "Net borrower"}
          onClick={() => {
            setDirFilter("all");
            setStatusFilter("open");
          }}
        />
        <StatCard
          label="Total Overdue"
          value={fmt(unifiedDebt?.totalOverdueMinor || 0)}
          tone={(unifiedDebt?.totalOverdueMinor || 0) > 0 ? "neg" : "neutral"}
          icon="alert"
          hint={
            unifiedDebt?.totalOverdueMinor > 0
              ? `Receivable ${fmt(unifiedDebt.overdueOwedToMeMinor)} · Payable ${fmt(unifiedDebt.overdueIOweMinor)}`
              : "Nothing overdue right now"
          }
          active={statusFilter === "overdue"}
          onClick={() => setStatusFilter((s) => (s === "overdue" ? "open" : "overdue"))}
        />
      </section>

      {suggestions.length > 0 && (
        <section className="intent-banner" aria-label="Duplicate contact suggestions">
          <div className="intent-banner__copy">
            <strong>
              {suggestions.length} possible duplicate counterparty group{suggestions.length === 1 ? "" : "s"} detected
            </strong>
            <small>
              Matching names were kept separate until you confirm they belong to the same person or company.
            </small>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {suggestions.slice(0, 3).map((sg) => (
              <button
                key={sg.id}
                type="button"
                className="btn btn--ghost btn--small"
                onClick={() => {
                  setMergeSuggestion(sg);
                  setMergeTargetId(sg.contacts[0]?.id || "");
                }}
              >
                Review &ldquo;{sg.contacts[0]?.displayName}&rdquo; ({sg.contacts.length})
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="two-col--even" style={{ marginTop: 0, marginBottom: 24 }}>
        <section className="panel">
          <div className="panel__head" style={{ marginBottom: 12 }}>
            <h2>Aging Distribution</h2>
            <span className="muted-text" style={{ fontSize: "0.78rem" }}>{cur}</span>
          </div>
          <div style={{ width: "100%", height: 220 }}>
            <ResponsiveContainer>
              <BarChart data={agingData} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={palette.grid} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="bucket" stroke={palette.axis} fontSize={11} tickLine={false} />
                <YAxis stroke={palette.axis} fontSize={11} tickLine={false} tickFormatter={compactAxisFmt} width={48} />
                <Tooltip
                  cursor={{ fill: palette.cursor }}
                  content={<ChartTooltip formatter={(v) => fmt(Math.round(Number(v || 0) * 100))} />}
                />
                <Legend wrapperStyle={{ fontSize: "0.78rem" }} />
                <Bar dataKey="Owed to Me" fill={palette.income} radius={[4, 4, 0, 0]} />
                <Bar dataKey="I Owe" fill={palette.expense} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="panel">
          <div className="panel__head" style={{ marginBottom: 12 }}>
            <h2>By Workspace</h2>
            {wsFilter !== "all" && (
              <button type="button" className="btn btn--ghost btn--small" onClick={() => setWsFilter("all")}>
                Show All
              </button>
            )}
          </div>
          <div className="owed-list">
            {(unifiedDebt?.byWorkspace || []).map((w) => (
              <button
                key={w.workspaceId}
                type="button"
                onClick={() => setWsFilter((prev) => (prev === w.workspaceId ? "all" : w.workspaceId))}
                className={`owed-contact-row${wsFilter === w.workspaceId ? " is-selected" : ""}`}
              >
                <div className="owed-contact-row__main" style={{ minWidth: 160 }}>
                  <strong style={{ color: "var(--navy)" }}>{w.workspaceName}</strong>
                  <div className="ledger-meta-line">
                    <span>{w.currency}</span>
                    <span className="ledger-meta-sep">·</span>
                    <span>{w.openCount} open item(s)</span>
                  </div>
                </div>
                <div className="owed-contact-row__figures">
                  <div>
                    <small>Owed to Me</small>
                    <strong className="text-pos">{fmt(w.receivableMinor, w.currency)}</strong>
                  </div>
                  <div>
                    <small>I Owe</small>
                    <strong className="text-neg">{fmt(w.payableMinor, w.currency)}</strong>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="panel__head" style={{ marginBottom: 14, flexWrap: "wrap", gap: 8 }}>
          <div>
            <h2>Counterparties Ledger ({filteredContacts.length})</h2>
            <p className="muted" style={{ marginTop: 2 }}>
              Unified view of every person and customer across Personal and Business workspaces.
            </p>
          </div>
        </div>

        <div className="owed-filters">
          <input
            type="search"
            placeholder="Search name, phone, email…"
            aria-label="Search counterparties"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Select value={wsFilter} onChange={(e) => setWsFilter(e.target.value)} aria-label="Filter by workspace">
            <option value="all">All Workspaces</option>
            <option value="personal">Personal Account</option>
            {businesses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
          <Select value={dirFilter} onChange={(e) => setDirFilter(e.target.value)} aria-label="Filter by direction">
            <option value="all">All Directions</option>
            <option value="receivable">Owed to Me</option>
            <option value="payable">I Owe</option>
          </Select>
          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status">
            <option value="open">Open Balances</option>
            <option value="overdue">Overdue Only</option>
            <option value="partial">Partially Paid</option>
            <option value="settled">Settled History</option>
            <option value="all">All Contacts</option>
          </Select>
        </div>

        {filteredContacts.length === 0 ? (
          <EmptyState
            icon="credit"
            title="No matching counterparties"
            body="Adjust your search filters or record a new credit sale, loan given, or loan received."
          />
        ) : (
          <div className="owed-list">
            {filteredContacts.map((c) => {
              const tone =
                c.totalOverdueMinor > 0
                  ? "overdue"
                  : c.openCount === 0
                    ? "settled"
                    : (c.netPositionMinor ?? (c.receivableMinor || 0) - (c.payableMinor || 0)) < 0
                      ? "payable"
                      : "receivable";
              const avatarTone =
                tone === "overdue"
                  ? "expense"
                  : tone === "settled"
                    ? "income"
                    : tone === "payable"
                      ? "loan"
                      : "held";
              const initials =
                String(c.displayName || "?")
                  .trim()
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((w) => w[0]?.toUpperCase() || "")
                  .join("") || "?";
              return (
              <div key={c.id} className={`owed-contact-row owed-contact-row--${tone}`}>
                <span className={`tx-avatar tx-avatar--${avatarTone}`} aria-hidden="true">
                  {initials}
                </span>
                <div className="owed-contact-row__main">
                  <Link
                    to={`/contacts/${encodeURIComponent(c.id)}`}
                    className="owed-contact-row__name"
                  >
                    {c.displayName}
                  </Link>
                  <div className="ledger-meta-line">
                    <span>{c.workspaces?.join(", ") || "Personal Account"}</span>
                    {c.phone && (
                      <>
                        <span className="ledger-meta-sep">·</span>
                        <span>{c.phone}</span>
                      </>
                    )}
                    {c.earliestDueDate && c.openCount > 0 && (
                      <>
                        <span className="ledger-meta-sep">·</span>
                        <span>Next due {new Date(c.earliestDueDate).toLocaleDateString()}</span>
                      </>
                    )}
                    {c.totalOverdueMinor > 0 && (
                      <>
                        <span className="ledger-meta-sep">·</span>
                        <span className="text-neg">
                          <strong>Overdue {fmt(c.totalOverdueMinor)} ({c.maxDaysOverdue}d)</strong>
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="owed-contact-row__figures">
                  <div>
                    <small>Owed to Me</small>
                    <strong className={c.receivableMinor > 0 ? "text-pos" : ""}>
                      {fmt(c.receivableMinor)}
                    </strong>
                  </div>
                  <div>
                    <small>I Owe</small>
                    <strong className={c.payableMinor > 0 ? "text-neg" : ""}>
                      {fmt(c.payableMinor)}
                    </strong>
                  </div>
                  <div>
                    <small>Net</small>
                    <strong className={c.netPositionMinor >= 0 ? "text-pos" : "text-neg"}>
                      {fmt(c.netPositionMinor)}
                    </strong>
                  </div>
                </div>

                <div className="owed-contact-row__actions">
                  {(c.openReceivables?.length > 0 || c.openPayables?.length > 0) && (
                    <button
                      type="button"
                      className="btn btn--primary btn--small"
                      onClick={() => {
                        setAllocTarget(c);
                        setAllocDir(c.openReceivables?.length > 0 ? "receivable" : "payable");
                      }}
                    >
                      Pay / Allocate
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn--ghost btn--small"
                    onClick={() => setWaTarget(c)}
                  >
                    WhatsApp
                  </button>
                  <Link
                    to={`/contacts/${encodeURIComponent(c.id)}`}
                    className="btn btn--ghost btn--small"
                  >
                    Profile
                  </Link>
                </div>
              </div>
              );
            })}
          </div>
        )}
      </section>

      {allocTarget && (
        <ContactAllocationModal
          contact={allocTarget}
          initialDirection={allocDir}
          currency={cur}
          allocateContactPayment={allocateContactPayment}
          onClose={() => setAllocTarget(null)}
        />
      )}

      {showNewDebt && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saveBusy) setShowNewDebt(false);
          }}
        >
          <div className="modal-card modal-card--wide" role="dialog" aria-modal="true" aria-label="Record loan or debt">
            <div className="modal-card__head">
              <div>
                <p className="eyebrow">Financing &amp; Debt Entry</p>
                <h3>Record Loan Received or Given</h3>
              </div>
              <button
                type="button"
                className="btn btn--ghost btn--small"
                onClick={() => setShowNewDebt(false)}
                aria-label="Close modal"
              >
                <Icon name="x" size={16} />
              </button>
            </div>
            <form onSubmit={handleCreateDebt} className="tx-form" style={{ marginTop: 10 }}>
              <div className="tx-form__row">
                <div>
                  <label htmlFor="debt-kind">Direction</label>
                  <Select id="debt-kind" value={newKind} onChange={(e) => setNewKind(e.target.value)}>
                    <option value="borrowed">Loan Received (I Borrowed Money)</option>
                    <option value="lent">Loan Given (I Lent Money)</option>
                  </Select>
                </div>
                <div>
                  <label htmlFor="debt-ws">Workspace</label>
                  <Select id="debt-ws" value={newWs} onChange={(e) => setNewWs(e.target.value)}>
                    <option value="personal">Personal Account</option>
                    {businesses.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.currency})
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="tx-form__row">
                <div>
                  <label htmlFor="debt-who">Counterparty Name</label>
                  <input
                    id="debt-who"
                    type="text"
                    required
                    placeholder="Person or lender/borrower name"
                    value={newCounterparty}
                    onChange={(e) => setNewCounterparty(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="debt-due">Due Date</label>
                  <input
                    id="debt-due"
                    type="date"
                    required
                    value={newDueDate}
                    onChange={(e) => setNewDueDate(e.target.value)}
                  />
                </div>
              </div>

              <div className="tx-form__row">
                <div>
                  <label htmlFor="debt-phone">Phone (optional — auto-links matching records)</label>
                  <input
                    id="debt-phone"
                    type="tel"
                    placeholder="e.g. 08031234567"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="debt-email">Email (optional)</label>
                  <input
                    id="debt-email"
                    type="email"
                    placeholder="name@example.com"
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                  />
                </div>
              </div>

              <div className="tx-form__row" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
                <div>
                  <label htmlFor="debt-principal">Principal</label>
                  <input
                    id="debt-principal"
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    placeholder="0.00"
                    value={newPrincipal}
                    onChange={(e) => setNewPrincipal(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="debt-interest">Interest (optional)</label>
                  <input
                    id="debt-interest"
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={newInterest}
                    onChange={(e) => setNewInterest(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="debt-fee">Fee (optional)</label>
                  <input
                    id="debt-fee"
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={newFee}
                    onChange={(e) => setNewFee(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="debt-notes">Notes (optional)</label>
                <input
                  id="debt-notes"
                  type="text"
                  placeholder="Purpose or terms"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                />
              </div>

              {newWs === "personal" && (
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={linkLedgerTx}
                    onChange={(e) => setLinkLedgerTx(e.target.checked)}
                  />
                  <span>Also log a non-P&amp;L financing entry in Personal Transactions</span>
                </label>
              )}

              {saveErr && <p className="form-err">{saveErr}</p>}

              <div className="modal-card__foot">
                <button type="button" className="btn btn--ghost" onClick={() => setShowNewDebt(false)} disabled={saveBusy}>
                  Cancel
                </button>
                <button type="submit" className="btn btn--primary" disabled={saveBusy}>
                  {saveBusy ? "Saving…" : newKind === "borrowed" ? "Save Loan Received" : "Save Loan Given"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {mergeSuggestion && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !mergeBusy) setMergeSuggestion(null);
          }}
        >
          <div className="modal-card modal-card--wide" role="dialog" aria-modal="true" aria-label="Confirm contact merge">
            <div className="modal-card__head">
              <div>
                <p className="eyebrow">Duplicate Review</p>
                <h3>Merge {mergeSuggestion.contacts.length} matching records?</h3>
              </div>
              <button type="button" className="btn btn--ghost btn--small" onClick={() => setMergeSuggestion(null)} aria-label="Close modal">
                <Icon name="x" size={16} />
              </button>
            </div>
            <p className="muted" style={{ marginTop: 4 }}>
              Choose the primary record to keep. All obligations and payments from the other records will be combined under it.
            </p>
            <div className="tx-form" style={{ marginTop: 10 }}>
              {mergeSuggestion.contacts.map((cand) => (
                <label
                  key={cand.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                    padding: "10px 12px",
                    borderRadius: 10,
                    border: "1px solid var(--line)",
                  }}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <input
                      type="radio"
                      name="merge-target"
                      checked={mergeTargetId === cand.id}
                      onChange={() => setMergeTargetId(cand.id)}
                      style={{ width: 16, height: 16 }}
                    />
                    <span>
                      <strong>{cand.displayName}</strong>
                      <span className="muted-text" style={{ display: "block", fontSize: "0.78rem" }}>
                        {[cand.phone, cand.email, cand.workspaces?.join(", ")].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </span>
                  <span className="tabular-nums" style={{ fontSize: "0.86rem", fontWeight: 600 }}>
                    Recv {fmt(cand.receivableMinor)} · Pay {fmt(cand.payableMinor)}
                  </span>
                </label>
              ))}
            </div>
            <div className="modal-card__foot">
              <button type="button" className="btn btn--ghost" onClick={() => setMergeSuggestion(null)} disabled={mergeBusy}>
                Keep Separate
              </button>
              <button type="button" className="btn btn--primary" onClick={confirmSuggestionMerge} disabled={mergeBusy || !mergeTargetId}>
                {mergeBusy ? "Merging…" : "Confirm Merge"}
              </button>
            </div>
          </div>
        </div>
      )}
      {waTarget && (
        <WhatsAppActionModal
          contactName={waTarget.displayName || "Contact"}
          phone={waTarget.phone || ""}
          senderName={user?.name || ""}
          currency={cur}
          receivableMinor={waTarget.receivableMinor || 0}
          payableMinor={waTarget.payableMinor || 0}
          overdueMinor={waTarget.totalOverdueMinor || 0}
          dueDate={waTarget.earliestDueDate || null}
          contextTitle="Cross-Workspace Balance"
          initialPreset={waTarget.receivableMinor > 0 ? "repayment_reminder" : "balance_summary"}
          onClose={() => setWaTarget(null)}
        />
      )}
    </div>
  );
}
