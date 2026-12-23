/** Datamesolution logo + "Datamesolution Finance" product lockup. */
export function BrandMark({ size = 36, className = "", framed = false }) {
  const img = (
    <img
      className={`brand-mark ${framed ? "brand-mark--framed" : ""} ${className}`.trim()}
      src="/brand/datame-logo.svg"
      width={size}
      height={size}
      alt="Datamesolution"
    />
  );
  return img;
}

export default function Brand({ size = 36, onDark = true, tagline = false, compact = false }) {
  return (
    <span className={`brand ${onDark ? "brand--dark" : "brand--light"} ${compact ? "brand--compact" : ""}`.trim()} aria-label="Datamesolution Finance">
      <BrandMark size={size} framed={onDark} />
      {!compact && (
        <span className="brand__text" aria-hidden="true">
          <span className="brand__name">Datamesolution</span>
          <span className="brand__product">Finance</span>
        </span>
      )}
      {tagline && <span className="sr-only">Datamesolution Finance, a product of Datamesolution Technologies</span>}
    </span>
  );
}
