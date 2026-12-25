import { useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { useInstall } from "../context/InstallContext.jsx";
import { useTheme } from "../context/ThemeContext.jsx";
import { useData } from "../lib/store.jsx";
import { usePopup } from "../context/PopupContext.jsx";
import { countDirty } from "../lib/idb.js";
import { syncNow } from "../lib/sync.js";
import { fmtMinor } from "../../../shared/money.js";
import Brand from "./Brand.jsx";
import Icon from "./Icon.jsx";
import SyncBadge from "./SyncBadge.jsx";

const MORE_ITEMS = [
  ["/owed", "My Money Owed", "credit", "Owed to you & what you owe"],
  ["/budgets", "Budgets", "budgets", "Monthly category limits"],
  ["/savings", "Savings", "savings", "Goals & milestones"],
  ["/business?tab=customers", "Customers", "users", "Business directory & credit"],
  ["/reports", "Reports", "reports", "Financial statements & CSV"],
  ["/categories", "Categories", "tag", "Income & expense tags"],
  ["/settings#notifications", "Notifications", "bell", "Alerts & reminder settings"],
  ["/settings#billing", "Billing", "wallet", "Plans & subscription"],
  ["/settings", "Settings", "settings", "Profile, currency & security"],
];

export default function Nav() {
  const { user, logout } = useAuth();
  const { installed, triggerInstall } = useInstall();
  const { theme, toggleTheme } = useTheme();
  const { businesses, unifiedDebt } = useData();
  const popup = usePopup();
  const unreadNotifs = popup?.unreadCount || 0;
  const navigate = useNavigate();
  const location = useLocation();
  const routeKey = `${location.pathname}${location.search}`;

  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem("dm_sidebar_collapsed") === "1";
    } catch {
      return false;
    }
  });
  const [openSheetRouteKey, setOpenSheetRouteKey] = useState(null); // null | "more:<route>" | "biz:<route>"
  const [logoutWarnCount, setLogoutWarnCount] = useState(0);

  const moreOpen = openSheetRouteKey === `more:${routeKey}`;
  const bizSheetOpen = openSheetRouteKey === `biz:${routeKey}`;

  useEffect(() => {
    try {
      document.body.classList.toggle("sidebar-collapsed", collapsed);
      localStorage.setItem("dm_sidebar_collapsed", collapsed ? "1" : "0");
    } catch {
      // ignore storage failure
    }
    return () => {
      document.body.classList.remove("sidebar-collapsed");
    };
  }, [collapsed]);

  useEffect(() => {
    if (!moreOpen && !bizSheetOpen && !logoutWarnCount) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") {
        setOpenSheetRouteKey(null);
        setLogoutWarnCount(0);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moreOpen, bizSheetOpen, logoutWarnCount]);

  if (!user) return null;

  const cur = user.currency || "NGN";
  const moreLinks =
    user.role === "admin"
      ? [...MORE_ITEMS, ["/admin", "Admin Console", "shield", "Users, billing & metrics"]]
      : MORE_ITEMS;

  const isMoreRoute = ["/owed", "/budgets", "/savings", "/reports", "/categories", "/settings", "/admin"].some(
    (p) => location.pathname === p || location.pathname.startsWith(`${p}/`)
  );
  const isBusinessRoute = location.pathname.startsWith("/business");

  async function handleLogout() {
    setOpenSheetRouteKey(null);
    await syncNow();
    const pending = await countDirty();
    if (pending > 0) {
      setLogoutWarnCount(pending);
      return;
    }
    await logout();
    navigate("/");
  }

  async function confirmForceLogout() {
    setLogoutWarnCount(0);
    await logout();
    navigate("/");
  }

  async function retrySyncBeforeLogout() {
    await syncNow();
    const pending = await countDirty();
    if (pending > 0) {
      setLogoutWarnCount(pending);
      return;
    }
    setLogoutWarnCount(0);
    await logout();
    navigate("/");
  }

  function handleMobileBusinessTap() {
    if (businesses.length > 1) {
      setOpenSheetRouteKey((prev) => (prev === `biz:${routeKey}` ? null : `biz:${routeKey}`));
    } else if (businesses.length === 1) {
      navigate(`/business?ws=${businesses[0].id}`);
    } else {
      navigate("/business");
    }
  }

  const sidebarSections = [
    {
      title: "Personal Finance",
      links: [
        { to: "/", label: "Dashboard", icon: "dashboard", end: true },
        { to: "/transactions", label: "Ledger", icon: "transactions" },
        {
          to: "/owed",
          label: "My Money Owed",
          icon: "credit",
          badge: unifiedDebt?.totalOverdueMinor > 0 ? "Overdue" : null,
        },
        { to: "/budgets", label: "Budgets", icon: "budgets" },
        { to: "/savings", label: "Savings", icon: "savings" },
      ],
    },
    {
      title: "Business Workspaces",
      links: [
        { to: "/business", label: "Business Hub", icon: "business", end: true },
        ...businesses.slice(0, 4).map((b) => ({
          to: `/business?ws=${b.id}`,
          label: b.name,
          icon: "wallet",
          matchWs: b.id,
        })),
      ],
    },
    {
      title: "Intelligence & Insights",
      links: [
        { to: "/coach", label: "AI Assistant", icon: "coach" },
        { to: "/reports", label: "Reports", icon: "reports" },
      ],
    },
    {
      title: "Workspace & Account",
      links: [
        { to: "/categories", label: "Categories", icon: "tag" },
        { to: "/settings", label: "Settings & Billing", icon: "settings" },
        ...(user.role === "admin"
          ? [{ to: "/admin", label: "Admin Console", icon: "shield" }]
          : []),
      ],
    },
  ];

  return (
    <>
      {/* Desktop Collapsible Sidebar (> 1024px) */}
      <aside
        className={`sidebar ${collapsed ? "sidebar--collapsed" : ""}`}
        aria-label="Primary desktop navigation"
      >
        <div className="sidebar__head">
          <NavLink to="/" className="sidebar__brand" aria-label="Datamesolution Finance — Dashboard">
            <Brand size={32} compact={collapsed} />
          </NavLink>
          <button
            type="button"
            className="sidebar__toggle"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <Icon name={collapsed ? "chevronRight" : "chevronLeft"} size={16} />
          </button>
        </div>

        <nav className="sidebar__nav" aria-label="Workspace sections">
          {sidebarSections.map((sec) => (
            <div key={sec.title} className="sidebar__section">
              {!collapsed && <div className="sidebar__section-title">{sec.title}</div>}
              <div className="sidebar__list">
                {sec.links.map((item) => {
                  const isWsMatch = item.matchWs
                    ? location.pathname === "/business" && location.search.includes(`ws=${item.matchWs}`)
                    : false;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      title={collapsed ? item.label : undefined}
                      aria-label={item.label}
                      className={({ isActive }) => {
                        const active = item.matchWs
                          ? isWsMatch
                          : item.to === "/business"
                            ? isActive && !location.search.includes("ws=")
                            : isActive;
                        return `sidebar__link ${active ? "sidebar__link--active" : ""}`;
                      }}
                    >
                      <Icon name={item.icon} size={18} />
                      {!collapsed && <span className="sidebar__link-text">{item.label}</span>}
                      {!collapsed && item.badge && (
                        <span className="sidebar__alert-tag">{item.badge}</span>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="sidebar__foot">
          {!collapsed && (
            <div className="sidebar__sync">
              <SyncBadge />
            </div>
          )}
          <div className="sidebar__foot-actions">
            <button
              type="button"
              className="sidebar__foot-btn notif-bell"
              onClick={() => popup?.toggleCentre()}
              aria-label={`Notifications${unreadNotifs > 0 ? ` (${unreadNotifs} unread)` : ""}`}
              title="Notifications"
            >
              <span className="notif-bell__wrap">
                <Icon name="bell" size={16} />
                {unreadNotifs > 0 && (
                  <span className="notif-bell__badge">{unreadNotifs > 9 ? "9+" : unreadNotifs}</span>
                )}
              </span>
              {!collapsed && (
                <span>
                  Notifications{unreadNotifs > 0 ? ` (${unreadNotifs})` : ""}
                </span>
              )}
            </button>
            <button
              type="button"
              className="sidebar__foot-btn"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              title={theme === "dark" ? "Light mode" : "Dark mode"}
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} size={16} />
              {!collapsed && <span>{theme === "dark" ? "Light mode" : "Dark mode"}</span>}
            </button>
            {!installed && (
              <button
                type="button"
                className="sidebar__foot-btn"
                onClick={triggerInstall}
                aria-label="Install app"
                title="Install app"
              >
                <Icon name="download" size={16} />
                {!collapsed && <span>Install</span>}
              </button>
            )}
            <button
              type="button"
              className="sidebar__foot-btn sidebar__foot-btn--danger"
              onClick={handleLogout}
              aria-label="Log out"
              title="Log out"
            >
              <Icon name="logout" size={16} />
              {!collapsed && <span>Log out</span>}
            </button>
          </div>
          {!collapsed && (
            <div className="sidebar__user">
              <strong>{user.name}</strong>
              <span>{cur} · Active</span>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Compact Sticky Top Bar (<= 1024px, <= 52px tall) */}
      <header className="mobile-topbar">
        <NavLink to="/" className="nav__home" aria-label="Datamesolution Finance — Home">
          <Brand size={28} />
        </NavLink>
        <div className="mobile-topbar__actions">
          <button
            type="button"
            className="mobile-topbar__icon-btn notif-bell"
            onClick={() => popup?.toggleCentre()}
            aria-label={`Notifications${unreadNotifs > 0 ? ` (${unreadNotifs} unread)` : ""}`}
          >
            <span className="notif-bell__wrap">
              <Icon name="bell" size={16} />
              {unreadNotifs > 0 && (
                <span className="notif-bell__badge">{unreadNotifs > 9 ? "9+" : unreadNotifs}</span>
              )}
            </span>
          </button>
          <NavLink to="/owed" className="mobile-topbar__owed-link" aria-label="My Money Owed">
            <Icon name="credit" size={16} />
            <span>Owed</span>
          </NavLink>
          <button
            type="button"
            className="mobile-topbar__icon-btn"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
          >
            <Icon name={theme === "dark" ? "sun" : "moon"} size={16} />
          </button>
        </div>
      </header>

      {/* Mobile 5-Tab Bottom Navigation Bar (Home, Transactions, Business, AI Assistant, More) */}
      <nav className="bottom-nav" aria-label="Primary mobile navigation">
        <NavLink
          to="/"
          end
          aria-label="Home"
          className={({ isActive }) => (isActive ? "active" : "")}
        >
          <Icon name="dashboard" size={20} />
          <span>Home</span>
        </NavLink>
        <NavLink
          to="/transactions"
          aria-label="Ledger"
          className={({ isActive }) => (isActive ? "active" : "")}
        >
          <Icon name="transactions" size={20} />
          <span>Ledger</span>
        </NavLink>
        <button
          type="button"
          className={`bottom-nav__btn ${isBusinessRoute || bizSheetOpen ? "active" : ""}`}
          aria-label="Business workspaces"
          aria-expanded={businesses.length > 1 ? bizSheetOpen : undefined}
          onClick={handleMobileBusinessTap}
        >
          <Icon name="business" size={20} />
          <span>Business</span>
        </button>
        <NavLink
          to="/coach"
          aria-label="AI Assistant"
          className={({ isActive }) => (isActive ? "active" : "")}
        >
          <Icon name="coach" size={20} />
          <span>AI Assistant</span>
        </NavLink>
        <button
          type="button"
          className={`bottom-nav__btn ${moreOpen || isMoreRoute ? "active" : ""}`}
          aria-label="More pages and account options"
          aria-expanded={moreOpen}
          aria-controls="mobile-more-drawer"
          onClick={() => setOpenSheetRouteKey((prev) => (prev === `more:${routeKey}` ? null : `more:${routeKey}`))}
        >
          <Icon name={moreOpen ? "x" : "moreHorizontal"} size={20} />
          <span>More</span>
        </button>
      </nav>

      {/* Mobile Business Workspace Selector Bottom Sheet */}
      {bizSheetOpen && (
        <div
          className="mobile-drawer-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpenSheetRouteKey(null);
          }}
        >
          <div
            className="mobile-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Select business workspace"
          >
            <div className="sheet-grabber" aria-hidden="true" />
            <div className="mobile-drawer__head">
              <div>
                <p className="eyebrow" style={{ marginBottom: 2 }}>Business Workspaces</p>
                <strong>Choose a workspace</strong>
              </div>
              <button
                type="button"
                className="btn btn--ghost btn--small mobile-drawer__close"
                aria-label="Close workspace selector"
                onClick={() => setOpenSheetRouteKey(null)}
              >
                <Icon name="x" size={16} />
              </button>
            </div>
            <div className="mobile-drawer__grid">
              <button
                type="button"
                className="mobile-drawer__item"
                onClick={() => {
                  setOpenSheetRouteKey(null);
                  navigate("/business?ws=consolidated");
                }}
              >
                <span className="mobile-drawer__icon">
                  <Icon name="reports" size={18} />
                </span>
                <span className="mobile-drawer__copy">
                  <b>Consolidated Overview</b>
                  <small>All {businesses.length} workspaces combined</small>
                </span>
                <Icon name="chevronRight" size={15} className="mobile-drawer__arrow" />
              </button>
              {businesses.map((b) => {
                const wsSummary = unifiedDebt?.byWorkspace?.find((w) => w.workspaceId === b.id);
                return (
                  <button
                    key={b.id}
                    type="button"
                    className="mobile-drawer__item"
                    onClick={() => {
                      setOpenSheetRouteKey(null);
                      navigate(`/business?ws=${b.id}`);
                    }}
                  >
                    <span className="mobile-drawer__icon">
                      <Icon name="business" size={18} />
                    </span>
                    <span className="mobile-drawer__copy">
                      <b>{b.name}</b>
                      <small>
                        {b.currency}
                        {wsSummary?.receivableMinor > 0
                          ? ` · ${fmtMinor(wsSummary.receivableMinor, b.currency)} owed`
                          : ` · ${b.accounting || "accrual"}`}
                      </small>
                    </span>
                    <Icon name="chevronRight" size={15} className="mobile-drawer__arrow" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Mobile "More" Bottom Sheet */}
      {moreOpen && (
        <div
          className="mobile-drawer-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpenSheetRouteKey(null);
          }}
        >
          <div
            id="mobile-more-drawer"
            className="mobile-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="More navigation"
          >
            <div className="sheet-grabber" aria-hidden="true" />
            <div className="mobile-drawer__head">
              <div>
                <p className="eyebrow" style={{ marginBottom: 2 }}>Workspace &amp; Tools</p>
                <strong>{user.name}</strong>
              </div>
              <div className="mobile-drawer__head-right">
                <SyncBadge />
                <button
                  type="button"
                  className="btn btn--ghost btn--small mobile-drawer__close"
                  aria-label="Close menu"
                  onClick={() => setOpenSheetRouteKey(null)}
                >
                  <Icon name="x" size={16} />
                </button>
              </div>
            </div>

            <div className="mobile-drawer__grid">
              {moreLinks.map(([to, label, icon, desc]) => (
                <NavLink
                  key={to}
                  to={to}
                  onClick={() => setOpenSheetRouteKey(null)}
                  className={({ isActive }) => `mobile-drawer__item ${isActive && !to.includes("#") ? "mobile-drawer__item--active" : ""}`}
                >
                  <span className="mobile-drawer__icon">
                    <Icon name={icon} size={18} />
                  </span>
                  <span className="mobile-drawer__copy">
                    <b>{label}</b>
                    <small>{desc}</small>
                  </span>
                  <Icon name="chevronRight" size={15} className="mobile-drawer__arrow" />
                </NavLink>
              ))}
            </div>

            <div className="mobile-drawer__actions">
              <button type="button" className="btn btn--ghost" onClick={toggleTheme}>
                <Icon name={theme === "dark" ? "sun" : "moon"} size={16} />
                {theme === "dark" ? "Light mode" : "Dark mode"}
              </button>
              {!installed && (
                <button
                  type="button"
                  className="btn btn--gold"
                  onClick={() => {
                    setOpenSheetRouteKey(null);
                    triggerInstall();
                  }}
                >
                  <Icon name="download" size={16} /> Install App
                </button>
              )}
              <button type="button" className="btn btn--ghost btn--danger" onClick={handleLogout}>
                Log out
              </button>
            </div>
          </div>
        </div>
      )}

      {logoutWarnCount > 0 && (
        <div
          className="modal-backdrop modal-backdrop--sheet-mobile"
          role="dialog"
          aria-modal="true"
          aria-label="Unsynced changes warning"
          onClick={() => setLogoutWarnCount(0)}
        >
          <div className="modal-card modal-card--compact" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__head">
              <div>
                <p className="eyebrow">Sync check</p>
                <h2 style={{ margin: 0 }}>Unsynced changes pending</h2>
              </div>
              <button
                type="button"
                className="btn btn--ghost btn--small"
                aria-label="Close unsynced warning"
                onClick={() => setLogoutWarnCount(0)}
              >
                <Icon name="x" size={16} />
              </button>
            </div>
            <div className="delete-warning-box" role="note">
              <Icon name="alert" size={16} />
              <span>
                {logoutWarnCount} change{logoutWarnCount === 1 ? "" : "s"} haven&rsquo;t synced to the cloud yet and will be lost if you log out now.
              </span>
            </div>
            <div className="modal-card__foot">
              <button type="button" className="btn btn--ghost" onClick={() => setLogoutWarnCount(0)}>
                Cancel
              </button>
              <button type="button" className="btn btn--secondary" onClick={retrySyncBeforeLogout}>
                Retry Sync
              </button>
              <button type="button" className="btn btn--danger-solid" onClick={confirmForceLogout}>
                Log out anyway
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
