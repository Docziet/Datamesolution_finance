> **Read `docs/STATUS.md` first.** This build contains the working personal-finance app (with the Income/Spent/Set-aside chips and the new
> Weekly / Monthly / Custom-range reports). The business workspaces, credit & loans, workspace-aware AI assistant, landing page and
> WhatsApp features are **not** in this zip. API keys are explained in `docs/API_KEYS_GUIDE.md`.

# Datamesolution Finance 2.0

*A product of Datamesolution Technologies* — offline-first personal finance with AI: income, expense and savings tracking.

See `docs/FEATURE_INVENTORY.md` (what exists and what is tested), `docs/BRAND.md` (palette, logo, typography).

A full-stack, installable (PWA) money tracker that **works with no internet**, **syncs automatically
when you reconnect**, and has **AI built in** — on-device AI that works offline, plus an optional
online coach powered by Claude.

```
datamesolution-finance/
  backend/   Node.js + Express + SQLite   (auth, sync API, optional Claude proxy, weekly-report cron)
  web/       React + Vite PWA              (IndexedDB database, sync engine, on-device AI, service worker)
```

## 1. Run it (VS Code, Windows/macOS/Linux)

Use **Node 20 LTS** (`node -v`). Node 24 has no prebuilt `better-sqlite3` binary yet.

```bash
# terminal 1
cd backend
npm install
npm run dev          # http://localhost:4000

# terminal 2
cd web
npm install
npm run dev          # http://localhost:5173   (development, hot reload)
```

### Testing offline mode (important)
The service worker (which lets the app *load* with no network) is enabled only in production builds:

```bash
cd web
npm run build
npm run preview      # http://localhost:4173
```
Open it, register, then in Chrome DevTools → **Network → Offline** (or turn off Wi-Fi) and reload.
The app still loads, all your data is there, and you can keep adding transactions. Switch back
online and the badge in the top bar changes from **Offline · N waiting** to **Synced**.

You can also **Install** it (the "Install app" button / browser install icon) and use it like a phone app.

### Optional: turn on the online Claude coach
Edit `backend/.env`:
```
ANTHROPIC_API_KEY=sk-ant-...
AI_MODEL=claude-sonnet-5-5
```
Restart the backend. Without a key everything still works — the coach just uses the on-device AI.

### Run the tests
```bash
cd backend && npm run dev          # leave running
cd backend && npm test             # 13 sync-protocol checks
cd web     && npm test             # 20 AI checks + 7 offline/online sync-engine checks
cd web     && npm run build && npm run preview     # then, with `npm i -D playwright`:
cd web     && npm run test:e2e         # 13 browser checks: going offline, reloading, reconnecting
cd web     && npm run test:regression  # 23 browser checks: every existing feature (CRUD, search, CSV, AI, budgets…)
cd web     && npm run test:brand       # 18 browser checks: brand tokens, toasts + undo, mobile nav, PWA assets
```

## 2. How offline + sync works

| Piece | What it does |
|---|---|
| **IndexedDB** (`web/src/lib/idb.js`) | The app's *primary* database, in the browser. The UI only ever reads/writes here, so it is instant and works offline. |
| **Service worker** (`web/public/sw.js`) | Caches the app shell so the app opens with no connection; makes it installable. |
| **Outbox** | Every local create/edit/delete sets `dirty = 1` on the record. Those records are the queue of changes waiting to sync. |
| **Sync engine** (`web/src/lib/sync.js`) | When the browser fires `online` (also on tab focus and every 60 s) it sends all dirty records to `POST /sync` and receives everything that changed on the server since its last cursor — one round-trip. |
| **Sync API** (`backend/src/routes/sync.js`) | Validates each record, applies it with **last-write-wins** on `updatedAt`, stores deletions as **tombstones** so they reach other devices, and returns the winning copy when a client's edit was stale. Re-sending is idempotent. |
| **UUIDs** | Records get their ids on the device, so things created offline never collide. |

Design decisions worth knowing: sign-up and first sign-in need a connection (once); after that
everything works offline for up to the 30-day session. Conflicts use last-write-wins (client clocks
are trusted — acceptable for a personal-finance app; a production app might use server-assigned
versions). Logging out warns if changes are unsynced.

## 3. The AI features

**On-device (offline, private, no model download — `web/src/lib/ai/`)**
- **Smart categorisation** — a Naive Bayes text classifier, seeded with keywords and *learning from your own history*.
- **Natural-language quick add** — type `spent 3500 on lunch yesterday` or `received 250k salary`; it extracts type, amount, date, note and category.
- **Spending forecast** — month-end projection blending month-to-date pace with the last 14 days.
- **Anomaly detection** — z-score check of recent purchases against your 90-day history per category, plus weekly category spikes.
- **Budget alerts**, **financial health score (0–100)**, **savings-goal ETA**, and plain-English **weekly report narrative**.
- **Offline AI coach** — intent-matching assistant that answers money questions from your local data.

**Online (optional) — Claude** via `POST /ai/chat`. The browser sends only a compact numeric summary
(totals by category, budgets, goals — never notes or individual transactions). If you're offline or the
call fails, the coach silently falls back to the on-device engine.

## 4. Data model (SQLite on the server; mirrored in IndexedDB)
`users` · `categories` · `transactions` · `savings_goals` · `budgets` — each synced table has a UUID `id`,
`updatedAt` (client clock, for conflicts), `syncedAt` (server sequence, the pull cursor) and `deleted`.

## 5. Security
bcrypt-hashed passwords · JWT auth on every API route · every query scoped to the signed-in user ·
server-side validation of every synced record · another account cannot overwrite your record ids ·
AI endpoint rate-limited · logging out wipes the local database so accounts never share data.

## 6. Ideas for next steps
React Native (Expo) client reusing the same `/sync` API · email/push delivery of the weekly report
(hook into `backend/src/jobs/weeklyReportJob.js`) · CSV import · receipts OCR · multi-currency.
