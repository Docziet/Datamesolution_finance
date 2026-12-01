import Icon from "./Icon.jsx";

export default function StatCard({ label, value, changePct, tone = "neutral", hint, icon, compare = "last week", invert = false }) {
  const has = typeof changePct === "number";
  const dir = changePct > 0 ? "up" : changePct < 0 ? "down" : "flat";
  const tone2 = dir === "flat" ? "flat" : (dir === "up") !== invert ? "up" : "down"; // colour = good/bad, arrow = direction
  return (
    <div className={`stat-card stat-card--${tone}`}>
      <div className="stat-card__top">
        <div className="stat-card__label">{label}</div>
        {icon && <span className="stat-card__icon"><Icon name={icon} size={17} /></span>}
      </div>
      <div className="stat-card__value">{value}</div>
      {has && <div className={`stat-card__change stat-card__change--${tone2}`}>{dir === "up" ? "▲" : dir === "down" ? "▼" : "–"} {Math.abs(changePct)}% vs {compare}</div>}
      {hint && <div className="stat-card__hint">{hint}</div>}
    </div>
  );
}
