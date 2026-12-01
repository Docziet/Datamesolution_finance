import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

const SYSTEM = `You are the Datamesolution Finance personal finance coach for a student/young professional in Nigeria.
You receive a compact JSON summary of the user's finances (never raw notes) and one question.
Rules: use ONLY the numbers provided; never invent figures; be concise (under 150 words);
give 1-3 concrete, practical actions; use the user's currency; be encouraging, not preachy;
do not recommend specific investment products or give legal/tax advice. If the data is insufficient, say what to log next.`;

const hits = new Map(); // userId -> recent request timestamps (simple in-memory rate limit)
function rateLimited(userId) {
  const now = Date.now();
  const recent = (hits.get(userId) || []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(userId, recent);
  return recent.length > 15;
}

router.get("/status", (req, res) => {
  res.json({ enabled: Boolean(process.env.ANTHROPIC_API_KEY) });
});

router.post("/chat", async (req, res) => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(503).json({ error: "AI coach is not configured on the server" });

  const { message, context } = req.body || {};
  if (typeof message !== "string" || !message.trim() || message.length > 1000) {
    return res.status(400).json({ error: "message is required (max 1000 characters)" });
  }
  const ctx = JSON.stringify(context ?? {});
  if (ctx.length > 12_000) return res.status(413).json({ error: "context too large" });
  if (rateLimited(req.userId)) return res.status(429).json({ error: "Slow down — try again in a minute" });

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.AI_MODEL || "claude-sonnet-5-5",
        max_tokens: 600,
        system: SYSTEM,
        messages: [{ role: "user", content: `Financial summary (JSON):\n${ctx}\n\nQuestion: ${message}` }],
      }),
    });
    if (!r.ok) {
      const detail = await r.text().catch(() => "");
      console.error("[ai] upstream error", r.status, detail.slice(0, 300));
      return res.status(502).json({ error: "AI service unavailable" });
    }
    const data = await r.json();
    const reply = (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
    res.json({ reply: reply || "I couldn't produce an answer — try rephrasing." });
  } catch (err) {
    console.error("[ai] request failed", err.message);
    res.status(502).json({ error: "AI service unreachable" });
  }
});

export default router;
