// Pure AI conversation export & privacy-safe sharing formatters.
// All HTML output escapes user and AI text strictly to prevent injection.

export function escapeHtml(str = "") {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Masks currency figures, email addresses, and phone numbers when Privacy Mode is enabled.
 */
export function redactSensitiveText(text = "") {
  return String(text ?? "")
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[email]")
    .replace(/(?:\+?\d[\d\s\-()]{8,16}\d)/g, "[phone]")
    .replace(/(?:₦|NGN|\$|USD|£|GBP|€|EUR|GHS|KES|ZAR)\s*[\d,]+(?:\.\d{1,2})?[kKmMbB]?/g, (match) => {
      const sym = match.match(/^(?:₦|NGN|\$|USD|£|GBP|€|EUR|GHS|KES|ZAR)/)?.[0] || "";
      return `${sym}•••`;
    });
}

function cleanText(text, redact) {
  const raw = String(text ?? "").trim();
  return redact ? redactSensitiveText(raw) : raw;
}

function stampDate(iso, fallback = new Date()) {
  const d = iso ? new Date(iso) : fallback;
  if (Number.isNaN(d.getTime())) return fallback.toISOString().slice(0, 10);
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function buildExportFilename({ title = "conversation", ext = "txt", now = new Date() } = {}) {
  const slug = String(title || "conversation")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "conversation";
  const datePart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const cleanExt = String(ext || "txt").replace(/[^a-z0-9]/gi, "").toLowerCase() || "txt";
  return `datamesolution-ai-${slug}-${datePart}.${cleanExt}`;
}

export function formatSingleMessageShare({
  text = "",
  engine = "",
  createdAt = null,
  workspaceName = "Personal",
  redact = false,
  now = new Date(),
} = {}) {
  const body = cleanText(text, redact);
  const meta = [workspaceName, engine || null, stampDate(createdAt, now)].filter(Boolean).join(" · ");
  return `Datamesolution Finance — AI Insight\n${meta}\n\n${body}`;
}

export function formatConversationPlainText({
  title = "AI Conversation",
  workspaceName = "Personal",
  messages = [],
  redact = false,
  now = new Date(),
} = {}) {
  const header = [
    "Datamesolution Finance — AI Conversation Export",
    `Title: ${cleanText(title, redact)}`,
    `Workspace: ${workspaceName}`,
    `Exported: ${stampDate(now.toISOString(), now)}`,
    redact ? "Privacy Mode: Amounts & contacts masked" : null,
    "----------------------------------------",
  ]
    .filter(Boolean)
    .join("\n");

  const body = (messages || [])
    .filter((m) => m && String(m.text || m.content || "").trim())
    .map((m) => {
      const who = m.role === "user" ? "You" : `AI Coach${m.engine ? ` (${m.engine})` : ""}`;
      const time = m.createdAt ? ` · ${stampDate(m.createdAt, now)}` : "";
      const text = cleanText(m.text ?? m.content, redact);
      return `${who}${time}\n${text}`;
    })
    .join("\n\n");

  return `${header}\n\n${body}\n\nGenerated privately on-device by Datamesolution Finance.`;
}

export function formatConversationMarkdown({
  title = "AI Conversation",
  workspaceName = "Personal",
  messages = [],
  redact = false,
  now = new Date(),
} = {}) {
  const header = [
    `# ${cleanText(title, redact)}`,
    "",
    `- **Product:** Datamesolution Finance`,
    `- **Workspace:** ${workspaceName}`,
    `- **Exported:** ${stampDate(now.toISOString(), now)}`,
    redact ? `- **Privacy Mode:** Amounts & contacts masked` : null,
    "",
    "---",
  ]
    .filter((line) => line !== null)
    .join("\n");

  const body = (messages || [])
    .filter((m) => m && String(m.text || m.content || "").trim())
    .map((m) => {
      const who = m.role === "user" ? "You" : `AI Coach${m.engine ? ` (${m.engine})` : ""}`;
      const time = m.createdAt ? ` _(${stampDate(m.createdAt, now)})_` : "";
      const text = cleanText(m.text ?? m.content, redact);
      return `### ${who}${time}\n\n${text}`;
    })
    .join("\n\n");

  return `${header}\n\n${body}\n\n---\n_Generated privately on-device by Datamesolution Finance._`;
}

export function formatConversationPrintHtml({
  title = "AI Conversation",
  workspaceName = "Personal",
  messages = [],
  redact = false,
  now = new Date(),
} = {}) {
  const safeTitle = escapeHtml(cleanText(title, redact));
  const safeWs = escapeHtml(workspaceName);
  const safeDate = escapeHtml(stampDate(now.toISOString(), now));
  const privacyBadge = redact ? `<span class="badge">Privacy Mode: Redacted</span>` : "";

  const rows = (messages || [])
    .filter((m) => m && String(m.text || m.content || "").trim())
    .map((m) => {
      const isUser = m.role === "user";
      const who = isUser ? "You" : `AI Coach${m.engine ? ` · ${escapeHtml(m.engine)}` : ""}`;
      const time = m.createdAt ? ` · ${escapeHtml(stampDate(m.createdAt, now))}` : "";
      const text = escapeHtml(cleanText(m.text ?? m.content, redact)).replace(/\n/g, "<br />");
      return `<article class="msg ${isUser ? "user" : "ai"}"><div class="meta">${who}${time}</div><div class="body">${text}</div></article>`;
    })
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${safeTitle} — Datamesolution Finance</title>
<style>
  body { font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #172033; margin: 32px; line-height: 1.5; }
  header { border-bottom: 2px solid #393185; padding-bottom: 14px; margin-bottom: 22px; }
  .eyebrow { font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: #393185; font-weight: 700; margin: 0 0 4px; }
  h1 { margin: 0 0 6px; font-size: 22px; }
  .sub { font-size: 12px; color: #475569; margin: 0; }
  .badge { display: inline-block; margin-left: 8px; padding: 2px 8px; border-radius: 999px; background: #fef3c7; color: #92400e; font-weight: 600; font-size: 11px; }
  .msg { padding: 12px 14px; border-radius: 10px; margin-bottom: 12px; border: 1px solid #e2e8f0; page-break-inside: avoid; }
  .msg.user { background: #f8fafc; border-left: 3px solid #2563eb; }
  .msg.ai { background: #f5f3ff; border-left: 3px solid #393185; }
  .meta { font-size: 11px; font-weight: 700; color: #475569; margin-bottom: 4px; }
  .body { font-size: 13px; color: #0f172a; }
  footer { margin-top: 28px; padding-top: 12px; border-top: 1px solid #e2e8f0; font-size: 11px; color: #64748b; }
</style>
</head>
<body>
  <header>
    <p class="eyebrow">Datamesolution Finance · AI Assistant Export</p>
    <h1>${safeTitle}</h1>
    <p class="sub">Workspace: ${safeWs} · Exported: ${safeDate} ${privacyBadge}</p>
  </header>
  <main>${rows}</main>
  <footer>Generated privately on-device by Datamesolution Finance. Review before sharing externally.</footer>
</body>
</html>`;
}

export function buildWhatsAppShareUrl(text = "", maxChars = 1800) {
  const raw = String(text ?? "").trim();
  const payload =
    raw.length > maxChars
      ? `${raw.slice(0, maxChars - 40).trimEnd()}\n\n…(truncated for WhatsApp)`
      : raw;
  return `https://wa.me/?text=${encodeURIComponent(payload)}`;
}

function normalizeBullet(item) {
  if (item == null) return null;
  if (typeof item === "string") {
    const text = item.trim();
    return text ? { title: "", detail: text, tone: "info" } : null;
  }
  const title = String(item.title ?? "").trim();
  const detail = String(item.detail ?? item.body ?? item.text ?? "").trim();
  if (!title && !detail) return null;
  return { title, detail, tone: item.tone || "info" };
}

export function formatInsightSummaryText({
  eyebrow = "Financial Insight",
  title = "Insight Summary",
  subtitle = "",
  workspaceName = "Personal",
  periodLabel = "",
  metrics = [],
  bars = [],
  chartSeries = [],
  seriesLabels = ["Income", "Expenses"],
  bullets = [],
  redact = false,
  now = new Date(),
} = {}) {
  const safe = (v) => cleanText(v, redact);
  const metaParts = [workspaceName, periodLabel || null, stampDate(now.toISOString(), now)].filter(Boolean);
  const lines = [
    `Datamesolution Finance — ${safe(eyebrow)}`,
    safe(title),
    subtitle ? safe(subtitle) : null,
    metaParts.join(" · "),
    redact ? "Privacy Mode: Amounts & contacts masked" : null,
    "----------------------------------------",
  ].filter(Boolean);

  const cleanMetrics = (metrics || []).filter((m) => m && m.label && m.value != null);
  if (cleanMetrics.length > 0) {
    lines.push("");
    lines.push("KEY FIGURES");
    for (const m of cleanMetrics) {
      lines.push(`• ${safe(m.label)}: ${safe(m.value)}`);
    }
  }

  const cleanBars = (bars || []).filter((b) => b && b.label);
  if (cleanBars.length > 0) {
    lines.push("");
    lines.push("BREAKDOWN");
    for (const b of cleanBars) {
      const val = b.value != null ? safe(b.value) : "";
      const pct = b.pct != null && Number.isFinite(Number(b.pct)) ? ` (${Math.round(Number(b.pct))}%)` : "";
      lines.push(`• ${safe(b.label)}: ${val}${pct}`.trim());
    }
  }

  const cleanSeries = (chartSeries || []).filter((p) => p && p.label != null);
  if (cleanSeries.length > 0 && cleanMetrics.length === 0 && cleanBars.length === 0) {
    lines.push("");
    lines.push(`TREND (${seriesLabels[0]} vs ${seriesLabels[1]})`);
    for (const p of cleanSeries.slice(0, 10)) {
      const a = redact ? "•••" : String(Math.round(Number(p.a) || 0).toLocaleString());
      const b = p.b != null ? (redact ? "•••" : String(Math.round(Number(p.b) || 0).toLocaleString())) : null;
      lines.push(b != null ? `• ${safe(p.label)}: ${a} / ${b}` : `• ${safe(p.label)}: ${a}`);
    }
  }

  const cleanBullets = (bullets || []).map(normalizeBullet).filter(Boolean);
  if (cleanBullets.length > 0) {
    lines.push("");
    lines.push("HIGHLIGHTS");
    for (const b of cleanBullets) {
      if (b.title && b.detail) lines.push(`• ${safe(b.title)}: ${safe(b.detail)}`);
      else lines.push(`• ${safe(b.title || b.detail)}`);
    }
  }

  lines.push("");
  lines.push("Generated privately on-device by Datamesolution Finance.");
  return lines.join("\n");
}

export function formatInsightPrintHtml({
  eyebrow = "Financial Insight",
  title = "Insight Summary",
  subtitle = "",
  workspaceName = "Personal",
  periodLabel = "",
  metrics = [],
  bars = [],
  bullets = [],
  redact = false,
  now = new Date(),
} = {}) {
  const safe = (v) => escapeHtml(cleanText(v, redact));
  const safeDate = escapeHtml(stampDate(now.toISOString(), now));
  const metaParts = [escapeHtml(workspaceName), periodLabel ? escapeHtml(periodLabel) : null, safeDate]
    .filter(Boolean)
    .join(" · ");
  const privacyBadge = redact ? `<span class="badge">Privacy Mode: Redacted</span>` : "";

  const cleanMetrics = (metrics || []).filter((m) => m && m.label && m.value != null);
  const metricsHtml = cleanMetrics.length
    ? `<section class="grid">${cleanMetrics
        .map(
          (m) =>
            `<div class="kpi"><span class="kpi-l">${safe(m.label)}</span><strong class="kpi-v tone-${escapeHtml(m.tone || "default")}">${safe(m.value)}</strong></div>`
        )
        .join("")}</section>`
    : "";

  const cleanBars = (bars || []).filter((b) => b && b.label);
  const barsHtml = cleanBars.length
    ? `<section class="block"><h2>Breakdown</h2>${cleanBars
        .map((b) => {
          const pct = Math.max(0, Math.min(100, Number(b.pct) || 0));
          const color = /^#[0-9a-fA-F]{3,8}$|^rgba?\(/.test(String(b.color || "")) ? b.color : "#393185";
          return `<div class="bar-row"><div class="bar-head"><span>${safe(b.label)}</span><b>${safe(b.value ?? "")}${b.pct != null ? ` (${Math.round(pct)}%)` : ""}</b></div><div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${color}"></div></div></div>`;
        })
        .join("")}</section>`
    : "";

  const cleanBullets = (bullets || []).map(normalizeBullet).filter(Boolean);
  const bulletsHtml = cleanBullets.length
    ? `<section class="block"><h2>Highlights</h2><ul class="notes">${cleanBullets
        .map((b) =>
          b.title && b.detail
            ? `<li><strong>${safe(b.title)}:</strong> ${safe(b.detail)}</li>`
            : `<li>${safe(b.title || b.detail)}</li>`
        )
        .join("")}</ul></section>`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${safe(title)} — Datamesolution Finance</title>
<style>
  body { font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #172033; margin: 32px; line-height: 1.5; }
  header { border-bottom: 2px solid #393185; padding-bottom: 14px; margin-bottom: 20px; }
  .eyebrow { font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: #393185; font-weight: 700; margin: 0 0 4px; }
  h1 { margin: 0 0 4px; font-size: 22px; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .06em; color: #475569; margin: 0 0 10px; }
  .sub { font-size: 12px; color: #475569; margin: 0; }
  .badge { display: inline-block; margin-left: 8px; padding: 2px 8px; border-radius: 999px; background: #fef3c7; color: #92400e; font-weight: 600; font-size: 11px; }
  .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-bottom: 20px; }
  .kpi { border: 1px solid #e2e8f0; background: #f8fafc; border-radius: 10px; padding: 12px 14px; }
  .kpi-l { display: block; font-size: 11px; color: #64748b; text-transform: uppercase; letter-spacing: .04em; margin-bottom: 4px; }
  .kpi-v { font-size: 18px; font-weight: 800; color: #0f172a; }
  .tone-pos { color: #15803d; }
  .tone-neg { color: #dc2626; }
  .tone-warn { color: #b45309; }
  .block { margin-bottom: 18px; page-break-inside: avoid; }
  .bar-row { margin-bottom: 10px; }
  .bar-head { display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 4px; gap: 12px; }
  .bar-track { height: 8px; border-radius: 999px; background: #e2e8f0; overflow: hidden; }
  .bar-fill { height: 100%; border-radius: 999px; }
  .notes { margin: 0; padding-left: 18px; font-size: 13px; }
  .notes li { margin-bottom: 6px; }
  footer { margin-top: 28px; padding-top: 12px; border-top: 1px solid #e2e8f0; font-size: 11px; color: #64748b; }
</style>
</head>
<body>
  <header>
    <p class="eyebrow">Datamesolution Finance · ${safe(eyebrow)}</p>
    <h1>${safe(title)}</h1>
    ${subtitle ? `<p class="sub" style="margin-bottom:4px">${safe(subtitle)}</p>` : ""}
    <p class="sub">${metaParts} ${privacyBadge}</p>
  </header>
  <main>${metricsHtml}${barsHtml}${bulletsHtml}</main>
  <footer>Generated privately on-device by Datamesolution Finance. Review before sharing externally.</footer>
</body>
</html>`;
}

