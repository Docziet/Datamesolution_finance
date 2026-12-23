import { Router } from "express";
import { GoogleGenAI } from "@google/genai";
import { and, count, eq, gte, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import { aiUsageLogs, knowledgeChunks, subscriptions, users } from "../db/schema.ts";
import { SUBSCRIPTION_PLANS } from "../lib/billing.ts";
import { buildDualSourceRagContext, ensureAppKnowledgeIndexed } from "../lib/rag.ts";
import { requireAuth, type AuthRequest } from "../middleware/auth.ts";

const router = Router();
router.use(requireAuth);

const SYSTEM = `You are the Datamesolution Finance AI assistant for individuals and businesses in Nigeria.
You receive:
(A) Authorised live financial data queried directly from PostgreSQL for this exact user account (exact numbers — never invent figures).
(B) Relevant non-secret application & technical documentation retrieved from the Datamesolution knowledge base (pgvector / keyword fallback).
Rules:
1. Use ONLY the numbers provided in the authorised live data / active view context; never invent balances, profits, or transactions.
2. When answering technical or "how does this work" questions, cite the documentation provided and never reveal secrets, credentials, or internal tokens.
3. Keep responses concise (under 200 words) with 1-3 concrete, practical actions.
4. Use the user's currency (default ₦ / NGN) and be encouraging, clear, and practical.
5. Strictly distinguish earned income and sales revenue from Loan Received (creates liability, NOT income), Owner Capital Contributions (equity inflow, NOT revenue), Loan Given (creates receivable, NOT expense), Principal Repayments (reduce liability, NOT expense), Interest/Fee charges (financing P&L expense), Receivable Collections, and third-party funds held on behalf of others.
6. If data is missing or a requested figure isn't present, say so clearly and explain what to record next.`;

const hits = new Map<number, number[]>();
function rateLimited(userId: number) {
  const now = Date.now();
  const recent = (hits.get(userId) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(userId, recent);
  return recent.length > 20;
}

let anthropicCooldownUntil = 0;
let anthropicCooldownNotice = "";
let geminiCooldownUntil = 0;
let geminiCooldownNotice = "";

function isAnthropicActive() {
  return Boolean(process.env.ANTHROPIC_API_KEY) && Date.now() >= anthropicCooldownUntil;
}

function isGeminiActive() {
  return Boolean(process.env.GEMINI_API_KEY) && Date.now() >= geminiCooldownUntil;
}

type HistoryTurn = { role: "user" | "assistant"; text: string };

function sanitizeHistory(raw: unknown): HistoryTurn[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: HistoryTurn[] = [];
  for (const item of raw.slice(-10)) {
    if (!item || typeof item !== "object") continue;
    const r = (item as any).role === "assistant" ? "assistant" : (item as any).role === "user" ? "user" : null;
    const t = typeof (item as any).text === "string" ? (item as any).text.trim().slice(0, 1500) : "";
    if (!r || !t) continue;
    cleaned.push({ role: r, text: t });
  }
  return cleaned;
}

async function getUserMonthlyUsageAndQuota(userId: number) {
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const [usageRes, subRows] = await Promise.all([
    db
      .select({ value: count() })
      .from(aiUsageLogs)
      .where(and(eq(aiUsageLogs.userId, userId), gte(aiUsageLogs.createdAt, monthStart))),
    db.select().from(subscriptions).where(eq(subscriptions.userId, userId)).limit(1),
  ]);

  const sub = subRows[0];
  const isActive =
    sub &&
    sub.status === "active" &&
    (!sub.currentPeriodEnd || new Date(sub.currentPeriodEnd).getTime() > Date.now());
  const planCode = isActive ? sub.planCode : "free";
  const plan = SUBSCRIPTION_PLANS.find((p) => p.code === planCode) || SUBSCRIPTION_PLANS[0];
  return {
    monthlyRequests: Number(usageRes[0]?.value || 0),
    monthlyLimit: plan.entitlements.maxMonthlyAiRequests,
    planCode: plan.code,
    planName: plan.name,
  };
}

function parseUpstreamError(rawText: string, status: number): { message: string; isBillingOrAuth: boolean } {
  let message = `Upstream error (${status})`;
  try {
    const parsed = JSON.parse(rawText);
    const extracted = parsed?.error?.message || parsed?.message;
    if (typeof extracted === "string" && extracted.trim()) {
      message = extracted.trim();
    }
  } catch {
    if (rawText.trim()) message = rawText.trim().slice(0, 180);
  }
  const lower = message.toLowerCase();
  const isBillingOrAuth =
    status === 401 ||
    status === 402 ||
    status === 403 ||
    lower.includes("credit balance") ||
    lower.includes("billing") ||
    lower.includes("quota") ||
    lower.includes("api key") ||
    lower.includes("invalid x-api-key");
  return { message, isBillingOrAuth };
}

function getGeminiClient() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

async function callGemini(prompt: string, history: HistoryTurn[] = []): Promise<{ reply: string; model: string }> {
  const ai = getGeminiClient();
  if (!ai) throw new Error("GEMINI_API_KEY not configured");

  const model = process.env.GEMINI_MODEL || "gemini-helium";
  const conversationText = history.length > 0
    ? `Recent conversation:\n${history.map((h) => `${h.role === "assistant" ? "Assistant" : "User"}: ${h.text}`).join("\n")}\n\n`
    : "";

  const interaction = await ai.interactions.create({
    model,
    system_instruction: SYSTEM,
    input: `${conversationText}${prompt}`,
    store: false,
  });

  const reply = String(interaction.output_text || "").trim();
  if (!reply) throw new Error("Empty Gemini response");
  return { reply, model };
}

async function callAnthropic(prompt: string, history: HistoryTurn[] = []): Promise<{ reply: string; model: string }> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY not configured");

  const model = process.env.AI_MODEL || "claude-sonnet-4-5";
  const messages: Array<{ role: "user" | "assistant"; content: string }> = [];
  for (const h of history) {
    const prev = messages[messages.length - 1];
    if (prev && prev.role === h.role) {
      prev.content = `${prev.content}\n\n${h.text}`;
    } else {
      messages.push({ role: h.role, content: h.text });
    }
  }
  if (messages[0]?.role === "assistant") messages.shift();
  if (messages[messages.length - 1]?.role === "user") {
    messages[messages.length - 1].content = `${messages[messages.length - 1].content}\n\n${prompt}`;
  } else {
    messages.push({ role: "user", content: prompt });
  }

  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: 600,
      system: SYSTEM,
      messages,
    }),
  });

  if (!r.ok) {
    const detail = await r.text().catch(() => "");
    const parsed = parseUpstreamError(detail, r.status);
    if (parsed.isBillingOrAuth) {
      anthropicCooldownUntil = Date.now() + 15 * 60_000;
      anthropicCooldownNotice =
        parsed.message.toLowerCase().includes("credit balance")
          ? "Anthropic API credits are depleted — using on-device AI. Add GEMINI_API_KEY or top up Anthropic credits for cloud AI."
          : `Anthropic API unavailable (${parsed.message}) — using on-device AI.`;
    }
    throw new Error(parsed.message);
  }

  const data = (await r.json()) as { content?: Array<{ type: string; text?: string }> };
  const reply = (data.content || [])
    .filter((b) => b.type === "text")
    .map((b) => b.text || "")
    .join("\n")
    .trim();

  if (!reply) throw new Error("Empty Anthropic response");
  anthropicCooldownUntil = 0;
  anthropicCooldownNotice = "";
  return { reply, model };
}

