// High-DPI HTML5 Canvas renderer for branded Datamesolution Finance share cards (PNG).
// Works 100% offline with zero external dependencies and zero DOM/CORS tainting.
import { redactSensitiveText } from "../../../shared/aiExport.js";

const CARD_WIDTH = 1080;
const PADDING = 72;
const INNER_W = CARD_WIDTH - PADDING * 2;
const FONT_DISPLAY = '"Plus Jakarta Sans", "DM Sans", system-ui, -apple-system, sans-serif';
const FONT_BODY = '"DM Sans", system-ui, -apple-system, sans-serif';

let _officialLogoPromise = null;
let _officialLogoImg = null;

/**
 * Loads the official Datamesolution Finance logo asset (/brand/datame-logo-1024.png)
 * so every share card uses the authentic brand mark with the DATAME wordmark.
 */
export function loadOfficialBrandLogo() {
  if (_officialLogoImg) return Promise.resolve(_officialLogoImg);
  if (typeof Image === "undefined") return Promise.resolve(null);
  if (_officialLogoPromise) return _officialLogoPromise;
  _officialLogoPromise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      _officialLogoImg = img;
      resolve(img);
    };
    img.onerror = () => resolve(null);
    img.src = "/brand/datame-logo-1024.png";
  });
  return _officialLogoPromise;
}

