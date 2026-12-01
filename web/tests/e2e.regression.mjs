// Regression suite for every existing feature (needs: playwright, backend :4000, `npm run preview` :4173).
// Run it BEFORE and AFTER any UI change — it must pass identically.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import assert from "node:assert/strict";
import fs from "node:fs";

const APP = process.env.APP_URL || "http://localhost:4173";
const email = `reg${Date.now()}@example.com`;
let ok = 0; const pass = (n) => { console.log(`  ✓ ${n}`); ok++; };
const errors = [];

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
await context.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
const page = await context.newPage();
page.on("pageerror", (e) => { errors.push(e.message); console.log("  [page error]", e.message); });
page.on("dialog", (d) => d.accept());

process.on("uncaughtException", async (e) => { // on failure, save evidence of what the page looked like
  console.log("\nFAILED:", e.message.split("\n")[0]);
  try { await page.screenshot({ path: "/tmp/regression-failure.png", fullPage: true }); console.log((await page.locator("body").innerText()).slice(0, 900)); } catch {}
  process.exit(1);
});
const go = (name) => page.getByRole("link", { name, exact: true }).click();
const row = (text) => page.locator(".tx-list__item", { hasText: text });
async function addTx({ type, amount, note, category }) {
  await page.locator(".tx-form__type").getByRole("button", { name: type, exact: true }).click();
  await page.getByLabel("Amount").fill(String(amount));
  await page.getByLabel("Note").fill(note);
  await page.waitForTimeout(150);
  if (category) await page.locator("form.tx-form").getByLabel("Category").selectOption({ label: category });
  await page.getByRole("button", { name: `Add ${type}`, exact: true }).click();
  await row(note).first().waitFor();
}

// ---------- Authentication
await page.goto(`${APP}/register`);
await page.getByLabel("Name").fill("Reg Tester");
await page.getByLabel("Email").fill(email);
await page.getByLabel("Password").fill("secret123");
await page.getByRole("button", { name: "Create account" }).click();
await page.getByText("Hello, Reg").waitFor();
await page.waitForFunction(() => document.querySelectorAll("select option").length > 5, null, { timeout: 10000 });
pass("auth: register and land on the dashboard");

// ---------- Transactions: create
await go("Transactions");
await page.getByRole("heading", { name: "Add transaction" }).waitFor();
await addTx({ type: "income", amount: 80000, note: "Freelance project", category: "Freelance" });
await addTx({ type: "expense", amount: 12000, note: "Groceries", category: "Food" });
await addTx({ type: "expense", amount: 3000, note: "Bolt ride", category: "Transport" });
await addTx({ type: "expense", amount: 4500, note: "Netflix", category: "Entertainment" });
await addTx({ type: "expense", amount: 50000, note: "House rent", category: "Rent" });
await addTx({ type: "expense", amount: 2000, note: "Airtime", category: "Utilities" });
assert.equal(await page.locator(".tx-list__item").count(), 6);
pass("transactions: create income and expenses (6 saved)");

// ---------- Edit
await row("Groceries").getByRole("button", { name: "Edit" }).click();
await page.getByRole("heading", { name: "Edit transaction" }).waitFor();
await page.getByLabel("Amount").fill("15000");
await page.getByRole("button", { name: "Save changes" }).click();
await row("15,000").waitFor();
assert.equal(await row("12,000").count(), 0);
await page.getByRole("heading", { name: "Add transaction" }).waitFor();
pass("transactions: edit an amount");

// ---------- Delete
await row("Netflix").getByRole("button", { name: "Delete" }).click();
await row("Netflix").waitFor({ state: "detached" });
assert.equal(await page.locator(".tx-list__item").count(), 5);
pass("transactions: delete");

// ---------- Search & filter
const search = page.getByPlaceholder(/Search notes/);
await search.fill("bolt");
await page.waitForFunction(() => document.querySelectorAll(".tx-list__item").length === 1);
assert.match(await page.locator(".tx-list__item").innerText(), /Bolt ride/);
await search.fill("");
await page.waitForFunction(() => document.querySelectorAll(".tx-list__item").length === 5);
pass("transactions: search");

const filters = page.locator(".filters select");
await filters.nth(0).selectOption("income");
await page.waitForFunction(() => document.querySelectorAll(".tx-list__item").length === 1);
assert.equal(await page.locator(".tx-list__item:not(.tx-list__item--income)").count(), 0);
await filters.nth(0).selectOption("");
await filters.nth(1).selectOption({ label: "Food" });
await page.waitForFunction(() => document.querySelectorAll(".tx-list__item").length === 1);
assert.match(await page.locator(".tx-list__item").innerText(), /Groceries/);
await filters.nth(1).selectOption("");
await page.waitForFunction(() => document.querySelectorAll(".tx-list__item").length === 5);
pass("transactions: filter by type and by category");

// ---------- CSV export
const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Export CSV/ }).click()]);
assert.match(dl.suggestedFilename(), /transactions-\d{4}-\d{2}-\d{2}\.csv$/);
const csv = fs.readFileSync(await dl.path(), "utf8");
assert.ok(csv.startsWith("Date,Type,Category,Amount,Note"));
assert.ok(csv.includes('"Groceries"') && csv.includes("15000") && csv.includes('"Food"'));
assert.ok(!csv.includes("Netflix"));
assert.equal(csv.trim().split("\n").length, 6); // header + 5 rows
pass("CSV export: correct header, rows, edited value, deleted row excluded");

