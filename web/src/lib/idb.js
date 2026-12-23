// Minimal promise wrapper over IndexedDB. This is the app's primary offline-first cache:
// the UI reads and writes here; the sync engine mirrors it to PostgreSQL when online.
export const STORES = [
  "contacts",
  "contact_methods",
  "businesses",
  "categories",
  "transactions",
  "savings_goals",
  "budgets",
  "budget_periods",
  "customers",
  "channels",
  "sales",
  "obligations",
  "payments",
  "biz_expenses",
  "transfers",
  "personal_obligations",
  "personal_repayments",
  "obligation_allocations",
  "external_projects",
  "project_entries",
  "notifications",
  "reminder_log",
  "debt_audit_logs",
  "ai_conversations",
  "ai_messages",
];

const DB_NAME = "ledger";
const DB_VERSION = 6;
let dbPromise;

export function openDB() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const s of STORES) {
          if (!db.objectStoreNames.contains(s)) {
            const store = db.createObjectStore(s, { keyPath: "id" });
            store.createIndex("dirty", "dirty");
          }
        }
        if (!db.objectStoreNames.contains("meta")) {
          db.createObjectStore("meta");
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

const reqP = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
const txDone = (t) => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });

export async function getAll(store) {
  const db = await openDB();
  return reqP(db.transaction(store).objectStore(store).getAll());
}
export async function get(store, id) {
  const db = await openDB();
  return reqP(db.transaction(store).objectStore(store).get(id));
}
export async function put(store, record) {
  const db = await openDB();
  const t = db.transaction(store, "readwrite");
  t.objectStore(store).put(record);
  return txDone(t);
}
export async function getDirty(store) {
  const db = await openDB();
  return reqP(db.transaction(store).objectStore(store).index("dirty").getAll(1));
}
export async function countDirty() {
  let n = 0;
  for (const s of STORES) n += (await getDirty(s)).length;
  return n;
}
export async function getMeta(key) {
  const db = await openDB();
  return reqP(db.transaction("meta").objectStore("meta").get(key));
}
export async function setMeta(key, value) {
  const db = await openDB();
  const t = db.transaction("meta", "readwrite");
  t.objectStore("meta").put(value, key);
  return txDone(t);
}
export async function clearAll() {
  const db = await openDB();
  const t = db.transaction([...STORES, "meta"], "readwrite");
  for (const s of [...STORES, "meta"]) t.objectStore(s).clear();
  return txDone(t);
}
