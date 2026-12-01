import { STORES, getDirty, get, put, getMeta, setMeta, countDirty } from "./idb.js";
import { api, hasAuthSession } from "../api.js";

// ---- tiny pub/sub so React can show sync state and refresh after pulls ----
let state = { status: "idle", lastSync: null, pending: 0, error: null };
const stateListeners = new Set();
const dataListeners = new Set();
const emit = (patch) => { state = { ...state, ...patch }; stateListeners.forEach((l) => l(state)); };
export const subscribeSync = (fn) => { stateListeners.add(fn); fn(state); return () => stateListeners.delete(fn); };
export const onDataChanged = (fn) => { dataListeners.add(fn); return () => dataListeners.delete(fn); };
const isOnline = () => (typeof navigator === "undefined" ? true : navigator.onLine !== false);

export async function refreshPending() {
  emit({ pending: await countDirty() });
}

let running = false;
let again = false;
let timer = null;

/**
 * Push local changes (dirty records) and pull remote ones. Safe to call any time:
 * does nothing when offline or signed out, and coalesces overlapping calls.
 */
export async function syncNow() {
  if (!hasAuthSession()) return false;
  if (!isOnline()) { emit({ status: "offline", pending: await countDirty() }); return false; }
  if (running) { again = true; return false; }

  running = true;
  emit({ status: "syncing", error: null });
  try {
    const since = (await getMeta("since")) || 0;
    const changes = [];
    const sent = new Map(); // `${store}:${id}` -> updatedAt at send time
    for (const store of STORES) {
      for (const rec of await getDirty(store)) {
        const { dirty, ...clean } = rec;
        changes.push({ table: store, record: clean });
        sent.set(`${store}:${rec.id}`, rec.updatedAt);
      }
    }

    const data = await api.sync(since, changes);

    // Mark pushed records clean — unless the user edited them again while the request was in flight.
    const rejectedIds = new Set((data.rejected || []).map((r) => `${r.table}:${r.id}`));
    if (data.rejected?.length) console.warn("[sync] server rejected records:", data.rejected);
    for (const [key, updatedAt] of sent) {
      const [store, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
      const cur = await get(store, id);
      if (cur && cur.updatedAt === updatedAt) await put(store, { ...cur, dirty: 0 });
      void rejectedIds; // rejected records are dropped from the queue too, so they can't retry forever
    }

    // Merge the server's changes. A newer local edit still waiting to sync wins (last-write-wins).
    for (const store of STORES) {
      for (const rec of data.changes?.[store] || []) {
        const cur = await get(store, rec.id);
        if (cur && cur.dirty && cur.updatedAt > rec.updatedAt) continue;
        await put(store, { ...rec, dirty: 0 });
      }
    }

    await setMeta("since", data.serverTime);
    await setMeta("lastSync", Date.now());
    emit({ status: "synced", lastSync: Date.now(), pending: await countDirty() });
    dataListeners.forEach((l) => l());
    return true;
  } catch (e) {
    if (e.status === 401) emit({ status: "auth", error: "Session expired — sign in again to keep syncing" });
    else emit({ status: isOnline() ? "error" : "offline", error: e.message });
    return false;
  } finally {
    running = false;
    if (again) { again = false; setTimeout(syncNow, 0); }
  }
}

/** Debounced trigger used after every local write. */
export function requestSync() {
  refreshPending();
  clearTimeout(timer);
  timer = setTimeout(syncNow, 500);
}

/** Hook up connectivity events + a periodic retry. Returns a cleanup function. */
export function startSyncEngine() {
  const onOnline = () => syncNow();
  const onOffline = () => refreshPending().then(() => emit({ status: "offline" }));
  const onVisible = () => { if (document.visibilityState === "visible") syncNow(); };
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);
  document.addEventListener("visibilitychange", onVisible);
  const interval = setInterval(syncNow, 60_000);
  if (!isOnline()) emit({ status: "offline" });
  getMeta("lastSync").then((t) => t && emit({ lastSync: t }));
  refreshPending();
  return () => {
    window.removeEventListener("online", onOnline);
    window.removeEventListener("offline", onOffline);
    document.removeEventListener("visibilitychange", onVisible);
    clearInterval(interval);
  };
}
