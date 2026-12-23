import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api.js";
import { fmtMinor } from "../../../shared/money.js";
import {
  DEFAULT_PROJECT_PRIVACY,
  buildProjectSharePayload,
  buildProjectWhatsAppText,
} from "../../../shared/phase1.js";
import {
  canvasToPngBlob,
  loadOfficialBrandLogo,
  renderProjectShareCardToCanvas,
} from "../lib/shareCard.js";
import { exportReportToPdf, exportRowsToCsv, exportRowsToExcel } from "../lib/exportUtils.js";
import Icon from "./Icon.jsx";
import Select from "./Select.jsx";
import { useToast } from "./Toast.jsx";

const EXPIRY_OPTIONS = [
  { value: "24h", label: "Expires in 24 hours" },
  { value: "7d", label: "Expires in 7 days" },
  { value: "30d", label: "Expires in 30 days" },
  { value: "never", label: "No expiration (manual revoke)" },
];

export default function ProjectShareModal({ project, entries = [], onClose }) {
  const toast = useToast();
  const canvasRef = useRef(null);
  const [privacy, setPrivacy] = useState(DEFAULT_PROJECT_PRIVACY);
  const [variant, setVariant] = useState("royal");
  const [expiry, setExpiry] = useState("7d");
  const [logoReady, setLogoReady] = useState(false);
  const [busy, setBusy] = useState("");
  const [shareLink, setShareLink] = useState(null);
  const [existingLinks, setExistingLinks] = useState([]);

  const currency = project?.currency || "NGN";
  const mf = (m) => fmtMinor(m, currency);

  const payload = useMemo(
    () => buildProjectSharePayload(project, entries, privacy, currency),
    [project, entries, privacy, currency]
  );

  useEffect(() => {
    let active = true;
    loadOfficialBrandLogo().then(() => {
      if (active) setLogoReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!project?.id) return undefined;
    api
      .listShares(project.id)
      .then((res) => {
        if (active && Array.isArray(res?.links)) {
          setExistingLinks(res.links.filter((l) => !l.revokedAt));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [project?.id]);

  useEffect(() => {
    if (!canvasRef.current) return;
    renderProjectShareCardToCanvas(canvasRef.current, payload, {
      variant,
      formatCurrency: (m, cur) => fmtMinor(m, cur),
    });
  }, [payload, variant, logoReady]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const toggle = (key) => setPrivacy((prev) => ({ ...prev, [key]: !prev[key] }));
  const fullShareUrl = shareLink?.sharePath ? `${window.location.origin}${shareLink.sharePath}` : "";
  const safeBaseName = String(payload.name || "summary")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "summary";

  async function handleDownloadPng() {
    if (!canvasRef.current) return;
    setBusy("png");
    try {
      const blob = await canvasToPngBlob(canvasRef.current);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `datamesolution-${safeBaseName}-card.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      toast.success("Share card PNG downloaded");
    } catch (err) {
      toast.error(err.message || "Could not export PNG");
    } finally {
      setBusy("");
    }
  }

  async function handleNativeShare() {
    if (!canvasRef.current) return;
    setBusy("share");
    try {
      const blob = await canvasToPngBlob(canvasRef.current);
      const file = new File([blob], `datamesolution-${safeBaseName}.png`, { type: "image/png" });
      const text = buildProjectWhatsAppText(payload, fullShareUrl);
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: payload.name, text, files: [file] });
      } else if (navigator.share) {
        await navigator.share({ title: payload.name, text, url: fullShareUrl || undefined });
      } else {
        await navigator.clipboard?.writeText(text);
        toast.info("Summary copied — device share menu not available here.");
      }
    } catch (err) {
      if (err?.name !== "AbortError") toast.error(err.message || "Share cancelled");
    } finally {
      setBusy("");
    }
  }

  function handleWhatsApp() {
    const text = buildProjectWhatsAppText(payload, fullShareUrl);
    const href = `https://wa.me/?text=${encodeURIComponent(text)}`;
    const a = document.createElement("a");
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function buildExportTable() {
    const isHeld = payload.resourceType === "held_fund";
    const summaryPairs = payload.privacy.includeAmounts
      ? isHeld
        ? [
            { label: "Received to Hold", value: mf(payload.summary.totalHeldInMinor || 0) },
            { label: "Total Disbursed", value: mf(payload.summary.totalDisbursedMinor || 0) },
            { label: "Held Balance", value: mf(payload.summary.heldBalanceMinor || 0) },
          ]
        : [
            { label: "Paid on Behalf", value: mf(payload.summary.totalExpensePaidMinor || 0) },
            { label: "Expected Reimbursement", value: mf(payload.summary.totalExpectedReimbursementMinor || 0) },
            { label: "Reimbursed", value: mf(payload.summary.totalReimbursedMinor || 0) },
            { label: "Outstanding", value: mf(payload.summary.outstandingReimbursementMinor || 0) },
          ]
      : [];

    const headers = ["Description", "Type"];
    if (payload.privacy.includeDates) headers.push("Date");
    if (payload.privacy.includeAmounts) headers.push("Amount");
    headers.push("Channel");
    if (payload.privacy.includeReferences) headers.push("Reference");
    if (payload.privacy.includeNotes) headers.push("Notes");

    const rows = (payload.entries || []).map((e) => {
      const r = [e.description, String(e.entryKind || "").replace(/_/g, " ")];
      if (payload.privacy.includeDates) r.push(e.date || "");
      if (payload.privacy.includeAmounts) r.push(e.amountMinor != null ? mf(e.amountMinor) : "");
      r.push(e.channel || "");
      if (payload.privacy.includeReferences) r.push(e.reference || "");
      if (payload.privacy.includeNotes) r.push(e.notes || "");
      return r;
    });
    return { summaryPairs, headers, rows };
  }

  async function handleExportPdf() {
    setBusy("pdf");
    try {
      const { summaryPairs, headers, rows } = buildExportTable();
      await exportReportToPdf({
        filename: `datamesolution-${safeBaseName}.pdf`,
        title: payload.name,
        subtitle: [payload.kindLabel, payload.sponsor ? `Sponsor/Owner: ${payload.sponsor}` : null, payload.status].filter(Boolean).join(" · "),
        summaryPairs,
        headers,
        rows,
      });
      toast.success("PDF exported");
    } catch (err) {
      toast.error(err.message || "PDF export failed");
    } finally {
      setBusy("");
    }
  }

  function handleExportCsv() {
    const { headers, rows } = buildExportTable();
    exportRowsToCsv({
      filename: `datamesolution-${safeBaseName}.csv`,
      headers,
      rows,
    });
    toast.success("CSV exported");
  }

  function handleExportExcel() {
    const { summaryPairs, headers, rows } = buildExportTable();
    exportRowsToExcel({
      filename: `datamesolution-${safeBaseName}.xlsx`,
      sheetName: payload.name,
      summaryRows: summaryPairs.map((p) => [p.label, p.value]),
      headers,
      rows,
    });
    toast.success("Excel (.xlsx) exported");
  }

  async function handleCreateLink() {
    setBusy("link");
    try {
      const res = await api.createShare({
        resourceId: project.id,
        expiry,
        privacy,
      });
      setShareLink(res);
      setExistingLinks((prev) => [res.link, ...prev]);
      const url = `${window.location.origin}${res.sharePath}`;
      try {
        await navigator.clipboard?.writeText(url);
        toast.success("Secure share link created & copied");
      } catch {
        toast.success("Secure share link created");
      }
    } catch (err) {
      toast.error(err.message || "Could not create share link");
    } finally {
      setBusy("");
    }
  }

  async function handleRevokeLink(token) {
    try {
      await api.revokeShare(token);
      setExistingLinks((prev) => prev.filter((l) => l.token !== token));
      if (shareLink?.link?.token === token) setShareLink(null);
      toast.info("Share link revoked");
    } catch (err) {
      toast.error(err.message || "Could not revoke link");
    }
  }

  return (
    <div
      className="modal-backdrop modal-backdrop--sheet-mobile"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        className="modal-card share-project-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="proj-share-title"
      >
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="modal-card__head">
          <div>
            <p className="eyebrow" style={{ marginBottom: 2 }}>
              Share &amp; Export · Official Brand Card
            </p>
            <h2 id="proj-share-title" style={{ margin: 0 }}>{project.name}</h2>
          </div>
          <button type="button" className="btn btn--ghost btn--small" aria-label="Close share dialog" onClick={onClose}>
            <Icon name="x" size={16} />
          </button>
        </div>

        <div className="share-project-layout">
          <div className="share-project-preview">
            <canvas ref={canvasRef} className="share-card-canvas" aria-label="Shareable card preview" />
            <div className="share-variant-row">
              <button
                type="button"
                className={`btn btn--small ${variant === "royal" ? "btn--primary" : "btn--ghost"}`}
                onClick={() => setVariant("royal")}
              >
                Midnight Card
              </button>
              <button
                type="button"
                className={`btn btn--small ${variant === "light" ? "btn--primary" : "btn--ghost"}`}
                onClick={() => setVariant("light")}
              >
                Light Card
              </button>
            </div>
          </div>

          <div className="share-project-controls">
            <div className="share-privacy-box">
              <p className="eyebrow" style={{ marginBottom: 8 }}>Privacy review — choose what is shared</p>
              <div className="share-privacy-grid">
                {[
                  ["includeAmounts", "Show financial amounts"],
                  ["includeStatus", "Show status"],
                  ["includeDates", "Show timeline dates"],
                  ["includeSponsor", "Show sponsor / owner name"],
                  ["includeEntries", "Include line-item entries in exports"],
                  ["includeNotes", "Include private notes"],
                  ["includeReferences", "Include internal reference IDs"],
                ].map(([key, label]) => (
                  <label key={key} className="share-privacy-check">
                    <input
                      type="checkbox"
                      checked={Boolean(privacy[key])}
                      onChange={() => toggle(key)}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              <p className="muted-text" style={{ fontSize: 12, margin: "8px 0 0" }}>
                Receipt attachments and internal database IDs are never included in shared cards or public links.
              </p>
            </div>

            <div className="share-action-grid">
              <button type="button" className="btn btn--primary btn--small" onClick={handleWhatsApp}>
                <Icon name="share" size={14} /> Share on WhatsApp
              </button>
              <button type="button" className="btn btn--secondary btn--small" disabled={busy === "share"} onClick={handleNativeShare}>
                <Icon name="share" size={14} /> Device Share
              </button>
              <button type="button" className="btn btn--ghost btn--small" disabled={busy === "png"} onClick={handleDownloadPng}>
                <Icon name="download" size={14} /> Download PNG
              </button>
              <button type="button" className="btn btn--ghost btn--small" disabled={busy === "pdf"} onClick={handleExportPdf}>
                <Icon name="reports" size={14} /> Export PDF
              </button>
              <button type="button" className="btn btn--ghost btn--small" onClick={handleExportCsv}>
                <Icon name="download" size={14} /> Export CSV
              </button>
              <button type="button" className="btn btn--ghost btn--small" onClick={handleExportExcel}>
                <Icon name="download" size={14} /> Export Excel
              </button>
            </div>

            <div className="share-link-box">
              <p className="eyebrow" style={{ marginBottom: 8 }}>Secure read-only share link</p>
              <div className="share-link-row">
                <Select value={expiry} onChange={(e) => setExpiry(e.target.value)} aria-label="Share link expiry">
                  {EXPIRY_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </Select>
                <button type="button" className="btn btn--primary btn--small" disabled={busy === "link"} onClick={handleCreateLink}>
                  Create link
                </button>
              </div>
              {fullShareUrl && (
                <div className="share-link-created">
                  <input type="text" readOnly value={fullShareUrl} aria-label="Generated share link" />
                  <button
                    type="button"
                    className="btn btn--ghost btn--small"
                    onClick={() => {
                      navigator.clipboard?.writeText(fullShareUrl);
                      toast.success("Link copied");
                    }}
                  >
                    Copy
                  </button>
                </div>
              )}
              {existingLinks.length > 0 && (
                <div className="share-active-links">
                  {existingLinks.slice(0, 3).map((lnk) => (
                    <div key={lnk.token} className="share-active-link-item">
                      <span>
                        Active · {lnk.viewCount || 0} view{lnk.viewCount === 1 ? "" : "s"} ·{" "}
                        {lnk.expiresAt ? `Exp ${new Date(lnk.expiresAt).toLocaleDateString()}` : "No expiry"}
                      </span>
                      <button
                        type="button"
                        className="btn btn--ghost btn--small"
                        onClick={() => handleRevokeLink(lnk.token)}
                      >
                        Revoke
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
