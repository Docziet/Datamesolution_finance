import { BrandMark } from "./Brand.jsx";

export const Skeleton = ({ h = 16, w = "100%", r = 8, style }) => (
  <span className="skeleton" style={{ height: h, width: w, borderRadius: r, ...style }} aria-hidden="true" />
);

/**
 * Official Datamesolution Finance loading / splash view.
 * Uses the authentic company logo (/brand/datame-logo.svg) with clean light/dark contrast.
 */
export function BrandSplash({
  label = "Preparing your financial workspace…",
  compact = false,
  fullScreen = false,
}) {
  return (
    <div
      className={`brand-splash ${fullScreen ? "brand-splash--full" : ""} ${compact ? "brand-splash--compact" : ""}`.trim()}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <div className="brand-splash__card">
        <div className="brand-splash__emblem">
          <BrandMark size={64} />
        </div>
        <div className="brand-splash__wordmark">
          <strong>Datamesolution</strong>
          <span>Finance</span>
        </div>
        <p className="brand-splash__sub">Datamesolution Technologies</p>
        <div className="brand-splash__track" aria-hidden="true">
          <span className="brand-splash__bar" />
        </div>
        <p className="brand-splash__status">{label}</p>
      </div>
    </div>
  );
}

/** Branded loading state shown while auth or workspace data is initializing. */
export function PageSkeleton({ label = "Loading Datamesolution Finance…" }) {
  return (
    <div className="page page--loading">
      <BrandSplash label={label} />
    </div>
  );
}