function drawOfficialLogoBadge(ctx, x, y, size) {
  roundRect(ctx, x, y, size, size, Math.round(size * 0.22));
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  if (_officialLogoImg && _officialLogoImg.complete && _officialLogoImg.naturalWidth > 0) {
    ctx.save();
    roundRect(ctx, x + 2, y + 2, size - 4, size - 4, Math.round(size * 0.2));
    ctx.clip();
    ctx.drawImage(_officialLogoImg, x + 2, y + 2, size - 4, size - 4);
    ctx.restore();
    return;
  }
  ctx.strokeStyle = "rgba(15, 23, 42, 0.16)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = "#0f172a";
  ctx.font = `800 ${Math.round(size * 0.4)}px ${FONT_DISPLAY}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillText("DF", x + size / 2, y + size / 2 + 1);
}

const THEMES = {
  royal: {
    bgStart: "#141c2e",
    bgMid: "#222456",
    bgEnd: "#393185",
    glowA: "rgba(245, 184, 0, 0.22)",
    glowB: "rgba(37, 99, 235, 0.28)",
    text: "#f8fafc",
    textMuted: "#cbd5e1",
    eyebrow: "#f5b800",
    divider: "rgba(255, 255, 255, 0.14)",
    badgeBg: "rgba(245, 184, 0, 0.16)",
    badgeBorder: "rgba(245, 184, 0, 0.42)",
    badgeText: "#fde68a",
    aiBubbleBg: "rgba(255, 255, 255, 0.10)",
    aiBubbleBorder: "rgba(255, 255, 255, 0.16)",
    aiMeta: "#fde68a",
    userBubbleBg: "rgba(37, 99, 235, 0.32)",
    userBubbleBorder: "rgba(96, 165, 250, 0.42)",
    userMeta: "#bfdbfe",
    footerBg: "rgba(15, 23, 42, 0.38)",
  },
  light: {
    bgStart: "#f8fafc",
    bgMid: "#f1f0fa",
    bgEnd: "#e9e7f5",
    glowA: "rgba(57, 49, 133, 0.10)",
    glowB: "rgba(245, 184, 0, 0.16)",
    text: "#172033",
    textMuted: "#475569",
    eyebrow: "#393185",
    divider: "rgba(23, 32, 51, 0.10)",
    badgeBg: "rgba(57, 49, 133, 0.10)",
    badgeBorder: "rgba(57, 49, 133, 0.25)",
    badgeText: "#393185",
    aiBubbleBg: "#ffffff",
    aiBubbleBorder: "rgba(57, 49, 133, 0.14)",
    aiMeta: "#393185",
    userBubbleBg: "#393185",
    userBubbleBorder: "#393185",
    userMeta: "#fde68a",
    userText: "#ffffff",
    footerBg: "rgba(255, 255, 255, 0.72)",
  },
};

function roundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function wrapText(ctx, text, maxWidth, maxLines = 18) {
  const paragraphs = String(text || "").split(/\r?\n/);
  const lines = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      if (lines.length && lines[lines.length - 1] !== "") lines.push("");
      continue;
    }
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
        if (lines.length >= maxLines) break;
      }
    }
    if (lines.length < maxLines) lines.push(current);
    if (lines.length >= maxLines) break;
  }
  if (lines.length === maxLines && paragraphs.join(" ").length > lines.join(" ").length + 4) {
    const last = lines[lines.length - 1].replace(/[.,;:!?]*$/, "");
    lines[lines.length - 1] = `${last}…`;
  }
  return lines;
}

/**
 * Renders a crisp branded share card onto a canvas element and returns its dimensions.
 */
export function renderShareCardToCanvas(
  canvas,
  {
    title = "AI Coach Insight",
    workspaceName = "Personal",
    messages = [],
    redact = true,
    variant = "royal", // "royal" | "light"
    now = new Date(),
  } = {}
) {
  const t = THEMES[variant] || THEMES.royal;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { width: CARD_WIDTH, height: 800 };

  const safeText = (s) => (redact ? redactSensitiveText(String(s || "").trim()) : String(s || "").trim());
  const cleanTitle = safeText(title || "AI Coach Insight").slice(0, 84);
  const dateLabel = now.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

  // Measure layout cleanly before allocating final canvas height
  const list = (messages || [])
    .filter((m) => m && String(m.text ?? m.content ?? "").trim())
    .slice(0, 6);
  const isTruncated = (messages || []).filter((m) => m && String(m.text ?? m.content ?? "").trim()).length > 6;

  ctx.font = `700 44px ${FONT_DISPLAY}`;
  const titleLines = wrapText(ctx, cleanTitle, INNER_W, 2);

  const bubblePadX = 34;
  const bubblePadY = 26;
  const bubbleMaxW = list.length === 1 ? INNER_W : Math.round(INNER_W * 0.88);
  const textMaxW = bubbleMaxW - bubblePadX * 2;
  const lineH = list.length === 1 ? 46 : 38;
  const bodyFont = list.length === 1 ? `500 31px ${FONT_BODY}` : `500 26px ${FONT_BODY}`;
  const maxLinesPerMsg = list.length === 1 ? 16 : 6;

  const measured = list.map((m) => {
    const isUser = m.role === "user";
    ctx.font = bodyFont;
    const lines = wrapText(ctx, safeText(m.text ?? m.content), textMaxW, maxLinesPerMsg);
    const metaLabel = isUser
      ? "You"
      : `AI Coach${m.engine ? ` · ${m.engine}` : ""}`;
    const boxH = bubblePadY * 2 + 30 + lines.length * lineH;
    return { isUser, metaLabel, lines, boxH };
  });

  const headerTop = PADDING + 74;
  const titleTop = headerTop + 44;
  const titleBlockH = titleLines.length * 54;
  const bodyStart = titleTop + titleBlockH + 46;
  const messagesH =
    measured.reduce((sum, m) => sum + m.boxH, 0) +
    Math.max(0, measured.length - 1) * 22 +
    (isTruncated ? 44 : 0);
  const footerH = 112;
  const totalH = Math.max(760, Math.min(1820, bodyStart + messagesH + 64 + footerH));

  canvas.width = CARD_WIDTH;
  canvas.height = totalH;

  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, CARD_WIDTH, totalH);
  grad.addColorStop(0, t.bgStart);
  grad.addColorStop(0.55, t.bgMid);
  grad.addColorStop(1, t.bgEnd);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CARD_WIDTH, totalH);

  // Subtle decorative glow orbs
  const orbA = ctx.createRadialGradient(CARD_WIDTH - 100, 90, 20, CARD_WIDTH - 100, 90, 420);
  orbA.addColorStop(0, t.glowA);
  orbA.addColorStop(1, "transparent");
  ctx.fillStyle = orbA;
  ctx.fillRect(0, 0, CARD_WIDTH, totalH);

  const orbB = ctx.createRadialGradient(80, totalH - 180, 20, 80, totalH - 180, 480);
  orbB.addColorStop(0, t.glowB);
  orbB.addColorStop(1, "transparent");
  ctx.fillStyle = orbB;
  ctx.fillRect(0, 0, CARD_WIDTH, totalH);

  // Subtle geometric arc accent
  ctx.strokeStyle = t.divider;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(CARD_WIDTH - 40, 40, 230, Math.PI * 0.5, Math.PI * 1.15);
  ctx.stroke();

  // Official Datamesolution Finance logo lockup
  drawOfficialLogoBadge(ctx, PADDING, PADDING, 56);

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = t.text;
  ctx.font = `700 24px ${FONT_DISPLAY}`;
  ctx.fillText("Datamesolution Finance", PADDING + 72, PADDING + 20);
  ctx.fillStyle = t.textMuted;
  ctx.font = `500 18px ${FONT_BODY}`;
  ctx.fillText("AI Financial Assistant", PADDING + 72, PADDING + 45);

  // Right-side workspace pill (+ privacy pill if redacted)
  ctx.font = `700 18px ${FONT_BODY}`;
  const wsPillText = workspaceName;
  const wsW = ctx.measureText(wsPillText).width + 32;
  const wsX = CARD_WIDTH - PADDING - wsW;
  roundRect(ctx, wsX, PADDING + 6, wsW, 40, 20);
  ctx.fillStyle = t.badgeBg;
  ctx.fill();
  ctx.strokeStyle = t.badgeBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = t.badgeText;
  ctx.textAlign = "center";
  ctx.fillText(wsPillText, wsX + wsW / 2, PADDING + 27);

  // Eyebrow & date
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = t.eyebrow;
  ctx.font = `700 19px ${FONT_BODY}`;
  ctx.fillText(
    redact ? `SHARED INSIGHT  ·  ${dateLabel.toUpperCase()}  ·  AMOUNTS MASKED` : `SHARED INSIGHT  ·  ${dateLabel.toUpperCase()}`,
    PADDING,
    headerTop
  );

  // Card title
  ctx.fillStyle = t.text;
  ctx.font = `700 44px ${FONT_DISPLAY}`;
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, PADDING, titleTop + idx * 54);
  });

  // Hairline divider
  ctx.fillStyle = t.divider;
  ctx.fillRect(PADDING, bodyStart - 22, INNER_W, 2);

  // Messages
  let curY = bodyStart;
  for (const m of measured) {
    const x = m.isUser && list.length > 1 ? CARD_WIDTH - PADDING - bubbleMaxW : PADDING;
    roundRect(ctx, x, curY, bubbleMaxW, m.boxH, 22);
    ctx.fillStyle = m.isUser ? t.userBubbleBg : t.aiBubbleBg;
    ctx.fill();
    ctx.strokeStyle = m.isUser ? t.userBubbleBorder : t.aiBubbleBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Accent bar on single insight card
    if (list.length === 1 && !m.isUser) {
      roundRect(ctx, x + 2, curY + 20, 6, m.boxH - 40, 3);
      ctx.fillStyle = "#f5b800";
      ctx.fill();
    }

    ctx.fillStyle = m.isUser ? t.userMeta : t.aiMeta;
    ctx.font = `700 18px ${FONT_BODY}`;
    ctx.fillText(m.metaLabel, x + bubblePadX, curY + bubblePadY - 2);

    ctx.fillStyle = m.isUser && t.userText ? t.userText : t.text;
    ctx.font = bodyFont;
    m.lines.forEach((line, i) => {
      ctx.fillText(line, x + bubblePadX, curY + bubblePadY + 30 + i * lineH);
    });

    curY += m.boxH + 22;
  }

  if (isTruncated) {
    ctx.fillStyle = t.textMuted;
    ctx.font = `500 20px ${FONT_BODY}`;
    ctx.textAlign = "center";
    ctx.fillText("Showing first 6 messages · export text or PDF for full thread", CARD_WIDTH / 2, curY);
  }

  // Footer strip
  const fy = totalH - footerH;
  ctx.fillStyle = t.footerBg;
  ctx.fillRect(0, fy, CARD_WIDTH, footerH);
  ctx.fillStyle = t.divider;
  ctx.fillRect(0, fy, CARD_WIDTH, 1.5);

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = t.text;
  ctx.font = `700 21px ${FONT_DISPLAY}`;
  ctx.fillText("Datamesolution Technologies", PADDING, fy + footerH / 2 - 12);
  ctx.fillStyle = t.textMuted;
  ctx.font = `500 18px ${FONT_BODY}`;
  ctx.fillText("Smart personal & business finance · datamesolution.ng", PADDING, fy + footerH / 2 + 16);

  // Right watermark dot accent
  ctx.textAlign = "right";
  ctx.fillStyle = t.eyebrow;
  ctx.font = `700 18px ${FONT_BODY}`;
  ctx.fillText("AI SUMMARY CARD", CARD_WIDTH - PADDING, fy + footerH / 2);

  return { width: CARD_WIDTH, height: totalH };
}

function drawCardBackdrop(ctx, t, totalH) {
  const grad = ctx.createLinearGradient(0, 0, CARD_WIDTH, totalH);
  grad.addColorStop(0, t.bgStart);
  grad.addColorStop(0.55, t.bgMid);
  grad.addColorStop(1, t.bgEnd);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CARD_WIDTH, totalH);

  const orbA = ctx.createRadialGradient(CARD_WIDTH - 100, 90, 20, CARD_WIDTH - 100, 90, 420);
  orbA.addColorStop(0, t.glowA);
  orbA.addColorStop(1, "transparent");
  ctx.fillStyle = orbA;
  ctx.fillRect(0, 0, CARD_WIDTH, totalH);

  const orbB = ctx.createRadialGradient(80, totalH - 180, 20, 80, totalH - 180, 480);
  orbB.addColorStop(0, t.glowB);
  orbB.addColorStop(1, "transparent");
  ctx.fillStyle = orbB;
  ctx.fillRect(0, 0, CARD_WIDTH, totalH);

  ctx.strokeStyle = t.divider;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(CARD_WIDTH - 40, 40, 230, Math.PI * 0.5, Math.PI * 1.15);
  ctx.stroke();
}

function drawCardChrome(ctx, t, { subBrand, workspaceName, totalH, footerH, footerRightLabel }) {
  drawOfficialLogoBadge(ctx, PADDING, PADDING, 56);

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = t.text;
  ctx.font = `700 24px ${FONT_DISPLAY}`;
  ctx.fillText("Datamesolution Finance", PADDING + 72, PADDING + 20);
  ctx.fillStyle = t.textMuted;
  ctx.font = `500 18px ${FONT_BODY}`;
  ctx.fillText(subBrand, PADDING + 72, PADDING + 45);

  ctx.font = `700 18px ${FONT_BODY}`;
  const wsPillText = String(workspaceName || "Personal").slice(0, 28);
  const wsW = ctx.measureText(wsPillText).width + 32;
  const wsX = CARD_WIDTH - PADDING - wsW;
  roundRect(ctx, wsX, PADDING + 6, wsW, 40, 20);
  ctx.fillStyle = t.badgeBg;
  ctx.fill();
  ctx.strokeStyle = t.badgeBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = t.badgeText;
  ctx.textAlign = "center";
  ctx.fillText(wsPillText, wsX + wsW / 2, PADDING + 27);

  const fy = totalH - footerH;
  ctx.fillStyle = t.footerBg;
  ctx.fillRect(0, fy, CARD_WIDTH, footerH);
  ctx.fillStyle = t.divider;
  ctx.fillRect(0, fy, CARD_WIDTH, 1.5);

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = t.text;
  ctx.font = `700 21px ${FONT_DISPLAY}`;
  ctx.fillText("Datamesolution Technologies", PADDING, fy + footerH / 2 - 12);
  ctx.fillStyle = t.textMuted;
  ctx.font = `500 18px ${FONT_BODY}`;
  ctx.fillText("Smart personal & business finance · datamesolution.ng", PADDING, fy + footerH / 2 + 16);

  ctx.textAlign = "right";
  ctx.fillStyle = t.eyebrow;
  ctx.font = `700 18px ${FONT_BODY}`;
  ctx.fillText(footerRightLabel, CARD_WIDTH - PADDING, fy + footerH / 2);
}

function toneColor(tone, variant) {
  const isLight = variant === "light";
  if (tone === "pos" || tone === "good") return isLight ? "#15803d" : "#4ade80";
  if (tone === "neg" || tone === "danger") return isLight ? "#dc2626" : "#f87171";
  if (tone === "warn") return isLight ? "#b45309" : "#fbbf24";
  return isLight ? "#172033" : "#f8fafc";
}

function normalizeCardBullet(item) {
  if (item == null) return null;
  if (typeof item === "string") {
    const detail = item.trim();
    return detail ? { title: "", detail, tone: "info" } : null;
  }
  const title = String(item.title ?? "").trim();
  const detail = String(item.detail ?? item.body ?? item.text ?? "").trim();
  if (!title && !detail) return null;
  return { title, detail, tone: item.tone || "info" };
}

/**
 * Renders a branded Datamesolution Finance insight/chart PNG card onto a canvas.
 * Supports KPI metric tiles, grouped bar charts, line/area forecast charts,
 * horizontal breakdown bars, and structured highlight bullets.
 */
export function renderInsightCardToCanvas(
  canvas,
  {
    eyebrow = "FINANCIAL INSIGHT",
    title = "Financial Overview",
    subtitle = "",
    workspaceName = "Personal",
    periodLabel = "",
    metrics = [],
    bars = [],
    chartSeries = [],
    chartMode = "bar", // "bar" | "line"
    seriesLabels = ["Income", "Expenses"],
    bullets = [],
    redact = true,
    variant = "royal",
    now = new Date(),
  } = {}
) {
  const t = THEMES[variant] || THEMES.royal;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { width: CARD_WIDTH, height: 800 };

  const safeText = (s) => (redact ? redactSensitiveText(String(s ?? "").trim()) : String(s ?? "").trim());
  const dateLabel = now.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  const cleanTitle = safeText(title || "Financial Overview").slice(0, 88);
  const cleanSubtitle = safeText(subtitle || "").slice(0, 140);

  const cleanMetrics = (metrics || []).filter((m) => m && m.label && m.value != null).slice(0, 4);
  const cleanBars = (bars || []).filter((b) => b && b.label).slice(0, 6);
  const cleanSeries = (chartSeries || []).filter((p) => p && p.label != null).slice(0, 32);
  const cleanBullets = (bullets || []).map(normalizeCardBullet).filter(Boolean).slice(0, 6);

  // Measure header
  ctx.font = `700 44px ${FONT_DISPLAY}`;
  const titleLines = wrapText(ctx, cleanTitle, INNER_W, 2);
  ctx.font = `500 22px ${FONT_BODY}`;
  const subtitleLines = cleanSubtitle ? wrapText(ctx, cleanSubtitle, INNER_W, 2) : [];

  const headerTop = PADDING + 78;
  const titleTop = headerTop + 40;
  const titleBlockH = titleLines.length * 54;
  const subBlockH = subtitleLines.length ? subtitleLines.length * 32 + 8 : 0;
  const bodyStart = titleTop + titleBlockH + subBlockH + 42;

  // Measure sections
  const metricCols = cleanMetrics.length === 3 ? 3 : 2;
  const metricRows = cleanMetrics.length ? Math.ceil(cleanMetrics.length / metricCols) : 0;
  const metricTileH = 120;
  const metricGap = 18;
  const metricsH = metricRows ? metricRows * metricTileH + (metricRows - 1) * metricGap + 30 : 0;

  const hasChart = cleanSeries.length > 0;
  const chartBoxH = hasChart ? 290 : 0;
  const chartH = hasChart ? chartBoxH + 30 : 0;

  const barRowH = 66;
  const barsH = cleanBars.length ? 36 + cleanBars.length * barRowH + 22 : 0;

  const measuredBullets = cleanBullets.map((b) => {
    const lineText = b.title && b.detail ? `${safeText(b.title)} — ${safeText(b.detail)}` : safeText(b.title || b.detail);
    ctx.font = `500 23px ${FONT_BODY}`;
    const lines = wrapText(ctx, lineText, INNER_W - 60, 4);
    const boxH = 30 + lines.length * 33;
    return { tone: b.tone, lines, boxH };
  });
  const bulletsH = measuredBullets.length
    ? measuredBullets.reduce((s, b) => s + b.boxH, 0) + Math.max(0, measuredBullets.length - 1) * 14 + 26
    : 0;

  const footerH = 112;
  const contentH = metricsH + chartH + barsH + bulletsH;
  const totalH = Math.max(760, Math.min(1980, bodyStart + Math.max(120, contentH) + 34 + footerH));

  canvas.width = CARD_WIDTH;
  canvas.height = totalH;

  drawCardBackdrop(ctx, t, totalH);

  // Eyebrow + period + privacy status
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = t.eyebrow;
  ctx.font = `700 18px ${FONT_BODY}`;
  const eyebrowParts = [
    safeText(eyebrow).toUpperCase(),
    periodLabel ? safeText(periodLabel).toUpperCase() : dateLabel.toUpperCase(),
    redact ? "AMOUNTS MASKED" : null,
  ].filter(Boolean);
  ctx.fillText(eyebrowParts.join("  ·  "), PADDING, headerTop);

  // Title
  ctx.fillStyle = t.text;
  ctx.font = `700 44px ${FONT_DISPLAY}`;
  titleLines.forEach((line, idx) => ctx.fillText(line, PADDING, titleTop + idx * 54));

  // Subtitle
  if (subtitleLines.length) {
    ctx.fillStyle = t.textMuted;
    ctx.font = `500 22px ${FONT_BODY}`;
    subtitleLines.forEach((line, idx) => ctx.fillText(line, PADDING, titleTop + titleBlockH + 4 + idx * 32));
  }

  // Divider
  ctx.fillStyle = t.divider;
  ctx.fillRect(PADDING, bodyStart - 22, INNER_W, 2);

  let curY = bodyStart;

  // 1) KPI Metric Tiles
  if (cleanMetrics.length) {
    const tileW = (INNER_W - metricGap * (metricCols - 1)) / metricCols;
    cleanMetrics.forEach((m, idx) => {
      const col = idx % metricCols;
      const row = Math.floor(idx / metricCols);
      const tx = PADDING + col * (tileW + metricGap);
      const ty = curY + row * (metricTileH + metricGap);

      roundRect(ctx, tx, ty, tileW, metricTileH, 18);
      ctx.fillStyle = t.aiBubbleBg;
      ctx.fill();
      ctx.strokeStyle = t.aiBubbleBorder;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = t.textMuted;
      ctx.font = `600 18px ${FONT_BODY}`;
      const labelLines = wrapText(ctx, safeText(m.label).toUpperCase(), tileW - 44, 1);
      ctx.fillText(labelLines[0] || "", tx + 22, ty + 22);

      ctx.fillStyle = toneColor(m.tone, variant);
      const valText = safeText(m.value);
      ctx.font = `800 ${valText.length > 15 ? 28 : 34}px ${FONT_DISPLAY}`;
      const valLines = wrapText(ctx, valText, tileW - 44, 1);
      ctx.fillText(valLines[0] || "", tx + 22, ty + 58);
    });
    curY += metricsH;
  }

  // 2) Chart Panel (grouped bars OR line/area forecast)
  if (hasChart) {
    roundRect(ctx, PADDING, curY, INNER_W, chartBoxH, 20);
    ctx.fillStyle = t.aiBubbleBg;
    ctx.fill();
    ctx.strokeStyle = t.aiBubbleBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const colorA = chartMode === "line" ? "#ef4444" : variant === "light" ? "#16a34a" : "#4ade80";
    const colorB = chartMode === "line" ? (variant === "light" ? "#393185" : "#f5b800") : variant === "light" ? "#dc2626" : "#f87171";

    // Legend row
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.font = `600 18px ${FONT_BODY}`;
    const lx = PADDING + 28;
    const ly = curY + 28;
    ctx.fillStyle = colorA;
    ctx.beginPath();
    ctx.arc(lx, ly, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = t.text;
    ctx.fillText(seriesLabels[0] || "Income", lx + 14, ly);

    const lx2 = lx + ctx.measureText(seriesLabels[0] || "Income").width + 44;
    ctx.fillStyle = colorB;
    ctx.beginPath();
    ctx.arc(lx2, ly, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = t.text;
    ctx.fillText(seriesLabels[1] || "Expenses", lx2 + 14, ly);

    // Plot area
    const plotX = PADDING + 28;
    const plotY = curY + 58;
    const plotW = INNER_W - 56;
    const plotH = chartBoxH - 102;
    const maxVal = Math.max(
      1,
      ...cleanSeries.map((p) => Math.max(Number(p.a) || 0, Number(p.b) || 0))
    );

    // Grid lines
    ctx.strokeStyle = t.divider;
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const gy = plotY + (plotH * i) / 3;
      ctx.beginPath();
      ctx.moveTo(plotX, gy);
      ctx.lineTo(plotX + plotW, gy);
      ctx.stroke();
    }

    if (chartMode === "line") {
      const n = cleanSeries.length;
      const xFor = (i) => plotX + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
      const yFor = (v) => plotY + plotH - (Math.max(0, Number(v) || 0) / maxVal) * plotH;

      // Actual line + fill
      const actualPts = cleanSeries
        .map((p, i) => (p.a != null ? { x: xFor(i), y: yFor(p.a) } : null))
        .filter(Boolean);
      if (actualPts.length > 0) {
        ctx.beginPath();
        ctx.moveTo(actualPts[0].x, plotY + plotH);
        actualPts.forEach((pt) => ctx.lineTo(pt.x, pt.y));
        ctx.lineTo(actualPts[actualPts.length - 1].x, plotY + plotH);
        ctx.closePath();
        const fillGrad = ctx.createLinearGradient(0, plotY, 0, plotY + plotH);
        fillGrad.addColorStop(0, "rgba(239, 68, 68, 0.28)");
        fillGrad.addColorStop(1, "rgba(239, 68, 68, 0.0)");
        ctx.fillStyle = fillGrad;
        ctx.fill();

        ctx.beginPath();
        actualPts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
        ctx.strokeStyle = colorA;
        ctx.lineWidth = 4;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.stroke();
      }

      // Projected dashed line
      const projPts = cleanSeries
        .map((p, i) => (p.b != null ? { x: xFor(i), y: yFor(p.b) } : null))
        .filter(Boolean);
      if (projPts.length > 1) {
        ctx.save();
        ctx.setLineDash([10, 8]);
        ctx.beginPath();
        projPts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)));
        ctx.strokeStyle = colorB;
        ctx.lineWidth = 4;
        ctx.lineCap = "round";
        ctx.stroke();
        ctx.restore();
      }

      // Sparse X labels
      ctx.fillStyle = t.textMuted;
      ctx.font = `500 16px ${FONT_BODY}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const step = Math.max(1, Math.ceil(n / 6));
      for (let i = 0; i < n; i += step) {
        ctx.fillText(String(cleanSeries[i].label), xFor(i), plotY + plotH + 10);
      }
      if ((n - 1) % step !== 0 && n > 1) {
        ctx.fillText(String(cleanSeries[n - 1].label), xFor(n - 1), plotY + plotH + 10);
      }
    } else {
      const n = cleanSeries.length;
      const slotW = plotW / n;
      const barW = Math.min(28, Math.max(8, slotW * 0.34));
      const gap = Math.max(4, Math.min(8, slotW * 0.08));

      cleanSeries.forEach((p, idx) => {
        const cx = plotX + slotW * idx + slotW / 2;
        const aH = (Math.max(0, Number(p.a) || 0) / maxVal) * (plotH - 6);
        const bH = (Math.max(0, Number(p.b) || 0) / maxVal) * (plotH - 6);

        if (aH > 1) {
          roundRect(ctx, cx - barW - gap / 2, plotY + plotH - aH, barW, aH, 5);
          ctx.fillStyle = colorA;
          ctx.fill();
        }
        if (bH > 1) {
          roundRect(ctx, cx + gap / 2, plotY + plotH - bH, barW, bH, 5);
          ctx.fillStyle = colorB;
          ctx.fill();
        }

        const labelEvery = n > 10 ? Math.ceil(n / 8) : 1;
        if (idx % labelEvery === 0 || idx === n - 1) {
          ctx.fillStyle = t.textMuted;
          ctx.font = `500 16px ${FONT_BODY}`;
          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          ctx.fillText(String(p.label).slice(0, 7), cx, plotY + plotH + 10);
        }
      });
    }

    curY += chartH;
  }

  // 3) Horizontal Breakdown / Progress Bars
  if (cleanBars.length) {
    const panelH = 26 + cleanBars.length * barRowH + 10;
    roundRect(ctx, PADDING, curY, INNER_W, panelH, 20);
    ctx.fillStyle = t.aiBubbleBg;
    ctx.fill();
    ctx.strokeStyle = t.aiBubbleBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    let by = curY + 24;
    for (const b of cleanBars) {
      const pct = Math.max(0, Math.min(100, Number(b.pct) || 0));
      const fillColor = b.color || (variant === "light" ? "#393185" : "#f5b800");
      ctx.textBaseline = "top";
      ctx.textAlign = "left";
      ctx.fillStyle = t.text;
      ctx.font = `600 22px ${FONT_BODY}`;
      const labelLines = wrapText(ctx, safeText(b.label), INNER_W * 0.58, 1);
      ctx.fillText(labelLines[0] || "", PADDING + 26, by);

      ctx.textAlign = "right";
      ctx.fillStyle = t.textMuted;
      ctx.font = `700 21px ${FONT_BODY}`;
      const rightLabel = [b.value != null ? safeText(b.value) : null, `${Math.round(pct)}%`].filter(Boolean).join("  ·  ");
      ctx.fillText(rightLabel, CARD_WIDTH - PADDING - 26, by);

      // Track & fill
      const trackY = by + 34;
      const trackW = INNER_W - 52;
      roundRect(ctx, PADDING + 26, trackY, trackW, 14, 7);
      ctx.fillStyle = t.divider;
      ctx.fill();

      if (pct > 0) {
        roundRect(ctx, PADDING + 26, trackY, Math.max(14, (trackW * pct) / 100), 14, 7);
        ctx.fillStyle = fillColor;
        ctx.fill();
      }
      by += barRowH;
    }
    curY += barsH;
  }

  // 4) Structured Bullet Highlights / Alerts / Narrative
  if (measuredBullets.length) {
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    for (const b of measuredBullets) {
      roundRect(ctx, PADDING, curY, INNER_W, b.boxH, 16);
      ctx.fillStyle = t.aiBubbleBg;
      ctx.fill();
      ctx.strokeStyle = t.aiBubbleBorder;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      roundRect(ctx, PADDING + 2, curY + 14, 6, b.boxH - 28, 3);
      ctx.fillStyle = b.tone === "danger" || b.tone === "neg"
        ? "#ef4444"
        : b.tone === "warn"
          ? "#f5b800"
          : b.tone === "pos" || b.tone === "good"
            ? "#22c55e"
            : variant === "light" ? "#393185" : "#60a5fa";
      ctx.fill();

      ctx.fillStyle = t.text;
      ctx.font = `500 23px ${FONT_BODY}`;
      b.lines.forEach((line, i) => ctx.fillText(line, PADDING + 28, curY + 16 + i * 33));
      curY += b.boxH + 14;
    }
  }

  drawCardChrome(ctx, t, {
    subBrand: "Financial Intelligence",
    workspaceName,
    totalH,
    footerH,
    footerRightLabel: "INSIGHT CARD",
  });

  return { width: CARD_WIDTH, height: totalH };
}

