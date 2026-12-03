import { Router } from "express";
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import { db } from "../db/index.ts";
import {
  aiConversations,
  aiMessages,
  bizExpenses,
  budgets,
  businesses,
  categories,
  channels,
  customers,
  externalProjects,
  notifications,
  obligations,
  payments,
  personalObligations,
  personalRepayments,
  projectEntries,
  reminderLog,
  sales,
  savingsGoals,
  transactions,
  transfers,
} from "../db/schema.ts";
import { requireAuth, type AuthRequest } from "../middleware/auth.ts";
import {
  normalize,
  refOf,
  TABLES,
  TABLE_NAMES,
  validateRecord,
} from "../../shared/schema.js";

const router = Router();
router.use(requireAuth);

const DRIZZLE_TABLES: Record<string, any> = {
  businesses,
  categories,
  transactions,
  savings_goals: savingsGoals,
  budgets,
  customers,
  channels,
  sales,
  obligations,
  payments,
  biz_expenses: bizExpenses,
  transfers,
  personal_obligations: personalObligations,
  personal_repayments: personalRepayments,
  external_projects: externalProjects,
  project_entries: projectEntries,
  notifications,
  reminder_log: reminderLog,
  ai_conversations: aiConversations,
  ai_messages: aiMessages,
};

let lastSeq = Date.now();
function nextSeq() {
  lastSeq = Math.max(Date.now(), lastSeq + 1);
  return lastSeq;
}

function stripInternal(row: Record<string, any>) {
  const { userId: _u, syncedAt: _s, ...clean } = row;
  return clean;
}

router.post("/", async (req: AuthRequest, res) => {
  try {
    const userId = req.userId!;
    const since = Number(req.body?.since) || 0;
    const changes = req.body?.changes;
    if (!Array.isArray(changes)) {
      return res.status(400).json({ error: "changes must be an array" });
    }
    if (changes.length > 5000) {
      return res.status(413).json({ error: "Too many changes in one request" });
    }

    const rejected: Array<{ table: string; id: string; reason: string }> = [];
    let applied = 0;
    let skipped = 0;
    const stale: Array<{ table: string; id: string }> = [];

    const maxServerSeq = await db.transaction(async (tx) => {
      let txSeq = lastSeq;

      for (const ch of changes) {
        const table = ch?.table;
        const rec = ch?.record;
        if (!table || !TABLES[table] || !DRIZZLE_TABLES[table]) {
          rejected.push({ table: String(table || ""), id: rec?.id, reason: "unknown table" });
          continue;
        }
        const err = validateRecord(table, rec);
        if (err) {
          rejected.push({ table, id: rec?.id, reason: err });
          continue;
        }

        const tbl = DRIZZLE_TABLES[table];
        const existingRows = await tx
          .select({ userId: tbl.userId, updatedAt: tbl.updatedAt })
          .from(tbl)
          .where(eq(tbl.id, rec.id))
          .limit(1);

        const existing = existingRows[0];
        if (existing && existing.userId !== userId) {
          rejected.push({ table, id: rec.id, reason: "id belongs to another account" });
          continue;
        }
        if (existing && Number(existing.updatedAt) >= Number(rec.updatedAt)) {
          skipped++;
          if (Number(existing.updatedAt) > Number(rec.updatedAt)) {
            stale.push({ table, id: rec.id });
          }
          continue;
        }

        // Validate foreign-key ownership within the user's workspace
        let refError: string | null = null;
        for (const [field, spec] of Object.entries(TABLES[table])) {
          const ref = refOf(spec);
          if (!ref) continue;
          const refVal = rec[field];
          if (refVal == null) continue;
          const refTbl = DRIZZLE_TABLES[ref.table];
          if (!refTbl) continue;
          const refRows = await tx
            .select({ userId: refTbl.userId })
            .from(refTbl)
            .where(eq(refTbl.id, refVal))
            .limit(1);
          if (!refRows[0] || refRows[0].userId !== userId) {
            refError = `${field} references an unknown or unauthorized ${ref.table} record`;
            break;
          }
        }
        if (refError) {
          rejected.push({ table, id: rec.id, reason: refError });
          continue;
        }

        const values = normalize(table, rec);
        txSeq = nextSeq();
        const row = {
          id: rec.id,
          userId,
          ...values,
          updatedAt: Number(rec.updatedAt),
          syncedAt: txSeq,
          deleted: rec.deleted ? 1 : 0,
        };

        await tx
          .insert(tbl)
          .values(row)
          .onConflictDoUpdate({
            target: tbl.id,
            set: row,
          });
        applied++;
      }
      return txSeq;
    });

    const out: Record<string, any[]> = {};
    let highestPulled = maxServerSeq;

    for (const table of TABLE_NAMES) {
      const tbl = DRIZZLE_TABLES[table];
      if (!tbl) continue;
      const rows = await db
        .select()
        .from(tbl)
        .where(and(eq(tbl.userId, userId), gt(tbl.syncedAt, since)))
        .orderBy(asc(tbl.syncedAt));

      for (const r of rows) {
        if (Number(r.syncedAt) > highestPulled) highestPulled = Number(r.syncedAt);
      }
      out[table] = rows.map(stripInternal);
    }

    if (stale.length > 0) {
      const byTable: Record<string, string[]> = {};
      for (const { table, id } of stale) {
        if (out[table]?.some((r) => r.id === id)) continue;
        (byTable[table] ||= []).push(id);
      }
      for (const [table, ids] of Object.entries(byTable)) {
        const tbl = DRIZZLE_TABLES[table];
        const rows = await db
          .select()
          .from(tbl)
          .where(and(eq(tbl.userId, userId), inArray(tbl.id, ids)));
        for (const r of rows) out[table].push(stripInternal(r));
      }
    }

    lastSeq = Math.max(lastSeq, highestPulled);
    return res.json({
      serverTime: highestPulled,
      applied,
      skipped,
      rejected,
      changes: out,
    });
  } catch (error: any) {
    console.error("[sync] failed:", error);
    return res.status(500).json({ error: "Sync failed. Please retry shortly." });
  }
});

export default router;
