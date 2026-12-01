// Offline → online test of the real sync engine, using a fake IndexedDB against the running API.
// Start the backend first (cd ../backend && npm run dev), then: node tests/sync.test.mjs
import "fake-indexeddb/auto";
import assert from "node:assert/strict";

const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = String(v)), removeItem: (k) => delete store[k] };
let online = true;
Object.defineProperty(globalThis, "navigator", { value: { get onLine() { return online; } }, configurable: true });

const { api } = await import("../src/api.js");
const { syncNow, subscribeSync } = await import("../src/lib/sync.js");
const { put, get, getAll, countDirty, clearAll, getMeta } = await import("../src/lib/idb.js");
const { newId } = await import("../src/lib/id.js");

let ok = 0; const pass = (n) => { console.log(`  ✓ ${n}`); ok++; };
let status; subscribeSync((s) => (status = s));

const reg = await api.register({ name: "Offline Tester", email: `o${Date.now()}@example.com`, password: "secret123" });
localStorage.setItem("ft_token", reg.token);

assert.equal(await syncNow(), true);
const cats = await getAll("categories");
assert.ok(cats.length >= 10); pass("first sync downloads default categories into IndexedDB");

// ---- go offline, create + edit + delete data locally
online = false;
const food = cats.find((c) => c.name === "Food");
const mk = (over = {}) => ({ id: newId(), type: "expense", amount: 2000, note: "lunch", categoryId: food.id, date: new Date().toISOString(), updatedAt: Date.now(), deleted: 0, dirty: 1, ...over });
const t1 = mk(), t2 = mk({ amount: 700, note: "bread" }), t3 = mk({ amount: 15000, note: "data bundle" });
for (const t of [t1, t2, t3]) await put("transactions", t);
await put("savings_goals", { id: newId(), title: "Laptop", targetAmount: 300000, currentAmount: 0, deadline: null, updatedAt: Date.now(), deleted: 0, dirty: 1 });
await put("transactions", { ...t2, deleted: 1, updatedAt: t2.updatedAt + 1, dirty: 1 }); // deleted while offline

assert.equal(await syncNow(), false);
assert.equal(status.status, "offline");
assert.equal(await countDirty(), 4); pass("offline: sync is skipped and 4 changes wait in the outbox");

// ---- come back online
online = true;
assert.equal(await syncNow(), true);
assert.equal(await countDirty(), 0);
assert.equal(status.status, "synced"); pass("back online: outbox is flushed automatically");

// ---- new device: wipe local data, sign in again, everything returns from the server
await clearAll();
assert.equal((await getAll("transactions")).length, 0);
assert.equal(await syncNow(), true);
const txs = await getAll("transactions");
assert.equal(txs.length, 3);
assert.equal(txs.find((t) => t.id === t2.id).deleted, 1);
assert.equal((await getAll("savings_goals")).length, 1); pass("fresh device restores all data, including the offline deletion");

// ---- conflict: local edit older than server copy must lose; newer must win
const server = await get("transactions", t1.id);
await put("transactions", { ...server, amount: 1, updatedAt: server.updatedAt - 5000, dirty: 1 }); // stale edit
await syncNow();
assert.equal((await get("transactions", t1.id)).amount, 2000); pass("stale local edit loses to newer server data");
const cur = await get("transactions", t1.id);
await put("transactions", { ...cur, amount: 2600, amountMinor: 260000, updatedAt: cur.updatedAt + 10_000, dirty: 1 });
await syncNow();
await clearAll(); await syncNow();
assert.equal((await get("transactions", t1.id)).amount, 2600); pass("newer local edit wins and reaches other devices");

// ---- expired session keeps local data and reports it
localStorage.setItem("ft_token", "bad.token.value");
await put("transactions", mk({ note: "kept safe" }));
assert.equal(await syncNow(), false);
assert.equal(status.status, "auth");
assert.equal(await countDirty(), 1); pass("expired session: data stays queued locally, user is told to sign in");

console.log(`\n${ok} checks passed`);
process.exit(0);
