import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "./Icon.jsx";

/**
 * Responsive segmented tab bar matching Phase 1–3 Dashboard behavior:
 * - On desktop/tablet (> 680px), renders all tabs smoothly inline.
 * - On mobile (<= 680px) when there are more than `maxMobileVisible` (default 3) tabs,
 *   displays at most 3 tabs (always keeping the active tab visible or surfacing it clearly)
 *   and collapses the remaining tabs into a viewport-clamped portaled "More" menu.
 */
export default function SegmentedTabs({
  value,
  onChange,
  options = [],
  label,
  maxMobileVisible = 3,
  moreLabel = "More",
  className = "",
}) {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth <= 680 : false
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0, minWidth: 196, openUp: false });

  const moreBtnRef = useRef(null);
  const menuRef = useRef(null);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const mq = window.matchMedia("(max-width: 680px)");
    const update = () => {
      setIsMobile(mq.matches);
      if (!mq.matches) setMenuOpen(false);
    };
    update();
    if (mq.addEventListener) {
      mq.addEventListener("change", update);
      return () => mq.removeEventListener("change", update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, []);

  const shouldCollapse = isMobile && options.length > maxMobileVisible;

  let visibleOpts = options;
  let overflowOpts = [];

  if (shouldCollapse) {
    visibleOpts = options.slice(0, maxMobileVisible);
    overflowOpts = options.slice(maxMobileVisible);
  }

  const activeInOverflow = overflowOpts.some(([id]) => id === value);
  const activeOverflowOption = overflowOpts.find(([id]) => id === value);

  const updateMenuPosition = useCallback(() => {
    const btn = moreBtnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const menuWidth = Math.min(240, Math.max(196, vw - 24));
    const estHeight = Math.min(320, overflowOpts.length * 42 + 16);

    const spaceBelow = vh - rect.bottom - 12;
    const openUp = spaceBelow < estHeight && rect.top > spaceBelow;
    const top = openUp ? Math.max(12, rect.top - estHeight - 6) : Math.min(vh - 60, rect.bottom + 6);

    let left = rect.right - menuWidth;
    if (left < 12) left = 12;
    if (left + menuWidth > vw - 12) left = vw - menuWidth - 12;

    setMenuPos({ top, left, minWidth: menuWidth, openUp });
  }, [overflowOpts.length]);

  useLayoutEffect(() => {
    if (!menuOpen) return;
    updateMenuPosition();
  }, [menuOpen, updateMenuPosition]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointerDown = (e) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target) &&
        moreBtnRef.current &&
        !moreBtnRef.current.contains(e.target)
      ) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        moreBtnRef.current?.focus();
      }
    };
    const onReposition = () => updateMenuPosition();
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [menuOpen, updateMenuPosition]);

  // Strip trailing "(12)" counts slightly only on compact mobile trigger labels if passed as [id, text, shortText]
  const tabLabel = (opt) => (isMobile && opt[2] ? opt[2] : opt[1]);

  const portalMenu =
    menuOpen && overflowOpts.length > 0 && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            className={`rab__menu rab__menu--portal ${menuPos.openUp ? "rab__menu--up" : ""}`}
            role="menu"
            aria-label={`More ${label || "tabs"}`}
            style={{
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              minWidth: `${menuPos.minWidth}px`,
            }}
          >
            {overflowOpts.map(([id, text]) => {
              const isSelected = value === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="menuitem"
                  aria-current={isSelected ? "true" : undefined}
                  className={`rab__menu-item ${isSelected ? "is-active" : ""}`}
                  onClick={() => {
                    onChange(id);
                    setMenuOpen(false);
                  }}
                >
                  <span style={{ flex: 1 }}>{text}</span>
                  {isSelected && <Icon name="check" size={14} />}
                </button>
              );
            })}
          </div>,
          document.body
        )
      : null;

  return (
    <div
      className={`segmented no-print ${shouldCollapse ? "segmented--mobile-more" : ""} ${className}`}
      role="tablist"
      aria-label={label}
    >
      {visibleOpts.map((opt) => {
        const [id] = opt;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={value === id}
            className={`segmented__btn ${value === id ? "segmented__btn--active" : ""}`}
            onClick={() => onChange(id)}
          >
            {tabLabel(opt)}
          </button>
        );
      })}
      {shouldCollapse && (
        <button
          ref={moreBtnRef}
          type="button"
          className={`segmented__btn segmented__more-btn ${activeInOverflow ? "segmented__btn--active" : ""} ${menuOpen ? "is-open" : ""}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label={`Show ${overflowOpts.length} more tabs`}
          onClick={() => setMenuOpen((o) => !o)}
        >
          <Icon name="more" size={13} />
          <span>{activeOverflowOption ? (activeOverflowOption[2] || moreLabel) : moreLabel}</span>
        </button>
      )}
      {portalMenu}
    </div>
  );
}
