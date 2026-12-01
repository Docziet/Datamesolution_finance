// Integration test — run the server first (npm run dev), then: npm test
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const BASE = process.env.BASE_URL || "http://localhost:4000";
const post = async (path, body, token) => {
  const r = await fetch(BASE + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const sync = (token, since, changes = []) => post("/sync", { since, changes }, token);
const tx = (over = {}) => ({
  id: randomUUID(), type: "expense", amount: 1500, note: "lunch", categoryId: null,
  date: new Date().toISOString(), updatedAt: Date.now(), deleted: 0, ...over,
});

let passed = 0;
const ok = (name) => console.log(`  ✓ ${name}`) || passed++;

const email = `t${Date.now()}@example.com`;
const a = await post("/auth/register", { name: "A", email, password: "secret123" });
assert.equal(a.status, 201); ok("register");
const tokA = a.body.token;

let r = await sync(tokA, 0);
assert.equal(r.status, 200);
assert.ok(r.body.changes.categories.length >= 10); ok("first sync pulls seeded default categories");
const cursor1 = r.body.serverTime;

// Device 1 creates records while "offline", then pushes them in one batch
const t1 = tx(), t2 = tx({ amount: 300, note: "bread" });
r = await sync(tokA, cursor1, [{ table: "transactions", record: t1 }, { table: "transactions", record: t2 }]);
assert.equal(r.body.applied, 2); assert.equal(r.body.rejected.length, 0); ok("batch push of offline changes");

// Device 2 (fresh, since=0) sees them
r = await sync(tokA, 0);
assert.equal(r.body.changes.transactions.length, 2); ok("second device pulls pushed transactions");

// Idempotent resend
r = await sync(tokA, 0, [{ table: "transactions", record: t1 }]);
assert.equal(r.body.applied, 0); assert.equal(r.body.skipped, 1); ok("re-sending the same change is idempotent");

// Last-write-wins: stale edit is ignored, newer edit wins
r = await sync(tokA, 0, [{ table: "transactions", record: { ...t1, amount: 9, updatedAt: t1.updatedAt - 1000 } }]);
assert.equal(r.body.skipped, 1);
r = await sync(tokA, 0, [{ table: "transactions", record: { ...t1, amount: 2500, updatedAt: t1.updatedAt + 1000 } }]);
assert.equal(r.body.applied, 1);
assert.equal(r.body.changes.transactions.find((x) => x.id === t1.id).amount, 2500); ok("last-write-wins conflict resolution");

// Tombstone deletion propagates
const cursor2 = r.body.serverTime;
r = await sync(tokA, cursor2, [{ table: "transactions", record: { ...t2, deleted: 1, updatedAt: t2.updatedAt + 5000 } }]);
r = await sync(tokA, cursor2);
assert.equal(r.body.changes.transactions.find((x) => x.id === t2.id).deleted, 1); ok("deletions propagate as tombstones");

// Cursor returns only newer changes
r = await sync(tokA, r.body.serverTime);
assert.equal(r.body.changes.transactions.length, 0); ok("cursor returns only new changes");

// Validation + isolation
r = await sync(tokA, 0, [{ table: "transactions", record: tx({ amount: -5 }) }, { table: "nope", record: tx() }]);
assert.equal(r.body.rejected.length, 2); ok("invalid records are rejected, not stored");

const b = await post("/auth/register", { name: "B", email: `b${email}`, password: "secret123" });
r = await sync(b.body.token, 0, [{ table: "transactions", record: { ...t1, updatedAt: Date.now() + 99999 } }]);
assert.equal(r.body.rejected.length, 1); ok("another account cannot overwrite my record id");
r = await sync(b.body.token, 0);
assert.equal(r.body.changes.transactions.length, 0); ok("accounts are isolated");

r = await post("/sync", { since: 0, changes: [] });
assert.equal(r.status, 401); ok("sync requires authentication");

r = await post("/ai/chat", { message: "hi", context: {} }, tokA);
assert.ok([503, 200, 502].includes(r.status)); ok(`AI endpoint reachable (status ${r.status} — 503 means no API key set, fine)`);

console.log(`\n${passed} checks passed`);
