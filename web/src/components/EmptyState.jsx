import Icon from "./Icon.jsx";

export default function EmptyState({ icon = "inbox", title, children, action }) {
  return (
    <div className="empty-state">
      <span className="empty-state__icon"><Icon name={icon} size={26} /></span>
      <strong className="empty-state__title">{title}</strong>
      {children && <p className="empty-state__text">{children}</p>}
      {action}
    </div>
  );
}
