import { useEffect, useId } from "react";
import Icon from "./Icon.jsx";

/**
 * Standardized accessible modal / mobile bottom-sheet container.
 * Handles Escape-key dismissal, backdrop click, body scroll lock, and consistent close affordance.
 */
export default function Modal({
  open,
  title,
  eyebrow,
  size = "default", // "compact" | "default" | "wide"
  busy = false,
  onClose,
  ariaLabel,
  children,
}) {
  const headingId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => {
      if (e.key === "Escape" && !busy) onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, busy, onClose]);

  if (!open) return null;

  const sizeClass =
    size === "compact"
      ? "modal-card--compact"
      : size === "wide"
        ? "modal-card--wide"
        : "";

  return (
    <div
      className="modal-backdrop modal-backdrop--sheet-mobile"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose?.();
      }}
    >
      <div
        className={`modal-card ${sizeClass}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? headingId : undefined}
        aria-label={!title ? ariaLabel : undefined}
      >
        <div className="sheet-grabber" aria-hidden="true" />
        {(title || onClose) && (
          <div className="modal-card__head">
            <div>
              {eyebrow && (
                <p className="eyebrow" style={{ marginBottom: 2 }}>
                  {eyebrow}
                </p>
              )}
              {title && (
                <h2 id={headingId} style={{ margin: 0 }}>
                  {title}
                </h2>
              )}
            </div>
            {onClose && (
              <button
                type="button"
                className="btn btn--ghost btn--small modal-close-btn"
                aria-label={`Close ${title || ariaLabel || "dialog"}`}
                disabled={busy}
                onClick={() => onClose?.()}
              >
                <Icon name="x" size={18} />
              </button>
            )}
          </div>
        )}
        <div className="modal-card__body">{children}</div>
      </div>
    </div>
  );
}
