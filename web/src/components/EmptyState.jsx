import BrandIllustration from "./BrandIllustration.jsx";

export default function EmptyState({ icon = "inbox", title, children, action, compact = false }) {
  return (
    <div className={`empty-state${compact ? " empty-state--compact" : ""}`}>
      <div className="empty-state__art" aria-hidden="true">
        <BrandIllustration name={icon} size={compact ? 54 : 68} />
      </div>
      <strong className="empty-state__title">{title}</strong>
      {children && <p className="empty-state__text">{children}</p>}
      {action && <div className="empty-state__action">{action}</div>}
    </div>
  );
}
