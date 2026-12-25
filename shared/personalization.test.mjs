import test from "node:test";
import assert from "node:assert/strict";
import {
  USER_FOCUS_OPTIONS,
  getFocusShortcuts,
  getTailoredOnboardingSteps,
  loadUserFocus,
  saveUserFocus,
} from "./personalization.js";

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, v),
  };
}

test("saveUserFocus and loadUserFocus round-trip valid focus options scoped per user", () => {
  const store = memoryStorage();
  assert.deepEqual(loadUserFocus("u1", store), { selectedIds: [], dismissed: false, configured: false });

  saveUserFocus("u1", ["held_vows", "business_sales", "invalid_id", "held_vows"], { dismissed: false }, store);
  const loaded = loadUserFocus("u1", store);
  assert.deepEqual(loaded.selectedIds, ["held_vows", "business_sales"]);
  assert.equal(loaded.configured, true);
  assert.equal(loaded.dismissed, false);

  // Scoped per user id
  assert.equal(loadUserFocus("u2", store).configured, false);
  assert.equal(USER_FOCUS_OPTIONS.length, 5);
});

test("getFocusShortcuts and getTailoredOnboardingSteps reflect chosen user activities", () => {
  const shortcuts = getFocusShortcuts(["held_vows", "debts_loans"], { hasVowFunds: true });
  assert.deepEqual(shortcuts.map((s) => s.id), ["held_vows", "debts_loans"]);
  assert.equal(shortcuts[0].label, "Vows & Held Funds");

  const steps = getTailoredOnboardingSteps(["held_vows"], { txCount: 0, projectCount: 0, goalCount: 0 });
  assert.equal(steps[0].id, "tx");
  assert.equal(steps[1].id, "vow");
  assert.ok(steps.some((s) => s.title.includes("vow")));
});
