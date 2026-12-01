import { Router } from "express";
import { db, nextSeq, currentSeq } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { TABLES, fieldsOf, validateRecord, normalize } from "../syncSchema.js";

const router = Router();
router.use(requireAuth);

// Prepared statements per table
const stmts = {};
for (const table of Object.keys(TABLES)) {
  const fields = fieldsOf(table);
  const cols = ["id", "userId", ...fields, "updatedAt", "syncedAt", "deleted"];
  stmts[table] = {
    existing: db.prepare(`SELECT userId, updatedAt FROM ${table} WHERE id = ?`),
    upsert: db.prepare(
      `INSERT OR REPLACE INTO ${table} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`
    ),
    pull: db.prepare(`SELECT * FROM ${table} WHERE userId = ? AND syncedAt > ? ORDER BY syncedAt`),
    byId: db.prepare(`SELECT * FROM ${table} WHERE id = ?`),
    fields,
  };
}

/**
 * POST /sync   { since: number, changes: [{ table, record }] }
 *
 * One round-trip: the client pushes everything it changed while offline, and receives everything
 * that changed on the server since its last cursor. Conflicts resolve by last-write-wins on
 * `updatedAt`. Re-sending the same change is harmless (idempotent).
 */
router.post("/", (req, res) => {
  const since = Number(req.body?.since) || 0;
  const changes = req.body?.changes;
  if (!Array.isArray(changes)) return res.status(400).json({ error: "changes must be an array" });
  if (changes.length > 5000) return res.status(413).json({ error: "Too many changes in one request" });

  const rejected = [];
  let applied = 0;
  let skipped = 0;
  const stale = []; // client edits that lost to a newer server copy: send the winner back

  db.transaction(() => {
    for (const ch of changes) {
      const table = ch?.table;
      const rec = ch?.record;
      if (!TABLES[table]) {
        rejected.push({ table, id: rec?.id, reason: "unknown table" });
        continue;
      }
      const err = validateRecord(table, rec);
      if (err) {
        rejected.push({ table, id: rec?.id, reason: err });
        continue;
      }
      const s = stmts[table];
      const existing = s.existing.get(rec.id);
      if (existing && existing.userId !== req.userId) {
        rejected.push({ table, id: rec.id, reason: "id belongs to another account" });
        continue;
      }
      if (existing && existing.updatedAt >= rec.updatedAt) {
        skipped++; // server copy is newer (or identical) — last write wins
        if (existing.updatedAt > rec.updatedAt) stale.push({ table, id: rec.id });
        continue;
      }
      const values = normalize(table, rec);
      s.upsert.run(
        rec.id,
        req.userId,
        ...s.fields.map((f) => values[f]),
        rec.updatedAt,
        nextSeq(),
        rec.deleted ? 1 : 0
      );
      applied++;
    }
  })();

  const out = {};
  for (const table of Object.keys(TABLES)) {
    out[table] = stmts[table].pull.all(req.userId, since).map(({ userId, syncedAt, ...row }) => row);
  }
  // The client's stale edit lost; make sure it receives the winning server version even if it
  // is older than the client's cursor.
  for (const { table, id } of stale) {
    if (out[table].some((r) => r.id === id)) continue;
    const { userId, syncedAt, ...row } = stmts[table].byId.get(id);
    out[table].push(row);
  }

  res.json({ serverTime: currentSeq(), applied, skipped, rejected, changes: out });
});

export default router;
