import EmptyState from "./EmptyState.jsx";

export default function HealthRing({ health }) {
  if (!health) return <EmptyState icon="savings" title="Your score is on its way">Log at least 5 transactions to get your financial health score.</EmptyState>;
  const r = 54, c = 2 * Math.PI * r;
  const color = health.total >= 80 ? "#16A34A" : health.total >= 60 ? "#2563EB" : health.total >= 40 ? "#F5B800" : "#DC2626";
  return (
    <div className="health">
      <svg viewBox="0 0 130 130" width="136" height="136" role="img" aria-label={`Health score ${health.total} of 100`}>
        <circle cx="65" cy="65" r={r} fill="none" stroke="var(--lavender)" strokeWidth="11" />
        <circle
          cx="65"
          cy="65"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="11"
          strokeLinecap="round"
          strokeDasharray={`${(health.total / 100) * c} ${c}`}
          transform="rotate(-90 65 65)"
          style={{ transition: "stroke-dasharray 0.45s cubic-bezier(0.16, 1, 0.3, 1)" }}
        />
        <text
          x="65"
          y="64"
          textAnchor="middle"
          fontSize="30"
          fontWeight="800"
          fill="var(--navy)"
          fontFamily="Plus Jakarta Sans Variable, Inter Variable, sans-serif"
        >
          {health.total}
        </text>
        <text x="65" y="84" textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--ink-soft)">
          {health.label}
        </text>
      </svg>
      <ul className="health__parts">
        {health.parts.map((p) => (
          <li key={p.label}>
            <div className="health__row"><span>{p.label}</span><b>{p.score}/{p.max}</b></div>
            <div className="bar"><div className="bar__fill" style={{ width: `${(p.score / p.max) * 100}%`, background: color }} /></div>
          </li>
        ))}
      </ul>
    </div>
  );
}
