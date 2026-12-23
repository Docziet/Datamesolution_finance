import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildExportFilename,
  buildWhatsAppShareUrl,
  formatInsightPrintHtml,
  formatInsightSummaryText,
} from "../../../shared/aiExport.js";
import { canvasToPngBlob, loadOfficialBrandLogo, renderInsightCardToCanvas } from "../lib/shareCard.js";
import Modal from "./Modal.jsx";
import SegmentedTabs from "./SegmentedTabs.jsx";
import Icon from "./Icon.jsx";
import { useToast } from "./Toast.jsx";

function copyTextFallback(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand("copy");
  document.body.removeChild(ta);
  if (!ok) throw new Error("Copy failed");
}

function downloadBlob(blobOrContent, filename, mimeType) {
  const blob = blobOrContent instanceof Blob ? blobOrContent : new Blob([blobOrContent], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function printHtmlSafely(html) {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.opacity = "0";
  iframe.srcdoc = html;
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => iframe.remove(), 1200);
    }
  };
  document.body.appendChild(iframe);
}

/**
 * Compact ghost button placed in Dashboard and Reports chart/insight card headers.
 */
export function ShareCardButton({
  onClick,
  label = "Share",
  ariaLabel = "Share card image",
  compact = false,
  className = "",
}) {
  return (
    <button
      type="button"
      className={`share-card-btn no-print${compact ? " share-card-btn--compact" : ""}${className ? ` ${className}` : ""}`}
      aria-label={ariaLabel}
      title={ariaLabel}
      onClick={onClick}
    >
      <Icon name="share" size={14} />
      {!compact && <span>{label}</span>}
    </button>
  );
}

/**
 * Reusable Share & Export modal for Dashboard and Reports chart/insight cards.
 * Generates branded high-DPI PNG share cards completely offline, plus Text Summary,
 * WhatsApp sharing, .txt export, and safe hidden-iframe Print/PDF.
 */
