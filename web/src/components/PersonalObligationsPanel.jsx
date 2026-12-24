import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { useData } from "../lib/store.jsx";
import { fmtMinor, parseMoney } from "../../../shared/money.js";
import { effectivePersonalRepayments, personalObligationState } from "../../../shared/ledger.js";
import { normalizeNameKey } from "../../../shared/contacts.js";
import { inputDateToISO, toInputDate } from "../lib/dates.js";
import Select from "./Select.jsx";
import StatCard from "./StatCard.jsx";
import EmptyState from "./EmptyState.jsx";
import Icon from "./Icon.jsx";
import { useToast } from "./Toast.jsx";
import WhatsAppActionModal from "./WhatsAppActionModal.jsx";

const CHANNELS = ["Cash", "Bank transfer", "POS", "Mobile wallet", "Other"];

const STATUS_LABEL = {
  open: "Open",
  partial: "Partially repaid",
  paid: "Settled",
  overdue: "Overdue",
  cancelled: "Cancelled",
};

export default function PersonalObligationsPanel() {
  const { user } = useAuth();
  const toast = useToast();
  const {
    personalObligations,
    personalRepayments,
    personalLedger,
    businesses,
    addPersonalObligation,
    recordPersonalRepayment,
    reversePersonalRepayment,
    cancelPersonalObligation,
  } = useData();

  const cur = user?.currency || "NGN";
  const mf = (m) => fmtMinor(m, cur);
  const today = toInputDate(new Date());

  // New borrowing/lending form
  const [kind, setKind] = useState("borrowed");
  const [workspaceId, setWorkspaceId] = useState("personal");
  const [counterparty, setCounterparty] = useState("");
  const [phone, setPhone] = useState("");
  const [principal, setPrincipal] = useState("");
  const [interestRate, setInterestRate] = useState("0");
  const [fee, setFee] = useState("0");
  const [issuedDate, setIssuedDate] = useState(today);
  const [dueDate, setDueDate] = useState(today);
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  // Filter & per-card interactive state
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [repayAmt, setRepayAmt] = useState({});
  const [repayChan, setRepayChan] = useState({});
  const [repayDate, setRepayDate] = useState({});
  const [repayBusyId, setRepayBusyId] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);
  const [waTarget, setWaTarget] = useState(null);

  const effRepayments = useMemo(
    () => effectivePersonalRepayments(personalRepayments),
    [personalRepayments]
  );

  const obligations = useMemo(() => {
    const now = new Date();
    return personalObligations.map((ob) => {
      const st = personalObligationState(ob, personalRepayments, now);
      const history = personalRepayments.filter((r) => r.obligationId === ob.id);
      return { ...st, history };
    });
  }, [personalObligations, personalRepayments]);

  const filtered = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return obligations.filter((o) => {
      if (filter === "borrowed" && o.kind !== "borrowed") return false;
      if (filter === "lent" && o.kind !== "lent") return false;
      if (filter === "overdue" && o.status !== "overdue") return false;
      if (filter === "open" && (o.status === "paid" || o.status === "cancelled")) return false;
      if (filter === "settled" && o.status !== "paid") return false;
      if (ql && !`${o.counterparty} ${o.notes || ""} ${o.phone || ""}`.toLowerCase().includes(ql)) {
        return false;
      }
      return true;
    });
  }, [obligations, filter, q]);

  async function handleCreate(e) {
    e.preventDefault();
    setFormError("");
    const principalMinor = parseMoney(principal);
    if (!Number.isSafeInteger(principalMinor) || principalMinor <= 0) {
      return setFormError("Enter a valid amount greater than 0.");
    }
    const feeMinor = fee.trim() ? parseMoney(fee) : 0;
    if (Number.isNaN(feeMinor) || feeMinor < 0) {
      return setFormError("Enter a valid fee amount (0 or more).");
    }
    if (!issuedDate || !dueDate) {
      return setFormError("Select both the transaction date and due date.");
    }
    if (dueDate < issuedDate) {
      return setFormError(
        "The due date cannot be earlier than the transaction date. Please select the transaction date or a future date."
      );
    }

    setBusy(true);
    try {
      await addPersonalObligation({
        kind,
        workspaceId,
        counterparty,
        phone,
        principalMinor,
        interestRate: Number(interestRate || 0),
        feeMinor,
        issuedDate: inputDateToISO(issuedDate),
        dueDate: inputDateToISO(dueDate),
        notes,
        linkLedgerTransaction: workspaceId === "personal",
      });
      setCounterparty("");
      setPhone("");
      setPrincipal("");
      setInterestRate("0");
      setFee("0");
      setNotes("");
      toast.success(
        kind === "borrowed"
          ? "Personal borrowing recorded as liability"
          : "Personal loan recorded as receivable"
      );
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRepay(ob) {
    if (repayBusyId === ob.id) return;
    const raw = repayAmt[ob.id] || "";
    const amountMinor = parseMoney(raw);
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      return toast.error("Enter a repayment amount above 0.");
    }
    setRepayBusyId(ob.id);
    try {
      const d = repayDate[ob.id] || today;
      await recordPersonalRepayment({
        obligationId: ob.id,
        amountMinor,
        channel: repayChan[ob.id] || "Bank transfer",
        date: inputDateToISO(d),
      });
      setRepayAmt((p) => ({ ...p, [ob.id]: "" }));
      toast.success("Repayment recorded (principal reduced without inflating income/expenses)");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setRepayBusyId(null);
    }
  }

  async function handleReverseRepayment(rep) {
    try {
      await reversePersonalRepayment(rep.id, `Reversed ${rep.reference}`);
      toast.info(`Reversed repayment ${rep.reference}`);
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function confirmCancel(e) {
    e.preventDefault();
    if (!cancelTarget || cancelBusy) return;
    if (!cancelReason.trim()) return toast.error("Give a reason for cancelling.");
    setCancelBusy(true);
    try {
      await cancelPersonalObligation(cancelTarget.id, cancelReason.trim());
      toast.info("Record cancelled");
      setCancelTarget(null);
      setCancelReason("");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCancelBusy(false);
    }
  }

  return (
    <div className="ledger-section">
      <div className="stat-grid">
        <StatCard
          label="Borrowed (You Owe)"
          value={mf(personalLedger.borrowedOutstandingMinor)}
          tone="expense"
          icon="arrowDown"
          onClick={() => setFilter("borrowed")}
          active={filter === "borrowed"}
          ariaLabel={`Borrowed ${mf(personalLedger.borrowedOutstandingMinor)} — Filter borrowed funds`}
          hint={`Overdue: ${mf(personalLedger.borrowedOverdueMinor)}`}
        />
        <StatCard
          label="Lent (Owed to You)"
          value={mf(personalLedger.lentOutstandingMinor)}
          tone="income"
          icon="arrowUp"
          onClick={() => setFilter("lent")}
          active={filter === "lent"}
          ariaLabel={`Lent ${mf(personalLedger.lentOutstandingMinor)} — Filter loans owed to you`}
          hint={`Overdue: ${mf(personalLedger.lentOverdueMinor)}`}
        />
        <StatCard
          label="Net Personal Debt Position"
          value={mf(personalLedger.lentOutstandingMinor - personalLedger.borrowedOutstandingMinor)}
          tone="net"
          icon="credit"
          onClick={() => setFilter("all")}
          active={filter === "all"}
          ariaLabel={`Net Personal Debt Position ${mf(personalLedger.lentOutstandingMinor - personalLedger.borrowedOutstandingMinor)} — Show all obligations`}
          hint={`Repayments recorded: ${effRepayments.length}`}
        />
      </div>

      <div className="two-col">
        <section className="panel">
          <h2>Record Personal Borrowing or Lending</h2>
          <p className="muted" style={{ marginTop: 0, marginBottom: 14 }}>
            Track money you borrow (liability) or lend personally (receivable). Repayments reduce the balance without counting as income or ordinary expenses.
          </p>
          <form className="tx-form" onSubmit={handleCreate}>
            <div className="tx-form__type" role="group" aria-label="Record type">
              <button
                type="button"
                className={`chip ${kind === "borrowed" ? "chip--active" : ""}`}
                onClick={() => setKind("borrowed")}
              >
                Money Borrowed (I Owe)
              </button>
              <button
                type="button"
                className={`chip ${kind === "lent" ? "chip--active" : ""}`}
                onClick={() => setKind("lent")}
              >
                Money Lent (Owed to Me)
              </button>
            </div>

            {businesses.length > 0 && (
              <label>
                Workspace
                <Select value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)} aria-label="Debt workspace">
                  <option value="personal">Personal Account</option>
                  {businesses.map((b) => (
                    <option key={b.id} value={b.id}>
                      Business: {b.name}
                    </option>
                  ))}
                </Select>
              </label>
            )}

            <div className="tx-form__row">
              <label>
                {kind === "borrowed" ? "Lender name" : "Borrower name"}
                <input
                  value={counterparty}
                  onChange={(e) => setCounterparty(e.target.value)}
                  placeholder={kind === "borrowed" ? "e.g. Chidi / Microbank" : "e.g. Tunde"}
                  required
                />
              </label>
              <label>
                Phone (optional)
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+2348012345678"
                />
              </label>
            </div>

            <div className="tx-form__row">
              <label>
                Principal amount ({cur})
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={principal}
                  onChange={(e) => setPrincipal(e.target.value)}
                  placeholder="0.00"
                  required
                />
              </label>
              <label>
                Flat interest (%)
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={interestRate}
                  onChange={(e) => setInterestRate(e.target.value)}
                />
              </label>
            </div>

            <div className="tx-form__row">
              <label>
                {kind === "borrowed" ? "Date borrowed" : "Date lent"}
                <input
                  type="date"
                  value={issuedDate}
                  onChange={(e) => {
                    const nextIssued = e.target.value;
                    setIssuedDate(nextIssued);
                    if (dueDate && nextIssued && dueDate < nextIssued) {
                      setDueDate(nextIssued);
                    }
                  }}
                  required
                />
              </label>
              <label>
                Repayment due date
                <input
                  type="date"
                  value={dueDate}
                  min={issuedDate || undefined}
                  onChange={(e) => setDueDate(e.target.value)}
                  required
                />
              </label>
            </div>

            <div className="tx-form__row">
              <label>
                Fixed fee ({cur}, optional)
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={fee}
                  onChange={(e) => setFee(e.target.value)}
                />
              </label>
              <label>
                Notes (optional)
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Purpose or terms"
                />
              </label>
            </div>

            {formError && <p className="form-error" role="alert">{formError}</p>}
            <button className="btn btn--primary" type="submit" disabled={busy}>
              {kind === "borrowed" ? "Save Borrowed Funds" : "Save Loan Given"}
            </button>
          </form>
        </section>

        <section className="panel">
          <div className="panel__head" style={{ flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
            <h2 style={{ margin: 0 }}>Borrowing &amp; Lending Ledger ({filtered.length})</h2>
          </div>

          <div className="filters">
            <span className="filters__searchwrap">
              <Icon name="search" size={16} />
              <input
                className="filters__search"
                placeholder="Search person or notes…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </span>
            <Select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter obligations">
              <option value="all">All records</option>
              <option value="borrowed">Borrowed (I owe)</option>
              <option value="lent">Lent (Owed to me)</option>
              <option value="open">Outstanding only</option>
              <option value="overdue">Overdue only</option>
              <option value="settled">Settled</option>
            </Select>
          </div>

          {filtered.length === 0 ? (
            <EmptyState icon="credit" title="No personal borrowing or lending records">
              Log money you borrowed or lent on the left to track repayments and due dates accurately.
            </EmptyState>
          ) : (
            <div className="ob-list">
              {filtered.map((ob) => {
                const isOverdue = ob.status === "overdue";
                const canAct = ob.status !== "paid" && ob.status !== "cancelled";
                return (
                  <article
                    key={ob.id}
                    className={`ob-card ${isOverdue ? "ob-card--overdue" : ob.status === "paid" ? "ob-card--paid" : ob.kind === "borrowed" ? "ob-card--borrowed" : "ob-card--lent"}`}
                  >
                    <div className="ob-card__head">
                      <div>
                        <strong>
                          {ob.kind === "borrowed" ? "Borrowed from " : "Lent to "}
                          <Link
                            to={`/contacts/${encodeURIComponent(ob.contactId || `pob:${normalizeNameKey(ob.counterparty)}`)}`}
                            className="link-inline"
                          >
                            {ob.counterparty}
                          </Link>
                        </strong>
                        <span className="ledger-meta-line">
                          <span className={isOverdue ? "text-neg" : ""}>
                            {STATUS_LABEL[ob.status] || ob.label}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {ob.workspaceId && ob.workspaceId !== "personal"
                              ? businesses.find((b) => b.id === ob.workspaceId)?.name || "Business"
                              : "Personal"}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Issued {new Date(ob.issuedDate).toLocaleDateString()}</span>
                          <span aria-hidden="true">·</span>
                          <span>Due {new Date(ob.dueDate).toLocaleDateString()}</span>
                          {ob.phone && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{ob.phone}</span>
                            </>
                          )}
                        </span>
                      </div>
                      <div className="ledger-row__right">
                        <b className={ob.outstandingMinor > 0 && ob.kind === "borrowed" ? "text-neg" : ""}>
                          {mf(ob.outstandingMinor)}
                        </b>
                      </div>
                    </div>

                    <div className="ob-card__nums">
                      <span>Total due: <b>{mf(ob.totalDueMinor)}</b></span>
                      <span>Repaid: <b>{mf(ob.repaidMinor)}</b></span>
                      <span>Remaining: <b className={ob.outstandingMinor > 0 ? "text-neg" : ""}>{mf(ob.outstandingMinor)}</b></span>
                    </div>

                    {ob.notes && <p className="muted" style={{ margin: 0 }}>{ob.notes}</p>}
                    {ob.cancelReason && (
                      <p className="muted text-neg" style={{ margin: 0 }}>
                        Cancelled: {ob.cancelReason}
                      </p>
                    )}

                    {canAct && (
                      <div className="ob-card__actions">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="Repay amount"
                          aria-label={`Repayment amount for ${ob.counterparty}`}
                          value={repayAmt[ob.id] || ""}
                          onChange={(e) => setRepayAmt((p) => ({ ...p, [ob.id]: e.target.value }))}
                        />
                        <input
                          type="date"
                          aria-label={`Repayment date for ${ob.counterparty}`}
                          value={repayDate[ob.id] || today}
                          onChange={(e) => setRepayDate((p) => ({ ...p, [ob.id]: e.target.value }))}
                        />
                        <Select
                          value={repayChan[ob.id] || "Bank transfer"}
                          onChange={(e) => setRepayChan((p) => ({ ...p, [ob.id]: e.target.value }))}
                          aria-label={`Repayment channel for ${ob.counterparty}`}
                        >
                          {CHANNELS.map((c) => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </Select>
                        <button
                          type="button"
                          className="btn btn--primary btn--small"
                          disabled={repayBusyId === ob.id}
                          onClick={() => handleRepay(ob)}
                        >
                          {repayBusyId === ob.id ? "Saving…" : "Record Repayment"}
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost btn--small"
                          onClick={() =>
                            setRepayAmt((p) => ({
                              ...p,
                              [ob.id]: String(ob.outstandingMinor / 100),
                            }))
                          }
                        >
                          Fill Full
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost btn--small"
                          onClick={() => setWaTarget(ob)}
                        >
                          WhatsApp
                        </button>
                        {ob.repaidMinor === 0 && (
                          <button
                            type="button"
                            className="btn btn--ghost btn--small btn--danger"
                            onClick={() => {
                              setCancelTarget(ob);
                              setCancelReason("");
                            }}
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    )}

                    {ob.history.length > 0 && (
                      <div className="ob-payments">
                        {ob.history.map((r) => {
                          const alreadyReversed = ob.history.some((x) => x.reversalOf === r.id);
                          const isRev = Boolean(r.reversalOf) || alreadyReversed;
                          const tone = ob.kind === "lent" ? "income" : "repayment";
                          return (
                            <div key={r.id} className={`ob-payment-row ob-payment-row--${tone}${isRev ? " ob-payment-row--reversed" : ""}`}>
                              <span className={`tx-avatar tx-avatar--sm tx-avatar--${isRev ? "transfer" : tone}`} aria-hidden="true">
                                <Icon name={ob.kind === "lent" ? "arrowDown" : "check"} size={14} stroke={2.2} />
                              </span>
                              <div className="ob-payment-row__main">
                                <strong>{ob.kind === "lent" ? "Repayment received" : "Repayment paid"}</strong>
                                <span className="ob-payment-row__meta">
                                  {new Date(r.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })} · {r.channel || "Cash"} · {r.reference}
                                  {r.reversalOf ? " · Reversal entry" : alreadyReversed ? " · Reversed" : ""}
                                </span>
                              </div>
                              <div className="ob-payment-row__right">
                                <b className="tabular-nums">{ob.kind === "lent" ? "+" : "−"}{mf(r.amountMinor)}</b>
                                {!r.reversalOf && !alreadyReversed && (
                                  <button
                                    type="button"
                                    className="btn btn--ghost btn--small"
                                    onClick={() => handleReverseRepayment(r)}
                                  >
                                    Reverse
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {cancelTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Cancel personal obligation" onClick={() => setCancelTarget(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__head">
              <div>
                <p className="eyebrow">Audit trail required</p>
                <h2 style={{ margin: 0 }}>Cancel {cancelTarget.kind === "borrowed" ? "Borrowing" : "Loan"}</h2>
              </div>
              <button type="button" className="btn btn--ghost btn--small" aria-label="Close cancel modal" onClick={() => setCancelTarget(null)}>
                <Icon name="x" size={16} />
              </button>
            </div>
            <p className="modal-card__lead">
              Cancelling preserves this record in the audit trail for {cancelTarget.counterparty} ({mf(cancelTarget.principalMinor)}).
            </p>
            <form className="tx-form" onSubmit={confirmCancel}>
              <label>
                Reason for cancelling
                <input
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="e.g. Entered twice or agreement called off"
                  required
                  autoFocus
                />
              </label>
              <div className="modal-card__foot">
                <button type="button" className="btn btn--ghost" onClick={() => setCancelTarget(null)}>Keep record</button>
                <button type="submit" className="btn btn--primary" disabled={cancelBusy}>{cancelBusy ? "Cancelling…" : "Confirm Cancel"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {waTarget && (
        <WhatsAppActionModal
          contactName={waTarget.counterparty || "Contact"}
          phone={waTarget.phone || ""}
          senderName={user?.name || ""}
          currency={cur}
          receivableMinor={waTarget.kind === "lent" ? waTarget.outstandingMinor : 0}
          payableMinor={waTarget.kind === "borrowed" ? waTarget.outstandingMinor : 0}
          overdueMinor={waTarget.overdueMinor || 0}
          dueDate={waTarget.dueDate || null}
          contextTitle={waTarget.kind === "lent" ? "Personal Loan Given" : "Personal Borrowing"}
          initialPreset={waTarget.kind === "lent" ? "repayment_reminder" : "balance_summary"}
          onClose={() => setWaTarget(null)}
        />
      )}
    </div>
  );
}
