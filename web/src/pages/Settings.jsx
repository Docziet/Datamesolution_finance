import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useInstall } from "../context/InstallContext.jsx";
import { useTheme } from "../context/ThemeContext.jsx";
import { usePopup } from "../context/PopupContext.jsx";
import { useData } from "../lib/store.jsx";
import { useOnline } from "../lib/useOnline.js";
import { NOTIFICATION_CATEGORIES } from "../../../shared/notifications.js";
import { useToast } from "../components/Toast.jsx";
import Icon from "../components/Icon.jsx";
import Select from "../components/Select.jsx";
import BusinessProfileTemplates from "../components/BusinessProfileTemplates.jsx";
import PersonalizeFocusCard from "../components/PersonalizeFocusCard.jsx";
import { loadUserFocus } from "../../../shared/personalization.js";

const ngn = (v) =>
  new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(v);

const DEFAULT_BANK = {
  bankName: "Moniepoint MFB",
  accountName: "Datame Solution Technologies",
  accountNumber: "6497468351",
};

export default function Settings() {
  const location = useLocation();
  const { user, updateProfile } = useAuth();
  const { installed, triggerInstall } = useInstall();
  const {
    theme,
    setTheme,
    toggleTheme,
    canvasTheme,
    setCanvasTheme,
    canvasPattern,
    setCanvasPattern,
    CANVAS_THEMES,
  } = useTheme();
  const popup = usePopup();
  const { businesses, updateBusiness } = useData();
  const online = useOnline();
  const toast = useToast();

  const [selectedBizId, setSelectedBizId] = useState("");
  const [name, setName] = useState(user?.name || "");
  const [currency, setCurrency] = useState(user?.currency || "NGN");
  const [accountType, setAccountType] = useState(user?.accountType || "personal");
  const [savingProfile, setSavingProfile] = useState(false);
  const [focusOverride, setFocusOverride] = useState(null);
  const focusState =
    focusOverride && focusOverride.userId === user?.id
      ? focusOverride.state
      : loadUserFocus(user?.id);
  const setFocusState = (next) => setFocusOverride({ userId: user?.id, state: next });

  const [waState, setWaState] = useState({ configured: false, link: null });
  const [waPhone, setWaPhone] = useState("");
  const [waDefaultBiz, setWaDefaultBiz] = useState("");
  const [waNotifications, setWaNotifications] = useState(true);

  const [billing, setBilling] = useState(null);
  const [plans, setPlans] = useState([]);
  const [annual, setAnnual] = useState(false);
  const [logs, setLogs] = useState([]);

  const [manualPlan, setManualPlan] = useState("business_pro");
  const [manualSender, setManualSender] = useState(user?.name || "");
  const [manualRef, setManualRef] = useState("");
  const [manualNote, setManualNote] = useState("");
  const [manualBusy, setManualBusy] = useState(false);
  const [manualPayments, setManualPayments] = useState([]);
  const [bankAccount, setBankAccount] = useState(DEFAULT_BANK);

  useEffect(() => {
    if (!online) return;
    const params = new URLSearchParams(window.location.search);
    const ref = params.get("reference") || params.get("trxref");
    if (ref) {
      api
        .billingVerify(ref)
        .then(() => {
          toast.success("Subscription activated via Paystack!");
          window.history.replaceState({}, "", window.location.pathname);
          return api.billingStatus();
        })
        .then((fresh) => {
          if (fresh) setBilling(fresh);
        })
        .catch((err) => toast.error(err.message));
    }

    api.whatsappStatus().then((r) => {
      setWaState(r);
      if (r.link?.phoneNumber) setWaPhone(r.link.phoneNumber);
      if (r.link?.defaultBusinessId) setWaDefaultBiz(r.link.defaultBusinessId);
    }).catch(() => {});
    api.billingStatus().then((r) => {
      setBilling(r);
      if (r?.bankAccount) setBankAccount(r.bankAccount);
      if (Array.isArray(r?.manualPayments)) setManualPayments(r.manualPayments);
    }).catch(() => {});
    api.billingPlans().then((r) => {
      setPlans(r.plans || []);
      if (r?.bankAccount) setBankAccount(r.bankAccount);
    }).catch(() => {});
    api.auditLogs().then((r) => setLogs(r.logs || [])).catch(() => {});
  }, [online, toast]);

  useEffect(() => {
    const hash = location.hash?.replace("#", "");
    if (!hash) return;
    const timer = setTimeout(() => {
      const el = document.getElementById(hash);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        el.classList.add("section-target-highlight");
        setTimeout(() => el.classList.remove("section-target-highlight"), 1800);
      }
    }, 80);
    return () => clearTimeout(timer);
  }, [location.hash]);

  async function handleSaveProfile(e) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await updateProfile({ name, currency, accountType, onboardingCompleted: true });
      toast.success("Profile updated");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleLinkWhatsApp(e) {
    e.preventDefault();
    try {
      const res = await api.whatsappLink({
        phoneNumber: waPhone,
        defaultBusinessId: waDefaultBiz || null,
        notificationsEnabled: waNotifications,
      });
      setWaState((prev) => ({ ...prev, link: res.link }));
      toast.success("WhatsApp verification code generated");
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function handleUnlinkWhatsApp() {
    await api.whatsappUnlink();
    setWaState((prev) => ({ ...prev, link: null }));
    toast.info("WhatsApp unlinked");
  }

  async function handleCheckout(planCode) {
    try {
      const res = await api.billingCheckout(planCode, annual ? "annual" : "monthly");
      if (res.activated) {
        toast.success(`Switched to ${planCode}`);
        const fresh = await api.billingStatus();
        setBilling(fresh);
      } else if (res.authorizationUrl) {
        window.location.href = res.authorizationUrl;
      }
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function handleManualSubmit(e) {
    e.preventDefault();
    setManualBusy(true);
    try {
      const cycle = annual ? "annual" : "monthly";
      const res = await api.billingManualSubmit({
        planCode: manualPlan,
        billingCycle: cycle,
        senderName: manualSender,
        transferReference: manualRef,
        note: manualNote,
      });
      if (res.payment) {
        setManualPayments((prev) => [res.payment, ...prev]);
      }
      setManualRef("");
      setManualNote("");
      toast.success("Transfer submitted! Awaiting admin approval.");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setManualBusy(false);
    }
  }

  async function copyAccountNumber() {
    try {
      await navigator.clipboard.writeText(bankAccount.accountNumber);
      toast.success(`Copied account number ${bankAccount.accountNumber}`);
    } catch {
      toast.info(`Account number: ${bankAccount.accountNumber}`);
    }
  }

  const paidPlans = plans.filter((p) => !p.customPricing && p.monthlyNgn > 0);
  const selectedManualPlan = paidPlans.find((p) => p.code === manualPlan) || paidPlans[0];
  const expectedManualAmount = selectedManualPlan
    ? annual
      ? selectedManualPlan.annualNgn
      : selectedManualPlan.monthlyNgn
    : 0;

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Account &amp; integrations</p>
          <h1>Settings, WhatsApp &amp; Billing</h1>
        </div>
        <div className="coach-toolbar">
          {user?.role === "admin" && (
            <Link to="/admin" className="btn btn--primary btn--small">
              <Icon name="shield" size={15} /> Open Admin Console
            </Link>
          )}
          <button type="button" className="btn btn--ghost" onClick={toggleTheme}>
            <Icon name={theme === "dark" ? "sun" : "moon"} size={16} />
            {theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
          </button>
        </div>
      </div>

      <section className="panel appearance-panel" style={{ marginBottom: 20 }} aria-label="Appearance and background customization">
        <div className="panel__head" style={{ flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
          <div>
            <h2 style={{ marginBottom: 2 }}>Appearance &amp; Background Canvas</h2>
            <p className="muted" style={{ margin: 0 }}>
              Customize your workspace atmosphere with curated fintech gradients and architectural vector textures.
            </p>
          </div>
          <div className="appearance-mode-toggle" role="group" aria-label="Color mode">
            <button
              type="button"
              className={`appearance-mode-btn${theme === "light" ? " is-active" : ""}`}
              onClick={() => setTheme("light")}
            >
              <Icon name="sun" size={14} /> Light
            </button>
            <button
              type="button"
              className={`appearance-mode-btn${theme === "dark" ? " is-active" : ""}`}
              onClick={() => setTheme("dark")}
            >
              <Icon name="moon" size={14} /> Dark
            </button>
          </div>
        </div>

        <div className="canvas-theme-grid" role="radiogroup" aria-label="Background theme">
          {CANVAS_THEMES.map((ct) => {
            const active = canvasTheme === ct.id;
            return (
              <button
                key={ct.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`canvas-swatch-card${active ? " is-active" : ""}`}
                onClick={() => setCanvasTheme(ct.id)}
              >
                <span
                  className={`canvas-swatch-card__preview${canvasPattern ? " has-pattern" : ""}`}
                  style={{ background: theme === "dark" ? ct.swatchDark : ct.swatchLight }}
                  aria-hidden="true"
                >
                  <i className="canvas-swatch-card__dot" style={{ background: ct.accent }} />
                </span>
                <span className="canvas-swatch-card__meta">
                  <strong>{ct.name}</strong>
                  <small>{ct.desc}</small>
                </span>
                {active && (
                  <span className="canvas-swatch-card__check" aria-hidden="true">
                    <Icon name="check" size={13} stroke={2.6} />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <label className="checkbox-inline appearance-pattern-toggle">
          <input
            type="checkbox"
            checked={canvasPattern}
            onChange={(e) => setCanvasPattern(e.target.checked)}
          />
          <span>Show subtle architectural vector texture across the workspace background</span>
        </label>
      </section>

      <PersonalizeFocusCard
        mode="settings"
        userId={user?.id}
        focusState={focusState}
        onFocusChange={(next) => {
          setFocusState(next);
          toast.success("Workspace focus updated");
        }}
      />

      <div className="two-col two-col--even">
        <section className="panel">
          <h2>Personal Account Profile</h2>
          <form className="tx-form" onSubmit={handleSaveProfile}>
            <label>Personal name<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
            <div className="tx-form__row">
              <label>Default currency
                <Select value={currency} onChange={(e) => setCurrency(e.target.value)} aria-label="Default currency">
                  <option value="NGN">NGN (₦)</option>
                  <option value="USD">USD ($)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GHS">GHS (₵)</option>
                  <option value="KES">KES (KSh)</option>
                </Select>
              </label>
              <label>Account focus
                <Select value={accountType} onChange={(e) => setAccountType(e.target.value)} aria-label="Account focus">
                  <option value="personal">Personal</option>
                  <option value="business">Business / SME</option>
                  <option value="enterprise">Organisation</option>
                </Select>
              </label>
            </div>
            <button className="btn btn--primary" type="submit" disabled={savingProfile || !online}>
              {savingProfile ? "Saving…" : "Save Profile"}
            </button>
          </form>

          <div className="install-setting-box">
            <div>
              <strong>Mobile &amp; Desktop App</strong>
              <p className="muted" style={{ marginTop: 2 }}>
                {installed
                  ? "Datamesolution Finance is installed on this device."
                  : "Install Datamesolution Finance for instant launch and full offline access."}
              </p>
            </div>
            {!installed && (
              <button type="button" className="btn btn--gold btn--small" onClick={triggerInstall}>
                <Icon name="download" size={14} /> Install App
              </button>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel__head">
            <h2>WhatsApp Business Cloud API</h2>
            <span className={`status-text ${waState.link?.verified ? "status-text--pos" : "status-text--muted"}`}>
              {waState.link?.verified ? "Verified" : waState.link ? "Pending code" : "Not linked"}
            </span>
          </div>
          <p className="muted" style={{ marginTop: 0, marginBottom: 14 }}>
            Link your WhatsApp number to record entries, check summaries, and receive overdue alerts.
          </p>
          <form className="tx-form" onSubmit={handleLinkWhatsApp}>
            <label>WhatsApp phone number<input value={waPhone} onChange={(e) => setWaPhone(e.target.value)} placeholder="+2348012345678" required /></label>
            <label>Default business workspace
              <Select value={waDefaultBiz} onChange={(e) => setWaDefaultBiz(e.target.value)} aria-label="Default business workspace">
                <option value="">Personal account</option>
                {businesses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            </label>
            <label className="checkbox-inline">
              <input type="checkbox" checked={waNotifications} onChange={(e) => setWaNotifications(e.target.checked)} />
              <span>Receive due-soon and overdue payment notifications</span>
            </label>
            <div className="tx-form__actions">
              <button className="btn btn--primary" type="submit" disabled={!online}>
                {waState.link ? "Regenerate Link Code" : "Link WhatsApp"}
              </button>
              {waState.link && (
                <button type="button" className="btn btn--ghost" onClick={handleUnlinkWhatsApp}>
                  Disconnect
                </button>
              )}
            </div>
          </form>

          {waState.link?.linkCode && (
            <div className="nl-box" style={{ marginTop: 14 }}>
              <strong className="nl-box__title">Verification code: {waState.link.linkCode}</strong>
              <p className="muted">
                Send this code to your connected Datamesolution WhatsApp Business number to complete verification.
                {!waState.configured && " (Cloud API tokens can be set in server Secrets.)"}
              </p>
            </div>
          )}
        </section>
      </div>

      <section style={{ marginTop: 28 }}>
        <div className="panel__head" style={{ flexWrap: "wrap", gap: 12, marginBottom: 14 }}>
          <div>
            <p className="eyebrow">Workspaces &amp; customer reminders</p>
            <h2 style={{ margin: 0 }}>Business Profile &amp; WhatsApp Templates</h2>
          </div>
          {businesses.length > 0 && (
            <div style={{ minWidth: 220 }}>
              <Select
                value={businesses.some((b) => b.id === selectedBizId) ? selectedBizId : businesses[0].id}
                onChange={(e) => setSelectedBizId(e.target.value)}
                aria-label="Select business workspace to customise"
              >
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>{b.name} ({b.currency})</option>
                ))}
              </Select>
            </div>
          )}
        </div>

        {businesses.length === 0 ? (
          <div className="panel" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
            <p className="muted" style={{ margin: 0 }}>
              Create a business workspace to customise your business name, payment details, and WhatsApp reminder templates.
            </p>
            <Link to="/business" className="btn btn--primary btn--small">
              Open Business Hub
            </Link>
          </div>
        ) : (
          <BusinessProfileTemplates
            business={businesses.find((b) => b.id === selectedBizId) || businesses[0]}
            onSave={updateBusiness}
          />
        )}
      </section>

      <section id="notifications" className="panel" style={{ marginTop: 28, scrollMarginTop: 72 }}>
        <div className="panel__head" style={{ flexWrap: "wrap", gap: 12, marginBottom: 14 }}>
          <div>
            <p className="eyebrow">Alerts &amp; reminders</p>
            <h2 style={{ margin: 0 }}>Notification Preferences</h2>
          </div>
          <button
            type="button"
            className="btn btn--ghost btn--small"
            onClick={() => popup?.openCentre()}
          >
            <Icon name="bell" size={14} /> Open Notification Centre
            {popup?.unreadCount > 0 ? ` (${popup.unreadCount})` : ""}
          </button>
        </div>

        <p className="muted" style={{ marginTop: 0, marginBottom: 16 }}>
          Alerts follow a 4-level priority hierarchy: <strong>Critical security alerts</strong> always show immediately; <strong>required workflows</strong> wait while you finish typing in a form; <strong>contextual updates</strong> respect quiet hours; and <strong>promotions</strong> hide whenever higher-priority alerts are active.
        </p>

        {popup && (
          <>
            <div className="notif-prefs-grid">
              <div className="notif-pref-head">
                <span>Category</span>
                <span>In-app</span>
                <span>WhatsApp</span>
              </div>
              {NOTIFICATION_CATEGORIES.map((cat) => {
                const ch = popup.prefs.channels[cat.key] || { inApp: true, whatsapp: false };
                return (
                  <div key={cat.key} className="notif-pref-row">
                    <div className="notif-pref-row__label">
                      <Icon name={cat.icon} size={16} />
                      <span>
                        <strong>{cat.label}</strong>
                        {cat.locked && <small>Always on — cannot be muted</small>}
                      </span>
                    </div>
                    <label className="notif-toggle" aria-label={`${cat.label} in-app alerts`}>
                      <input
                        type="checkbox"
                        checked={cat.locked ? true : ch.inApp}
                        disabled={cat.locked}
                        onChange={(e) => {
                          popup.updatePrefs((prev) => ({
                            ...prev,
                            channels: {
                              ...prev.channels,
                              [cat.key]: { ...prev.channels[cat.key], inApp: e.target.checked },
                            },
                          }));
                        }}
                      />
                    </label>
                    <label className="notif-toggle" aria-label={`${cat.label} WhatsApp alerts`}>
                      <input
                        type="checkbox"
                        checked={cat.locked ? true : ch.whatsapp}
                        disabled={cat.locked}
                        onChange={(e) => {
                          popup.updatePrefs((prev) => ({
                            ...prev,
                            channels: {
                              ...prev.channels,
                              [cat.key]: { ...prev.channels[cat.key], whatsapp: e.target.checked },
                            },
                          }));
                        }}
                      />
                    </label>
                  </div>
                );
              })}
            </div>

            <div className="notif-quiet-row">
              <label className="checkbox-inline">
                <input
                  type="checkbox"
                  checked={popup.prefs.quietHours.enabled}
                  onChange={(e) =>
                    popup.updatePrefs((prev) => ({
                      ...prev,
                      quietHours: { ...prev.quietHours, enabled: e.target.checked },
                    }))
                  }
                />
                <span>
                  <strong>Quiet hours</strong> (local time — pauses contextual alerts &amp; promotions, never security alerts)
                </span>
              </label>
              {popup.prefs.quietHours.enabled && (
                <div className="notif-quiet-inputs">
                  <label>
                    From
                    <input
                      type="time"
                      value={popup.prefs.quietHours.start}
                      onChange={(e) =>
                        popup.updatePrefs((prev) => ({
                          ...prev,
                          quietHours: { ...prev.quietHours, start: e.target.value },
                        }))
                      }
                    />
                  </label>
                  <label>
                    To
                    <input
                      type="time"
                      value={popup.prefs.quietHours.end}
                      onChange={(e) =>
                        popup.updatePrefs((prev) => ({
                          ...prev,
                          quietHours: { ...prev.quietHours, end: e.target.value },
                        }))
                      }
                    />
                  </label>
                </div>
              )}
            </div>
          </>
        )}
      </section>

      <section id="billing" className="panel" style={{ marginTop: 24, scrollMarginTop: 72 }}>
        <div className="panel__head" style={{ flexWrap: "wrap", gap: 12 }}>
          <div>
            <p className="eyebrow">Paystack Subscription</p>
            <h2 style={{ marginBottom: 4 }}>
              Current plan: {billing?.plan?.name || "Free"}
            </h2>
          </div>
          <div className="segmented">
            <button type="button" className={`segmented__btn ${!annual ? "segmented__btn--active" : ""}`} onClick={() => setAnnual(false)}>Monthly</button>
            <button type="button" className={`segmented__btn ${annual ? "segmented__btn--active" : ""}`} onClick={() => setAnnual(true)}>Annual</button>
          </div>
        </div>

        {billing && (
          <div className="biz-strip__grid" style={{ marginBottom: 18 }}>
            <div>
              <span>AI requests this month</span>
              <b>{billing.usage.monthlyAiRequests} / {billing.plan.entitlements.maxMonthlyAiRequests}</b>
            </div>
            <div>
              <span>Business workspaces</span>
              <b>{billing.usage.businesses} / {billing.plan.entitlements.maxBusinesses}</b>
            </div>
            <div>
              <span>WhatsApp integration</span>
              <b>{billing.plan.entitlements.whatsappEnabled ? "Included" : "Upgrade for WhatsApp"}</b>
            </div>
            <div>
              <span>Paystack gateway</span>
              <b>{billing.paystackConfigured ? "Live" : "Awaiting secret key"}</b>
            </div>
          </div>
        )}

        <div className="pricing-grid">
          {plans.map((p) => {
            const current = billing?.plan?.code === p.code;
            const price = p.customPricing ? "Custom" : p.monthlyNgn === 0 ? "₦0" : ngn(annual ? p.annualNgn : p.monthlyNgn);
            return (
              <article key={p.code} className={`plan-card ${current ? "plan-card--featured" : ""}`}>
                <div className="plan-card__head">
                  <h3>{p.name}</h3>
                  {current && <span className="pill pill--ok">Active</span>}
                </div>
                <p className="plan-card__price">
                  <b>{price}</b>
                  {!p.customPricing && p.monthlyNgn > 0 && <span>/{annual ? "yr" : "mo"}</span>}
                </p>
                <button
                  type="button"
                  disabled={current || p.customPricing || !online}
                  className={`btn btn--block btn--small ${current ? "btn--ghost" : "btn--primary"}`}
                  onClick={() => handleCheckout(p.code)}
                >
                  {current ? "Current Plan" : p.customPricing ? "Contact Sales" : "Pay with Paystack"}
                </button>
              </article>
            );
          })}
        </div>

        <div className="manual-billing">
          <div className="manual-billing__account">
            <p className="eyebrow">Manual Subscription Transfer</p>
            <h3>Pay via Bank Transfer</h3>
            <p className="muted" style={{ marginTop: 4, marginBottom: 14 }}>
              Transfer the plan amount to our official business account below, then submit your transfer details for admin approval.
            </p>
            <div className="bank-box">
              <div className="bank-box__row">
                <span>Bank Name</span>
                <strong>{bankAccount.bankName}</strong>
              </div>
              <div className="bank-box__row">
                <span>Account Name</span>
                <strong>{bankAccount.accountName}</strong>
              </div>
              <div className="bank-box__row">
                <span>Account Number</span>
                <div className="bank-box__acct">
                  <strong>{bankAccount.accountNumber}</strong>
                  <button type="button" className="btn btn--ghost btn--small" onClick={copyAccountNumber}>
                    Copy
                  </button>
                </div>
              </div>
            </div>

            {manualPayments.length > 0 && (
              <div style={{ marginTop: 18 }}>
                <h3 className="subhead" style={{ marginTop: 0, marginBottom: 10 }}>
                  Your Transfer Submissions ({manualPayments.length})
                </h3>
                <ul className="ledger-list">
                  {manualPayments.map((mp) => (
                    <li key={mp.id} className="ledger-row">
                      <div>
                        <strong>
                          {plans.find((p) => p.code === mp.planCode)?.name || mp.planCode} ({mp.billingCycle}) · {ngn(mp.amountNgn)}
                        </strong>
                        <span className="muted-text" style={{ textTransform: "none" }}>
                          Ref: {mp.transferReference} · Sender: {mp.senderName}
                          {mp.reviewNote ? ` · ${mp.reviewNote}` : ""}
                        </span>
                      </div>
                      <span
                        className={`pill pill--${
                          mp.status === "approved" ? "ok" : mp.status === "rejected" ? "over" : "warn"
                        }`}
                      >
                        {mp.status === "pending" ? "Pending approval" : mp.status}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <form className="tx-form manual-billing__form" onSubmit={handleManualSubmit}>
            <h3 style={{ marginBottom: 4 }}>Confirm Your Bank Transfer</h3>
            <div className="tx-form__row">
              <label>
                Subscription plan
                <Select
                  value={manualPlan}
                  onChange={(e) => setManualPlan(e.target.value)}
                  aria-label="Manual subscription plan"
                >
                  {paidPlans.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.name} ({ngn(annual ? p.annualNgn : p.monthlyNgn)}/{annual ? "yr" : "mo"})
                    </option>
                  ))}
                </Select>
              </label>
              <label>
                Billing cycle
                <Select
                  value={annual ? "annual" : "monthly"}
                  onChange={(e) => setAnnual(e.target.value === "annual")}
                  aria-label="Manual billing cycle"
                >
                  <option value="monthly">Monthly</option>
                  <option value="annual">Annual</option>
                </Select>
              </label>
            </div>
            <label>
              Sender account name
              <input
                value={manualSender}
                onChange={(e) => setManualSender(e.target.value)}
                placeholder="Name on sending bank account"
                required
              />
            </label>
            <label>
              Transfer reference / session ID
              <input
                value={manualRef}
                onChange={(e) => setManualRef(e.target.value)}
                placeholder="e.g. MON-2026-88412"
                required
              />
            </label>
            <label>
              Note (optional)
              <input
                value={manualNote}
                onChange={(e) => setManualNote(e.target.value)}
                placeholder="Bank used or payment remark"
              />
            </label>
            <button className="btn btn--primary" type="submit" disabled={manualBusy || !online || !expectedManualAmount}>
              {manualBusy
                ? "Submitting…"
                : `Submit Transfer (${ngn(expectedManualAmount)}) for Approval`}
            </button>
          </form>
        </div>
      </section>

      <section className="panel" style={{ marginTop: 24 }}>
        <h2>Recent Audit Trail ({logs.length})</h2>
        {logs.length === 0 ? (
          <p className="muted">Actions recorded while online (sales, repayments, reversals, workspace updates) appear here.</p>
        ) : (
          <ul className="ledger-list">
            {logs.slice(0, 15).map((l) => (
              <li key={l.id} className="ledger-row">
                <div>
                  <strong>{l.summary}</strong>
                  <span className="muted-text">{l.action} · {l.workspaceId}</span>
                </div>
                <span className="muted-text">{new Date(l.createdAt).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
