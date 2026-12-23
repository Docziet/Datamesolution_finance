import test from "node:test";
import assert from "node:assert/strict";
import {
  buildExportFilename,
  buildWhatsAppShareUrl,
  escapeHtml,
  formatConversationMarkdown,
  formatConversationPlainText,
  formatConversationPrintHtml,
  formatInsightPrintHtml,
  formatInsightSummaryText,
  formatSingleMessageShare,
  redactSensitiveText,
} from "./aiExport.js";

test("redactSensitiveText masks currencies, emails, and phone numbers cleanly", () => {
  const input = "Spent ₦125,000.50 with john@example.com or call +234 803 123 4567. Balance USD 450.";
  const out = redactSensitiveText(input);
  assert.ok(!out.includes("125,000"));
  assert.ok(!out.includes("john@example.com"));
  assert.ok(!out.includes("803 123 4567"));
  assert.ok(!out.includes("450"));
  assert.ok(out.includes("₦•••"));
  assert.ok(out.includes("[email]"));
  assert.ok(out.includes("[phone]"));
  assert.ok(out.includes("USD•••"));
});

test("escapeHtml prevents XSS injection in printable conversation HTML", () => {
  assert.equal(escapeHtml(`<script>alert("x")</script>'`), "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&#39;");
  const html = formatConversationPrintHtml({
    title: "<b>Test</b>",
    workspaceName: "Personal",
    messages: [{ role: "user", text: "<img src=x onerror=alert(1)>" }],
    now: new Date("2026-12-22T12:00:00Z"),
  });
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("<img src=x"));
  assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"));
  assert.ok(html.includes("&lt;b&gt;Test&lt;/b&gt;"));
});

test("plain text, markdown, single message, filename, and WhatsApp URL format correctly", () => {
  const now = new Date("2026-12-22T12:00:00Z");
  const msgs = [
    { role: "user", text: "How are my budgets?", createdAt: "2026-12-22T11:55:00Z" },
    { role: "assistant", engine: "On-device", text: "Food is at ₦50,000 of ₦60,000.", createdAt: "2026-12-22T11:55:05Z" },
  ];

  const txt = formatConversationPlainText({ title: "December Check-in", workspaceName: "Personal", messages: msgs, redact: true, now });
  assert.ok(txt.includes("Privacy Mode: Amounts & contacts masked"));
  assert.ok(!txt.includes("50,000"));
  assert.ok(txt.includes("You"));
  assert.ok(txt.includes("AI Coach (On-device)"));

  const md = formatConversationMarkdown({ title: "December Check-in", workspaceName: "Shop A", messages: msgs, now });
  assert.ok(md.startsWith("# December Check-in"));
  assert.ok(md.includes("### AI Coach (On-device)"));
  assert.ok(md.includes("₦50,000"));

  const single = formatSingleMessageShare({ text: "You saved ₦20,000", engine: "Gemini", redact: true, now });
  assert.ok(single.includes("₦•••"));

  assert.equal(buildExportFilename({ title: "My Q4 Profit Check!", ext: "md", now }), "datamesolution-ai-my-q4-profit-check-2026-12-22.md");

  const waUrl = buildWhatsAppShareUrl("x".repeat(2500), 500);
  assert.ok(waUrl.startsWith("https://wa.me/?text="));
  assert.ok(decodeURIComponent(waUrl).includes("truncated for WhatsApp"));
});

test("formatInsightSummaryText and formatInsightPrintHtml redact and escape safely", () => {
  const now = new Date("2026-12-22T12:00:00Z");
  const txt = formatInsightSummaryText({
    eyebrow: "Dashboard Insight",
    title: "Monthly Budget Summary",
    workspaceName: "Personal",
    periodLabel: "December 2026",
    metrics: [
      { label: "Budget", value: "₦200,000" },
      { label: "Consumed", value: "65%" },
    ],
    bars: [{ label: "Food", value: "₦80,000", pct: 40, color: "#2563eb" }],
    bullets: [{ title: "Pace", detail: "Call +234 803 123 4567 about ₦10,000 refund." }],
    redact: true,
    now,
  });
  assert.ok(!txt.includes("200,000"));
  assert.ok(!txt.includes("80,000"));
  assert.ok(!txt.includes("803 123 4567"));
  assert.ok(txt.includes("65%"));
  assert.ok(txt.includes("₦•••"));
  assert.ok(txt.includes("[phone]"));

  const html = formatInsightPrintHtml({
    title: "<script>bad()</script>Top Categories",
    metrics: [{ label: "Total", value: "₦95,000", tone: "pos" }],
    bars: [{ label: "Food", value: "₦50,000", pct: 53, color: "javascript:alert(1)" }],
    bullets: ["<img src=x onerror=alert(1)>"],
    redact: false,
    now,
  });
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("javascript:alert"));
  assert.ok(html.includes("&lt;script&gt;bad()&lt;/script&gt;Top Categories"));
  assert.ok(html.includes("#393185"));
  assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"));
});