export function renderProjectShareCardToCanvas(
  canvas,
  payload,
  { variant = "royal", formatCurrency = (m, cur) => `${cur} ${(Number(m || 0) / 100).toLocaleString()}` } = {}
) {
  if (!payload) return { width: CARD_WIDTH, height: 800 };
  const isHeld = payload.resourceType === "held_fund";
  const cur = payload.currency || "NGN";
  const metrics = [];
  if (payload.privacy?.includeAmounts && payload.summary) {
    if (isHeld) {
      metrics.push({ label: "Received to Hold", value: formatCurrency(payload.summary.totalHeldInMinor || 0, cur) });
      metrics.push({ label: "Total Disbursed", value: formatCurrency(payload.summary.totalDisbursedMinor || 0, cur) });
      metrics.push({ label: "Current Held Balance", value: formatCurrency(payload.summary.heldBalanceMinor || 0, cur), tone: "pos" });
    } else {
      metrics.push({ label: "Paid on Behalf", value: formatCurrency(payload.summary.totalExpensePaidMinor || 0, cur) });
      metrics.push({ label: "Expected Reimbursement", value: formatCurrency(payload.summary.totalExpectedReimbursementMinor || 0, cur) });
      metrics.push({ label: "Reimbursed", value: formatCurrency(payload.summary.totalReimbursedMinor || 0, cur), tone: "pos" });
      metrics.push({
        label: "Outstanding Receivable",
        value: formatCurrency(payload.summary.outstandingReimbursementMinor || 0, cur),
        tone: (payload.summary.outstandingReimbursementMinor || 0) > 0 ? "warn" : "pos",
      });
    }
  }
  const bullets = [];
  if (payload.sponsor) {
    bullets.push({
      title: isHeld ? "Fund Owner" : "Project Sponsor",
      detail: payload.sponsor,
      tone: "info",
    });
  }
  if (payload.status) {
    bullets.push({
      title: "Status",
      detail: payload.status.replace(/\b\w/g, (ch) => ch.toUpperCase()),
      tone: payload.status.toLowerCase().includes("settled") || payload.status.toLowerCase().includes("fully") ? "good" : "warn",
    });
  }
  if (payload.startDate || payload.lastActivityDate) {
    bullets.push({
      title: "Timeline",
      detail: [
        payload.startDate ? `Started ${payload.startDate}` : null,
        payload.lastActivityDate ? `Last activity ${payload.lastActivityDate}` : null,
      ].filter(Boolean).join(" · "),
      tone: "info",
    });
  }
  if (payload.notes) {
    bullets.push({ title: "Notes", detail: payload.notes, tone: "info" });
  }
  return renderInsightCardToCanvas(canvas, {
    eyebrow: isHeld ? "HELD FUND SUMMARY" : "EXTERNAL PROJECT SUMMARY",
    title: payload.name,
    subtitle: `${payload.kindLabel} · ${payload.entryCount || 0} recorded ${payload.entryCount === 1 ? "entry" : "entries"}`,
    workspaceName: isHeld ? "Held Fund" : "External Project",
    periodLabel: payload.lastActivityDate || "",
    metrics,
    bullets,
    redact: false,
    variant,
  });
}

export function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    if (!canvas?.toBlob) {
      reject(new Error("Canvas image export not supported in this browser."));
      return;
    }
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Failed to generate PNG image."));
    }, "image/png");
  });
}
