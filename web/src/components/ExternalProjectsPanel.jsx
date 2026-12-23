import { useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { useData } from "../lib/store.jsx";
import { fmtMinor, parseMoney } from "../../../shared/money.js";
import { projectState } from "../../../shared/ledger.js";
import { inputDateToISO, toInputDate } from "../lib/dates.js";
import Select from "./Select.jsx";
import EmptyState from "./EmptyState.jsx";
import Icon from "./Icon.jsx";
import { useToast } from "./Toast.jsx";
import ProjectShareModal from "./ProjectShareModal.jsx";

const CHANNELS = ["Cash", "Bank transfer", "POS", "Mobile wallet", "Other"];

const REIMB_STATUS_LABEL = {
  pending_reimbursement: "Pending reimbursement",
  partially_reimbursed: "Partially reimbursed",
  fully_reimbursed: "Fully reimbursed",
  not_reimbursable: "Not reimbursable",
  cancelled: "Cancelled",
};

const ENTRY_KIND_LABEL = {
  expense_paid: "Expense paid on behalf",
  reimbursement_received: "Reimbursement received",
  fund_held: "Third-party funds held",
  fund_disbursed: "Disbursed from held funds",
};

export default function ExternalProjectsPanel() {
  const { user } = useAuth();
  const toast = useToast();
  const {
    externalProjects,
    projectEntries,
    personalLedger,
    addExternalProject,
    updateExternalProjectStatus,
    recordProjectEntry,
    reverseProjectEntry,
  } = useData();

  const cur = user?.currency || "NGN";
  const mf = (m) => fmtMinor(m, cur);
  const today = toInputDate(new Date());

  // New project / fund form
  const [projName, setProjName] = useState("");
  const [projSponsor, setProjSponsor] = useState("");
  const [projKind, setProjKind] = useState("reimbursable_project");
  const [projNotes, setProjNotes] = useState("");
  const [projErr, setProjErr] = useState("");
  const [projBusy, setProjBusy] = useState(false);

  // New project entry form
  const [selectedProjId, setSelectedProjId] = useState("");
  const [entryKind, setEntryKind] = useState("expense_paid");
  const [desc, setDesc] = useState("");
  const [amt, setAmt] = useState("");
  const [date, setDate] = useState(today);
  const [dueDate, setDueDate] = useState("");
  const [isReimbursable, setIsReimbursable] = useState(true);
  const [expectedReimb, setExpectedReimb] = useState("");
  const [channel, setChannel] = useState("Bank transfer");
  const [notes, setNotes] = useState("");
  const [attachment, setAttachment] = useState("");
  const [attachmentName, setAttachmentName] = useState("");
  const [entryErr, setEntryErr] = useState("");
  const [entryBusy, setEntryBusy] = useState(false);

  const [kindFilter, setKindFilter] = useState("all");
  const [previewAttachment, setPreviewAttachment] = useState(null);
  const [sharingProject, setSharingProject] = useState(null);

  const projectRows = useMemo(() => {
    const now = new Date();
    return externalProjects.map((p) => {
      const st = projectState(p, projectEntries, now);
      const entries = projectEntries.filter((e) => e.projectId === p.id);
      return { ...st, entries };
    });
  }, [externalProjects, projectEntries]);

  const activeProjects = useMemo(
    () => projectRows.filter((p) => p.status !== "cancelled"),
    [projectRows]
  );

  const effectiveProjectId = useMemo(() => {
    if (selectedProjId && activeProjects.some((p) => p.id === selectedProjId)) return selectedProjId;
    return activeProjects[0]?.id || "";
  }, [selectedProjId, activeProjects]);

  const activeProj = useMemo(
    () => activeProjects.find((p) => p.id === effectiveProjectId) || null,
    [activeProjects, effectiveProjectId]
  );

  const availableEntryKinds = useMemo(() => {
    if (!activeProj) return ["expense_paid", "reimbursement_received"];
    return activeProj.kind === "third_party_fund"
      ? ["fund_held", "fund_disbursed"]
      : ["expense_paid", "reimbursement_received"];
  }, [activeProj]);

  const effectiveEntryKind = availableEntryKinds.includes(entryKind)
    ? entryKind
    : availableEntryKinds[0];

  const filteredProjects = useMemo(() => {
    if (kindFilter === "all") return projectRows;
    return projectRows.filter((p) => p.kind === kindFilter);
  }, [projectRows, kindFilter]);

  async function handleCreateProject(e) {
    e.preventDefault();
    setProjErr("");
    setProjBusy(true);
    try {
      const created = await addExternalProject({
        name: projName,
        sponsor: projSponsor,
        kind: projKind,
        currency: cur,
        notes: projNotes,
      });
      setProjName("");
      setProjSponsor("");
      setProjNotes("");
      setSelectedProjId(created.id);
      setEntryKind(created.kind === "third_party_fund" ? "fund_held" : "expense_paid");
      toast.success(
        created.kind === "third_party_fund"
          ? "Third-party held fund created"
          : "External project created"
      );
    } catch (err) {
      setProjErr(err.message);
    } finally {
      setProjBusy(false);
    }
  }

  function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) {
      setAttachment("");
      setAttachmentName("");
      return;
    }
    if (file.size > 240_000) {
      setEntryErr("Receipt attachment must be under 240 KB so it syncs reliably offline.");
      e.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setAttachment(reader.result);
        setAttachmentName(file.name);
        setEntryErr("");
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleCreateEntry(e) {
    e.preventDefault();
    setEntryErr("");
    if (!effectiveProjectId) return setEntryErr("Create or choose a project/fund first.");
    const amountMinor = parseMoney(amt);
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      return setEntryErr("Enter an amount greater than 0.");
    }
    if (effectiveEntryKind === "expense_paid" && dueDate && dueDate < date) {
      return setEntryErr(
        "The due date cannot be earlier than the transaction date. Please select the transaction date or a future date."
      );
    }

    let expectedReimbursementMinor = null;
    let status = null;
    if (effectiveEntryKind === "expense_paid") {
      if (!isReimbursable) {
        expectedReimbursementMinor = 0;
        status = "not_reimbursable";
      } else if (expectedReimb.trim()) {
        const expMinor = parseMoney(expectedReimb);
        if (Number.isNaN(expMinor) || expMinor < 0 || expMinor > amountMinor) {
          return setEntryErr("Expected reimbursement must be between 0 and the amount paid.");
        }
        expectedReimbursementMinor = expMinor;
      }
    }

    setEntryBusy(true);
    try {
      await recordProjectEntry({
        projectId: effectiveProjectId,
        entryKind: effectiveEntryKind,
        description: desc,
        amountMinor,
        expectedReimbursementMinor,
        status,
        date: inputDateToISO(date),
        dueDate: effectiveEntryKind === "expense_paid" && dueDate ? inputDateToISO(dueDate) : null,
        channel,
        notes,
        attachment: attachment || null,
      });
      setDesc("");
      setAmt("");
      setDueDate("");
      setExpectedReimb("");
      setNotes("");
      setAttachment("");
      setAttachmentName("");
      toast.success("Project entry recorded");
    } catch (err) {
      setEntryErr(err.message);
    } finally {
      setEntryBusy(false);
    }
  }

  async function handleReverseEntry(entry) {
    try {
      await reverseProjectEntry(entry.id, `Reversed ${entry.reference}`);
      toast.info(`Reversed ${entry.reference}`);
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div className="ledger-section">
      <div className="stat-grid">
        <div className="stat-card stat-card--projected">
          <div className="stat-card__top">
            <span className="stat-card__label">Expected Reimbursements</span>
            <span className="stat-card__icon"><Icon name="trend" size={16} /></span>
          </div>
          <div className="stat-card__value">{mf(personalLedger.reimbursementReceivableMinor)}</div>
          <div className="stat-card__hint">
            Receivable from sponsors (not personal expense)
          </div>
        </div>
        <div className="stat-card stat-card--savings">
          <div className="stat-card__top">
            <span className="stat-card__label">Third-Party Funds Held</span>
            <span className="stat-card__icon"><Icon name="users" size={16} /></span>
          </div>
          <div className="stat-card__value">{mf(personalLedger.thirdPartyCashHeldMinor)}</div>
          <div className="stat-card__hint">
            Belongs to others — excluded from your personal cash
          </div>
        </div>
        <div className="stat-card stat-card--income">
          <div className="stat-card__top">
            <span className="stat-card__label">Your Own Personal Cash</span>
            <span className="stat-card__icon"><Icon name="wallet" size={16} /></span>
          </div>
          <div className="stat-card__value">{mf(personalLedger.userPersonalCashMinor)}</div>
          <div className="stat-card__hint">
            Total cash on hand: {mf(personalLedger.totalCashOnHandMinor)}
          </div>
        </div>
      </div>

      <div className="two-col">
        <div className="ledger-stack">
          <section className="panel">
            <h2>New External Project or Held Fund</h2>
            <form className="tx-form" onSubmit={handleCreateProject}>
              <div className="tx-form__type" role="group" aria-label="Workspace scope">
                <button
                  type="button"
                  className={`chip ${projKind === "reimbursable_project" ? "chip--active" : ""}`}
                  onClick={() => setProjKind("reimbursable_project")}
                >
                  Reimbursable Project
                </button>
                <button
                  type="button"
                  className={`chip ${projKind === "third_party_fund" ? "chip--active" : ""}`}
                  onClick={() => setProjKind("third_party_fund")}
                >
                  Third-Party Held Fund
                </button>
              </div>
              <label>
                {projKind === "reimbursable_project" ? "Project or activity name" : "Fund / escrow name"}
                <input
                  value={projName}
                  onChange={(e) => setProjName(e.target.value)}
                  placeholder={projKind === "reimbursable_project" ? "e.g. Abuja Field Logistics" : "e.g. Sister's Building Escrow"}
                  required
                />
              </label>
              <label>
                {projKind === "reimbursable_project" ? "Organisation or supervisor responsible" : "Owner of the funds"}
                <input
                  value={projSponsor}
                  onChange={(e) => setProjSponsor(e.target.value)}
                  placeholder={projKind === "reimbursable_project" ? "e.g. Apex NGO / Supervisor" : "e.g. Adaeze"}
                  required
                />
              </label>
              <label>
                Notes (optional)
                <input value={projNotes} onChange={(e) => setProjNotes(e.target.value)} placeholder="Purpose or reference details" />
              </label>
              {projErr && <p className="form-error" role="alert">{projErr}</p>}
              <button className="btn btn--primary" type="submit" disabled={projBusy}>
                Create {projKind === "third_party_fund" ? "Held Fund" : "Project"}
              </button>
            </form>
          </section>

          <section className="panel">
            <h2>Record Project Activity</h2>
            {activeProjects.length === 0 ? (
              <p className="muted" style={{ marginTop: 0 }}>
                Create a reimbursable project or third-party fund above before logging entries.
              </p>
            ) : (
              <form className="tx-form" onSubmit={handleCreateEntry}>
                <label>
                  Project or fund
                  <Select
                    value={effectiveProjectId}
                    onChange={(e) => setSelectedProjId(e.target.value)}
                    aria-label="Select project or third-party fund"
                  >
                    {activeProjects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.sponsor})
                      </option>
                    ))}
                  </Select>
                </label>

                <div className="tx-form__type" role="group" aria-label="Entry kind">
                  {availableEntryKinds.map((k) => (
                    <button
                      key={k}
                      type="button"
                      className={`chip ${effectiveEntryKind === k ? "chip--active" : ""}`}
                      onClick={() => setEntryKind(k)}
                    >
                      {k === "expense_paid"
                        ? "Expense Paid"
                        : k === "reimbursement_received"
                        ? "Reimbursement Received"
                        : k === "fund_held"
                        ? "Receive Held Funds"
                        : "Disburse Held Funds"}
                    </button>
                  ))}
                </div>

                {activeProj && effectiveEntryKind === "reimbursement_received" && (
                  <p className="muted" style={{ margin: 0 }}>
                    Outstanding reimbursement receivable:{" "}
                    <strong>{mf(activeProj.outstandingReimbursementMinor)}</strong>{" "}
                    {activeProj.outstandingReimbursementMinor > 0 && (
                      <button
                        type="button"
                        className="link-small"
                        style={{ background: "none", border: "none", padding: 0, marginLeft: 8 }}
                        onClick={() => setAmt(String(activeProj.outstandingReimbursementMinor / 100))}
                      >
                        Fill full remaining
                      </button>
                    )}
                  </p>
                )}

                {activeProj && effectiveEntryKind === "fund_disbursed" && (
                  <p className="muted" style={{ margin: 0 }}>
                    Available held balance: <strong>{mf(activeProj.heldBalanceMinor)}</strong>
                  </p>
                )}

                <label>
                  Description
                  <input
                    value={desc}
                    onChange={(e) => setDesc(e.target.value)}
                    placeholder={
                      effectiveEntryKind === "expense_paid"
                        ? "e.g. Fuel, dispatch rider, event supplies"
                        : effectiveEntryKind === "reimbursement_received"
                        ? "e.g. First reimbursement tranche"
                        : effectiveEntryKind === "fund_held"
                        ? "e.g. Deposit held for cement purchase"
                        : "e.g. Paid cement vendor"
                    }
                    required
                  />
                </label>

                <div className="tx-form__row">
                  <label>
                    Amount ({cur})
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={amt}
                      onChange={(e) => setAmt(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Date
                    <input
                      type="date"
                      value={date}
                      onChange={(e) => {
                        const next = e.target.value;
                        setDate(next);
                        if (dueDate && next && dueDate < next) setDueDate(next);
                      }}
                      required
                    />
                  </label>
                </div>

                <div className="tx-form__row">
                  <label>
                    Payment channel
                    <Select value={channel} onChange={(e) => setChannel(e.target.value)} aria-label="Project entry channel">
                      {CHANNELS.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </Select>
                  </label>
                  {effectiveEntryKind === "expense_paid" ? (
                    <label>
                      Reimbursement due date (optional)
                      <input
                        type="date"
                        value={dueDate}
                        min={date || undefined}
                        onChange={(e) => setDueDate(e.target.value)}
                      />
                    </label>
                  ) : (
                    <label>
                      Notes (optional)
                      <input value={notes} onChange={(e) => setNotes(e.target.value)} />
                    </label>
                  )}
                </div>

                {effectiveEntryKind === "expense_paid" && (
                  <>
                    <label className="checkbox-inline" style={{ flexDirection: "row" }}>
                      <input
                        type="checkbox"
                        checked={isReimbursable}
                        onChange={(e) => setIsReimbursable(e.target.checked)}
                      />
                      <span>Expect reimbursement from {activeProj?.sponsor || "sponsor"}</span>
                    </label>
                    {isReimbursable && (
                      <div className="tx-form__row">
                        <label>
                          Expected reimbursement ({cur}, blank = full amount)
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={expectedReimb}
                            onChange={(e) => setExpectedReimb(e.target.value)}
                            placeholder={amt || "Same as amount paid"}
                          />
                        </label>
                        <label>
                          Notes (optional)
                          <input value={notes} onChange={(e) => setNotes(e.target.value)} />
                        </label>
                      </div>
                    )}
                  </>
                )}

                {(effectiveEntryKind === "expense_paid" || effectiveEntryKind === "fund_disbursed") && (
                  <label>
                    Supporting receipt (optional, max 240 KB)
                    <input type="file" accept="image/*,application/pdf" onChange={handleFileChange} />
                    {attachmentName && (
                      <span className="muted" style={{ marginTop: 2 }}>Attached: {attachmentName}</span>
                    )}
                  </label>
                )}

                {entryErr && <p className="form-error" role="alert">{entryErr}</p>}
                <button className="btn btn--primary" type="submit" disabled={entryBusy}>
                  Save Entry
                </button>
              </form>
            )}
          </section>
        </div>

        <section className="panel">
          <div className="panel__head" style={{ flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
            <h2 style={{ margin: 0 }}>Projects &amp; Third-Party Ledgers ({filteredProjects.length})</h2>
            <Select value={kindFilter} onChange={(e) => setKindFilter(e.target.value)} aria-label="Filter projects by kind">
              <option value="all">All scopes</option>
              <option value="reimbursable_project">Reimbursable projects</option>
              <option value="third_party_fund">Third-party held funds</option>
            </Select>
          </div>

          {filteredProjects.length === 0 ? (
            <EmptyState icon="business" title="No external projects or held funds yet">
              Track work expenses paid on behalf of organisations or third-party funds you temporarily manage without distorting your personal income or spending.
            </EmptyState>
          ) : (
            <div className="ob-list">
              {filteredProjects.map((p) => {
                const isThirdParty = p.kind === "third_party_fund";
                return (
                  <article key={p.id} className="ob-card">
                    <div className="ob-card__head">
                      <div>
                        <strong>{p.name}</strong>
                        <span className="ledger-meta-line">
                          <span>{isThirdParty ? "Third-party fund" : "External project"}</span>
                          <span aria-hidden="true">·</span>
                          <span>{isThirdParty ? `Owner: ${p.sponsor}` : `Sponsor: ${p.sponsor}`}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {isThirdParty
                              ? p.status === "cancelled"
                                ? "Cancelled"
                                : p.heldBalanceMinor > 0
                                ? "Holding funds"
                                : "Settled"
                              : REIMB_STATUS_LABEL[p.reimbursementStatus] || p.status}
                          </span>
                        </span>
                      </div>
                      <div className="ledger-row__right">
                        <b className={p.outstandingReimbursementMinor > 0 ? "" : ""}>
                          {mf(isThirdParty ? p.heldBalanceMinor : p.outstandingReimbursementMinor)}
                        </b>
                      </div>
                    </div>

                    {isThirdParty ? (
                      <div className="ob-card__nums">
                        <span>Received to hold: <b>{mf(p.totalHeldInMinor)}</b></span>
                        <span>Disbursed: <b>{mf(p.totalDisbursedMinor)}</b></span>
                        <span>Held balance: <b>{mf(p.heldBalanceMinor)}</b></span>
                      </div>
                    ) : (
                      <div className="ob-card__nums">
                        <span>Paid on behalf: <b>{mf(p.totalExpensePaidMinor)}</b></span>
                        <span>Expected: <b>{mf(p.totalExpectedReimbursementMinor)}</b></span>
                        <span>Reimbursed: <b>{mf(p.totalReimbursedMinor)}</b></span>
                        <span>
                          Receivable:{" "}
                          <b className={p.outstandingReimbursementMinor > 0 ? "text-neg" : ""}>
                            {mf(p.outstandingReimbursementMinor)}
                          </b>
                        </span>
                      </div>
                    )}

                    <div className="ob-card__actions">
                      <button
                        type="button"
                        className="btn btn--secondary btn--small"
                        onClick={() => {
                          setSelectedProjId(p.id);
                          setEntryKind(
                            isThirdParty
                              ? p.heldBalanceMinor > 0
                                ? "fund_disbursed"
                                : "fund_held"
                              : p.outstandingReimbursementMinor > 0
                              ? "reimbursement_received"
                              : "expense_paid"
                          );
                        }}
                      >
                        {isThirdParty ? "Log Hold / Disburse" : "Log Expense / Reimburse"}
                      </button>
                      <button
                        type="button"
                        className="btn btn--primary btn--small"
                        onClick={() => setSharingProject(p)}
                      >
                        <Icon name="share" size={14} /> Share &amp; Export
                      </button>
                      {p.status !== "settled" && (
                        <button
                          type="button"
                          className="btn btn--ghost btn--small"
                          onClick={() => updateExternalProjectStatus(p.id, "settled")}
                        >
                          Mark Settled
                        </button>
                      )}
                      {p.status === "settled" && (
                        <button
                          type="button"
                          className="btn btn--ghost btn--small"
                          onClick={() => updateExternalProjectStatus(p.id, "active")}
                        >
                          Reopen
                        </button>
                      )}
                    </div>

                    {p.entries.length > 0 && (
                      <div className="ob-payments">
                        {p.entries.map((e) => {
                          const reversed = p.entries.some((x) => x.reversalOf === e.id);
                          return (
                            <div key={e.id} className="ob-payment-row">
                              <span>
                                {new Date(e.date).toLocaleDateString()} · {ENTRY_KIND_LABEL[e.entryKind] || e.entryKind} ·{" "}
                                {e.description} ({e.reference})
                                {e.reversalOf ? " · Reversal entry" : reversed ? " · Reversed" : ""}
                              </span>
                              <div className="ob-payment-row__right">
                                <b>{mf(e.amountMinor)}</b>
                                {e.attachment && (
                                  <button
                                    type="button"
                                    className="btn btn--ghost btn--small"
                                    onClick={() => setPreviewAttachment(e)}
                                  >
                                    Receipt
                                  </button>
                                )}
                                {!e.reversalOf && !reversed && (
                                  <button
                                    type="button"
                                    className="btn btn--ghost btn--small"
                                    onClick={() => handleReverseEntry(e)}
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

      {previewAttachment && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Supporting receipt" onClick={() => setPreviewAttachment(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__head">
              <div>
                <p className="eyebrow">Supporting attachment</p>
                <h2 style={{ margin: 0 }}>{previewAttachment.description}</h2>
              </div>
              <button type="button" className="btn btn--ghost btn--small" aria-label="Close receipt preview" onClick={() => setPreviewAttachment(null)}>
                <Icon name="x" size={16} />
              </button>
            </div>
            {previewAttachment.attachment?.startsWith("data:image/") ? (
              <img
                src={previewAttachment.attachment}
                alt={previewAttachment.description}
                style={{ maxWidth: "100%", maxHeight: "55vh", objectFit: "contain", borderRadius: 10 }}
              />
            ) : (
              <p className="muted">
                Attached document ({previewAttachment.reference}).{" "}
                <a href={previewAttachment.attachment} download={`${previewAttachment.reference}-receipt`}>
                  Download receipt
                </a>
              </p>
            )}
          </div>
        </div>
      )}
      {sharingProject && (
        <ProjectShareModal
          project={sharingProject}
          entries={sharingProject.entries || []}
          onClose={() => setSharingProject(null)}
        />
      )}
    </div>
  );
}