// ---------- AI quick entry
await go("Dashboard");
await page.getByText("Hello, Reg").waitFor();
await page.getByPlaceholder(/spent 3500/).fill("spent 2,500 on suya yesterday");
await page.locator(".nl-box__preview", { hasText: "Food" }).waitFor();
await page.locator(".nl-box__preview button").click();
await row("Suya").waitFor();
assert.match(await row("Suya").innerText(), /2,500/);
pass("AI quick entry: sentence → expense, Food, ₦2,500");

// ---------- Dashboard analytics
const fp = page.locator(".panel", { hasText: "Spending forecast" });
await fp.locator(".recharts-wrapper").waitFor();
await fp.locator(".recharts-curve").first().waitFor();
assert.ok((await fp.locator(".recharts-curve").count()) >= 1);
pass("forecast: chart renders");
assert.doesNotMatch(await page.locator(".stat-card", { hasText: "Projected spend" }).innerText(), /₦0\b/);
pass("forecast: projected month-end spend is calculated");
await page.locator('svg[aria-label^="Health score"]').waitFor();
pass("health score: shown once enough transactions exist");
assert.ok((await page.locator(".insights .insight").count()) >= 1);
pass("insights: at least one insight generated");

// ---------- Budgets
await go("Budgets");
await page.getByRole("heading", { name: "New budget" }).waitFor();
await page.locator("form.tx-form").getByLabel("Category").selectOption({ label: "Food" });
await page.getByLabel("Monthly limit").fill("10000");
await page.getByRole("button", { name: "Set budget" }).click();
await page.locator(".budget-list li", { hasText: "Food" }).waitFor();
await page.locator(".pill", { hasText: "Over budget" }).waitFor();
pass("budgets: create budget and detect it is exceeded (₦17,500 of ₦10,000)");
await page.getByRole("button", { name: "Remove" }).click();
await page.getByText(/No budgets yet/).waitFor();
pass("budgets: remove");

// ---------- Savings
await go("Savings");
await page.getByRole("heading", { name: "New goal" }).waitFor();
await page.getByLabel("Title").fill("Laptop");
await page.getByLabel("Target amount").fill("300000");
await page.getByRole("button", { name: "Create goal" }).click();
const goal = page.locator(".goal-card", { hasText: "Laptop" });
await goal.waitFor();
await goal.locator(".goal-card__contribute input").fill("20000");
await goal.getByRole("button", { name: "Contribute" }).click();
await goal.getByText(/20,000 of .*300,000 \(7%\)/).waitFor();
await goal.getByText(/\/month/).waitFor();
pass("savings: create goal, contribute, progress and ETA");
await go("Transactions");
await row("Contribution to").waitFor();
pass("savings: contribution is recorded as a savings transaction");
await go("Savings");
await page.locator(".goal-card", { hasText: "Laptop" }).getByRole("button", { name: "Delete" }).click();
await page.getByText(/No goals yet/).waitFor();
pass("savings: delete goal");

// ---------- Reports
await go("Reports");
await page.getByRole("heading", { name: "Weekly summary" }).waitFor();
assert.match(await page.locator(".narrative").innerText(), /You earned/);
assert.match(await page.locator(".stat-card", { hasText: "Income" }).first().innerText(), /80,000/);
const label0 = await page.locator(".week-nav__label").innerText();
await page.getByRole("button", { name: /Previous/ }).click();
await page.waitForFunction((l) => document.querySelector(".week-nav__label").innerText !== l, label0);
await page.getByRole("button", { name: /Next/ }).click();
await page.waitForFunction((l) => document.querySelector(".week-nav__label").innerText === l, label0);
await page.getByRole("heading", { name: "8-week trend" }).waitFor();
await page.getByRole("button", { name: /Print/ }).waitFor();
pass("reports: weekly summary, narrative, week navigation, trend chart, print");

// ---------- AI Coach
await go("AI Coach");
await page.getByRole("heading", { name: "AI Coach" }).waitFor();
await page.getByPlaceholder("Ask about your money…").fill("how much did I spend on food this month?");
await page.getByRole("button", { name: "Send" }).click();
await page.locator(".bubble--assistant", { hasText: /Food/ }).last().waitFor();
assert.match(await page.locator(".bubble--assistant").last().innerText(), /17,500/);
pass("AI coach: answers a spending question correctly (₦17,500)");
await page.getByRole("button", { name: /financial health/i }).click();
await page.locator(".bubble--assistant", { hasText: /health score/i }).waitFor();
pass("AI coach: suggestion chip works");

// ---------- Authentication (log out / in)
await page.getByRole("button", { name: "Log out" }).click();
await page.getByRole("heading", { name: "Welcome back" }).waitFor();
await page.getByLabel("Email").fill(email);
await page.getByLabel("Password").fill("wrong-password");
await page.getByRole("button", { name: "Log in" }).click();
await page.getByText("Invalid email or password").waitFor();
pass("auth: wrong password is rejected with a clear message");
await page.getByLabel("Password").fill("secret123");
await page.getByRole("button", { name: "Log in" }).click();
await page.getByText("Hello, Reg").waitFor();
await go("Transactions");
await row("Groceries").waitFor();
await row("Suya").waitFor();
pass("auth: log back in — all data restored from the server");

assert.deepEqual(errors, []);
pass("no uncaught page errors during the whole run");

await browser.close();
console.log(`\n${ok} checks passed`);