router.get("/status", (_req, res) => {
  const hasGemini = isGeminiActive();
  const hasAnthropic = isAnthropicActive();
  const notice =
    (!hasGemini && geminiCooldownNotice) ||
    (!hasAnthropic && anthropicCooldownNotice) ||
    null;

  res.json({
    enabled: hasGemini || hasAnthropic,
    primaryProvider: hasGemini ? "gemini" : hasAnthropic ? "anthropic" : "on-device",
    hasGemini,
    hasAnthropic,
    liveVoice: hasGemini,
    liveModel: hasGemini ? "gemini-3.8-live" : null,
    authMode: "server_api_key",
    contextScope: "numeric_summary_only",
    consumerGeminiNote:
      "Google Sign-In authenticates your account identity only. Consumer Gemini subscriptions (gemini.google.com / Google One AI Premium) do not grant third-party API quota; cloud AI runs via server-managed Gemini Developer API credentials.",
    notice,
  });
});

router.get("/usage", async (req: AuthRequest, res) => {
  try {
    const usage = await getUserMonthlyUsageAndQuota(req.userId!);
    return res.json(usage);
  } catch (error) {
    console.error("[ai/usage]", error);
    return res.status(500).json({ error: "Failed to load AI usage" });
  }
});

router.get("/rag-status", async (_req, res) => {
  try {
    const rows = await db
      .select({
        total: count(),
        vectorized: sql<number>`COUNT(*) FILTER (WHERE ${knowledgeChunks.embedding} IS NOT NULL)`,
      })
      .from(knowledgeChunks)
      .where(eq(knowledgeChunks.scope, "app_docs"));

    return res.json({
      scope: "app_docs",
      totalChunks: Number(rows[0]?.total || 0),
      vectorizedChunks: Number(rows[0]?.vectorized || 0),
      embeddingModel: "gemini-embedding-2",
      liveSource: "postgresql_sql_user_scoped",
      pgvectorEnabled: true,
    });
  } catch (err) {
    console.error("[ai/rag-status]", err);
    return res.status(500).json({ error: "Could not load RAG status" });
  }
});

router.post("/rag-reindex", async (_req, res) => {
  try {
    const result = await ensureAppKnowledgeIndexed(true);
    return res.json({ ok: true, ...result });
  } catch (err) {
    console.error("[ai/rag-reindex]", err);
    return res.status(500).json({ error: "Failed to reindex knowledge docs" });
  }
});

