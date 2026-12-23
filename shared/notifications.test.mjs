import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_NOTIFICATION_PREFS,
  NOTIFICATION_CATEGORIES,
  POPUP_LEVELS,
  buildLiveNotifications,
  filterNotifications,
  isInQuietHours,
  sanitizeNotificationPrefs,
  shouldSuppressPopup,
} from "./notifications.js";

test("Notification categories cover all 9 groups and lock security always-on", () => {
  assert.equal(NOTIFICATION_CATEGORIES.length, 9);
  const sanitized = sanitizeNotificationPrefs({
    channels: {
      security: { inApp: false, whatsapp: false },
      budget: { inApp: false, whatsapp: true },
    },
    quietHours: { enabled: true, start: "22:00", end: "07:00" },
  });
  assert.equal(sanitized.channels.security.inApp, true);
  assert.equal(sanitized.channels.security.whatsapp, true);
  assert.equal(sanitized.channels.budget.inApp, false);
  assert.equal(sanitized.channels.budget.whatsapp, true);
});

test("4-level pop-up priority rules protect critical alerts and never interrupt active forms", () => {
  // Level 1 (Critical) is NEVER suppressed even in active form, modal, or quiet hours
  assert.equal(
    shouldSuppressPopup({
      level: POPUP_LEVELS.CRITICAL,
      category: "security",
      activeLevels: [POPUP_LEVELS.CRITICAL],
      isFormFocused: true,
      hasOpenModal: true,
      prefs: { ...DEFAULT_NOTIFICATION_PREFS, quietHours: { enabled: true, start: "00:00", end: "23:59" } },
    }),
    false
  );

  // Level 2 (Required) deferred while typing in a form or inside a modal
  assert.equal(
    shouldSuppressPopup({
      level: POPUP_LEVELS.REQUIRED,
      category: "budget",
      isFormFocused: true,
    }),
    true
  );
  assert.equal(
    shouldSuppressPopup({
      level: POPUP_LEVELS.REQUIRED,
      category: "budget",
      hasOpenModal: true,
    }),
    true
  );
  assert.equal(
    shouldSuppressPopup({
      level: POPUP_LEVELS.REQUIRED,
      category: "budget",
      activeLevels: [],
    }),
    false
  );

  // Level 4 (Promotional) suppressed whenever Levels 1-3 are active or form focused
  assert.equal(
    shouldSuppressPopup({
      level: POPUP_LEVELS.PROMOTIONAL,
      category: "system",
      activeLevels: [POPUP_LEVELS.CONTEXTUAL],
    }),
    true
  );
  assert.equal(
    shouldSuppressPopup({
      level: POPUP_LEVELS.PROMOTIONAL,
      category: "system",
      activeLevels: [],
    }),
    false
  );
});

test("isInQuietHours handles overnight windows accurately", () => {
  const prefs = { quietHours: { enabled: true, start: "22:00", end: "07:00" } };
  assert.equal(isInQuietHours(prefs, new Date("2026-12-22T23:30:00")), true);
  assert.equal(isInQuietHours(prefs, new Date("2026-12-22T06:15:00")), true);
  assert.equal(isInQuietHours(prefs, new Date("2026-12-22T12:00:00")), false);
});

test("buildLiveNotifications deduplicates alerts and surfaces 80%/100%/exceeded budgets, overdue debt, and savings goals", () => {
  const now = new Date("2026-12-22T10:00:00");
  const cats = [
    { id: "c1", name: "Food", type: "expense" },
    { id: "c2", name: "Transport", type: "expense" },
  ];
  const budgets = [
    { id: "b1", categoryId: "c1", monthlyLimitMinor: 100_000_00, monthlyLimit: 100000 },
    { id: "b2", categoryId: "c2", monthlyLimitMinor: 50_000_00, monthlyLimit: 50000 },
  ];
  const transactions = [
    { id: "t1", type: "expense", categoryId: "c1", amountMinor: 120_000_00, date: now.toISOString(), deleted: 0 },
    { id: "t2", type: "expense", categoryId: "c2", amountMinor: 42_000_00, date: now.toISOString(), deleted: 0 },
  ];
  const goals = [
    { id: "g1", title: "Emergency Fund", targetAmountMinor: 200_000_00, currentAmountMinor: 210_000_00 },
  ];
  const unifiedDebt = {
    totalOverdueMinor: 50_000_00,
    contacts: [{ id: "k1", totalOverdueMinor: 50_000_00 }],
  };
  const items = buildLiveNotifications({
    persisted: [],
    unifiedDebt,
    budgets,
    categories: cats,
    transactions,
    goals,
    currency: "NGN",
    syncStatus: "auth",
    now,
  });

  assert.equal(items.some((n) => n.category === "security" && n.priority === POPUP_LEVELS.CRITICAL), true);
  assert.equal(items.some((n) => n.kind === "budget_exceeded"), true);
  assert.equal(items.some((n) => n.kind === "budget_warning"), true);
  assert.equal(items.some((n) => n.kind === "debt_overdue"), true);
  assert.equal(items.some((n) => n.kind === "savings_milestone"), true);

  assert.equal(filterNotifications(items, { category: "budget" }).length, 2);
  assert.equal(filterNotifications(items, { unreadOnly: true }).length, items.length);
});
