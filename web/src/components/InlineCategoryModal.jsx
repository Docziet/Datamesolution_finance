import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useData } from "../lib/store.jsx";
import { useToast } from "./Toast.jsx";
import Icon from "./Icon.jsx";

const SWATCHES = ["#393185", "#2563EB", "#15803D", "#DC2626", "#D97706", "#7C3AED", "#0F766E", "#475569"];

/**
 * Compact modal / mobile bottom-sheet for creating a category inline from a form
 * without leaving the page or losing unsaved fields.
 */
export default function InlineCategoryModal({
  open,
  defaultType = "expense",
  lockType = false,
  businessId = null,
  workspaceLabel = "Personal",
  initialName = "",
  onClose,
  onCreated,
}) {
  if (!open) return null;
  const resetKey = `${businessId || "personal"}:${defaultType}:${initialName}`;
  return (
    <InlineCategoryDialog
      key={resetKey}
      defaultType={defaultType}
      lockType={lockType}
      businessId={businessId}
      workspaceLabel={workspaceLabel}
      initialName={initialName}
      onClose={onClose}
      onCreated={onCreated}
    />
  );
}

function InlineCategoryDialog({
  defaultType,
  lockType,
  businessId,
  workspaceLabel,
  initialName,
  onClose,
  onCreated,
}) {
  const { addCategory } = useData();
  const toast = useToast();

  const initialDir = defaultType === "income" ? "income" : "expense";
  const [name, setName] = useState(initialName || "");
  const [type, setType] = useState(initialDir);
  const [color, setColor] = useState(initialDir === "income" ? "#15803D" : "#393185");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape" && !busy) onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function handleSubmit(e) {
    e.preventDefault();
    e.stopPropagation();
    const clean = name.trim();
    if (!clean) {
      setError("Enter a category name.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const created = await addCategory({
        name: clean,
        type,
        color,
        businessId: businessId || null,
      });
      toast.success(`Added category “${created.name}”`);
      onCreated?.(created);
      onClose?.();
    } catch (err) {
      setError(err?.message || "Could not create category.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop modal-backdrop--sheet-mobile"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose?.();
      }}
    >
      <div
        className="modal-card modal-card--compact"
        role="dialog"
        aria-modal="true"
        aria-label="Create new category"
      >
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="modal-card__head">
          <div>
            <p className="eyebrow" style={{ marginBottom: 2 }}>
              New Category · {workspaceLabel}
            </p>
            <h3 style={{ margin: 0 }}>Create category</h3>
          </div>
          <button
            type="button"
            className="btn btn--ghost btn--small"
            aria-label="Close create category dialog"
            disabled={busy}
            onClick={() => onClose?.()}
          >
            <Icon name="x" size={16} />
          </button>
        </div>

        <form className="tx-form" onSubmit={handleSubmit}>
          <label>
            Category name
            <input
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError("");
              }}
              placeholder={type === "income" ? "e.g. Consulting, Dividends" : "e.g. Groceries, Diesel, Airtime"}
              maxLength={60}
              required
            />
          </label>

          <div>
            <span className="field-label">Type</span>
            <div className="tx-form__type">
              {["expense", "income"].map((t) => (
                <button
                  key={t}
                  type="button"
                  disabled={lockType}
                  className={`chip ${type === t ? "chip--active" : ""}`}
                  onClick={() => setType(t)}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="field-label">Badge colour</span>
            <div className="swatch-row">
              {SWATCHES.map((sw) => (
                <button
                  key={sw}
                  type="button"
                  className={`swatch ${color === sw ? "swatch--active" : ""}`}
                  style={{ background: sw }}
                  onClick={() => setColor(sw)}
                  aria-label={`Select colour ${sw}`}
                />
              ))}
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                aria-label="Custom colour"
                className="swatch-picker"
              />
            </div>
          </div>

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}

          <div className="modal-card__foot modal-card__foot--split">
            <Link
              to="/categories"
              className="btn btn--ghost btn--small"
              onClick={() => onClose?.()}
            >
              <Icon name="settings" size={14} /> Manage categories
            </Link>
            <div className="tx-form__actions" style={{ margin: 0 }}>
              <button
                type="button"
                className="btn btn--ghost btn--small"
                disabled={busy}
                onClick={() => onClose?.()}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn--primary btn--small" disabled={busy}>
                {busy ? "Saving…" : "Create & select"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
