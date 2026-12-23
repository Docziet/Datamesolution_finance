// Crisp, dual-theme-aware duotone line illustrations for empty states.
// Built with inline SVG using CSS custom properties so they stay sharp offline
// and adapt smoothly between light and dark modes.

function wrapSvg(children, size = 76) {
  return (
    <svg
      viewBox="0 0 96 76"
      width={Math.round(size * (96 / 76))}
      height={size}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="brand-illustration"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const ILLUSTRATIONS = {
  transactions: () =>
    wrapSvg(
      <>
        <ellipse cx="48" cy="64" rx="34" ry="6" className="bi-shadow" />
        <rect x="20" y="14" width="52" height="44" rx="8" className="bi-surface" strokeWidth="2" />
        <rect x="28" y="24" width="24" height="5" rx="2.5" className="bi-accent-soft" />
        <rect x="28" y="34" width="36" height="4" rx="2" className="bi-muted" />
        <rect x="28" y="42" width="28" height="4" rx="2" className="bi-muted" />
        <circle cx="68" cy="48" r="13" className="bi-gold-fill" />
        <path d="M68 42v12M62 48h12" className="bi-ink-stroke" strokeWidth="2.4" strokeLinecap="round" />
      </>
    ),

  trend: () =>
    wrapSvg(
      <>
        <ellipse cx="48" cy="64" rx="36" ry="6" className="bi-shadow" />
        <rect x="16" y="14" width="64" height="44" rx="8" className="bi-surface" strokeWidth="2" />
        <path d="M26 48V38M38 48V30M50 48V35M62 48V24" className="bi-accent-stroke" strokeWidth="6" strokeLinecap="round" />
        <path d="M24 38l14-10 12 6 16-12" className="bi-gold-stroke" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="66" cy="22" r="4" className="bi-gold-fill" />
      </>
    ),

  budgets: () =>
    wrapSvg(
      <>
        <ellipse cx="48" cy="64" rx="30" ry="6" className="bi-shadow" />
        <circle cx="48" cy="36" r="22" className="bi-surface" strokeWidth="2" />
        <circle cx="48" cy="36" r="15" className="bi-track" strokeWidth="6" />
        <path d="M48 21a15 15 0 0 1 14.5 11.2" className="bi-gold-stroke" strokeWidth="6" strokeLinecap="round" />
        <circle cx="48" cy="36" r="5" className="bi-accent-fill" />
      </>
    ),

  savings: () =>
    wrapSvg(
      <>
        <ellipse cx="48" cy="64" rx="32" ry="6" className="bi-shadow" />
        <rect x="24" y="24" width="48" height="32" rx="10" className="bi-surface" strokeWidth="2" />
        <rect x="38" y="31" width="20" height="4" rx="2" className="bi-accent-stroke" strokeWidth="0" fill="currentColor" opacity="0.25" />
        <circle cx="48" cy="18" r="9" className="bi-gold-fill" />
        <path d="M48 13v10M45 16.5c0-1.2 1.3-2 3-2s3 .8 3 2-1.3 1.7-3 2-3 .8-3 2 1.3 2 3 2 3-.8 3-2" className="bi-ink-stroke" strokeWidth="1.5" strokeLinecap="round" />
      </>
    ),

  check: () =>
    wrapSvg(
      <>
        <ellipse cx="48" cy="64" rx="28" ry="5" className="bi-shadow" />
        <path d="M48 12l22 8v16c0 13-9.5 22-22 26-12.5-4-22-13-22-26V20l22-8z" className="bi-surface" strokeWidth="2" />
        <circle cx="48" cy="37" r="12" className="bi-pos-soft" />
        <path d="M42.5 37.5l3.8 3.8 7.6-8.2" className="bi-pos-stroke" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),

  users: () =>
    wrapSvg(
      <>
        <ellipse cx="48" cy="64" rx="32" ry="6" className="bi-shadow" />
        <rect x="18" y="18" width="60" height="38" rx="9" className="bi-surface" strokeWidth="2" />
        <circle cx="38" cy="34" r="7" className="bi-accent-soft" />
        <path d="M27 50c1.5-5.5 6-8 11-8s9.5 2.5 11 8" className="bi-accent-stroke" strokeWidth="2.5" strokeLinecap="round" />
        <rect x="54" y="30" width="16" height="4" rx="2" className="bi-gold-fill" />
        <rect x="54" y="38" width="12" height="3.5" rx="1.75" className="bi-muted" />
      </>
    ),

  credit: () =>
    wrapSvg(
      <>
        <ellipse cx="48" cy="64" rx="34" ry="6" className="bi-shadow" />
        <rect x="18" y="20" width="60" height="36" rx="8" className="bi-surface" strokeWidth="2" />
        <rect x="18" y="29" width="60" height="8" className="bi-accent-soft" />
        <rect x="26" y="44" width="18" height="4" rx="2" className="bi-muted" />
        <circle cx="66" cy="46" r="5" className="bi-gold-fill" />
      </>
    ),

  coach: () =>
    wrapSvg(
      <>
        <ellipse cx="48" cy="64" rx="30" ry="5" className="bi-shadow" />
        <rect x="20" y="16" width="56" height="38" rx="12" className="bi-surface" strokeWidth="2" />
        <path d="M36 54l-6 8 14-8" className="bi-surface" strokeWidth="2" strokeLinejoin="round" />
        <path d="M48 25l2.3 6.2L56.5 33.5l-6.2 2.3L48 42l-2.3-6.2L39.5 33.5l6.2-2.3L48 25z" className="bi-gold-fill" />
        <circle cx="63" cy="26" r="2.5" className="bi-accent-fill" />
      </>
    ),

  tag: () =>
    wrapSvg(
      <>
        <ellipse cx="48" cy="64" rx="28" ry="5" className="bi-shadow" />
        <path d="M24 38l22-22h22v22L46 60a5 5 0 0 1-7 0L24 45a5 5 0 0 1 0-7z" className="bi-surface" strokeWidth="2" />
        <circle cx="58" cy="26" r="4.5" className="bi-gold-fill" />
        <rect x="36" y="39" width="16" height="4" rx="2" transform="rotate(-45 36 39)" className="bi-accent-soft" />
      </>
    ),

  lock: () =>
    wrapSvg(
      <>
        <ellipse cx="48" cy="64" rx="28" ry="5" className="bi-shadow" />
        <path d="M36 33v-7a12 12 0 0 1 24 0v7" className="bi-accent-stroke" strokeWidth="4" strokeLinecap="round" />
        <rect x="24" y="32" width="48" height="30" rx="9" className="bi-surface" strokeWidth="2" />
        <circle cx="48" cy="45" r="4.5" className="bi-gold-fill" />
        <path d="M48 49v5" className="bi-ink-stroke" strokeWidth="2.4" strokeLinecap="round" />
      </>
    ),

  default: () =>
    wrapSvg(
      <>
        <ellipse cx="48" cy="64" rx="32" ry="6" className="bi-shadow" />
        <rect x="22" y="18" width="52" height="38" rx="9" className="bi-surface" strokeWidth="2" />
        <rect x="30" y="28" width="20" height="5" rx="2.5" className="bi-accent-soft" />
        <rect x="30" y="38" width="36" height="4" rx="2" className="bi-muted" />
        <circle cx="64" cy="30" r="6" className="bi-gold-fill" />
      </>
    ),
};

const ALIAS = {
  wallet: "transactions",
  inbox: "default",
  reports: "trend",
  user: "users",
  business: "credit",
  shield: "check",
  unavailable: "lock",
  info: "coach",
};

export default function BrandIllustration({ name = "default", size = 68 }) {
  const key = ALIAS[name] || name;
  const renderer = ILLUSTRATIONS[key] || ILLUSTRATIONS.default;
  return renderer(size);
}