export default function InsightShareModal({ open, card, onClose }) {
  const toast = useToast();
  const canvasRef = useRef(null);
  const [nowAnchor] = useState(() => new Date());
  const [format, setFormat] = useState("card"); // "card" | "txt"
  const [cardTheme, setCardTheme] = useState("royal"); // "royal" | "light"
  const [redact, setRedact] = useState(true);
  const [imgBusy, setImgBusy] = useState(false);
  const [logoReady, setLogoReady] = useState(false);

  useEffect(() => {
    let active = true;
    loadOfficialBrandLogo().then(() => {
      if (active) setLogoReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const safeCard = card || {};
  const {
    eyebrow = "Financial Insight",
    title = "Insight Summary",
    subtitle = "",
    workspaceName = "Personal",
    periodLabel = "",
    metrics = [],
    bars = [],
    chartSeries = [],
    chartMode = "bar",
    seriesLabels = ["Income", "Expenses"],
    bullets = [],
  } = safeCard;

  const summaryText = useMemo(
    () =>
      formatInsightSummaryText({
        eyebrow,
        title,
        subtitle,
        workspaceName,
        periodLabel,
        metrics,
        bars,
        chartSeries,
        seriesLabels,
        bullets,
        redact,
        now: nowAnchor,
      }),
    [eyebrow, title, subtitle, workspaceName, periodLabel, metrics, bars, chartSeries, seriesLabels, bullets, redact, nowAnchor]
  );

  useEffect(() => {
    if (!open || !card || format !== "card" || !canvasRef.current) return;
    renderInsightCardToCanvas(canvasRef.current, {
      eyebrow,
      title,
      subtitle,
      workspaceName,
      periodLabel,
      metrics,
      bars,
      chartSeries,
      chartMode,
      seriesLabels,
      bullets,
      redact,
      variant: cardTheme,
      now: nowAnchor,
    });
  }, [
    open,
    card,
    format,
    eyebrow,
    title,
    subtitle,
    workspaceName,
    periodLabel,
    metrics,
    bars,
    chartSeries,
    chartMode,
    seriesLabels,
    bullets,
    redact,
    cardTheme,
    nowAnchor,
    logoReady,
  ]);

  const waUrl = useMemo(() => buildWhatsAppShareUrl(summaryText), [summaryText]);
  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  async function buildCardBlob() {
    if (!canvasRef.current) {
      const offscreen = document.createElement("canvas");
      renderInsightCardToCanvas(offscreen, {
        eyebrow,
        title,
        subtitle,
        workspaceName,
        periodLabel,
        metrics,
        bars,
        chartSeries,
        chartMode,
        seriesLabels,
        bullets,
        redact,
        variant: cardTheme,
        now: nowAnchor,
      });
      return canvasToPngBlob(offscreen);
    }
    return canvasToPngBlob(canvasRef.current);
  }

  async function handleDownloadImage() {
    if (imgBusy) return;
    setImgBusy(true);
    try {
      const blob = await buildCardBlob();
      const filename = buildExportFilename({ title: `${title}-card`, ext: "png", now: nowAnchor });
      downloadBlob(blob, filename, "image/png");
      toast.success(`Saved ${filename}`);
    } catch {
      toast.error("Could not export share card image.");
    } finally {
      setImgBusy(false);
    }
  }

  async function handleCopyImage() {
    if (imgBusy) return;
    setImgBusy(true);
    try {
      const blob = await buildCardBlob();
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        toast.success("Share card image copied");
      } else {
        const filename = buildExportFilename({ title: `${title}-card`, ext: "png", now: nowAnchor });
        downloadBlob(blob, filename, "image/png");
        toast.info("Browser doesn't allow copying images — downloaded PNG instead.");
      }
    } catch {
      toast.info("Could not copy image directly — use Download PNG.");
    } finally {
      setImgBusy(false);
    }
  }

  async function handleCopyText() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summaryText);
      } else {
        copyTextFallback(summaryText);
      }
      toast.success("Summary copied to clipboard");
    } catch {
      try {
        copyTextFallback(summaryText);
        toast.success("Summary copied to clipboard");
      } catch {
        toast.error("Could not copy text on this browser.");
      }
    }
  }

  async function handleNativeShare() {
    try {
      if (format === "card") {
        const blob = await buildCardBlob();
        const filename = buildExportFilename({ title: `${title}-card`, ext: "png", now: nowAnchor });
        const file = new File([blob], filename, { type: "image/png" });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({
            files: [file],
            title,
            text: `Datamesolution Finance — ${title}`,
          });
          return;
        }
      }
      await navigator.share({ title, text: summaryText });
    } catch (err) {
      if (err?.name !== "AbortError") {
        toast.error("Share sheet could not be opened.");
      }
    }
  }

  function handleDownloadText() {
    const filename = buildExportFilename({ title, ext: "txt", now: nowAnchor });
    downloadBlob(summaryText, filename, "text/plain;charset=utf-8");
    toast.success(`Downloaded ${filename}`);
  }

  function handlePrintPdf() {
    const html = formatInsightPrintHtml({
      eyebrow,
      title,
      subtitle,
      workspaceName,
      periodLabel,
      metrics,
      bars,
      bullets,
      redact,
      now: nowAnchor,
    });
    printHtmlSafely(html);
  }

  return (
    <Modal
      open={Boolean(open && card)}
      size="wide"
      eyebrow={`${eyebrow} · ${workspaceName}`}
      title={`Share: ${title}`}
      onClose={onClose}
    >
      <div className="ai-share-controls">
        <label className="ai-share-privacy">
          <input
            type="checkbox"
            checked={redact}
            onChange={(e) => setRedact(e.target.checked)}
          />
          <div>
            <strong>Hide amounts &amp; contact details</strong>
            <small>Masks currency figures, emails, and phone numbers in the card and text export.</small>
          </div>
        </label>

        <SegmentedTabs
          label="Share format"
          value={format}
          onChange={setFormat}
          options={[
            ["card", "Image Card"],
            ["txt", "Text Summary"],
          ]}
        />
      </div>

      {format === "card" ? (
        <div className="ai-share-card-stage">
          <div className="ai-share-card-toolbar">
            <span className="muted" style={{ fontSize: "0.78rem" }}>Card style</span>
            <div className="ai-share-theme-pills" role="radiogroup" aria-label="Share card theme">
              <button
                type="button"
                role="radio"
                aria-checked={cardTheme === "royal"}
                className={`chip ${cardTheme === "royal" ? "chip--active" : ""}`}
                onClick={() => setCardTheme("royal")}
              >
                Royal Dark
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={cardTheme === "light"}
                className={`chip ${cardTheme === "light" ? "chip--active" : ""}`}
                onClick={() => setCardTheme("light")}
              >
                Clean Light
              </button>
            </div>
          </div>
          <div className="ai-share-canvas-wrap">
            <canvas ref={canvasRef} className="ai-share-canvas" aria-label="Branded insight share card preview" />
          </div>
        </div>
      ) : (
        <pre className="ai-share-preview" aria-label="Insight export preview">
          {summaryText}
        </pre>
      )}

      <div className="ai-share-actions">
        {format === "card" ? (
          <>
            <button type="button" className="btn btn--primary" disabled={imgBusy} onClick={handleDownloadImage}>
              <Icon name="download" size={16} /> {imgBusy ? "Preparing…" : "Download PNG"}
            </button>
            <button type="button" className="btn btn--ghost" disabled={imgBusy} onClick={handleCopyImage}>
              <Icon name="copy" size={16} /> Copy Image
            </button>
          </>
        ) : (
          <button type="button" className="btn btn--primary" onClick={handleCopyText}>
            <Icon name="copy" size={16} /> Copy Summary
          </button>
        )}

        {canNativeShare && (
          <button type="button" className="btn btn--ghost" onClick={handleNativeShare}>
            <Icon name="share" size={16} /> {format === "card" ? "Share Image…" : "Share…"}
          </button>
        )}

        <a
          className="btn btn--ghost"
          href={waUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Icon name="whatsapp" size={16} /> WhatsApp
        </a>

        <button type="button" className="btn btn--ghost" onClick={handleDownloadText}>
          <Icon name="download" size={16} /> .txt
        </button>

        <button type="button" className="btn btn--ghost" onClick={handlePrintPdf}>
          <Icon name="printer" size={16} /> Print / PDF
        </button>
      </div>

      <p className="muted" style={{ fontSize: "0.78rem", margin: 0 }}>
        Share cards are rendered privately on your device — no public link is created and your ledger stays private.
      </p>
    </Modal>
  );
}
