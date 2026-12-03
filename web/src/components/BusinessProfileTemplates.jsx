import { useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_REMINDER_TEMPLATES,
  REMINDER_PLACEHOLDERS,
  REMINDER_TEMPLATE_META,
  parseBusinessTemplates,
  previewTemplateWithSample,
  serializeBusinessTemplates,
  validateTemplateSyntax,
} from "../../../shared/reminders.js";
import { fmtMinor } from "../../../shared/money.js";
import Icon from "./Icon.jsx";
import { useToast } from "./Toast.jsx";

export default function BusinessProfileTemplates({ business, onSave, compact = false }) {
  const toast = useToast();
  const textareaRef = useRef(null);

  const [name, setName] = useState(business?.name || "");
  const [kind, setKind] = useState(business?.kind || "Retail & Services");
  const [phone, setPhone] = useState(business?.phone || "");
  const [email, setEmail] = useState(business?.email || "");
  const [location, setLocation] = useState(business?.location || "");
  const [paymentDetails, setPaymentDetails] = useState(business?.paymentDetails || "");
  const [profileError, setProfileError] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);

  const savedTemplates = useMemo(() => parseBusinessTemplates(business), [business]);
  const [activeKind, setActiveKind] = useState("overdue");
  const [drafts, setDrafts] = useState(() => ({
    ...DEFAULT_REMINDER_TEMPLATES,
    ...parseBusinessTemplates(business),
  }));
  const [tplError, setTplError] = useState("");
  const [tplBusy, setTplBusy] = useState(false);

  useEffect(() => {
    setName(business?.name || "");
    setKind(business?.kind || "Retail & Services");
    setPhone(business?.phone || "");
    setEmail(business?.email || "");
    setLocation(business?.location || "");
    setPaymentDetails(business?.paymentDetails || "");
    setProfileError("");
    const parsed = parseBusinessTemplates(business);
    setDrafts({ ...DEFAULT_REMINDER_TEMPLATES, ...parsed });
    setTplError("");
  }, [
    business?.id,
    business?.name,
    business?.kind,
    business?.phone,
    business?.email,
    business?.location,
    business?.paymentDetails,
    business?.reminderTemplates,
  ]);

  const activeDraft = drafts[activeKind] ?? DEFAULT_REMINDER_TEMPLATES[activeKind];
  const savedForKind = savedTemplates[activeKind] || DEFAULT_REMINDER_TEMPLATES[activeKind];
  const isCustomSaved = Boolean(savedTemplates[activeKind] && savedTemplates[activeKind] !== DEFAULT_REMINDER_TEMPLATES[activeKind]);
  const isDefaultDraft = activeDraft.trim() === DEFAULT_REMINDER_TEMPLATES[activeKind].trim();
  const isDirtyTemplate = activeDraft !== savedForKind;

  const syntaxCheck = useMemo(() => validateTemplateSyntax(activeDraft), [activeDraft]);

  const samplePreview = useMemo(() => {
    const cur = business?.currency || "NGN";
    return previewTemplateWithSample({
      template: activeDraft,
      businessName: name.trim() || business?.name || "",
      paymentDetails,
      customerName: "Chinedu Okafor",
      amountDue: fmtMinor(2_500_000, cur),
      outstandingBalance: fmtMinor(4_500_000, cur),
      dueDate: "15 December 2026",
    });
  }, [activeDraft, name, business?.name, business?.currency, paymentDetails]);

  if (!business) return null;

  async function handleSaveProfile(e) {
    e.preventDefault();
    if (profileBusy) return;
    setProfileError("");
    setProfileBusy(true);
    try {
      const updated = await onSave(business.id, {
        name,
        kind,
        phone,
        email,
        location,
        paymentDetails,
      });
      toast.success(`Saved business profile for “${updated.name}”`);
    } catch (err) {
      setProfileError(err.message);
    } finally {
      setProfileBusy(false);
    }
  }

  function insertPlaceholder(token) {
    const el = textareaRef.current;
    const current = activeDraft;
    if (!el || typeof el.selectionStart !== "number") {
      const spacer = current && !current.endsWith(" ") ? " " : "";
      setDrafts((prev) => ({ ...prev, [activeKind]: `${current}${spacer}${token}` }));
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const next = `${current.slice(0, start)}${token}${current.slice(end)}`;
    setDrafts((prev) => ({ ...prev, [activeKind]: next }));
    setTplError("");
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  }

  async function handleSaveTemplate() {
    if (tplBusy) return;
    setTplError("");
    if (!syntaxCheck.ok) {
      setTplError(syntaxCheck.errors[0]);
      return;
    }
    if (!samplePreview.ok) {
      setTplError(samplePreview.errors[0]);
      return;
    }
    setTplBusy(true);
    try {
      const nextMap = { ...savedTemplates, [activeKind]: activeDraft.trim() };
      const serialized = serializeBusinessTemplates(nextMap);
      await onSave(business.id, { reminderTemplates: serialized });
      toast.success("WhatsApp reminder template saved");
    } catch (err) {
      setTplError(err.message);
    } finally {
      setTplBusy(false);
    }
  }

  async function handleRestoreDefault() {
    if (tplBusy) return;
    const def = DEFAULT_REMINDER_TEMPLATES[activeKind];
    setDrafts((prev) => ({ ...prev, [activeKind]: def }));
    setTplError("");
    if (!isCustomSaved) return;
    setTplBusy(true);
    try {
      const nextMap = { ...savedTemplates };
      delete nextMap[activeKind];
      const serialized = serializeBusinessTemplates(nextMap);
      await onSave(business.id, { reminderTemplates: serialized });
      toast.info("Restored default WhatsApp template");
    } catch (err) {
      setTplError(err.message);
    } finally {
      setTplBusy(false);
    }
  }

  const activeMeta = REMINDER_TEMPLATE_META.find((m) => m.id === activeKind) || REMINDER_TEMPLATE_META[0];

  return (
    <div className={compact ? "biz-settings-stack" : "two-col two-col--even"}>
      <section className="panel">
        <div className="panel__head" style={{ marginBottom: 8 }}>
          <div>
            <p className="eyebrow">Business identity</p>
            <h2 style={{ margin: 0 }}>Business Profile</h2>
          </div>
        </div>
        <p className="muted" style={{ marginTop: 0, marginBottom: 14 }}>
          Update your business workspace name and payment instructions. Changes sync to PostgreSQL and appear on reports, dashboards, and customer reminders without affecting your personal account name.
        </p>

        <form className="tx-form" onSubmit={handleSaveProfile}>
          <label>
            Business name
            <input
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setProfileError("");
              }}
              placeholder="e.g. Datame Gadgets Ltd"
              maxLength={120}
              required
            />
          </label>

          <div className="tx-form__row">
            <label>
              Category / industry
              <input
                value={kind}
                onChange={(e) => setKind(e.target.value)}
                placeholder="Retail, Services, Logistics..."
                maxLength={120}
              />
            </label>
            <label>
              Location (optional)
              <input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="City or market"
                maxLength={180}
              />
            </label>
          </div>

          <div className="tx-form__row">
            <label>
              Business phone (optional)
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+2348012345678"
              />
            </label>
            <label>
              Business email (optional)
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="accounts@yourbusiness.com"
              />
            </label>
          </div>

          <label>
            Default payment details (optional — used for {"{payment_details}"})
            <textarea
              className="reminder-textarea"
              rows={2}
              value={paymentDetails}
              onChange={(e) => setPaymentDetails(e.target.value)}
              placeholder="e.g. Moniepoint 6497468351 (Datame Stores)"
              maxLength={2000}
            />
          </label>

          {profileError && (
            <p className="form-error" role="alert">
              {profileError}
            </p>
          )}

          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <button type="submit" className="btn btn--primary" disabled={profileBusy}>
              {profileBusy ? "Saving…" : "Save Business Profile"}
            </button>
            <span className="muted-text">
              Workspace currency: {business.currency || "NGN"} · Accounting: {business.accounting || "accrual"}
            </span>
          </div>
        </form>
      </section>

      <section className="panel">
        <div className="panel__head" style={{ flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
          <div>
            <p className="eyebrow">Customer notifications</p>
            <h2 style={{ margin: 0 }}>WhatsApp Message Templates</h2>
          </div>
          <span className="muted-text" style={{ fontWeight: 600 }}>
            {isCustomSaved ? "Custom template active" : "Default template active"}
          </span>
        </div>
        <p className="muted" style={{ marginTop: 0, marginBottom: 14 }}>
          Customise debt and payment reminders for <strong>{name.trim() || business.name}</strong>. Messages are always previewed and only opened when you click send.
        </p>

        <div className="tpl-tabs" role="tablist" aria-label="WhatsApp reminder template type">
          {REMINDER_TEMPLATE_META.map((item) => {
            const customized = Boolean(savedTemplates[item.id] && savedTemplates[item.id] !== DEFAULT_REMINDER_TEMPLATES[item.id]);
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={activeKind === item.id}
                className={`tpl-tab ${activeKind === item.id ? "tpl-tab--active" : ""}`}
                onClick={() => {
                  setActiveKind(item.id);
                  setTplError("");
                }}
              >
                <span>{item.label}</span>
                {customized && <small aria-label="Customized"> · Edited</small>}
              </button>
            );
          })}
        </div>

        <p className="muted-text" style={{ margin: "10px 0 8px" }}>
          {activeMeta.description}
        </p>

        <div className="tpl-tokens" aria-label="Insert dynamic placeholder">
          <span className="tpl-tokens__label">Placeholders:</span>
          {REMINDER_PLACEHOLDERS.map((p) => (
            <button
              key={p.key}
              type="button"
              className="tpl-token-btn"
              title={`${p.label}: ${p.description}`}
              onClick={() => insertPlaceholder(p.token)}
            >
              {p.token}
            </button>
          ))}
        </div>

        <label className="tpl-editor-label">
          Template message
          <textarea
            ref={textareaRef}
            className="reminder-textarea"
            rows={4}
            value={activeDraft}
            onChange={(e) => {
              const val = e.target.value;
              setDrafts((prev) => ({ ...prev, [activeKind]: val }));
              setTplError("");
            }}
            aria-label={`${activeMeta.label} template text`}
          />
        </label>

        {(!syntaxCheck.ok || !samplePreview.ok || tplError) && (
          <div className="tpl-alert tpl-alert--error" role="alert">
            <Icon name="alert" size={16} />
            <span>{tplError || syntaxCheck.errors[0] || samplePreview.errors[0]}</span>
          </div>
        )}

        <div className="tpl-preview-box">
          <div className="tpl-preview-box__head">
            <span>Live sample preview</span>
            <small>{name.trim() || business.name}</small>
          </div>
          <p className="tpl-preview-box__body">{samplePreview.text}</p>
        </div>

        <div className="tpl-actions">
          <button
            type="button"
            className="btn btn--primary btn--small"
            disabled={tplBusy || !syntaxCheck.ok || !samplePreview.ok || !isDirtyTemplate}
            onClick={handleSaveTemplate}
          >
            <Icon name="check" size={14} /> {tplBusy ? "Saving…" : "Save Template"}
          </button>
          <button
            type="button"
            className="btn btn--ghost btn--small"
            disabled={tplBusy || (isDefaultDraft && !isCustomSaved)}
            onClick={handleRestoreDefault}
          >
            Restore Default
          </button>
        </div>
      </section>
    </div>
  );
}
