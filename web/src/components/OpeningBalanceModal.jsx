import { useEffect, useRef, useState } from "react";
import { fmtMinor, parseMoney } from "../../../shared/money.js";
import Icon from "./Icon.jsx";

/**
 * One-tap personal starting balance calibration modal.
 * Logs a non-operating opening_balance or balance_adjustment delta so
 * Available Personal Balance matches real cash + bank accounts without
 * distorting operating income, expenses, or monthly budgets.
 */
export default function OpeningBalanceModal({
  open,
  currentBalanceMinor = 0,
  currency = "NGN",
  onClose,
  onSave,
}) {
  const [targetInput, setTargetInput] = useState("");
  const [note, setNote] = useState("Starting balance calibration");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const wasOpenRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const busyRef = useRef(busy);
  useEffect(() => {
    onCloseRef.current = onClose;
    busyRef.current = busy;
  });

  // Initialize form fields ONLY when the modal transitions from closed -> open
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const val =
        currentBalanceMinor > 0
          ? Number.isInteger(currentBalanceMinor / 100)
            ? String(currentBalanceMinor / 100)
            : (currentBalanceMinor / 100).toFixed(2)
          : "";
      setTargetInput(val);
      setNote("Starting balance calibration");
      setError("");
      setBusy(false);
    }
    wasOpenRef.current = open;
  }, [open, currentBalanceMinor]);

  // Separate Escape listener so re-renders or typing never reset form state
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape" && !busyRef.current) onCloseRef.current?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;

  const trimmed = targetInput.trim();
  const parsedMinor = trimmed !== "" ? parseMoney(trimmed) : NaN;
  const isValid = Number.isSafeInteger(parsedMinor) && parsedMinor >= 0;
  const deltaMinor = isValid ? parsedMinor - currentBalanceMinor : 0;

  async function handleSubmit(e) {
    e.preventDefault();
    if (busy) return;
    if (!isValid) {
      setError("Enter your current cash + bank total (0 or more).");
      return;
    }
    if (deltaMinor === 0) {
      onClose?.();
      return;
    }
    setError("");
    setBusy(true);
    try {
      const isIncrease = deltaMinor > 0;
      const absMinor = Math.abs(deltaMinor);
      await onSave({
        workspaceId: "personal",
        type: isIncrease ? "income" : "expense",
        classification: isIncrease ? "opening_balance" : "balance_adjustment",
        amount: absMinor / 100,
        amountMinor: absMinor,
        categoryId: null,
        note: note.trim() || (isIncrease ? "Opening balance" : "Balance adjustment"),
        date: new Date().toISOString(),
      });
      onClose?.();
    } catch (err) {
      setError(err?.message || "Could not save balance calibration.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop modal-backdrop--sheet-mobile"
      role="dialog"
      aria-modal="true"
      aria-label="Set starting personal balance"
      onClick={() => !busy && onClose?.()}
    >
      <div className="modal-card modal-card--compact" onClick={(e) => e.stopPropagation()}>
        <div className="modal-card__head">
          <div>
            <p className="eyebrow">Personal cash baseline</p>
            <h2 style={{ margin: 0 }}>Set your real balance</h2>
          </div>
          <button
            type="button"
            className="btn btn--ghost btn--small"
            aria-label="Close starting balance dialog"
            disabled={busy}
            onClick={() => onClose?.()}
          >
            <Icon name="x" size={16} />
          </button>
        </div>

        <p className="modal-card__lead">
          Enter how much personal money you actually have in cash and bank accounts today.
          We&rsquo;ll log a single non-operating adjustment so your balance matches reality—without
          changing your income, expenses, or budgets.
        </p>

        <form className="tx-form" onSubmit={handleSubmit}>
          <div className="ob-cal-current">
            <span>Current tracked balance</span>
            <strong className="tabular-nums">{fmtMinor(currentBalanceMinor, currency)}</strong>
          </div>

          <label>
            Actual cash + bank balance today ({currency})
            <input
              type="text"
              inputMode="decimal"
              value={targetInput}
              onChange={(e) => {
                setTargetInput(e.target.value);
                setError("");
              }}
              placeholder="e.g. 250000"
              autoFocus
            />
          </label>

          <label>
            Note (optional)
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Starting balance calibration"
            />
          </label>

          {isValid && (
            <div className={`ob-cal-preview${deltaMinor === 0 ? " is-flat" : deltaMinor > 0 ? " is-pos" : " is-neg"}`}>
              <Icon name={deltaMinor === 0 ? "check" : deltaMinor > 0 ? "arrowDown" : "arrowUp"} size={15} />
              <span>
                {deltaMinor === 0
                  ? "Your tracked balance already matches this amount."
                  : deltaMinor > 0
                    ? `Adds ${fmtMinor(deltaMinor, currency)} as Opening Balance (excluded from income).`
                    : `Logs ${fmtMinor(Math.abs(deltaMinor), currency)} as Balance Adjustment (excluded from expenses).`}
              </span>
            </div>
          )}

          {error && <p className="form-error">{error}</p>}

          <div className="modal-card__foot">
            <button type="button" className="btn btn--ghost" disabled={busy} onClick={() => onClose?.()}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={busy || !isValid}>
              {busy ? "Saving..." : deltaMinor === 0 ? "Done" : "Update balance"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
