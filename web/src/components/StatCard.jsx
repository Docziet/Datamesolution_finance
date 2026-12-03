import { Link } from "react-router-dom";
import Icon from "./Icon.jsx";

export default function StatCard({
  label,
  value,
  changePct,
  tone = "neutral",
  hint,
  icon,
  compare = "last week",
  invert = false,
  to,
  onClick,
  ariaLabel,
  active = false,
}) {
  const has = typeof changePct === "number";
  const dir = changePct > 0 ? "up" : changePct < 0 ? "down" : "flat";
  const tone2 = dir === "flat" ? "flat" : (dir === "up") !== invert ? "up" : "down"; // colour = good/bad, arrow = direction
  const interactive = Boolean(to || onClick);
  const cls = `stat-card stat-card--${tone}${interactive ? " stat-card--interactive" : ""}${active ? " stat-card--active" : ""}`;
  const computedLabel = ariaLabel || (interactive ? `${label}: ${value}` : undefined);

  const inner = (
    <>
      <div className="stat-card__top">
        <div className="stat-card__label">{label}</div>
        {icon && (
          <span className="stat-card__icon" aria-hidden="true">
            <Icon name={icon} size={17} />
          </span>
        )}
      </div>
      <div className="stat-card__value">{value}</div>
      {has && (
        <div className={`stat-card__change stat-card__change--${tone2}`}>
          {dir === "up" ? "▲" : dir === "down" ? "▼" : "–"} {Math.abs(changePct)}% vs {compare}
        </div>
      )}
      {(hint || interactive) && (
        <div className="stat-card__foot">
          {hint ? <div className="stat-card__hint">{hint}</div> : <span />}
          {interactive && (
            <span className="stat-card__cue" aria-hidden="true">
              <Icon name="chevronRight" size={14} stroke={2.2} />
            </span>
          )}
        </div>
      )}
    </>
  );

  if (to) {
    return (
      <Link to={to} className={cls} aria-label={computedLabel}>
        {inner}
      </Link>
    );
  }

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`${cls} stat-card--button`} aria-label={computedLabel}>
        {inner}
      </button>
    );
  }

  return <div className={cls}>{inner}</div>;
}
