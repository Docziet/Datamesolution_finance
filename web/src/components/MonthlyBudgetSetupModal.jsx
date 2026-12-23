import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { useData } from "../lib/store.jsx";
import { usePopup } from "../context/PopupContext.jsx";
import { carryForwardSuggestions } from "../../../shared/budgets.js";
import { fmtMinor } from "../../../shared/money.js";
import { POPUP_LEVELS } from "../../../shared/notifications.js";
import Icon from "./Icon.jsx";
import InlineCategoryModal from "./InlineCategoryModal.jsx";
import { useToast } from "./Toast.jsx";

function MonthlyBudgetBanner() {
  const { ready } = useData();
  const {
    budgetSetup,
    budgetPromptSnoozed,
    budgetWizardOpen,
    openBudgetWizard,
    snoozeBudgetPrompt,
    canShowLevel,
    registerPopupLevel,
    unregisterPopupLevel,
  } = usePopup();

  const showBanner = Boolean(
    ready &&
      budgetSetup?.needsSetup &&
      !budgetPromptSnoozed &&
      !budgetWizardOpen &&
      canShowLevel(POPUP_LEVELS.REQUIRED, "budget")
  );

  useEffect(() => {
    if (showBanner) {
      registerPopupLevel("budget_setup_banner", POPUP_LEVELS.REQUIRED);
    } else {
      unregisterPopupLevel("budget_setup_banner");
    }
    return () => unregisterPopupLevel("budget_setup_banner");
  }, [showBanner, registerPopupLevel, unregisterPopupLevel]);

  if (!showBanner) return null;

  const isOverdue = budgetSetup.stage === "overdue";
  const pendingNames = budgetSetup.pendingWorkspaces.map((w) => w.name).join(", ");

  return (
    <div
      className={`mb-setup-banner ${isOverdue ? "mb-setup-banner--overdue" : ""}`}
      role="region"
      aria-label="Monthly budget setup reminder"
    >
      <div className="mb-setup-banner__left">
        <span className="mb-setup-banner__icon" aria-hidden="true">
          <Icon name="budgets" size={18} />
        </span>
        <div>
          <strong>
            {budgetSetup.target.label} budget setup required
            <span className="mb-setup-banner__badge">{budgetSetup.stageBadge}</span>
          </strong>
          <p>
            Pending: {pendingNames}. Carry forward previous limits, customise amounts, or explicitly skip this month.
          </p>
        </div>
      </div>
      <div className="mb-setup-banner__actions">
        <button type="button" className="btn btn--ghost btn--small" onClick={() => snoozeBudgetPrompt(3)}>
          Remind in 3 days
        </button>
        <button
          type="button"
          className="btn btn--primary btn--small"
          onClick={() => openBudgetWizard(budgetSetup.pendingWorkspaces[0]?.id || "personal")}
        >
          Review &amp; Set Budget
        </button>
      </div>
    </div>
  );
}

