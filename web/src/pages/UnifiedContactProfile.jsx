import { useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { useData } from "../lib/store.jsx";
import { useToast } from "../components/Toast.jsx";
import { PageSkeleton } from "../components/Skeleton.jsx";
import StatCard from "../components/StatCard.jsx";
import EmptyState from "../components/EmptyState.jsx";
import Icon from "../components/Icon.jsx";
import Select from "../components/Select.jsx";
import { fmtMinor, parseMoney } from "../../../shared/money.js";
import { calculateMultiObligationAllocation } from "../../../shared/contacts.js";
import { mailLink, normalizePhone, waLink } from "../../../shared/reminders.js";

const CHANNELS = ["Bank Transfer", "Cash", "POS", "Mobile Money", "Cheque"];

export function ContactAllocationModal({
  contact,
  initialDirection = "receivable",
  currency = "NGN",
  allocateContactPayment,
  onClose,
  onSuccess,
}) {
  const toast = useToast();
  const hasRecv = (contact.openReceivables || []).length > 0;
  const hasPay = (contact.openPayables || []).length > 0;
  const defaultDir =
    initialDirection === "payable" && hasPay
      ? "payable"
      : hasRecv
        ? "receivable"
        : hasPay
          ? "payable"
          : "receivable";

  const [direction, setDirection] = useState(defaultDir);
  const [strategy, setStrategy] = useState("fifo");
  const [amountStr, setAmountStr] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [channel, setChannel] = useState("Bank Transfer");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [useSplit, setUseSplit] = useState(false);
  const [splitP, setSplitP] = useState("");
  const [splitI, setSplitI] = useState("");
  const [splitF, setSplitF] = useState("");
  const [manualAmounts, setManualAmounts] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const obligations = useMemo(
    () => (direction === "payable" ? contact.openPayables || [] : contact.openReceivables || []),
    [contact, direction]
  );

  const maxAllocatableMinor = useMemo(
    () => obligations.reduce((s, o) => s + (o.outstandingMinor || 0), 0),
    [obligations]
  );

  const totalAmountMinor = useMemo(() => {
    const m = parseMoney(amountStr);
    return Number.isSafeInteger(m) && m > 0 ? m : 0;
  }, [amountStr]);

  const explicitSplit = useMemo(() => {
    if (!useSplit || strategy !== "fifo") return null;
    const p = parseMoney(splitP || "0");
    const i = parseMoney(splitI || "0");
    const f = parseMoney(splitF || "0");
    if (!Number.isSafeInteger(p) || !Number.isSafeInteger(i) || !Number.isSafeInteger(f)) {
      return { principalMinor: -1, interestMinor: 0, feeMinor: 0 };
    }
    return { principalMinor: p, interestMinor: i, feeMinor: f };
  }, [useSplit, strategy, splitP, splitI, splitF]);

  const manualAllocations = useMemo(() => {
    if (strategy !== "manual") return [];
    return obligations
      .map((ob) => {
        const key = `${ob.obligationType}:${ob.id}`;
        const raw = manualAmounts[key];
        const minor = parseMoney(raw || "0");
        return {
          obligationId: ob.id,
          obligationType: ob.obligationType,
          amountMinor: Number.isSafeInteger(minor) && minor > 0 ? minor : 0,
        };
      })
      .filter((x) => x.amountMinor > 0);
  }, [strategy, obligations, manualAmounts]);

  const preview = useMemo(() => {
    if (!obligations.length) return { ok: false, error: "No open obligations in this direction." };
    if (totalAmountMinor <= 0) return { ok: false, error: "" };
    return calculateMultiObligationAllocation({
      obligations,
      totalAmountMinor,
      strategy,
      manualAllocations,
      explicitSplit,
    });
  }, [obligations, totalAmountMinor, strategy, manualAllocations, explicitSplit]);

  function fillExactBalance() {
    if (maxAllocatableMinor > 0) {
      setAmountStr((maxAllocatableMinor / 100).toFixed(2).replace(/\.00$/, ""));
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    if (totalAmountMinor <= 0) {
      setError("Enter a valid payment amount greater than 0.");
      return;
    }
    if (!preview.ok) {
      setError(preview.error || "Check your allocation entries before saving.");
      return;
    }
    setBusy(true);
    try {
      await allocateContactPayment({
        contactId: contact.contactId || null,
        direction,
        obligations,
        totalAmountMinor,
        strategy,
        manualAllocations,
        explicitSplit,
        date: new Date(`${date}T12:00:00`).toISOString(),
        channel,
        reference: reference.trim() || null,
        note: note.trim() || null,
      });
      toast.success(`Allocated ${fmtMinor(totalAmountMinor, currency)} across ${preview.allocations.length} item(s).`);
      onSuccess?.();
      onClose();
    } catch (err) {
      setError(err?.message || "Could not save allocated payment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="modal-card modal-card--wide"
        role="dialog"
        aria-modal="true"
        aria-label={`Allocate payment for ${contact.displayName}`}
      >
        <div className="modal-card__head">
          <div>
            <p className="eyebrow">Multi-Obligation Payment Allocation</p>
            <h3>{contact.displayName}</h3>
          </div>
          <button type="button" className="btn btn--ghost btn--small" onClick={onClose} aria-label="Close modal">
            <Icon name="x" size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="tx-form" style={{ marginTop: 8 }}>
          <div className="tx-form__row">
            <div>
              <label htmlFor="alloc-dir">Payment Direction</label>
              <Select
                id="alloc-dir"
                value={direction}
                onChange={(e) => {
                  setDirection(e.target.value);
                  setManualAmounts({});
                  setError("");
                }}
                aria-label="Payment direction"
              >
                <option value="receivable" disabled={!hasRecv}>
                  Payment Received from Contact ({fmtMinor(contact.receivableMinor || 0, currency)})
                </option>
                <option value="payable" disabled={!hasPay}>
                  Payment I Made to Contact ({fmtMinor(contact.payableMinor || 0, currency)})
                </option>
              </Select>
            </div>
            <div>
              <label htmlFor="alloc-strategy">Allocation Method</label>
              <Select
                id="alloc-strategy"
                value={strategy}
                onChange={(e) => {
                  setStrategy(e.target.value);
                  setError("");
                }}
                aria-label="Allocation method"
              >
                <option value="fifo">Auto FIFO (oldest due date first)</option>
                <option value="manual">Manual Override per obligation</option>
              </Select>
            </div>
          </div>

          <div className="tx-form__row">
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <label htmlFor="alloc-amount">Total Payment Amount</label>
                <button
                  type="button"
                  className="link-small"
                  style={{ background: "none", border: "none", padding: 0 }}
                  onClick={fillExactBalance}
                >
                  Pay full {fmtMinor(maxAllocatableMinor, currency)}
                </button>
              </div>
              <input
                id="alloc-amount"
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="0.00"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="alloc-date">Payment Date</label>
              <input id="alloc-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>

          <div className="tx-form__row">
            <div>
              <label htmlFor="alloc-channel">Payment Channel</label>
              <Select id="alloc-channel" value={channel} onChange={(e) => setChannel(e.target.value)}>
                {CHANNELS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label htmlFor="alloc-ref">Reference (optional)</label>
              <input
                id="alloc-ref"
                type="text"
                placeholder="Receipt / transfer ref"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label htmlFor="alloc-note">Note (optional)</label>
            <input
              id="alloc-note"
              type="text"
              placeholder="e.g. Settled oldest shop invoice first"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {strategy === "fifo" && (
            <label className="checkbox-row" style={{ marginTop: 4 }}>
              <input
                type="checkbox"
                checked={useSplit}
                onChange={(e) => setUseSplit(e.target.checked)}
              />
              <span>Separate Principal, Interest &amp; Fee explicitly</span>
            </label>
          )}

          {useSplit && strategy === "fifo" && (
            <div className="tx-form__row" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
              <div>
                <label htmlFor="split-p">Principal</label>
                <input
                  id="split-p"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={splitP}
                  onChange={(e) => setSplitP(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="split-i">Interest</label>
                <input
                  id="split-i"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={splitI}
                  onChange={(e) => setSplitI(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="split-f">Fee</label>
                <input
                  id="split-f"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={splitF}
                  onChange={(e) => setSplitF(e.target.value)}
                />
              </div>
            </div>
          )}

          {strategy === "manual" && (
            <div className="alloc-table-wrap">
              <table className="alloc-table">
                <thead>
                  <tr>
                    <th>Obligation / Workspace</th>
                    <th>Due Date</th>
                    <th>Open Balance</th>
                    <th>Allocate</th>
                  </tr>
                </thead>
                <tbody>
                  {obligations.map((ob) => {
                    const key = `${ob.obligationType}:${ob.id}`;
                    return (
                      <tr key={key}>
                        <td>
                          <strong>{ob.label}</strong>
                          <div className="muted-text" style={{ fontSize: "0.75rem" }}>
                            {ob.workspaceName}
                          </div>
                        </td>
                        <td>{new Date(ob.dueDate).toLocaleDateString()}</td>
                        <td>{fmtMinor(ob.outstandingMinor, ob.currency || currency)}</td>
                        <td style={{ minWidth: 120 }}>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            max={(ob.outstandingMinor / 100).toFixed(2)}
                            placeholder="0.00"
                            aria-label={`Allocate amount for ${ob.label}`}
                            value={manualAmounts[key] || ""}
                            onChange={(e) =>
                              setManualAmounts((prev) => ({ ...prev, [key]: e.target.value }))
                            }
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {totalAmountMinor > 0 && preview.ok && (
            <div>
              <div className="eyebrow" style={{ marginTop: 4 }}>
                Allocation Preview ({preview.allocations.length} obligation{preview.allocations.length === 1 ? "" : "s"})
              </div>
              <div className="alloc-table-wrap">
                <table className="alloc-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Before</th>
                      <th>Applied</th>
                      <th>Remaining</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.allocations.map((a) => (
                      <tr key={`${a.obligation.obligationType}:${a.obligation.id}`}>
                        <td>
                          <strong>{a.obligation.label}</strong>
                          <div className="muted-text" style={{ fontSize: "0.75rem" }}>
                            {a.obligation.workspaceName} · P: {fmtMinor(a.principalMinor, a.obligation.currency)}
                            {a.interestMinor > 0 ? ` · Int: ${fmtMinor(a.interestMinor, a.obligation.currency)}` : ""}
                            {a.feeMinor > 0 ? ` · Fee: ${fmtMinor(a.feeMinor, a.obligation.currency)}` : ""}
                          </div>
                        </td>
                        <td>{fmtMinor(a.beforeOutstandingMinor, a.obligation.currency)}</td>
                        <td className="text-pos">
                          <strong>{fmtMinor(a.amountMinor, a.obligation.currency)}</strong>
                        </td>
                        <td>{fmtMinor(a.afterOutstandingMinor, a.obligation.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {(error || (totalAmountMinor > 0 && !preview.ok && preview.error)) && (
            <p className="form-err" role="alert">
              {error || preview.error}
            </p>
          )}

          <div className="modal-card__foot">
            <button type="button" className="btn btn--ghost" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn--primary"
              disabled={busy || totalAmountMinor <= 0 || !preview.ok}
            >
              {busy ? "Recording…" : `Confirm & Allocate ${totalAmountMinor > 0 ? fmtMinor(totalAmountMinor, currency) : ""}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function UnifiedContactProfile() {
  const { contactId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const {
    unifiedDebt,
    loading,
    allocateContactPayment,
    mergeUnifiedContacts,
  } = useData();
  const toast = useToast();

  const cur = unifiedDebt?.currency || user?.currency || "NGN";
  const decodedKey = decodeURIComponent(contactId || "");

  const contact = useMemo(() => {
    const list = unifiedDebt?.contacts || [];
    return (
      list.find(
        (c) => c.id === decodedKey || c.contactId === decodedKey || c.key === decodedKey
      ) || null
    );
  }, [unifiedDebt, decodedKey]);

  const initialPayParam = searchParams.get("pay");
  const [showAlloc, setShowAlloc] = useState(
    initialPayParam === "receivable" || initialPayParam === "payable"
  );
  const [allocDir, setAllocDir] = useState(initialPayParam === "payable" ? "payable" : "receivable");
  const [showRemind, setShowRemind] = useState(false);
  const [remindScope, setRemindScope] = useState("all");
  const [customMsg, setCustomMsg] = useState("");
  const [showMerge, setShowMerge] = useState(false);
  const [selectedSources, setSelectedSources] = useState([]);
  const [mergeReason, setMergeReason] = useState("Confirmed same counterparty across records");
  const [mergeBusy, setMergeBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all");

  const defaultReminderText = useMemo(() => {
    if (!contact) return "";
    const list =
      remindScope === "overdue"
        ? (contact.openReceivables || []).filter((o) => o.status === "overdue")
        : contact.openReceivables || [];
    if (!list.length) return "No open receivable items in this scope.";
    const total = list.reduce((s, o) => s + o.outstandingMinor, 0);
    const lines = list
      .slice(0, 5)
      .map(
        (o) =>
          `${o.label} (${o.workspaceName}): ${fmtMinor(o.outstandingMinor, o.currency || cur)} due ${new Date(
            o.dueDate
          ).toLocaleDateString()}`
      )
      .join("; ");
    return `Hello ${contact.displayName}, this is a polite reminder regarding your open balance of ${fmtMinor(
      total,
      cur
    )}. Breakdown: ${lines}${list.length > 5 ? ` (+${list.length - 5} more)` : ""}. Kindly let us know when payment is arranged.`;
  }, [contact, remindScope, cur]);

  const reminderMessage = customMsg || defaultReminderText;

  const otherMergeable = useMemo(() => {
    if (!contact) return [];
    return (unifiedDebt?.contacts || []).filter((c) => c.id !== contact.id);
  }, [unifiedDebt, contact]);

  const visibleObligations = useMemo(() => {
    if (!contact) return [];
    return (contact.obligations || []).filter((o) => {
      if (statusFilter === "open") return o.status !== "cancelled" && o.outstandingMinor > 0;
      if (statusFilter === "overdue") return o.status === "overdue";
      if (statusFilter === "settled") return o.status === "paid" || (o.status !== "cancelled" && o.outstandingMinor === 0);
      return true;
    });
  }, [contact, statusFilter]);

  if (loading) return <PageSkeleton />;

  if (!contact) {
    return (
      <div className="page">
        <EmptyState
          icon="users"
          title="Contact profile not found"
          body="This counterparty record may have been merged into another unified profile or removed."
          action={
            <Link to="/owed" className="btn btn--primary">
              Back to My Money Owed
            </Link>
          }
        />
      </div>
    );
  }

  const fmt = (m, c = cur) => fmtMinor(m, c);
  const waHref = contact.phone ? waLink(contact.phone, reminderMessage) : null;
  const mailHref = contact.email
    ? mailLink(contact.email, `Payment reminder — ${fmt(contact.receivableMinor)}`, reminderMessage)
    : null;
  const smsPhone = contact.normalizedPhone || normalizePhone(contact.phone) || contact.phone;
  const smsHref = smsPhone ? `sms:${smsPhone}?body=${encodeURIComponent(reminderMessage)}` : null;

  async function handleMergeSubmit(e) {
    e.preventDefault();
    if (!selectedSources.length) return;
    setMergeBusy(true);
    try {
      const sourceGroups = otherMergeable.filter((c) => selectedSources.includes(c.id));
      await mergeUnifiedContacts({
        targetGroup: contact,
        sourceGroups,
        reason: mergeReason,
      });
      toast.success(`Merged ${sourceGroups.length} record(s) into ${contact.displayName}.`);
      setShowMerge(false);
      setSelectedSources([]);
    } catch (err) {
      toast.error(err?.message || "Could not merge contact records.");
    } finally {
      setMergeBusy(false);
    }
  }

  function copyReminder() {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(reminderMessage)
        .then(() => toast.success("Reminder copied to clipboard."))
        .catch(() => toast.error("Could not copy automatically."));
    }
  }

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <Link to="/owed" className="link-small" style={{ display: "inline-flex", alignItems: "center", gap: 4, marginBottom: 6 }}>
            <Icon name="chevronLeft" size={14} /> My Money Owed
          </Link>
          <h1>{contact.displayName}</h1>
          <div className="ledger-meta-line">
            {contact.phone && <span>{contact.phone}</span>}
            {contact.phone && contact.email && <span className="ledger-meta-sep">·</span>}
            {contact.email && <span>{contact.email}</span>}
            {(contact.phone || contact.email) && contact.workspaces?.length > 0 && (
              <span className="ledger-meta-sep">·</span>
            )}
            <span>
              <strong>Workspaces:</strong> {contact.workspaces?.join(", ") || "Personal Account"}
            </span>
            {contact.optOut && (
              <>
                <span className="ledger-meta-sep">·</span>
                <span className="text-warn"><strong>Reminder opt-out active</strong></span>
              </>
            )}
          </div>
        </div>
        <div className="hero__actions">
          {(contact.openReceivables?.length > 0 || contact.openPayables?.length > 0) && (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setAllocDir(contact.openReceivables?.length > 0 ? "receivable" : "payable");
                setShowAlloc(true);
              }}
            >
              <Icon name="check" size={16} /> Allocate Payment
            </button>
          )}
          {contact.openReceivables?.length > 0 && (
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                setCustomMsg("");
                setShowRemind(true);
              }}
            >
              <Icon name="whatsapp" size={16} /> Send Reminder
            </button>
          )}
          {otherMergeable.length > 0 && (
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => setShowMerge(true)}
            >
              <Icon name="users" size={16} /> Merge / Link Records
            </button>
          )}
        </div>
      </div>

      <section className="stat-grid" aria-label="Unified counterparty summary">
        <StatCard
          label="Owed to Me"
          value={fmt(contact.receivableMinor)}
          tone={contact.receivableMinor > 0 ? "pos" : "neutral"}
          icon="arrowDown"
          hint={`${contact.openReceivables?.length || 0} open receivable(s)`}
        />
        <StatCard
          label="I Owe Contact"
          value={fmt(contact.payableMinor)}
          tone={contact.payableMinor > 0 ? "neg" : "neutral"}
          icon="arrowUp"
          hint={`${contact.openPayables?.length || 0} open payable(s)`}
        />
        <StatCard
          label="Net Position"
          value={fmt(contact.netPositionMinor)}
          tone={contact.netPositionMinor >= 0 ? "brand" : "neg"}
          icon="wallet"
          hint={contact.netPositionMinor >= 0 ? "Net receivable" : "Net payable"}
        />
        <StatCard
          label="Overdue Total"
          value={fmt(contact.totalOverdueMinor)}
          tone={contact.totalOverdueMinor > 0 ? "neg" : "neutral"}
          icon="alert"
          hint={contact.maxDaysOverdue > 0 ? `${contact.maxDaysOverdue} day(s) past due` : "All items on track"}
        />
      </section>

      <div className="two-col--even">
        <section className="panel">
          <div className="panel__head" style={{ marginBottom: 14, flexWrap: "wrap", gap: 10 }}>
            <div>
              <h2>Obligations Across Workspaces</h2>
              <p className="muted" style={{ marginTop: 2 }}>
                Oldest due dates appear first for FIFO settlement.
              </p>
            </div>
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter obligations by status"
            >
              <option value="all">All ({contact.obligations.length})</option>
              <option value="open">Open ({contact.openCount})</option>
              <option value="overdue">Overdue</option>
              <option value="settled">Settled ({contact.settledCount})</option>
            </Select>
          </div>

          {visibleObligations.length === 0 ? (
            <EmptyState
              icon="inbox"
              title="No matching obligations"
              body="Try another status filter or record a new credit sale or loan."
            />
          ) : (
            <div className="owed-list">
              {visibleObligations.map((ob) => (
                <div key={`${ob.obligationType}:${ob.id}`} className="owed-contact-row">
                  <div className="owed-contact-row__main">
                    <div style={{ fontWeight: 700, color: "var(--navy)" }}>{ob.label}</div>
                    <div className="ledger-meta-line">
                      <span>{ob.workspaceName}</span>
                      <span className="ledger-meta-sep">·</span>
                      <span className={ob.direction === "payable" ? "text-neg" : "text-pos"}>
                        <strong>{ob.direction === "payable" ? "I Owe" : "Owed to Me"}</strong>
                      </span>
                      <span className="ledger-meta-sep">·</span>
                      <span className={ob.status === "overdue" ? "text-neg" : ""}>
                        {ob.statusLabel} · Due {new Date(ob.dueDate).toLocaleDateString()}
                      </span>
                    </div>
                    {ob.customerId && (
                      <div style={{ marginTop: 4 }}>
                        <Link
                          to={`/business/${ob.workspaceId}/customers/${ob.customerId}`}
                          className="link-small"
                        >
                          Open business ledger →
                        </Link>
                      </div>
                    )}
                  </div>
                  <div className="owed-contact-row__figures">
                    <div>
                      <small>Total Due</small>
                      <strong>{fmt(ob.totalDueMinor, ob.currency || cur)}</strong>
                    </div>
                    <div>
                      <small>Remaining</small>
                      <strong className={ob.outstandingMinor > 0 ? (ob.direction === "payable" ? "text-neg" : "text-pos") : ""}>
                        {fmt(ob.outstandingMinor, ob.currency || cur)}
                      </strong>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel__head" style={{ marginBottom: 14 }}>
            <div>
              <h2>Payment &amp; Allocation History</h2>
              <p className="muted" style={{ marginTop: 2 }}>
                Every repayment split accurately across principal, interest &amp; fees.
              </p>
            </div>
          </div>

          {!contact.paymentsHistory?.length ? (
            <EmptyState
              icon="wallet"
              title="No repayments recorded yet"
              body="Use Allocate Payment to record partial or lump-sum settlements across workspaces."
            />
          ) : (
            <div className="owed-list">
              {contact.paymentsHistory.map((p) => (
                <div key={`${p.obligationType}:${p.id}`} className="owed-contact-row">
                  <div className="owed-contact-row__main">
                    <div style={{ fontWeight: 700, color: "var(--navy)" }}>
                      {p.direction === "payable" ? "Repayment Sent" : "Payment Received"} · {p.workspaceName}
                    </div>
                    <div className="ledger-meta-line">
                      <span>{new Date(p.date).toLocaleDateString()}</span>
                      {p.channel && (
                        <>
                          <span className="ledger-meta-sep">·</span>
                          <span>{p.channel}</span>
                        </>
                      )}
                      {p.reference && (
                        <>
                          <span className="ledger-meta-sep">·</span>
                          <span>Ref: {p.reference}</span>
                        </>
                      )}
                    </div>
                    {p.note && <div className="muted-text" style={{ fontSize: "0.78rem", marginTop: 2 }}>{p.note}</div>}
                  </div>
                  <div className="owed-contact-row__figures">
                    <div>
                      <small>
                        Principal {fmt(p.principalMinor, p.currency)}
                        {p.interestMinor > 0 ? ` · Int ${fmt(p.interestMinor, p.currency)}` : ""}
                        {p.feeMinor > 0 ? ` · Fee ${fmt(p.feeMinor, p.currency)}` : ""}
                      </small>
                      <strong className={p.direction === "payable" ? "text-neg" : "text-pos"}>
                        {fmt(p.amountMinor, p.currency)}
                      </strong>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {showAlloc && (
        <ContactAllocationModal
          contact={contact}
          initialDirection={allocDir}
          currency={cur}
          allocateContactPayment={allocateContactPayment}
          onClose={() => {
            setShowAlloc(false);
            if (searchParams.has("pay")) {
              searchParams.delete("pay");
              setSearchParams(searchParams, { replace: true });
            }
          }}
        />
      )}

      {showRemind && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowRemind(false);
          }}
        >
          <div className="modal-card modal-card--wide" role="dialog" aria-modal="true" aria-label="Send reminder">
            <div className="modal-card__head">
              <div>
                <p className="eyebrow">Multi-Channel Reminder Composer</p>
                <h3>Remind {contact.displayName}</h3>
              </div>
              <button type="button" className="btn btn--ghost btn--small" onClick={() => setShowRemind(false)} aria-label="Close modal">
                <Icon name="x" size={16} />
              </button>
            </div>

            {contact.optOut && (
              <p className="form-err" role="status">
                This counterparty has reminder opt-out enabled. Send manually only if explicitly requested.
              </p>
            )}

            <div className="tx-form" style={{ marginTop: 10 }}>
              <div>
                <label htmlFor="remind-scope">Reminder Scope</label>
                <Select
                  id="remind-scope"
                  value={remindScope}
                  onChange={(e) => {
                    setRemindScope(e.target.value);
                    setCustomMsg("");
                  }}
                >
                  <option value="all">Total open receivable ({fmt(contact.receivableMinor)})</option>
                  <option value="overdue" disabled={contact.overdueReceivableMinor <= 0}>
                    Overdue items only ({fmt(contact.overdueReceivableMinor)})
                  </option>
                </Select>
              </div>
              <div>
                <label htmlFor="remind-msg">Message Preview</label>
                <textarea
                  id="remind-msg"
                  rows={4}
                  value={reminderMessage}
                  onChange={(e) => setCustomMsg(e.target.value)}
                />
              </div>
            </div>

            <div className="modal-card__foot" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
              <button type="button" className="btn btn--ghost" onClick={copyReminder}>
                Copy Message
              </button>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {smsHref && (
                  <a href={smsHref} className="btn btn--ghost">
                    Send SMS
                  </a>
                )}
                {mailHref && (
                  <a href={mailHref} className="btn btn--ghost">
                    Send Email
                  </a>
                )}
                {waHref && (
                  <a href={waHref} target="_blank" rel="noopener noreferrer" className="btn btn--primary">
                    <Icon name="whatsapp" size={16} /> Open WhatsApp
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {showMerge && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !mergeBusy) setShowMerge(false);
          }}
        >
          <div className="modal-card modal-card--wide" role="dialog" aria-modal="true" aria-label="Merge records into contact">
            <div className="modal-card__head">
              <div>
                <p className="eyebrow">Manual Identity Linking</p>
                <h3>Merge records into {contact.displayName}</h3>
              </div>
              <button type="button" className="btn btn--ghost btn--small" onClick={() => setShowMerge(false)} aria-label="Close modal">
                <Icon name="x" size={16} />
              </button>
            </div>
            <p className="muted" style={{ marginTop: 4 }}>
              Only verified phone/email matches are grouped automatically. Select any duplicate profiles below to unify their balances into this counterparty.
            </p>
            <form onSubmit={handleMergeSubmit} className="tx-form" style={{ marginTop: 12 }}>
              <div style={{ maxHeight: 240, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
                {otherMergeable.map((cand) => {
                  const checked = selectedSources.includes(cand.id);
                  return (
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
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setSelectedSources((prev) =>
                              e.target.checked ? [...prev, cand.id] : prev.filter((x) => x !== cand.id)
                            );
                          }}
                          style={{ width: 16, height: 16 }}
                        />
                        <span>
                          <strong>{cand.displayName}</strong>
                          <span className="muted-text" style={{ display: "block", fontSize: "0.76rem" }}>
                            {[cand.phone, cand.email, cand.workspaces?.join(", ")].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                      </span>
                      <span className="tabular-nums" style={{ fontSize: "0.84rem", fontWeight: 600 }}>
                        {fmt(cand.receivableMinor - cand.payableMinor)}
                      </span>
                    </label>
                  );
                })}
              </div>

              <div>
                <label htmlFor="merge-reason">Audit Reason</label>
                <input
                  id="merge-reason"
                  type="text"
                  required
                  value={mergeReason}
                  onChange={(e) => setMergeReason(e.target.value)}
                />
              </div>

              <div className="modal-card__foot">
                <button type="button" className="btn btn--ghost" onClick={() => setShowMerge(false)} disabled={mergeBusy}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={mergeBusy || selectedSources.length === 0}
                >
                  {mergeBusy ? "Merging…" : `Merge ${selectedSources.length} Record(s)`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
