// Real-browser end-to-end test of the offline-first behaviour (needs: playwright, backend on :4000, `npm run preview` on :4173)
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import assert from "node:assert/strict";

const APP = process.env.APP_URL || "http://localhost:4173";
const API = process.env.API_URL || "http://localhost:4000";
const email = `e2e${Date.now()}@example.com`;
let ok = 0; const pass = (n) => { console.log(`  ✓ ${n}`); ok++; };

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await context.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort()); // sandbox has no internet for fonts
const page = await context.newPage();
page.on("pageerror", (e) => console.log("  [page error]", e.message));

// 1. register online
await page.goto(`${APP}/register`);
await page.getByLabel("Name").fill("E2E Tester");
await page.getByLabel("Email").fill(email);
await page.getByLabel("Password").fill("secret123");
await page.getByRole("button", { name: "Create account" }).click();
await page.getByText("Hello, E2E").waitFor();
pass("register → dashboard");

await page.waitForFunction(() => document.querySelectorAll("select option").length > 5, null, { timeout: 10000 });
pass("default categories synced into the local database");

// 2. AI quick add (online)
const nl = page.getByPlaceholder(/spent 3500/);
await nl.fill("spent 3500 on lunch yesterday");
await page.locator(".nl-box__preview", { hasText: "Food" }).waitFor();
pass("on-device AI parsed the sentence and picked 'Food'");
await page.locator(".nl-box__preview button").click();
await page.locator(".tx-list", { hasText: "Lunch" }).waitFor();
pass("quick-added transaction appears in recent activity");

// 3. make sure the service worker controls the page, then go offline
await page.evaluate(() => navigator.serviceWorker.ready);
await page.reload({ waitUntil: "domcontentloaded" });
await page.getByText("Hello, E2E").waitFor();
await page.waitForFunction(() => navigator.serviceWorker.controller);
await page.waitForFunction(() => document.querySelector(".sync-badge")?.textContent.includes("Synced"), null, { timeout: 15000 });
pass("service worker active, data synced");

await context.setOffline(true);
await page.reload({ waitUntil: "domcontentloaded" });
await page.getByText("Hello, E2E").waitFor({ timeout: 10000 });
pass("OFFLINE: app reloads from the service-worker cache");
await page.locator(".tx-list", { hasText: "Lunch" }).waitFor();
pass("OFFLINE: previously saved data is still there (IndexedDB)");
await page.locator(".offline-banner").waitFor();
pass("OFFLINE: banner shown");

// 4. work offline
await page.getByPlaceholder(/spent 3500/).fill("received 250k salary");
await page.locator(".nl-box__preview", { hasText: "Salary" }).waitFor();
await page.locator(".nl-box__preview button").click();
await page.locator(".tx-list__item", { hasText: "pending sync" }).first().waitFor();
await page.waitForFunction(() => /Offline.*1 waiting/.test(document.querySelector(".sync-badge")?.textContent || ""));
pass("OFFLINE: new transaction saved locally and queued ('1 waiting')");

await page.getByRole("link", { name: "AI Coach", exact: true }).click();
await page.getByPlaceholder("Ask about your money…").fill("how much did I spend this month?");
await page.getByRole("button", { name: "Send" }).click();
await page.locator(".bubble--assistant", { hasText: "3,500" }).waitFor();
await page.locator(".bubble__engine", { hasText: "On-device" }).last().waitFor();
pass("OFFLINE: AI coach answers from on-device engine");

await page.getByRole("link", { name: "Reports", exact: true }).click();
await page.getByText("Weekly summary").waitFor();
await page.locator(".narrative", { hasText: "250,000" }).waitFor();
pass("OFFLINE: weekly report generated on-device");

// 5. reconnect → auto sync
await context.setOffline(false);
await page.waitForFunction(() => /Synced/.test(document.querySelector(".sync-badge")?.textContent || "") , null, { timeout: 20000 });
pass("ONLINE again: queued change synced automatically");

// 6. verify on the server
const login = await (await fetch(`${API}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: "secret123" }) })).json();
const s = await (await fetch(`${API}/sync`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${login.token}` }, body: JSON.stringify({ since: 0, changes: [] }) })).json();
const notes = s.changes.transactions.map((t) => `${t.type}:${t.amount}`).sort();
assert.deepEqual(notes, ["expense:3500", "income:250000"]);
pass("server database contains both transactions");

await page.getByRole("link", { name: "Dashboard", exact: true }).click();
await page.getByText("Hello, E2E").waitFor();
await page.screenshot({ path: "/tmp/ledger-dashboard.png", fullPage: true });
await page.getByRole("link", { name: "AI Coach", exact: true }).click();
await page.getByRole("heading", { name: "AI Coach" }).waitFor();
await page.getByPlaceholder("Ask about your money…").fill("will I overspend this month?");
await page.getByRole("button", { name: "Send" }).click();
await page.locator(".bubble--assistant", { hasText: "month end" }).waitFor();
await page.screenshot({ path: "/tmp/ledger-coach.png" });
await page.setViewportSize({ width: 390, height: 844 });
await page.getByRole("link", { name: "Dashboard", exact: true }).click();
await page.getByText("Hello, E2E").waitFor();
await page.screenshot({ path: "/tmp/ledger-mobile.png", fullPage: true });

await browser.close();
console.log(`\n${ok} checks passed`);