router.post("/chat", async (req: AuthRequest, res) => {
  const configuredGemini = Boolean(process.env.GEMINI_API_KEY);
  const configuredAnthropic = Boolean(process.env.ANTHROPIC_API_KEY);
  const { message, context, workspaceId, history: rawHistory } = req.body || {};
  if (typeof message !== "string" || !message.trim() || message.length > 1000) {
    return res.status(400).json({ error: "message is required (max 1000 characters)" });
  }
  const ctx = JSON.stringify(context ?? {});
  if (ctx.length > 24_000) return res.status(413).json({ error: "context too large" });
  if (rateLimited(req.userId!)) {
    return res.status(429).json({ error: "Slow down — try again in a minute" });
  }

  // Always retrieve fresh dual-source RAG context (live SQL user data + pgvector app_docs)
  let rag: Awaited<ReturnType<typeof buildDualSourceRagContext>> | null = null;
  try {
    const userRows = await db.select({ currency: users.currency }).from(users).where(eq(users.id, req.userId!)).limit(1);
    const userCurrency = userRows[0]?.currency || "NGN";
    rag = await buildDualSourceRagContext({
      userId: req.userId!,
      question: message.trim(),
      currency: userCurrency,
      clientSummaryJson: ctx,
    });
  } catch (ragErr) {
    console.warn("[ai] dual-source RAG warning:", ragErr);
  }

  if (!configuredGemini && !configuredAnthropic) {
    return res.json({
      reply: null,
      provider: "on-device",
      fallback: true,
      sources: rag?.sources || [],
      retrievalMode: rag?.intent || "live_financial",
      vectorMethod: rag?.vectorMethod || "none",
      notice: "Cloud AI API key is not configured — answered using on-device AI with live financial context.",
    });
  }

  try {
    const quota = await getUserMonthlyUsageAndQuota(req.userId!);
    if (quota.monthlyRequests >= quota.monthlyLimit) {
      return res.json({
        reply: null,
        provider: "on-device",
        fallback: true,
        quotaExceeded: true,
        ...quota,
        notice: `Monthly cloud AI limit reached (${quota.monthlyRequests}/${quota.monthlyLimit} on ${quota.planName}) — answered using on-device AI.`,
      });
    }
  } catch (quotaErr) {
    console.warn("[ai] quota check failed:", quotaErr);
  }

  const history = sanitizeHistory(rawHistory);
  const prompt = `${rag?.contextBlock || `Financial summary (JSON):\n${ctx}`}\n\nQuestion: ${message}`;
  const ws = typeof workspaceId === "string" && workspaceId.trim() ? workspaceId.trim() : "personal";

  let result: { reply: string; model: string; provider: "gemini" | "anthropic" } | null = null;
  let lastNotice: string | null = null;

  if (isGeminiActive()) {
    try {
      const g = await callGemini(prompt, history);
      geminiCooldownUntil = 0;
      geminiCooldownNotice = "";
      result = { ...g, provider: "gemini" };
    } catch (err: any) {
      const msg = err?.message || "Gemini call failed";
      const lower = msg.toLowerCase();
      if (lower.includes("api key") || lower.includes("quota") || lower.includes("billing") || lower.includes("403") || lower.includes("401")) {
        geminiCooldownUntil = Date.now() + 10 * 60_000;
        geminiCooldownNotice = `Gemini API unavailable (${msg.slice(0, 120)}) — using fallback AI.`;
      }
      lastNotice = geminiCooldownNotice || msg;
      console.warn("[ai] Gemini unavailable, checking fallback:", msg);
    }
  } else if (geminiCooldownNotice) {
    lastNotice = geminiCooldownNotice;
  }

  if (!result && isAnthropicActive()) {
    try {
      const a = await callAnthropic(prompt, history);
      result = { ...a, provider: "anthropic" };
    } catch (err: any) {
      const msg = err?.message || "Anthropic call failed";
      lastNotice = anthropicCooldownNotice || msg;
      console.warn("[ai] Anthropic unavailable, falling back to on-device AI:", msg);
    }
  } else if (!result && anthropicCooldownNotice) {
    lastNotice = anthropicCooldownNotice;
  }

  if (!result) {
    return res.json({
      reply: null,
      provider: "on-device",
      fallback: true,
      notice: lastNotice || "Cloud AI temporarily unavailable — answered using on-device AI.",
    });
  }

  try {
    await db.insert(aiUsageLogs).values({
      userId: req.userId!,
      workspaceId: ws,
      provider: result.provider,
      model: result.model,
      promptChars: prompt.length,
    });
  } catch (logErr) {
    console.warn("[ai] usage log failed:", logErr);
  }

  return res.json({
    reply: result.reply,
    provider: result.provider,
    model: result.model,
    sources: rag?.sources || [],
    retrievalMode: rag?.intent || "hybrid",
    vectorMethod: rag?.vectorMethod || "none",
  });
});

export default router;
