import { useState } from "react";
import { Link } from "react-router-dom";
import {
  USER_FOCUS_OPTIONS,
  getFocusShortcuts,
  saveUserFocus,
} from "../../../shared/personalization.js";
import Icon from "./Icon.jsx";

/**
 * Friendly, dismissible focus selector + tailored shortcut strip.
 * Personalizes the Dashboard around what each user actually came to manage.
 */
export default function PersonalizeFocusCard({
  userId,
  focusState,
  onFocusChange,
  hasBusinesses = false,
  hasVowFunds = false,
  compact = false,
  mode = "dashboard", // "dashboard" | "settings"
}) {
  const [editing, setEditing] = useState(
    mode === "settings" || (!focusState?.configured && !focusState?.dismissed)
  );
  const [draftIds, setDraftIds] = useState(
    focusState?.selectedIds?.length ? focusState.selectedIds : ["daily_budget", "savings_wealth"]
  );

  function toggleOption(id) {
    setDraftIds((prev) =>
      prev.includes(id)
        ? prev.length > 1
          ? prev.filter((x) => x !== id)
          : prev
        : [...prev, id]
    );
  }

  function handleSave() {
    const next = saveUserFocus(userId, draftIds, { dismissed: false });
    onFocusChange?.(next);
    if (mode === "dashboard") setEditing(false);
  }

  function handleSkip() {
    const next = saveUserFocus(userId, focusState?.selectedIds || [], { dismissed: true });
    onFocusChange?.(next);
    setEditing(false);
  }

  if (mode === "dashboard" && !editing) {
    if (!focusState?.configured && focusState?.dismissed) return null;
    const shortcuts = getFocusShortcuts(focusState?.selectedIds || [], { hasBusinesses, hasVowFunds });
    return (
      <section className="focus-strip" aria-label="Your focus shortcuts">
        <div className="focus-strip__head">
          <span className="focus-strip__label">Your focus</span>
          <button
            type="button"
            className="link-small btn-link-inline"
            onClick={() => {
              setDraftIds(
                focusState?.selectedIds?.length ? focusState.selectedIds : ["daily_budget", "savings_wealth"]
              );
              setEditing(true);
            }}
          >
            Personalize
          </button>
        </div>
        <div className="focus-strip__grid">
          {shortcuts.map((s) => (
            <Link key={s.id} to={s.to} className="focus-shortcut">
              <span className="focus-shortcut__icon" aria-hidden="true">
                <Icon name={s.icon} size={17} />
              </span>
              <span className="focus-shortcut__copy">
                <strong>{s.label}</strong>
                <small>{s.hint}</small>
              </span>
              <Icon name="chevronRight" size={14} className="focus-shortcut__chev" />
            </Link>
          ))}
        </div>
      </section>
    );
  }

  return (
    <section
      className={`panel focus-picker${compact ? " focus-picker--compact" : ""}`}
      aria-label="Personalize your workspace"
    >
      <div className="focus-picker__head">
        <div>
          <p className="eyebrow" style={{ marginBottom: 4 }}>
            {mode === "settings" ? "Workspace personalization" : "Tailor your experience"}
          </p>
          <h2 style={{ margin: 0 }}>
            {mode === "settings"
              ? "What do you mainly use this app for?"
              : "Welcome — what do you want to manage here?"}
          </h2>
          <p className="muted" style={{ margin: "4px 0 0", fontSize: 13 }}>
            Pick one or more activities. We&rsquo;ll highlight the right shortcuts and checklist steps without hiding any feature.
          </p>
        </div>
        {mode === "dashboard" && (
          <button
            type="button"
            className="btn btn--ghost btn--small"
            onClick={handleSkip}
            aria-label="Dismiss personalization card"
          >
            <Icon name="x" size={15} />
          </button>
        )}
      </div>

      <div className="focus-picker__grid" role="group" aria-label="Main financial activities">
        {USER_FOCUS_OPTIONS.map((opt) => {
          const active = draftIds.includes(opt.id);
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              className={`focus-option${active ? " is-active" : ""}`}
              onClick={() => toggleOption(opt.id)}
            >
              <span className="focus-option__icon" aria-hidden="true">
                <Icon name={opt.icon} size={18} />
              </span>
              <span className="focus-option__copy">
                <strong>{opt.label}</strong>
                <small>{opt.description}</small>
              </span>
              <span className="focus-option__check" aria-hidden="true">
                {active && <Icon name="check" size={13} stroke={2.8} />}
              </span>
            </button>
          );
        })}
      </div>

      <div className="focus-picker__foot">
        {mode === "dashboard" && (
          <button type="button" className="btn btn--ghost btn--small" onClick={handleSkip}>
            Not now
          </button>
        )}
        <button type="button" className="btn btn--primary btn--small" onClick={handleSave}>
          {mode === "settings" ? "Save focus preferences" : "Save my focus"}
        </button>
      </div>
    </section>
  );
}
