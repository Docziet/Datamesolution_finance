import { useEffect, useId, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "./Icon.jsx";

/**
 * Standout single-trigger hub bar that opens a clean centered popup (bottom sheet on mobile)
 * displaying all section or action cards instead of cramped horizontal tabs or dropdown menus.
 *
 * Each item:
 * {
 *   id: string,
 *   label: string,
 *   description?: string,
 *   count?: number | string,
 *   icon?: string,
 *   tone?: "income" | "expense" | "savings" | "loan" | "repayment" | "transfer" | "held",
 *   active?: boolean,
 *   disabled?: boolean,
 *   to?: string,
 *   onClick?: () => void,
 * }
 */
export default function SectionHubPopup({
  eyebrow,
  title,
  triggerLabel = "Switch / Record",
  triggerIcon = "sliders",
  triggerVariant = "primary", // "primary" | "secondary" | "compact"
  items = [],
  activeId,
  compact = false,
  align = "between", // "between" | "right"
  summaryTitle,
  summarySubtitle,
  hideActiveState = false,
  className = "",
}) {
  const [open, setOpen] = useState(false);
  const titleId = useId();

  const activeItem =
    items.find((it) => it.active || (activeId != null && it.id === activeId)) || items[0] || null;

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function handleChoose(item) {
    if (item.disabled) return;
    setOpen(false);
    if (typeof item.onClick === "function") item.onClick();
  }

  const activeTone = activeItem?.tone || "repayment";
  const barTitle = summaryTitle || activeItem?.label || triggerLabel;
  const barCount = summaryTitle ? null : activeItem?.count;

  return (
    <>
      {compact ? (
        <button
          type="button"
          className={`hub-compact-btn hub-compact-btn--${triggerVariant} ${className}`}
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          <Icon name={triggerIcon} size={15} />
          <span>{triggerLabel}</span>
        </button>
      ) : (
        <div className={`hub-trigger-bar ${align === "right" ? "hub-trigger-bar--right" : ""} ${className}`}>
          {(activeItem || summaryTitle) && (
            <button
              type="button"
              className="hub-trigger-bar__current"
              onClick={() => setOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={open}
            >
              <span className={`tx-avatar tx-avatar--sm tx-avatar--${activeTone}`} aria-hidden="true">
                <Icon name={summaryTitle ? triggerIcon : activeItem?.icon || triggerIcon} size={16} stroke={2.1} />
              </span>
              <span className="hub-trigger-bar__copy">
                {eyebrow && <small>{eyebrow}</small>}
                <strong>
                  {barTitle}
                  {barCount != null && barCount !== "" && (
                    <span className="hub-trigger-bar__count tabular-nums"> · {barCount}</span>
                  )}
                </strong>
                {summarySubtitle && <span className="hub-trigger-bar__sub">{summarySubtitle}</span>}
              </span>
            </button>
          )}
          <button
            type="button"
            className={`hub-trigger-btn hub-trigger-btn--${triggerVariant}`}
            onClick={() => setOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={open}
          >
            <Icon name={triggerIcon} size={16} />
            <span>{triggerLabel}</span>
            <Icon name="chevronRight" size={15} />
          </button>
        </div>
      )}

      {open && (
        <div
          className="modal-backdrop modal-backdrop--sheet-mobile hub-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          onClick={() => setOpen(false)}
        >
          <div className="modal-card hub-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__head hub-modal__head">
              <div>
                {eyebrow && <p className="eyebrow" style={{ marginBottom: 3 }}>{eyebrow}</p>}
                <h2 id={titleId} style={{ margin: 0 }}>{title || triggerLabel}</h2>
              </div>
              <button
                type="button"
                className="btn btn--ghost btn--small"
                aria-label="Close menu"
                onClick={() => setOpen(false)}
              >
                <Icon name="x" size={18} />
              </button>
            </div>

            <div className="hub-grid">
              {items.map((item) => {
                const isActive =
                  !hideActiveState && Boolean(item.active || (activeId != null && item.id === activeId));
                const tone = item.tone || "repayment";
                const cardClass = `hub-card hub-card--${tone}${isActive ? " is-active" : ""}${item.disabled ? " is-disabled" : ""}`;
                const inner = (
                  <>
                    <span className={`tx-avatar tx-avatar--${tone}`} aria-hidden="true">
                      <Icon name={item.icon || "transactions"} size={18} stroke={2.1} />
                    </span>
                    <div className="hub-card__body">
                      <div className="hub-card__top">
                        <strong>{item.label}</strong>
                        {item.count != null && item.count !== "" && (
                          <span className="hub-card__count tabular-nums">{item.count}</span>
                        )}
                      </div>
                      {item.description && <p className="hub-card__desc">{item.description}</p>}
                    </div>
                    <span className="hub-card__tail" aria-hidden="true">
                      <Icon name={isActive ? "check" : "chevronRight"} size={16} />
                    </span>
                  </>
                );

                if (item.to && !item.disabled) {
                  return (
                    <Link
                      key={item.id}
                      to={item.to}
                      className={cardClass}
                      onClick={() => setOpen(false)}
                    >
                      {inner}
                    </Link>
                  );
                }

                return (
                  <button
                    key={item.id}
                    type="button"
                    className={cardClass}
                    disabled={item.disabled}
                    onClick={() => handleChoose(item)}
                  >
                    {inner}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
