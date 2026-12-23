import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { usePopup } from "../context/PopupContext.jsx";
import {
  NOTIFICATION_CATEGORIES,
  POPUP_LEVEL_LABELS,
  filterNotifications,
} from "../../../shared/notifications.js";
import Icon from "./Icon.jsx";

function relativeTime(iso) {
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "";
  const diffMin = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(iso).toLocaleDateString();
}

export default function NotificationCentre() {
  const popup = usePopup();
  const navigate = useNavigate();
  const [filterCat, setFilterCat] = useState("all");
  const [unreadOnly, setUnreadOnly] = useState(false);

  const open = Boolean(popup?.centreOpen);
  const closeCentre = popup?.closeCentre;

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") closeCentre?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, closeCentre]);

  const allItems = useMemo(() => popup?.notifications || [], [popup?.notifications]);
  const unreadCount = popup?.unreadCount || 0;

  const catCounts = useMemo(() => {
    const map = {};
    for (const n of allItems) {
      if (!n.read) map[n.category] = (map[n.category] || 0) + 1;
    }
    return map;
  }, [allItems]);

  const visibleItems = useMemo(
    () => filterNotifications(allItems, { category: filterCat, unreadOnly }),
    [allItems, filterCat, unreadOnly]
  );

  if (!open || !popup) return null;

  const metaFor = (catKey) =>
    NOTIFICATION_CATEGORIES.find((c) => c.key === catKey) || NOTIFICATION_CATEGORIES[1];

  async function handleItemClick(n) {
    await popup.markRead(n);
    popup.closeCentre();
    if (n.route) navigate(n.route);
  }

  return (
    <div
      className="notif-drawer-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) popup.closeCentre();
      }}
    >
      <aside
        className="notif-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Notification Centre"
      >
        <div className="sheet-grabber" aria-hidden="true" />

        <div className="notif-drawer__head">
          <div className="notif-drawer__title">
            <h2>Notifications</h2>
            {unreadCount > 0 && (
              <span className="notif-drawer__count">{unreadCount} unread</span>
            )}
          </div>
          <div className="notif-drawer__head-actions">
            {unreadCount > 0 && (
              <button
                type="button"
                className="btn btn--ghost btn--small"
                onClick={() => popup.markAllRead()}
                title="Mark all as read"
              >
                <Icon name="checkAll" size={14} /> Mark all read
              </button>
            )}
            <button
              type="button"
              className="btn btn--ghost btn--small"
              aria-label="Close notifications"
              onClick={() => popup.closeCentre()}
            >
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>

        <div className="notif-filters" role="tablist" aria-label="Filter notifications by category">
          <button
            type="button"
            role="tab"
            aria-selected={filterCat === "all" && !unreadOnly}
            className={`notif-chip ${filterCat === "all" && !unreadOnly ? "notif-chip--active" : ""}`}
            onClick={() => {
              setFilterCat("all");
              setUnreadOnly(false);
            }}
          >
            All ({allItems.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={unreadOnly}
            className={`notif-chip ${unreadOnly ? "notif-chip--active" : ""}`}
            onClick={() => setUnreadOnly((u) => !u)}
          >
            Unread ({unreadCount})
          </button>
          {NOTIFICATION_CATEGORIES.map((cat) => {
            const count = catCounts[cat.key] || 0;
            const active = filterCat === cat.key;
            return (
              <button
                key={cat.key}
                type="button"
                role="tab"
                aria-selected={active}
                className={`notif-chip ${active ? "notif-chip--active" : ""}`}
                onClick={() => setFilterCat(active ? "all" : cat.key)}
              >
                {cat.label}
                {count > 0 && <span className="notif-chip__dot">{count}</span>}
              </button>
            );
          })}
        </div>

        <div className="notif-drawer__list">
          {visibleItems.length === 0 ? (
            <div className="notif-empty">
              <div className="notif-empty__icon">
                <Icon name="bell" size={26} />
              </div>
              <strong>{unreadOnly ? "You're all caught up" : "No notifications here"}</strong>
              <p className="muted">
                {unreadOnly
                  ? "No unread alerts match this filter right now."
                  : "Budget warnings, overdue debts, savings milestones, and security alerts appear here."}
              </p>
            </div>
          ) : (
            visibleItems.map((n) => {
              const cat = metaFor(n.category);
              return (
                <article
                  key={n.id}
                  className={`notif-item ${!n.read ? "notif-item--unread" : ""} notif-item--p${n.priority}`}
                >
                  <button
                    type="button"
                    className="notif-item__main"
                    onClick={() => handleItemClick(n)}
                  >
                    <span className="notif-item__icon">
                      <Icon name={cat.icon} size={17} />
                    </span>
                    <span className="notif-item__copy">
                      <span className="notif-item__meta">
                        <span className="notif-item__cat">{cat.label}</span>
                        {n.priority <= 2 && (
                          <span className={`notif-item__lvl notif-item__lvl--p${n.priority}`}>
                            {POPUP_LEVEL_LABELS[n.priority]}
                          </span>
                        )}
                        <span className="notif-item__time">{relativeTime(n.createdAt)}</span>
                      </span>
                      <strong>{n.title}</strong>
                      {n.body && <small>{n.body}</small>}
                    </span>
                  </button>
                  <div className="notif-item__actions">
                    {!n.read && (
                      <button
                        type="button"
                        className="notif-item__act"
                        aria-label="Mark notification as read"
                        title="Mark read"
                        onClick={() => popup.markRead(n)}
                      >
                        <Icon name="check" size={14} />
                      </button>
                    )}
                    {n.priority > 1 && (
                      <button
                        type="button"
                        className="notif-item__act"
                        aria-label="Dismiss notification"
                        title="Dismiss"
                        onClick={() => popup.dismissNotification(n)}
                      >
                        <Icon name="x" size={14} />
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>

        <div className="notif-drawer__foot">
          <Link
            to="/settings#notifications"
            className="btn btn--ghost btn--small"
            onClick={() => popup.closeCentre()}
          >
            <Icon name="settings" size={14} /> Notification preferences
          </Link>
          <span className="muted" style={{ fontSize: "0.78rem" }}>
            Security alerts stay active
          </span>
        </div>
      </aside>
    </div>
  );
}
