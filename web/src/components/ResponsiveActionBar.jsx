import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import Icon from "./Icon.jsx";

/**
 * Width-aware responsive action bar driven by ResizeObserver.
 * - Fills as many buttons as cleanly fit inside the available width before showing "More".
 * - On phone widths (<= 540px), switches to compact sizing and optional `shortLabel` so
 *   at least 3 buttons fit comfortably side-by-side alongside "More".
 * - Renders the "More" dropdown menu in a document.body portal with viewport-clamped
 *   fixed positioning so parent containers with overflow/scroll never clip it.
 */
export default function ResponsiveActionBar({
  actions = [],
  className = "",
  moreLabel = "More",
  align = "left",
}) {
  const containerRef = useRef(null);
  const measureRef = useRef(null);
  const measureMoreRef = useRef(null);
  const moreBtnRef = useRef(null);
  const menuRef = useRef(null);

  const [visibleCount, setVisibleCount] = useState(actions.length);
  const [isCompact, setIsCompact] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0, minWidth: 200, openUp: false });

  // Stable signature so inline `actions` arrays don't thrash measurement or state
  const actionSignature = actions
    .map((a) => `${a.id}:${a.label}:${a.shortLabel || ""}:${a.variant || "ghost"}:${a.disabled ? 1 : 0}`)
    .join("|");

  const measure = useCallback(() => {
    const container = containerRef.current;
    const ghost = measureRef.current;
    if (!container || !ghost) return;

    const available = container.clientWidth;
    if (available <= 0) return;

    const compact = available <= 540;
    setIsCompact((prev) => (prev === compact ? prev : compact));

    // Use the exact gap matching current CSS density
    const gap = compact ? 6 : 8;
    const kids = Array.from(ghost.children);
    if (kids.length === 0) {
      setVisibleCount(0);
      return;
    }

    const moreWidth = measureMoreRef.current
      ? Math.ceil(measureMoreRef.current.getBoundingClientRect().width)
      : compact
        ? 68
        : 78;

    const widths = kids.map((el) => el.getBoundingClientRect().width);
    const totalAll = widths.reduce((sum, w, i) => sum + w + (i > 0 ? gap : 0), 0);

    // If every single button fits inside the container, show them all with NO More button
    if (totalAll <= available + 0.5) {
      setVisibleCount(actions.length);
      return;
    }

    // Otherwise fill buttons right up until the container width (minus More button) is reached
    let used = 0;
    let fit = 0;
    for (let i = 0; i < widths.length; i++) {
      const next = used + widths[i] + (i > 0 ? gap : 0);
      if (next + gap + moreWidth <= available + 0.5) {
        used = next;
        fit = i + 1;
      } else {
        break;
      }
    }

    // On phones with tight widths, keep at least 1 button (CSS compact sizing lets 3 fit naturally)
    setVisibleCount(Math.max(fit, available >= 180 ? 1 : 0));
  }, [actions.length]);

  useLayoutEffect(() => {
    measure();
  }, [measure, actionSignature, isCompact]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => measure());
    ro.observe(el);
    // Re-measure after web fonts finish loading so widths are exact
    let cancelled = false;
    if (typeof document !== "undefined" && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }
    return () => {
      cancelled = true;
      ro.disconnect();
    };
  }, [measure]);

  const updateMenuPosition = useCallback(() => {
    const btn = moreBtnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const menuWidth = Math.min(240, Math.max(196, vw - 24));
    const estHeight = Math.min(340, actions.slice(visibleCount).length * 42 + 16);

    const spaceBelow = vh - rect.bottom - 12;
    const openUp = spaceBelow < estHeight && rect.top > spaceBelow;
    const top = openUp ? Math.max(12, rect.top - estHeight - 6) : Math.min(vh - 60, rect.bottom + 6);

    // Align right edge with button right edge, clamped inside viewport margins
    let left = rect.right - menuWidth;
    if (left < 12) left = 12;
    if (left + menuWidth > vw - 12) left = vw - menuWidth - 12;

    setMenuPos({ top, left, minWidth: menuWidth, openUp });
  }, [actions, visibleCount]);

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

  const visible = actions.slice(0, visibleCount);
  const overflow = actions.slice(visibleCount);

  useEffect(() => {
    if (menuOpen && overflow.length === 0) {
      setMenuOpen(false);
    }
  }, [menuOpen, overflow.length]);

  const displayLabel = (a) => (isCompact && a.shortLabel ? a.shortLabel : a.label);

  const renderBtn = (a) => {
    const cls = `btn btn--${a.variant || "ghost"} btn--small rab__btn`;
    const content = (
      <>
        {a.icon && <Icon name={a.icon} size={isCompact ? 13 : 14} />}
        <span>{displayLabel(a)}</span>
      </>
    );
    if (a.to) {
      return (
        <Link key={a.id} to={a.to} className={cls} aria-label={a.ariaLabel || a.label}>
          {content}
        </Link>
      );
    }
    return (
      <button
        key={a.id}
        type="button"
        className={cls}
        disabled={a.disabled}
        aria-label={a.ariaLabel || a.label}
        onClick={a.onClick}
      >
        {content}
      </button>
    );
  };

  const portalMenu =
    menuOpen && overflow.length > 0 && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            className={`rab__menu rab__menu--portal ${menuPos.openUp ? "rab__menu--up" : ""}`}
            role="menu"
            style={{
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              minWidth: `${menuPos.minWidth}px`,
            }}
          >
            {overflow.map((a) =>
              a.to ? (
                <Link
                  key={a.id}
                  to={a.to}
                  role="menuitem"
                  className="rab__menu-item"
                  onClick={() => setMenuOpen(false)}
                >
                  {a.icon && <Icon name={a.icon} size={15} />}
                  <span>{a.label}</span>
                </Link>
              ) : (
                <button
                  key={a.id}
                  type="button"
                  role="menuitem"
                  disabled={a.disabled}
                  className="rab__menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    a.onClick?.();
                  }}
                >
                  {a.icon && <Icon name={a.icon} size={15} />}
                  <span>{a.label}</span>
                </button>
              )
            )}
          </div>,
          document.body
        )
      : null;

  return (
    <div
      ref={containerRef}
      className={`rab ${align === "right" ? "rab--right" : ""} ${isCompact ? "is-compact" : ""} ${className}`}
    >
      {/* Hidden offscreen measuring strip matching rendered button sizes */}
      <div className="rab__measure-wrap" aria-hidden="true">
        <div ref={measureRef} className="rab__measure">
          {actions.map((a) => (
            <span key={a.id} className={`btn btn--${a.variant || "ghost"} btn--small rab__btn`}>
              {a.icon && <Icon name={a.icon} size={isCompact ? 13 : 14} />}
              <span>{displayLabel(a)}</span>
            </span>
          ))}
        </div>
        <span
          ref={measureMoreRef}
          className="btn btn--ghost btn--small rab__more-btn rab__measure-more"
        >
          <Icon name="more" size={isCompact ? 13 : 14} />
          <span>{moreLabel}</span>
        </span>
      </div>

      <div className="rab__visible">
        {visible.map(renderBtn)}
        {overflow.length > 0 && (
          <div className="rab__more-wrap">
            <button
              ref={moreBtnRef}
              type="button"
              className={`btn btn--ghost btn--small rab__more-btn ${menuOpen ? "is-open" : ""}`}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={`Show ${overflow.length} more action${overflow.length === 1 ? "" : "s"}`}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <Icon name="more" size={isCompact ? 13 : 14} />
              <span>{moreLabel}</span>
            </button>
          </div>
        )}
      </div>

      {portalMenu}
    </div>
  );
}
