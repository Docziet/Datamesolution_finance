import { useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { useInstall } from "../context/InstallContext.jsx";
import { useTheme } from "../context/ThemeContext.jsx";
import { countDirty } from "../lib/idb.js";
import { syncNow } from "../lib/sync.js";
import Brand from "./Brand.jsx";
import Icon from "./Icon.jsx";
import SyncBadge from "./SyncBadge.jsx";

const DESKTOP_LINKS = [
  ["/", "Dashboard", "dashboard"],
  ["/transactions", "Transactions", "transactions"],
  ["/business", "Business", "business"],
  ["/budgets", "Budgets", "budgets"],
  ["/savings", "Savings", "savings"],
  ["/reports", "Reports", "reports"],
  ["/coach", "AI Coach", "coach"],
  ["/categories", "Categories", "tag"],
  ["/settings", "Settings", "settings"],
];

const MOBILE_PRIMARY_LINKS = [
  ["/", "Home", "dashboard"],
  ["/transactions", "Activity", "transactions"],
  ["/business", "Business", "business"],
  ["/coach", "Coach", "coach"],
];

const MOBILE_MORE_LINKS = [
  ["/budgets", "Budgets", "budgets", "Monthly & yearly category limits"],
  ["/savings", "Savings", "savings", "Goals, pace & ETA projections"],
  ["/reports", "Reports", "reports", "Weekly, monthly & CSV exports"],
  ["/categories", "Categories", "tag", "Personal & business tags"],
  ["/settings", "Settings", "settings", "Profile, WhatsApp & billing"],
];

export default function Nav() {
  const { user, logout } = useAuth();
  const { installed, triggerInstall } = useInstall();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const routeKey = `${location.pathname}${location.search}`;
  const [openRouteKey, setOpenRouteKey] = useState(null);
  const moreOpen = openRouteKey === routeKey;

  useEffect(() => {
    if (!moreOpen) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setOpenRouteKey(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moreOpen]);

  if (!user) return null;

  const moreLinks =
    user.role === "admin"
      ? [...MOBILE_MORE_LINKS, ["/admin", "Admin Console", "shield", "Users, billing approvals & metrics"]]
      : MOBILE_MORE_LINKS;

  const isMoreRoute = moreLinks.some(([to]) => location.pathname === to || location.pathname.startsWith(`${to}/`));

  async function handleLogout() {
    setOpenRouteKey(null);
    await syncNow();
    const pending = await countDirty();
    if (
      pending > 0 &&
      !window.confirm(
        `${pending} change(s) haven't synced yet and will be lost if you log out now. Log out anyway?`
      )
    ) {
      return;
    }
    await logout();
    navigate("/");
  }

  return (
    <>
      <header className="nav">
        <NavLink to="/" className="nav__home" aria-label="Datamesolution Finance — dashboard">
          <Brand size={36} />
        </NavLink>

        <nav className="nav__links" aria-label="Main">
          {(user.role === "admin"
            ? [...DESKTOP_LINKS, ["/admin", "Admin", "shield"]]
            : DESKTOP_LINKS
          ).map(([to, label]) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="nav__user">
          <SyncBadge />
          {!installed && (
            <button
              type="button"
              className="btn btn--gold btn--small nav__install-btn"
              onClick={triggerInstall}
              title="Install Datamesolution Finance app"
            >
              <Icon name="download" size={14} />
              <span>Install App</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn--ghost-dark btn--small nav__theme-btn"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Light mode" : "Dark mode"}
          >
            <Icon name={theme === "dark" ? "sun" : "moon"} size={15} />
          </button>
          <span className="nav__name">{user.name}</span>
          <button type="button" className="btn btn--ghost-dark btn--small nav__logout-btn" onClick={handleLogout}>
            Log out
          </button>
        </div>
      </header>

      <nav className="bottom-nav" aria-label="Main (mobile)">
        {MOBILE_PRIMARY_LINKS.map(([to, label, icon]) => (
          <NavLink
            key={to}
            to={to}
            end={to === "/"}
            aria-label={label}
            className={({ isActive }) => (isActive ? "active" : "")}
          >
            <Icon name={icon} size={20} />
            <span>{label}</span>
          </NavLink>
        ))}
        <button
          type="button"
          className={`bottom-nav__btn ${moreOpen || isMoreRoute ? "active" : ""}`}
          aria-label="More pages and account options"
          aria-expanded={moreOpen}
          aria-controls="mobile-more-drawer"
          onClick={() => setOpenRouteKey((prev) => (prev === routeKey ? null : routeKey))}
        >
          <Icon name={moreOpen ? "x" : "settings"} size={20} />
          <span>More</span>
        </button>
      </nav>

      {moreOpen && (
        <div
          className="mobile-drawer-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpenRouteKey(null);
          }}
        >
          <div
            id="mobile-more-drawer"
            className="mobile-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="More navigation"
          >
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
                  onClick={() => setOpenRouteKey(null)}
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
                  onClick={() => setOpenRouteKey(null)}
                  className={({ isActive }) => `mobile-drawer__item ${isActive ? "mobile-drawer__item--active" : ""}`}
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
                    setOpenRouteKey(null);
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
    </>
  );
}
