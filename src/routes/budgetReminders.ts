import { Router } from "express";
import { and, eq } from "drizzle-orm";
import { db } from "../db/index.ts";
import { budgetReminderStates } from "../db/schema.ts";
import { requireAuth, type AuthRequest } from "../middleware/auth.ts";
import { DEFAULT_BUDGET_SNOOZE_DAYS } from "../../shared/phase1.js";

const router = Router();
router.use(requireAuth);

const MONTH_KEY_RE = /^\d{4}-\d{2}$/;

router.get("/", async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!;
    const monthKey = typeof req.query.monthKey === "string" ? req.query.monthKey.trim() : "";
    if (monthKey && !MONTH_KEY_RE.test(monthKey)) {
      return res.status(400).json({ error: "monthKey must be YYYY-MM" });
    }
    const whereClause = monthKey
      ? and(eq(budgetReminderStates.userId, userId), eq(budgetReminderStates.monthKey, monthKey))
      : eq(budgetReminderStates.userId, userId);

    const rows = await db
      .select({
        monthKey: budgetReminderStates.monthKey,
        status: budgetReminderStates.status,
        stage: budgetReminderStates.stage,
        snoozeUntil: budgetReminderStates.snoozeUntil,
        updatedAt: budgetReminderStates.updatedAt,
      })
      .from(budgetReminderStates)
      .where(whereClause);

    return res.json({ states: rows });
  } catch (err) {
    console.error("[budget-reminders/get]", err);
    return res.status(500).json({ error: "Failed to load budget reminder state" });
  }
});

router.post("/", async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!;
    const monthKey = String(req.body?.monthKey || "").trim();
    if (!MONTH_KEY_RE.test(monthKey)) {
      return res.status(400).json({ error: "monthKey must be YYYY-MM" });
    }
    const status = req.body?.status === "dismissed" ? "dismissed" : "snoozed";
    const stage = typeof req.body?.stage === "string" ? req.body.stage.slice(0, 40) : null;
    const rawDays = Number(req.body?.snoozeDays);
    const snoozeDays = Number.isFinite(rawDays)
      ? Math.max(1, Math.min(31, Math.round(rawDays)))
      : DEFAULT_BUDGET_SNOOZE_DAYS;

    const snoozeUntil = new Date(Date.now() + snoozeDays * 24 * 60 * 60 * 1000);

    const [saved] = await db
      .insert(budgetReminderStates)
      .values({
        userId,
        monthKey,
        status,
        stage,
        snoozeUntil,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [budgetReminderStates.userId, budgetReminderStates.monthKey],
        set: {
          status,
          stage,
          snoozeUntil,
          updatedAt: new Date(),
        },
      })
      .returning({
        monthKey: budgetReminderStates.monthKey,
        status: budgetReminderStates.status,
        stage: budgetReminderStates.stage,
        snoozeUntil: budgetReminderStates.snoozeUntil,
        updatedAt: budgetReminderStates.updatedAt,
      });

    return res.json({ state: saved });
  } catch (err) {
    console.error("[budget-reminders/post]", err);
    return res.status(500).json({ error: "Failed to save budget reminder state" });
  }
});

router.delete("/:monthKey", async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!;
    const monthKey = String(req.params.monthKey || "").trim();
    if (!MONTH_KEY_RE.test(monthKey)) {
      return res.status(400).json({ error: "monthKey must be YYYY-MM" });
    }
    await db
      .delete(budgetReminderStates)
      .where(and(eq(budgetReminderStates.userId, userId), eq(budgetReminderStates.monthKey, monthKey)));
    return res.json({ ok: true });
  } catch (err) {
    console.error("[budget-reminders/delete]", err);
    return res.status(500).json({ error: "Failed to clear budget reminder state" });
  }
});

export default router;