function MonthlyBudgetDialog({ initialWorkspaceId, onClose }) {
  const { user } = useAuth();
  const { allCategories, allBudgets, saveWorkspaceBudgetsBatch, optOutBudgetPeriod } = useData();
  const { workspaces, budgetSetup, snoozeBudgetPrompt, openBudgetWizard } = usePopup();
  const toast = useToast();

  const [wsId, setWsId] = useState(initialWorkspaceId || "personal");
  const [draftsByWs, setDraftsByWs] = useState({});
  const [optOutMode, setOptOutMode] = useState(false);
  const [optOutConfirmed, setOptOutConfirmed] = useState(false);
  const [optOutNote, setOptOutNote] = useState("");
  const [creatingCat, setCreatingCat] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const activeWs = workspaces.find((w) => w.id === wsId) || workspaces[0];
  const cur = activeWs?.currency || user?.currency || "NGN";
  const mf = (m) => fmtMinor(m, cur);
  const monthKey = budgetSetup.target.monthKey;
  const monthLabel = budgetSetup.target.label;

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape" && !busy && !creatingCat) onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, creatingCat, onClose]);

  const suggestions = useMemo(
    () =>
      carryForwardSuggestions({
        budgets: allBudgets,
        categories: allCategories,
        workspaceId: wsId,
      }),
    [allBudgets, allCategories, wsId]
  );

  const activeDraft = useMemo(() => draftsByWs[wsId] || {}, [draftsByWs, wsId]);
  const previousCount = suggestions.filter((s) => s.previousLimitMinor > 0).length;

  const currentWsStatus = useMemo(
    () => budgetSetup.statuses.find((s) => s.id === wsId)?.record || null,
    [budgetSetup.statuses, wsId]
  );

  const totalPlannedMinor = useMemo(() => {
    let sum = 0;
    for (const s of suggestions) {
      const raw = Object.prototype.hasOwnProperty.call(activeDraft, s.categoryId)
        ? activeDraft[s.categoryId]
        : s.previousLimitMinor > 0
          ? String(s.previousLimitMinor / 100)
          : "";
      const num = Number(raw);
      if (Number.isFinite(num) && num > 0) sum += Math.round(num * 100);
    }
    return sum;
  }, [suggestions, activeDraft]);

  function getFieldVal(s) {
    if (Object.prototype.hasOwnProperty.call(activeDraft, s.categoryId)) {
      return activeDraft[s.categoryId];
    }
    return s.previousLimitMinor > 0 ? String(s.previousLimitMinor / 100) : "";
  }

  function setFieldVal(categoryId, value) {
    setDraftsByWs((prev) => ({
      ...prev,
      [wsId]: {
        ...(prev[wsId] || {}),
        [categoryId]: value,
      },
    }));
  }

  function handleCarryForward() {
    const next = {};
    for (const s of suggestions) {
      next[s.categoryId] = s.previousLimitMinor > 0 ? String(s.previousLimitMinor / 100) : "";
    }
    setDraftsByWs((prev) => ({ ...prev, [wsId]: next }));
    toast.info(`Carried forward ${previousCount} limit${previousCount === 1 ? "" : "s"} for ${activeWs.name}.`);
  }

  function advanceOrClose(justDoneWsId) {
    const remaining = budgetSetup.pendingWorkspaces.filter((w) => w.id !== justDoneWsId);
    if (remaining.length > 0) {
      setWsId(remaining[0].id);
      setOptOutMode(false);
      setOptOutConfirmed(false);
      setOptOutNote("");
      openBudgetWizard(remaining[0].id);
    } else {
      onClose();
    }
  }

  async function handleSaveConfirm(e) {
    e.preventDefault();
    if (busy) return;
    setError("");

    const entries = suggestions.map((s) => {
      const val = Number(getFieldVal(s));
      const minor = Number.isFinite(val) && val > 0 ? Math.round(val * 100) : 0;
      return {
        categoryId: s.categoryId,
        monthlyLimitMinor: minor,
        monthlyLimit: minor / 100,
        removeWhenZero: true,
      };
    });

    const positiveCount = entries.filter((x) => x.monthlyLimitMinor > 0).length;
    if (positiveCount === 0) {
      setError("Enter at least one category limit above 0, or use 'Skip this month' below to opt out explicitly.");
      return;
    }

    setBusy(true);
    try {
      await saveWorkspaceBudgetsBatch({
        workspaceId: wsId,
        monthKey,
        entries,
        status: "completed",
      });
      toast.success(`${activeWs.name} budget confirmed for ${monthLabel}`);
      advanceOrClose(wsId);
    } catch (err) {
      setError(err.message || "Could not save budgets.");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmOptOut() {
    if (busy || !optOutConfirmed) return;
    setBusy(true);
    setError("");
    try {
      await optOutBudgetPeriod({
        workspaceId: wsId,
        monthKey,
        note: optOutNote || null,
      });
      toast.info(`Skipped ${monthLabel} budget for ${activeWs.name}`);
      advanceOrClose(wsId);
    } catch (err) {
      setError(err.message || "Could not save opt-out confirmation.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop modal-backdrop--sheet-mobile"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="modal-card mb-wizard-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mb-setup-title"
      >
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="modal-card__head">
          <div>
            <p className="eyebrow" style={{ marginBottom: 4 }}>
              Monthly Budget Setup · {budgetSetup.stageBadge || "Scheduled"}
            </p>
            <h2 id="mb-setup-title">{monthLabel}</h2>
          </div>
          <button
            type="button"
            className="btn btn--ghost btn--small modal-close-btn"
            aria-label="Close budget setup wizard"
            onClick={onClose}
            disabled={busy}
          >
            <Icon name="x" size={18} />
          </button>
        </div>

        {/* Workspace tabs */}
        <div className="mb-wizard-ws-tabs" role="tablist" aria-label="Budget workspaces">
          {workspaces.map((w) => {
            const st = budgetSetup.statuses.find((s) => s.id === w.id)?.record;
            const isActive = w.id === wsId;
            return (
              <button
                key={w.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`mb-ws-chip ${isActive ? "is-active" : ""} ${st?.status === "completed" ? "is-done" : st?.status === "opted_out" ? "is-skipped" : ""}`}
                onClick={() => {
                  setWsId(w.id);
                  setOptOutMode(false);
                  setOptOutConfirmed(false);
                  setError("");
                }}
              >
                <Icon
                  name={st?.status === "completed" ? "check" : w.id === "personal" ? "wallet" : "business"}
                  size={13}
                />
                <span>{w.name}</span>
                {st?.status === "opted_out" && <small>Skipped</small>}
              </button>
            );
          })}
        </div>

        {currentWsStatus && !optOutMode && (
          <div className="mb-wizard-status-note">
            <Icon name={currentWsStatus.status === "completed" ? "check" : "info"} size={14} />
            <span>
              {currentWsStatus.status === "completed"
                ? `${activeWs.name} is already confirmed for ${monthLabel}. Editing will update your limits.`
                : `${activeWs.name} was skipped for ${monthLabel}. Saving limits below will mark it active.`}
            </span>
          </div>
        )}

        {!optOutMode ? (
          <form onSubmit={handleSaveConfirm} className="mb-wizard-form">
            <div className="mb-wizard-toolbar">
              <div className="mb-wizard-total">
                <span>Total monthly plan</span>
                <strong className="num">{mf(totalPlannedMinor)}</strong>
              </div>
              <div className="mb-wizard-toolbar__actions">
                {previousCount > 0 && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--small"
                    onClick={handleCarryForward}
                  >
                    Carry forward ({previousCount})
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn--ghost btn--small"
                  onClick={() => setCreatingCat(true)}
                >
                  <Icon name="plus" size={14} /> Category
                </button>
              </div>
            </div>

            {suggestions.length === 0 ? (
              <div className="mb-wizard-empty">
                <p>No expense categories exist in {activeWs.name} yet.</p>
                <button
                  type="button"
                  className="btn btn--primary btn--small"
                  onClick={() => setCreatingCat(true)}
                >
                  <Icon name="plus" size={14} /> Create first category
                </button>
              </div>
            ) : (
              <div className="mb-wizard-list">
                {suggestions.map((s) => (
                  <div key={s.categoryId} className="mb-wizard-row">
                    <div className="mb-wizard-row__cat">
                      <span
                        className="cat-dot"
                        style={{ background: s.color || "#393185" }}
                        aria-hidden="true"
                      />
                      <div>
                        <strong>{s.name}</strong>
                        <small>
                          {s.previousLimitMinor > 0
                            ? `Prev: ${mf(s.previousLimitMinor)}`
                            : "No limit yet"}
                        </small>
                      </div>
                    </div>
                    <div className="mb-wizard-row__input">
                      <span className="mb-wizard-cur" aria-hidden="true">{cur}</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        inputMode="decimal"
                        aria-label={`Monthly limit for ${s.name}`}
                        placeholder="0"
                        value={getFieldVal(s)}
                        onChange={(e) => setFieldVal(s.categoryId, e.target.value)}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {error && (
              <p className="form-error" role="alert" style={{ marginTop: 10 }}>
                {error}
              </p>
            )}

            <div className="mb-wizard-foot">
              <div className="mb-wizard-foot__left">
                <button
                  type="button"
                  className="btn btn--ghost btn--small"
                  onClick={() => {
                    setOptOutMode(true);
                    setError("");
                  }}
                >
                  Skip this month
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--small"
                  onClick={snoozeBudgetPrompt}
                >
                  Later today
                </button>
              </div>
              <button type="submit" className="btn btn--primary" disabled={busy}>
                {busy ? "Saving…" : "Save & Confirm Budget"}
              </button>
            </div>
          </form>
        ) : (
          <div className="mb-wizard-optout">
            <div className="mb-wizard-optout__card">
              <Icon name="alert" size={20} />
              <div>
                <h3>Skip budgeting for {monthLabel}?</h3>
                <p>
                  This will stop monthly setup reminders for <strong>{activeWs.name}</strong> during{" "}
                  <strong>{monthLabel}</strong>. You can still set or adjust budgets anytime from the Budgets page.
                </p>
              </div>
            </div>

            <label className="mb-wizard-optout__note">
              Reason (optional)
              <input
                type="text"
                placeholder="e.g. Irregular income this month"
                value={optOutNote}
                onChange={(e) => setOptOutNote(e.target.value)}
                maxLength={200}
              />
            </label>

            <label className="mb-wizard-optout__check">
              <input
                type="checkbox"
                checked={optOutConfirmed}
                onChange={(e) => setOptOutConfirmed(e.target.checked)}
              />
              <span>
                I confirm I want to skip budgeting for {monthLabel} in {activeWs.name}.
              </span>
            </label>

            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}

            <div className="mb-wizard-foot">
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => {
                  setOptOutMode(false);
                  setOptOutConfirmed(false);
                }}
              >
                Back to budget limits
              </button>
              <button
                type="button"
                className="btn btn--primary"
                disabled={!optOutConfirmed || busy}
                onClick={handleConfirmOptOut}
              >
                {busy ? "Saving…" : "Confirm Skip"}
              </button>
            </div>
          </div>
        )}

        <InlineCategoryModal
          open={creatingCat}
          defaultType="expense"
          lockType
          businessId={wsId === "personal" ? null : wsId}
          workspaceLabel={activeWs?.name || "Personal"}
          onClose={() => setCreatingCat(false)}
          onCreated={(created) => {
            setFieldVal(created.id, "");
          }}
        />
      </div>
    </div>
  );
}

export default function MonthlyBudgetSetupManager() {
  const {
    budgetSetup,
    budgetWizardOpen,
    budgetWizardWorkspaceId,
    closeBudgetWizard,
  } = usePopup();

  // Do not aggressively auto-open a blocking modal 900ms after login/refresh.
  // The clean MonthlyBudgetBanner surfaces due budgets with a persisted 3-day snooze
  // and explicit monthly opt-out; users can open setup manually anytime.
  return (
    <>
      <MonthlyBudgetBanner />
      {budgetWizardOpen && (
        <MonthlyBudgetDialog
          key={`${budgetSetup.target.monthKey}-${budgetWizardWorkspaceId}`}
          initialWorkspaceId={budgetWizardWorkspaceId}
          onClose={closeBudgetWizard}
        />
      )}
    </>
  );
}

export { MonthlyBudgetBanner };
