import { Router } from "express";
import { GoogleGenAI } from "@google/genai";
import { and, count, eq, gte } from "drizzle-orm";
import { db } from "../db/index.ts";
import { aiUsageLogs } from "../db/schema.ts";
import { requireAuth, type AuthRequest } from "../middleware/auth.ts";

const router = Router();
router.use(requireAuth);

const SYSTEM = `You are the Datamesolution Finance AI assistant for individuals and businesses in Nigeria.
You receive a compact JSON financial summary (from deterministic calculations — personal or business workspace) and one question.
Rules:
1. Use ONLY the numbers provided in the JSON summary; never invent balances, profits, or transactions.
2. Keep responses concise (under 180 words) with 1-3 concrete, practical actions.
3. Use the user's currency (default ₦ / NGN) and be encouraging, clear, and practical.
4. Distinguish income and sales revenue from cash collected, loan/credit repayments, reimbursements received (which settle receivables), and third-party funds temporarily held on behalf of others.
5. Do not recommend specific investment products or give legal/tax advice. If data is missing, state what to record next.`;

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

async function callGemini(prompt: string): Promise<{ reply: string; model: string }> {
  const ai = getGeminiClient();
  if (!ai) throw new Error("GEMINI_API_KEY not configured");

  const model = process.env.GEMINI_MODEL || "gemini-4-hydrogen";
  const response = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      systemInstruction: SYSTEM,
    },
  });

  const reply = (response.text ?? "").trim();
  if (!reply) throw new Error("Empty Gemini response");
  return { reply, model };
}

async function callAnthropic(prompt: string): Promise<{ reply: string; model: string }> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY not configured");

  const model = process.env.AI_MODEL || "claude-sonnet-4-5";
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
      messages: [{ role: "user", content: prompt }],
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
    notice,
  });
});

router.get("/usage", async (req: AuthRequest, res) => {
  try {
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const [{ value }] = await db
      .select({ value: count() })
      .from(aiUsageLogs)
      .where(and(eq(aiUsageLogs.userId, req.userId!), gte(aiUsageLogs.createdAt, monthStart)));
    return res.json({ monthlyRequests: Number(value) });
  } catch (error) {
    console.error("[ai/usage]", error);
    return res.status(500).json({ error: "Failed to load AI usage" });
  }
});

router.post("/chat", async (req: AuthRequest, res) => {
  const configuredGemini = Boolean(process.env.GEMINI_API_KEY);
  const configuredAnthropic = Boolean(process.env.ANTHROPIC_API_KEY);
  if (!configuredGemini && !configuredAnthropic) {
    return res.status(503).json({
      error: "Online AI coach is not configured yet. Add GEMINI_API_KEY or ANTHROPIC_API_KEY in Settings > Secrets.",
    });
  }

  const { message, context, workspaceId } = req.body || {};
  if (typeof message !== "string" || !message.trim() || message.length > 1000) {
    return res.status(400).json({ error: "message is required (max 1000 characters)" });
  }
  const ctx = JSON.stringify(context ?? {});
  if (ctx.length > 24_000) return res.status(413).json({ error: "context too large" });
  if (rateLimited(req.userId!)) {
    return res.status(429).json({ error: "Slow down — try again in a minute" });
  }

  const prompt = `Financial summary (JSON):\n${ctx}\n\nQuestion: ${message}`;
  const ws = typeof workspaceId === "string" && workspaceId.trim() ? workspaceId.trim() : "personal";

  let result: { reply: string; model: string; provider: "gemini" | "anthropic" } | null = null;
  let lastNotice: string | null = null;

  if (isGeminiActive()) {
    try {
      const g = await callGemini(prompt);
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
      const a = await callAnthropic(prompt);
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
  });
});

export default router;
