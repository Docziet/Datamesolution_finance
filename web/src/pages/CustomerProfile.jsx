import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { useData } from "../lib/store.jsx";
import {
  businessData,
  channelsFor,
  customerLedgerEntries,
  customerState,
} from "../../../shared/business.js";
import { fmtMinor, parseMoney } from "../../../shared/money.js";
import { mailLink, renderCustomerReminder, validateRenderedReminder, waLink } from "../../../shared/reminders.js";
import { inputDateToISO, toInputDate } from "../lib/dates.js";
import StatCard from "../components/StatCard.jsx";
import Select from "../components/Select.jsx";
import EmptyState from "../components/EmptyState.jsx";
import { PageSkeleton } from "../components/Skeleton.jsx";
import { useToast } from "../components/Toast.jsx";
import Icon from "../components/Icon.jsx";

export default function CustomerProfile() {
  const { businessId, customerId } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const {
    ready,
    tables,
    businesses,
    reminderLogs,
    addCustomer,
    recordRepayment,
    reversePayment,
    cancelObligation,
    logReminder,
  } = useData();

  const [typeFilter, setTypeFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [repayAmt, setRepayAmt] = useState({});
  const [repayChan, setRepayChan] = useState({});
  const [repayDate, setRepayDate] = useState({});
  const [repayBusyId, setRepayBusyId] = useState(null);

  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editError, setEditError] = useState("");
  const [editBusy, setEditBusy] = useState(false);

  const [reminderModal, setReminderModal] = useState(null);
  const [remScope, setRemScope] = useState("total"); // total | overdue | single
  const [remObligationId, setRemObligationId] = useState("");
  const [remInstructions, setRemInstructions] = useState("");
  const [remText, setRemText] = useState("");
  const [remTemplateErrors, setRemTemplateErrors] = useState([]);

  const business = useMemo(
    () => businesses.find((b) => b.id === businessId) || null,
    [businesses, businessId]
  );

  const view = useMemo(() => {
    if (!business) return null;
    const data = businessData(tables, business);
    const rawCustomer = data.customers.find((c) => c.id === customerId);
    if (!rawCustomer) return { business, data, customer: null };
    const customer = customerState(rawCustomer, data);
    const channels = channelsFor(data);
    const openObs = customer.obligations.filter(
      (o) => o.status !== "paid" && o.status !== "cancelled" && o.outstandingMinor > 0
    );
    const ledger = customerLedgerEntries(rawCustomer, data, {
      typeFilter,
      fromDate,
      toDate,
    });
    const custReminders = (reminderLogs || [])
      .filter((r) => !r.deleted && r.businessId === business.id && r.customerId === rawCustomer.id)
      .sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime());
    return { business, data, customer, channels, openObs, ledger, custReminders };
  }, [business, tables, customerId, typeFilter, fromDate, toDate, reminderLogs]);

  const remValidation = useMemo(() => {
    const textCheck = validateRenderedReminder({ text: remText });
    const errors = [...new Set([...(remTemplateErrors || []), ...textCheck.errors])];
    return { ok: errors.length === 0, errors };
  }, [remText, remTemplateErrors]);

  if (!ready) return <PageSkeleton />;

  if (!business || !view?.customer) {
    return (
      <div className="page">
        <EmptyState icon="user" title="Customer not found">
          This customer record does not exist in the selected workspace.
          <div style={{ marginTop: 14 }}>
            <Link to="/business" className="btn btn--primary btn--small">Back to Business Hub</Link>
          </div>
        </EmptyState>
      </div>
    );
  }

  const { customer, data, channels, openObs, ledger, custReminders } = view;
  const cur = business.currency || user?.currency || "NGN";
  const mf = (m) => fmtMinor(m, cur);
  const today = toInputDate(new Date());

  function openEditModal() {
    setEditName(customer.name || "");
    setEditPhone(customer.phone || "");
    setEditEmail(customer.email || "");
    setEditAddress(customer.address || "");
    setEditNotes(customer.notes || "");
    setEditError("");
    setEditing(true);
  }

  async function saveEdit(e) {
    e.preventDefault();
    if (editBusy) return;
    setEditError("");
    setEditBusy(true);
    try {
      await addCustomer(business, {
        id: customer.id,
        name: editName,
        phone: editPhone,
        email: editEmail,
        address: editAddress,
        notes: editNotes,
        reference: customer.reference,
        optOut: customer.optOut,
      });
      setEditing(false);
      toast.success("Customer profile updated");
    } catch (err) {
      setEditError(err.message);
    } finally {
      setEditBusy(false);
    }
  }

  function buildReminderText(nextScope, nextObId, nextInstr) {
    const res = renderCustomerReminder({
      customer,
      obligations: customer.obligations,
      sales: data.sales,
      business,
      fmt: mf,
      scope: nextScope,
      obligationId: nextScope === "single" ? nextObId : null,
      paymentInstructions: nextInstr,
    });
    return res;
  }

  function openReminderModal(initialScope = "total", initialObId = "") {
    if (!openObs.length) return toast.info("This customer has no unpaid or open balances to remind about.");
    const defaultObId = initialObId || openObs[0]?.id || "";
    const defaultInstr = business.paymentDetails || "";
    const res = buildReminderText(initialScope, defaultObId, defaultInstr);
    if (!res.obligation) return toast.info(res.error);
    setRemScope(initialScope);
    setRemObligationId(defaultObId);
    setRemInstructions(defaultInstr);
    setRemText(res.text || "");
    setRemTemplateErrors(res.ok ? [] : res.errors || [res.error].filter(Boolean));
    setReminderModal({
      kind: res.kind,
      obligation: res.obligation,
      amountMinor: res.amountMinor,
    });
  }

  function updateReminderDraft(nextScope, nextObId, nextInstr) {
    setRemScope(nextScope);
    setRemObligationId(nextObId);
    setRemInstructions(nextInstr);
    const res = buildReminderText(nextScope, nextObId, nextInstr);
    if (res.obligation) {
      setRemText(res.text || "");
      setRemTemplateErrors(res.ok ? [] : res.errors || [res.error].filter(Boolean));
      setReminderModal({
        kind: res.kind,
        obligation: res.obligation,
        amountMinor: res.amountMinor,
      });
    } else {
      toast.info(res.error);
    }
  }

  async function copyReminder() {
    if (!remValidation.ok) return;
    try {
      await navigator.clipboard.writeText(remText);
      toast.success("Reminder copied to clipboard");
    } catch {
      toast.error("Copy failed — copy the message manually from the box.");
    }
  }

  async function handleRepay(ob) {
    if (repayBusyId === ob.id) return;
    const raw = repayAmt[ob.id] || "";
    const amt = parseMoney(raw);
    if (!Number.isSafeInteger(amt) || amt <= 0) return toast.error("Enter a repayment amount above 0.");
    setRepayBusyId(ob.id);
    try {
      const d = repayDate[ob.id] || today;
      await recordRepayment(business, {
        obligationId: ob.id,
        amountMinor: amt,
        channel: repayChan[ob.id] || "Cash",
        date: inputDateToISO(d),
      });
      setRepayAmt((p) => ({ ...p, [ob.id]: "" }));
      toast.success("Customer repayment recorded");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setRepayBusyId(null);
    }
  }

  const waHref = remValidation.ok ? waLink(customer.phone, remText) : null;
  const mailHref = remValidation.ok
    ? mailLink(customer.email, `Payment reminder from ${business.name}`, remText)
    : null;

  return (
    <div className="page">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <Link to={`/business?ws=${business.id}&tab=customers`}>← Back to {business.name} Customers</Link>
      </nav>

      <div className="page__header">
        <div>
          <p className="eyebrow">{business.name} · Customer Ledger</p>
          <h1>{customer.name}</h1>
          <div className="ledger-meta-line">
            <span>{customer.phone || "No phone"}</span>
            {customer.email && (
              <>
                <span aria-hidden="true">·</span>
                <span>{customer.email}</span>
              </>
            )}
            {customer.address && (
              <>
                <span aria-hidden="true">·</span>
                <span>{customer.address}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>Added {new Date(customer.dateAdded).toLocaleDateString()}</span>
            {customer.lastPaymentDate && (
              <>
                <span aria-hidden="true">·</span>
                <span>Last payment {new Date(customer.lastPaymentDate).toLocaleDateString()}</span>
              </>
            )}
          </div>
          {customer.notes && <p className="muted" style={{ marginTop: 6 }}>{customer.notes}</p>}
        </div>

        <div className="coach-toolbar">
          <Link
            to={`/contacts/${encodeURIComponent(customer.contactId || `cust:${customer.id}`)}`}
            className="btn btn--ghost btn--small"
          >
            <Icon name="users" size={14} /> Unified Profile
          </Link>
          <button type="button" className="btn btn--ghost btn--small" onClick={openEditModal}>
            <Icon name="edit" size={14} /> Edit Info
          </button>
          <button
            type="button"
            className="btn btn--primary btn--small"
            disabled={openObs.length === 0}
            onClick={() => openReminderModal("total")}
          >
            <Icon name="whatsapp" size={14} /> Send Reminder
          </button>
        </div>
      </div>

      <div className="stat-grid">
        <StatCard
          label="Total Purchases"
          value={mf(customer.totalPurchasesMinor)}
          tone="income"
          icon="business"
          hint={`${customer.salesCount} purchase${customer.salesCount === 1 ? "" : "s"}`}
        />
        <StatCard
          label="Total Payments Made"
          value={mf(customer.totalPaymentsMinor)}
          tone="projected"
          icon="wallet"
          hint={`${customer.paymentCount} payment${customer.paymentCount === 1 ? "" : "s"}`}
        />
        <StatCard
          label="Outstanding Credit Sales"
          value={mf(customer.outstandingCreditMinor)}
          tone="savings"
          icon="credit"
          hint={customer.loansCount > 0 ? `Loans due: ${mf(customer.outstandingLoanMinor)}` : "Credit purchases balance"}
        />
        <StatCard
          label="Total Receivables"
          value={mf(customer.outstandingMinor)}
          tone={customer.overdueMinor > 0 ? "expense" : "net"}
          icon="arrowDown"
          hint={`Overdue: ${mf(customer.overdueMinor)}`}
        />
      </div>

      {customer.loansCount > 0 && (
        <section className="panel" style={{ marginBottom: 24 }}>
          <div className="cust-loan-strip">
            <div>
              <span>Total Loans Given</span>
              <b>{mf(customer.totalLoansDueMinor)}</b>
            </div>
            <div>
              <span>Loan Repaid</span>
              <b>{mf(customer.loanRepaidMinor)}</b>
            </div>
            <div>
              <span>Outstanding Loan Balance</span>
              <b className={customer.outstandingLoanMinor > 0 ? "text-neg" : ""}>
                {mf(customer.outstandingLoanMinor)}
              </b>
            </div>
            <div>
              <span>Last Payment</span>
              <b>{customer.lastPaymentDate ? new Date(customer.lastPaymentDate).toLocaleDateString() : "None yet"}</b>
            </div>
          </div>
        </section>
      )}

      <div className="two-col two-col--even" style={{ marginTop: 0 }}>
        <section className="panel">
          <h2>Open Balances &amp; Repayments ({openObs.length})</h2>
          {openObs.length === 0 ? (
            <EmptyState icon="check" title="No outstanding balance">
              All purchases and loans for {customer.name} are settled.
            </EmptyState>
          ) : (
            <div className="ob-list">
              {openObs.map((ob) => {
                const sale = ob.saleId ? data.sales.find((s) => s.id === ob.saleId) : null;
                const obPayments = data.payments.filter((p) => !p.deleted && p.obligationId === ob.id);
                return (
                  <article key={ob.id} className="ob-card">
                    <div className="ob-card__head">
                      <div>
                        <strong>
                          {ob.kind === "cash_loan" ? "Cash Loan" : `Credit Sale (${sale?.title || ""})`}
                        </strong>
                        <span className="ledger-meta-line">
                          <span className={ob.status === "overdue" ? "text-neg" : ""}>{ob.label}</span>
                          <span aria-hidden="true">·</span>
                          <span>Issued {new Date(ob.issuedDate).toLocaleDateString()}</span>
                          <span aria-hidden="true">·</span>
                          <span>Due {new Date(ob.dueDate).toLocaleDateString()}</span>
                        </span>
                      </div>
                      <div className="ledger-row__right">
                        <b className="text-neg">{mf(ob.outstandingMinor)}</b>
                      </div>
                    </div>

                    <div className="ob-card__nums">
                      <span>Total due: <b>{mf(ob.totalDueMinor)}</b></span>
                      <span>Repaid: <b>{mf(ob.repaidMinor)}</b></span>
                      <span>Remaining: <b className="text-neg">{mf(ob.outstandingMinor)}</b></span>
                    </div>

                    <div className="ob-card__actions">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="Repay amount"
                        aria-label={`Repayment amount for ${sale?.title || "Cash Loan"}`}
                        value={repayAmt[ob.id] || ""}
                        onChange={(e) => setRepayAmt((p) => ({ ...p, [ob.id]: e.target.value }))}
                      />
                      <input
                        type="date"
                        aria-label={`Repayment date for ${sale?.title || "Cash Loan"}`}
                        value={repayDate[ob.id] || today}
                        onChange={(e) => setRepayDate((p) => ({ ...p, [ob.id]: e.target.value }))}
                      />
                      <Select
                        value={repayChan[ob.id] || "Cash"}
                        onChange={(e) => setRepayChan((p) => ({ ...p, [ob.id]: e.target.value }))}
                        aria-label="Repayment channel"
                      >
                        {channels.map((c) => <option key={c} value={c}>{c}</option>)}
                      </Select>
                      <button type="button" className="btn btn--primary btn--small" disabled={repayBusyId === ob.id} onClick={() => handleRepay(ob)}>
                        {repayBusyId === ob.id ? "Saving…" : "Record Repayment"}
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--small"
                        onClick={() => setRepayAmt((p) => ({ ...p, [ob.id]: String(ob.outstandingMinor / 100) }))}
                      >
                        Fill Full
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--small"
                        onClick={() => openReminderModal("single", ob.id)}
                      >
                        <Icon name="whatsapp" size={14} /> Remind
                      </button>
                      {ob.repaidMinor === 0 && (
                        <button
                          type="button"
                          className="btn btn--ghost btn--small btn--danger"
                          onClick={async () => {
                            try {
                              await cancelObligation(business, ob.id, "Cancelled from customer ledger");
                              toast.info("Obligation cancelled");
                            } catch (err) {
                              toast.error(err.message);
                            }
                          }}
                        >
                          Cancel
                        </button>
                      )}
                    </div>

                    {obPayments.length > 0 && (
                      <div className="ob-payments">
                        {obPayments.map((p) => {
                          const reversed = obPayments.some((x) => x.reversalOf === p.id);
                          return (
                            <div key={p.id} className="ob-payment-row">
                              <span>
                                {new Date(p.date).toLocaleDateString()} · {p.channel || "Cash"} · {p.reference}
                                {p.reversalOf ? " · Reversal entry" : reversed ? " · Reversed" : ""}
                              </span>
                              <div className="ob-payment-row__right">
                                <b>{mf(p.amountMinor)}</b>
                                {!p.reversalOf && !reversed && (
                                  <button
                                    type="button"
                                    className="btn btn--ghost btn--small"
                                    onClick={async () => {
                                      try {
                                        await reversePayment(business, p.id, "Reversed from customer ledger");
                                        toast.info(`Reversed ${p.reference}`);
                                      } catch (err) {
                                        toast.error(err.message);
                                      }
                                    }}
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

        <section className="panel">
          <h2>Reminder History ({custReminders.length})</h2>
          {custReminders.length === 0 ? (
            <EmptyState icon="whatsapp" title="No reminders logged yet">
              Generate a reminder for {customer.name} when an invoice or loan needs follow-up.
            </EmptyState>
          ) : (
            <ul className="ledger-list">
              {custReminders.map((r) => (
                <li key={r.id} className="ledger-row">
                  <div>
                    <strong>{r.channel.toUpperCase()} · {r.kind.replace(/_/g, " ")}</strong>
                    <span className="muted-text" style={{ textTransform: "none" }}>
                      {new Date(r.sentAt).toLocaleString()}
                    </span>
                    <p className="muted" style={{ marginTop: 4 }}>{r.message}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="panel" style={{ marginTop: 24 }}>
        <div className="panel__head" style={{ flexWrap: "wrap", gap: 12, marginBottom: 14 }}>
          <h2 style={{ margin: 0 }}>Customer Transaction History ({ledger.length})</h2>
          <div className="ledger-filters">
            <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label="Filter history by type">
              <option value="all">All activity</option>
              <option value="purchases">All purchases</option>
              <option value="credit">Credit purchases</option>
              <option value="loans">Cash loans</option>
              <option value="repayments">Payments &amp; repayments</option>
              <option value="adjustments">Returns &amp; reversals</option>
            </Select>
            <input
              type="date"
              aria-label="History from date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
            <input
              type="date"
              aria-label="History to date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
            {(typeFilter !== "all" || fromDate || toDate) && (
              <button
                type="button"
                className="btn btn--ghost btn--small"
                onClick={() => {
                  setTypeFilter("all");
                  setFromDate("");
                  setToDate("");
                }}
              >
                Reset
              </button>
            )}
          </div>
        </div>

        {ledger.length === 0 ? (
          <EmptyState icon="transactions" title="No ledger activity found">
            Purchases, loans, repayments, and adjustments for {customer.name} will appear here.
          </EmptyState>
        ) : (
          <ul className="ledger-list">
            {ledger.map((item) => (
              <li
                key={item.id}
                className={`ledger-row ledger-row--${
                  item.status === "overdue"
                    ? "overdue"
                    : item.type === "repayment" || item.type === "payment"
                      ? "repayment"
                      : item.type === "loan" || item.type === "cash_loan"
                        ? "loan"
                        : item.type === "sale" || item.type === "purchase" || item.type === "credit_sale"
                          ? "income"
                          : "transfer"
                }`}
              >
                <div>
                  <strong>{item.description}</strong>
                  <span className="ledger-meta-line">
                    <span>{new Date(item.date).toLocaleDateString()}</span>
                    <span aria-hidden="true">·</span>
                    <span>{item.typeLabel}</span>
                    {item.reference && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{item.reference}</span>
                      </>
                    )}
                    {item.channel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{item.channel}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className={item.status === "overdue" ? "text-neg" : ""}>
                      {item.statusLabel}
                    </span>
                  </span>
                </div>
                <div className="ledger-row__right">
                  <b>{mf(item.amountMinor)}</b>
                  {item.remainingBalanceMinor != null && item.remainingBalanceMinor > 0 && (
                    <small className="text-neg">Bal: {mf(item.remainingBalanceMinor)}</small>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {editing && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Edit customer" onClick={() => setEditing(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__head">
              <div>
                <p className="eyebrow">Customer details</p>
                <h2 style={{ margin: 0 }}>Edit {customer.name}</h2>
              </div>
              <button type="button" className="btn btn--ghost btn--small" aria-label="Close edit customer" onClick={() => setEditing(false)}>
                <Icon name="x" size={16} />
              </button>
            </div>
            <form className="tx-form" onSubmit={saveEdit}>
              <label>
                Full or business name
                <input value={editName} onChange={(e) => setEditName(e.target.value)} required />
              </label>
              <div className="tx-form__row">
                <label>
                  Phone (WhatsApp)
                  <input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} />
                </label>
                <label>
                  Email
                  <input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} />
                </label>
              </div>
              <label>
                Address
                <input value={editAddress} onChange={(e) => setEditAddress(e.target.value)} />
              </label>
              <label>
                Notes
                <input value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
              </label>
              {editError && <p className="form-error" role="alert">{editError}</p>}
              <div className="modal-card__foot">
                <button type="button" className="btn btn--ghost" onClick={() => setEditing(false)}>Cancel</button>
                <button type="submit" className="btn btn--primary" disabled={editBusy}>{editBusy ? "Saving…" : "Save Changes"}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {reminderModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Customer payment reminder" onClick={() => setReminderModal(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__head">
              <div>
                <p className="eyebrow">Owner review required</p>
                <h2 style={{ margin: 0 }}>Send Payment Reminder</h2>
              </div>
              <button type="button" className="btn btn--ghost btn--small" aria-label="Close reminder modal" onClick={() => setReminderModal(null)}>
                <Icon name="x" size={16} />
              </button>
            </div>

            <div className="tx-form">
              <div className={remScope === "single" ? "tx-form__row" : ""}>
                <label>
                  Balance scope
                  <Select
                    value={remScope}
                    onChange={(e) => updateReminderDraft(e.target.value, remObligationId, remInstructions)}
                    aria-label="Reminder scope"
                  >
                    <option value="total">Total outstanding balance ({mf(customer.outstandingMinor)})</option>
                    {customer.overdueMinor > 0 && (
                      <option value="overdue">Overdue balances only ({mf(customer.overdueMinor)})</option>
                    )}
                    <option value="single">Specific obligation</option>
                  </Select>
                </label>
                {remScope === "single" && (
                  <label>
                    Select obligation
                    <Select
                      value={remObligationId}
                      onChange={(e) => updateReminderDraft("single", e.target.value, remInstructions)}
                      aria-label="Specific obligation"
                    >
                      {openObs.map((o) => {
                        const sale = o.saleId ? data.sales.find((s) => s.id === o.saleId) : null;
                        return (
                          <option key={o.id} value={o.id}>
                            {(sale ? sale.title : "Cash Loan")} — {mf(o.outstandingMinor)}
                          </option>
                        );
                      })}
                    </Select>
                  </label>
                )}
              </div>

              <label>
                Payment instructions (optional)
                <input
                  value={remInstructions}
                  onChange={(e) => updateReminderDraft(remScope, remObligationId, e.target.value)}
                  placeholder="e.g. Moniepoint 6497468351 (Datame Stores)"
                />
              </label>

              <label>
                Message preview
                <textarea
                  className="reminder-textarea"
                  rows={5}
                  value={remText}
                  onChange={(e) => {
                    setRemText(e.target.value);
                    setRemTemplateErrors([]);
                  }}
                />
              </label>
            </div>

            {!remValidation.ok && (
              <div className="tpl-alert tpl-alert--error" role="alert">
                <Icon name="alert" size={16} />
                <span>{remValidation.errors[0]}</span>
              </div>
            )}

            {!customer.phone && (
              <p className="muted-text" style={{ margin: 0 }}>
                Customer has no WhatsApp phone number — edit customer info to add one, or copy the message manually.
              </p>
            )}

            <div className="modal-card__foot" style={{ gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn--ghost btn--small"
                disabled={!remValidation.ok}
                onClick={copyReminder}
              >
                Copy Message
              </button>
              {waHref ? (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn--primary btn--small"
                  onClick={() =>
                    logReminder({
                      businessId: business.id,
                      obligationId: reminderModal.obligation.id,
                      customerId: customer.id,
                      kind: remScope === "total" ? "total_balance" : reminderModal.kind,
                      channel: "whatsapp",
                      message: remText,
                    })
                  }
                >
                  <Icon name="whatsapp" size={14} /> Open in WhatsApp
                </a>
              ) : (
                <button
                  type="button"
                  className="btn btn--primary btn--small"
                  disabled
                  title={
                    !remValidation.ok
                      ? remValidation.errors[0]
                      : "Add a customer WhatsApp phone number to send via WhatsApp"
                  }
                >
                  <Icon name="whatsapp" size={14} /> Open in WhatsApp
                </button>
              )}
              {mailHref && (
                <a
                  href={mailHref}
                  className="btn btn--ghost btn--small"
                  onClick={() =>
                    logReminder({
                      businessId: business.id,
                      obligationId: reminderModal.obligation.id,
                      customerId: customer.id,
                      kind: remScope === "total" ? "total_balance" : reminderModal.kind,
                      channel: "email",
                      message: remText,
                    })
                  }
                >
                  Open Email
                </a>
              )}
              <button
                type="button"
                className="btn btn--ghost btn--small"
                disabled={!remValidation.ok}
                onClick={async () => {
                  if (!remValidation.ok) return;
                  await logReminder({
                    businessId: business.id,
                    obligationId: reminderModal.obligation.id,
                    customerId: customer.id,
                    kind: remScope === "total" ? "total_balance" : reminderModal.kind,
                    channel: "manual",
                    message: remText,
                  });
                  toast.success("Reminder recorded in history");
                  setReminderModal(null);
                }}
              >
                Log Reminder
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
