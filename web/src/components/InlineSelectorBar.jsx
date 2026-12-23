import { useEffect, useRef, useState } from "react";
import Icon from "./Icon.jsx";

/**
 * Compact inline selector row matching the Dashboard "Account ▾ · Period ▾" design.
 * Keeps multiple filter/scope dropdowns together inside ONE compact inline block
 * on both desktop and mobile instead of stacking as bulky full-width select boxes.
 *
 * `items`: Array of {
 *   id: string,
 *   icon?: string,
 *   value: string,
 *   label?: string,          // optional explicit label shown on trigger
 *   ariaLabel?: string,
 *   align?: "left" | "right",
 *   options: Array<{ value: string, label: string }>,
 *   onChange: (value: string) => void,
 *   keepOpenOnValues?: string[], // e.g. ["custom"]
 * }
 */
export default function InlineSelectorBar({ items = [], extra = null, className = "" }) {
  const [openId, setOpenId] = useState(null);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!openId) return undefined;
    const onPointerDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpenId(null);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") setOpenId(null);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openId]);

  if (!items.length && !extra) return null;

  return (
    <div ref={rootRef} className={`dash-inline-selectors inline-selector-bar ${className}`}>
      {items.map((item, idx) => {
        const selectedOpt = item.options.find((o) => o.value === item.value);
        const triggerText = item.label ?? selectedOpt?.label ?? item.value;
        const isOpen = openId === item.id;
        const alignRight = item.align === "right" || (idx === items.length - 1 && items.length > 1);
        return (
          <div key={item.id} className="inline-selector-bar__segment">
            {idx > 0 && (
              <span className="dash-inline-sep" aria-hidden="true">
                ·
              </span>
            )}
            <div className="dash-inline-wrap">
              <button
                type="button"
                className={`dash-inline-trigger ${isOpen ? "is-open" : ""}`}
                aria-haspopup="listbox"
                aria-expanded={isOpen}
                aria-label={item.ariaLabel || triggerText}
                disabled={item.disabled}
                onClick={() => setOpenId((cur) => (cur === item.id ? null : item.id))}
              >
                {item.icon && <Icon name={item.icon} size={13} />}
                <span className="dash-inline-trigger__text">{triggerText}</span>
                <Icon name="chevronDown" size={13} />
              </button>
              {isOpen && (
                <div
                  className={`dash-inline-popover ${alignRight ? "dash-inline-popover--right" : ""}`}
                  role="listbox"
                  aria-label={item.ariaLabel || item.id}
                >
                  {item.options.map((opt) => {
                    const active = opt.value === item.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="option"
                        aria-selected={active}
                        className={`dash-inline-opt ${active ? "is-active" : ""}`}
                        onClick={() => {
                          item.onChange?.(opt.value);
                          if (!item.keepOpenOnValues?.includes(opt.value)) {
                            setOpenId(null);
                          }
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        );
      })}
      {extra}
    </div>
  );
}
