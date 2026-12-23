import { useEffect, useMemo, useState } from "react";
import { normalizePhone, waLink } from "../../../shared/reminders.js";
import { buildWhatsAppPresets } from "../../../shared/phase1.js";
import Icon from "./Icon.jsx";
import { useToast } from "./Toast.jsx";

/**
 * Reusable WhatsApp click-to-chat composer modal across Ledger, Loans, Debts,
 * Receivables, Customer Profiles, and Unified Contact Profiles.
 * Never auto-sends messages — opens wa.me with prefilled editable text for explicit user approval.
 */
export default function WhatsAppActionModal({
  contactName = "Contact",
  phone = "",
  senderName = "",
  currency = "NGN",
  receivableMinor = 0,
  payableMinor = 0,
  overdueMinor = 0,
  dueDate = null,
  lastAmountMinor = null,
  lastRef = null,
  contextTitle = "",
  initialPreset = "repayment_reminder",
  onLogged,
  onClose,
}) {
  const toast = useToast();
  const [phoneInput, setPhoneInput] = useState(phone || "");

  const presets = useMemo(
    () =>
      buildWhatsAppPresets({
        name: contactName,
        senderName,
        currency,
        receivableMinor,
        payableMinor,
        overdueMinor,
        dueDate,
        lastAmountMinor,
        lastRef,
        contextTitle,
      }),
    [contactName, senderName, currency, receivableMinor, payableMinor, overdueMinor, dueDate, lastAmountMinor, lastRef, contextTitle]
  );

  const [activePreset, setActivePreset] = useState(
    presets.some((p) => p.id === initialPreset) ? initialPreset : presets[0].id
  );
  const [message, setMessage] = useState(
    () => presets.find((p) => p.id === initialPreset)?.text || presets[0].text
  );

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const normalizedPhone = normalizePhone(phoneInput, "234");
  const canOpen = Boolean(normalizedPhone && message.trim());
  const href = canOpen ? waLink(normalizedPhone, message.trim()) : "";

  function handleSelectPreset(id) {
    setActivePreset(id);
    const found = presets.find((p) => p.id === id);
    if (found) setMessage(found.text);
  }

  function handleOpenWhatsApp() {
    if (!canOpen) {
      toast.error("Enter a valid phone number and message first.");
      return;
    }
    const a = document.createElement("a");
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    document.body.appendChild(a);
    a.click();
    a.remove();
    onLogged?.({ channel: "whatsapp", phone: normalizedPhone, message: message.trim(), preset: activePreset });
    toast.info("Opened WhatsApp — review and press Send inside WhatsApp.");
  }

  return (
    <div
      className="modal-backdrop modal-backdrop--sheet-mobile"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="modal-card wa-modal" role="dialog" aria-modal="true" aria-labelledby="wa-modal-title">
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="modal-card__head">
          <div>
            <p className="eyebrow" style={{ marginBottom: 2 }}>WhatsApp Click-to-Chat</p>
            <h2 id="wa-modal-title" style={{ margin: 0 }}>Message {contactName}</h2>
          </div>
          <button type="button" className="btn btn--ghost btn--small" aria-label="Close WhatsApp modal" onClick={onClose}>
            <Icon name="x" size={16} />
          </button>
        </div>

        <label className="field">
          <span>WhatsApp phone number</span>
          <input
            type="tel"
            value={phoneInput}
            onChange={(e) => setPhoneInput(e.target.value)}
            placeholder="e.g. 08012345678 or +2348012345678"
          />
          {phoneInput && !normalizedPhone && (
            <small className="field-err">Enter a valid Nigerian or international phone number.</small>
          )}
          {normalizedPhone && (
            <small className="muted-text">Normalized destination: +{normalizedPhone}</small>
          )}
        </label>

        <div className="wa-presets" role="group" aria-label="Message templates">
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`wa-preset-btn ${activePreset === p.id ? "is-active" : ""}`}
              onClick={() => handleSelectPreset(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>

        <label className="field">
          <span>Editable message preview</span>
          <textarea
            rows={6}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Write your WhatsApp message..."
          />
        </label>

        <p className="muted-text" style={{ fontSize: 12, margin: "0 0 14px" }}>
          Opens WhatsApp with this prefilled text — nothing is sent automatically until you approve and press Send in WhatsApp.
          (Automated background sending requires WhatsApp Business Platform API credentials.)
        </p>

        <div className="wa-modal__actions">
          <button
            type="button"
            className="btn btn--ghost btn--small"
            onClick={() => {
              navigator.clipboard?.writeText(message);
              toast.success("Message copied");
            }}
          >
            Copy text
          </button>
          <button
            type="button"
            className="btn btn--primary btn--small"
            disabled={!canOpen}
            onClick={handleOpenWhatsApp}
          >
            <Icon name="share" size={14} /> Open in WhatsApp
          </button>
        </div>
      </div>
    </div>
  );
}
