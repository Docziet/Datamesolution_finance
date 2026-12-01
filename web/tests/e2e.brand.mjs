// Tests for the Datamesolution Finance 2.0 additions: brand identity, notifications, undo, mobile navigation, PWA assets.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import assert from "node:assert/strict";

const APP = process.env.APP_URL || "http://localhost:4173";
const email = `brand${Date.now()}@example.com`;
let ok = 0; const pass = (n) => { console.log(`  ✓ ${n}`); ok++; };
const errors = [];
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; };

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
page.on("pageerror", (e) => { errors.push(e.message); console.log("  [page error]", e.message); });
page.on("dialog", (d) => d.accept());
process.on("uncaughtException", async (e) => { console.log("\nFAILED:", e.message.split("\n")[0]); try { await page.screenshot({ path: "/tmp/brand-failure.png", fullPage: true }); } catch {} process.exit(1); });
const row = (t) => page.locator(".tx-list__item", { hasText: t });

// ---------- brand on the public screens
await page.goto(`${APP}/login`);
await page.getByRole("heading", { name: "Welcome back" }).waitFor();
assert.match(await page.title(), /Datamesolution Finance/);
await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
pass("title says Datamesolution Finance; logo images load");
assert.ok((await page.locator(".auth-aside").innerText()).includes("A product of Datamesolution Technologies"));
assert.match(await page.locator(".auth-aside").innerText(), /Datamesolution\s+Finance/i);
pass("login shows the product name and 'A product of Datamesolution Technologies'");
const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
assert.equal(bg, rgb("#F8FAFC")); pass("app background is brand off-white #F8FAFC");
const btn = await page.getByRole("button", { name: "Log in" }).evaluate((e) => getComputedStyle(e).backgroundColor);
assert.equal(btn, rgb("#393185")); pass("primary button uses the logo colour #393185");
assert.ok(await page.evaluate(() => document.fonts.check('16px "Inter Variable"') && document.fonts.check('700 16px "Plus Jakarta Sans Variable"')));
pass("brand fonts (Inter, Plus Jakarta Sans) are bundled and loaded");

// ---------- PWA identity
const manifest = await (await fetch(`${APP}/manifest.webmanifest`)).json();
assert.equal(manifest.name, "Datamesolution Finance"); assert.equal(manifest.theme_color, "#172033");
for (const i of manifest.icons) assert.equal((await fetch(APP + i.src)).status, 200);
assert.equal((await fetch(`${APP}/brand/datame-logo-original.png`)).status, 200);
pass("manifest is branded; every icon (incl. maskable) and the original logo are served");

// ---------- register, dashboard hero, nav
await page.goto(`${APP}/register`);
await page.getByLabel("Name").fill("Brand Tester");
await page.getByLabel("Email").fill(email);
await page.getByLabel("Password").fill("secret123");
await page.getByRole("button", { name: "Create account" }).click();
await page.getByText("Hello, Brand").waitFor();
await page.waitForFunction(() => document.querySelectorAll("select option").length > 5);
const navBg = await page.locator(".nav").evaluate((e) => getComputedStyle(e).backgroundColor);
assert.equal(navBg, rgb("#172033")); pass("navigation uses brand navy #172033");
const gold = await page.locator(".nav__links a.active").evaluate((e) => getComputedStyle(e, "::after").backgroundColor);
assert.equal(gold, rgb("#F5B800")); pass("selected nav indicator uses brand gold #F5B800");
await page.locator(".hero").waitFor();
assert.match(await page.locator(".hero").innerText(), /Total balance\s+₦0/);
pass("dashboard hero shows Total balance");
assert.doesNotMatch(await page.locator("body").innerText(), /ledger/i); pass("no leftover 'Ledger' product name in the UI");

// empty states
assert.ok(await page.getByText("No transactions yet").first().isVisible());
assert.ok(await page.getByText("Your score is on its way").isVisible());
pass("empty states shown for a new account");

// ---------- notifications + hero balance + undo
await page.getByPlaceholder(/spent 3500/).fill("received 100k salary");
await page.locator(".nl-box__preview", { hasText: "Salary" }).waitFor();
await page.locator(".nl-box__preview button").click();
await page.locator(".toast--success", { hasText: "Transaction added" }).waitFor();
await page.waitForFunction(() => /Total balance\s+₦100,000/.test(document.querySelector(".hero").innerText));
pass("toast confirms the add; hero balance updates to ₦100,000");

await page.getByRole("link", { name: "Transactions", exact: true }).click();
await page.getByRole("heading", { name: "Add transaction" }).waitFor();
await row("Salary").waitFor();
await row("Salary").getByRole("button", { name: "Delete" }).click();
await row("Salary").waitFor({ state: "detached" });
await page.locator(".toast", { hasText: "Transaction deleted" }).getByRole("button", { name: "Undo" }).click();
await row("Salary").waitFor();
assert.match(await row("Salary").innerText(), /100,000/);
pass("delete → 'Undo' in the toast restores the transaction");
// the undo must survive a sync round-trip (tombstone cleared on the server)
await page.waitForFunction(() => /Synced/.test(document.querySelector(".sync-badge").textContent), null, { timeout: 15000 });
const login = await (await fetch("http://localhost:4000/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: "secret123" }) })).json();
const sync = await (await fetch("http://localhost:4000/sync", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${login.token}` }, body: JSON.stringify({ since: 0, changes: [] }) })).json();
assert.equal(sync.changes.transactions.filter((t) => !t.deleted).length, 1);
pass("restored transaction is live on the server (undo synced)");

// ---------- mobile experience
await page.setViewportSize({ width: 390, height: 844 });
await page.getByRole("link", { name: "Dashboard", exact: true }).click();
await page.locator(".hero").waitFor();
assert.ok(await page.locator(".bottom-nav").isVisible());
assert.ok(!(await page.locator(".nav__links").isVisible()));
assert.equal(await page.locator(".bottom-nav a").count(), 6);
pass("mobile: bottom tab bar replaces top links");
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
assert.ok(overflow <= 1, `horizontal overflow ${overflow}px`);
pass("mobile: no horizontal scrolling on the dashboard");
for (const [name, heading] of [["Transactions", "Transactions"], ["Budgets", "Budgets"], ["Savings", "Savings"], ["Reports", "Weekly summary"], ["AI Coach", "AI Coach"]]) {
  await page.getByRole("link", { name, exact: true }).click();
  await page.getByRole("heading", { name: heading, exact: true }).first().waitFor();
  const o = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(o <= 1, `${name}: horizontal overflow ${o}px`);
}
pass("mobile: every page reachable from the bottom bar, none overflows horizontally");
await page.getByRole("link", { name: "Transactions", exact: true }).click();
await row("Salary").waitFor();
await page.screenshot({ path: "/tmp/shot-mobile-transactions.png" });
await page.getByRole("link", { name: "Dashboard", exact: true }).click();
await page.screenshot({ path: "/tmp/shot-mobile-dashboard.png" });

assert.deepEqual(errors, []); pass("no uncaught page errors");
await browser.close();
console.log(`\n${ok} checks passed`);
