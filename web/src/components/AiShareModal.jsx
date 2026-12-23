import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildExportFilename,
  buildWhatsAppShareUrl,
  formatConversationMarkdown,
  formatConversationPlainText,
  formatConversationPrintHtml,
  formatSingleMessageShare,
} from "../../../shared/aiExport.js";
import { canvasToPngBlob, renderShareCardToCanvas } from "../lib/shareCard.js";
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
 * Privacy-aware Share & Export sheet for full AI Coach threads or individual messages.
 * Supports Branded Share Card (PNG image download / copy / native share),
 * Plain Text, Markdown, WhatsApp, .txt, .md, and safe iframe Print/PDF (no window.open).
 */
export default function AiShareModal({
  open,
  title = "AI Conversation",
  workspaceName = "Personal",
  messages = [],
  singleMessage = null,
  onClose,
}) {
  const toast = useToast();
  const canvasRef = useRef(null);
  const [nowAnchor] = useState(() => new Date());
  const [format, setFormat] = useState("card"); // "card" | "txt" | "md"
  const [cardTheme, setCardTheme] = useState("royal"); // "royal" | "light"
  const [redact, setRedact] = useState(true);
  const [imgBusy, setImgBusy] = useState(false);

  const isSingle = Boolean(singleMessage);
  const cleanMessages = useMemo(
    () => (singleMessage ? [singleMessage] : (messages || []).filter((m) => m.id !== "welcome" && m.id !== "ai-welcome")),
    [messages, singleMessage]
  );

  const plainText = useMemo(() => {
    if (isSingle) {
      return formatSingleMessageShare({
        text: singleMessage.text ?? singleMessage.content,
        engine: singleMessage.engine,
        createdAt: singleMessage.createdAt,
        workspaceName,
        redact,
        now: nowAnchor,
      });
    }
    return formatConversationPlainText({
      title,
      workspaceName,
      messages: cleanMessages,
      redact,
      now: nowAnchor,
    });
  }, [isSingle, singleMessage, title, workspaceName, cleanMessages, redact, nowAnchor]);

  const markdownText = useMemo(
    () =>
      formatConversationMarkdown({
        title: isSingle ? "AI Coach Insight" : title,
        workspaceName,
        messages: cleanMessages,
        redact,
        now: nowAnchor,
      }),
    [isSingle, title, workspaceName, cleanMessages, redact, nowAnchor]
  );

  // Re-render branded PNG preview card whenever content, privacy toggle, or theme changes
  useEffect(() => {
    if (!open || format !== "card" || !canvasRef.current) return;
    renderShareCardToCanvas(canvasRef.current, {
      title: isSingle ? "AI Coach Insight" : title,
      workspaceName,
      messages: cleanMessages,
      redact,
      variant: cardTheme,
      now: nowAnchor,
    });
  }, [open, format, isSingle, title, workspaceName, cleanMessages, redact, cardTheme, nowAnchor]);

  const previewText = format === "md" ? markdownText : plainText;
  const waUrl = useMemo(() => buildWhatsAppShareUrl(plainText), [plainText]);
  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  async function buildCardBlob() {
    if (!canvasRef.current) {
      const offscreen = document.createElement("canvas");
      renderShareCardToCanvas(offscreen, {
        title: isSingle ? "AI Coach Insight" : title,
        workspaceName,
        messages: cleanMessages,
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
      const filename = buildExportFilename({
        title: isSingle ? "ai-card" : `${title}-card`,
        ext: "png",
        now: nowAnchor,
      });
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
        const filename = buildExportFilename({
          title: isSingle ? "ai-card" : `${title}-card`,
          ext: "png",
          now: nowAnchor,
        });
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
        await navigator.clipboard.writeText(previewText);
      } else {
        copyTextFallback(previewText);
      }
      toast.success(format === "md" ? "Markdown copied to clipboard" : "Copied to clipboard");
    } catch {
      try {
        copyTextFallback(previewText);
        toast.success("Copied to clipboard");
      } catch {
        toast.error("Could not copy text on this browser.");
      }
    }
  }

  async function handleNativeShare() {
    try {
      if (format === "card") {
        const blob = await buildCardBlob();
        const filename = buildExportFilename({
          title: isSingle ? "ai-card" : `${title}-card`,
          ext: "png",
          now: nowAnchor,
        });
        const file = new File([blob], filename, { type: "image/png" });
        if (navigator.canShare?.({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: isSingle ? "Datamesolution AI Insight" : title,
            text: "Shared from Datamesolution Finance",
          });
          return;
        }
      }
      await navigator.share({
        title: isSingle ? "Datamesolution AI Insight" : title,
        text: plainText,
      });
    } catch (err) {
      if (err?.name !== "AbortError") {
        toast.error("Share sheet could not be opened.");
      }
    }
  }

  function handleDownloadText(ext) {
    const content = ext === "md" ? markdownText : plainText;
    const mime = ext === "md" ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8";
    const filename = buildExportFilename({
      title: isSingle ? "ai-insight" : title,
      ext,
      now: nowAnchor,
    });
    downloadBlob(content, filename, mime);
    toast.success(`Downloaded ${filename}`);
  }

  function handlePrintPdf() {
    const html = formatConversationPrintHtml({
      title: isSingle ? "AI Coach Insight" : title,
      workspaceName,
      messages: cleanMessages,
      redact,
      now: nowAnchor,
    });
    printHtmlSafely(html);
  }

  return (
    <Modal
      open={open}
      size="wide"
      eyebrow={`Export & Share · ${workspaceName}`}
      title={isSingle ? "Share AI Insight" : "Share & Export Conversation"}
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
            <small>Masks currency values, emails, and phone numbers in the card and export.</small>
          </div>
        </label>

        <SegmentedTabs
          label="Share format"
          value={format}
          onChange={setFormat}
          options={[
            ["card", "Image Card"],
            ["txt", "Plain Text"],
            ["md", "Markdown"],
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
            <canvas ref={canvasRef} className="ai-share-canvas" aria-label="Branded share card preview" />
          </div>
        </div>
      ) : (
        <pre className="ai-share-preview" aria-label="Export preview">
          {previewText}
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
            <Icon name="copy" size={16} /> Copy {format === "md" ? "Markdown" : "Text"}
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

        <button type="button" className="btn btn--ghost" onClick={() => handleDownloadText("txt")}>
          <Icon name="download" size={16} /> .txt
        </button>

        <button type="button" className="btn btn--ghost" onClick={() => handleDownloadText("md")}>
          <Icon name="download" size={16} /> .md
        </button>

        <button type="button" className="btn btn--ghost" onClick={handlePrintPdf}>
          <Icon name="printer" size={16} /> Print / PDF
        </button>
      </div>

      <p className="muted" style={{ fontSize: "0.78rem", margin: 0 }}>
        Share cards and exports are generated privately on your device — no public link is created and your ledger remains private.
      </p>
    </Modal>
  );
}
