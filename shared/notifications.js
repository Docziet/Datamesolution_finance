// Shared notification taxonomy, 4-level pop-up priority hierarchy, preferences,
// deduplicated live alert builder, and quiet-hours evaluation.

import { budgetPeriodReport } from "./budgets.js";
import { fmtMinor } from "./money.js";

export const NOTIFICATION_CATEGORIES = [
  { key: "budget", label: "Budget & Setup", icon: "budgets", defaultInApp: true, defaultWa: true, locked: false },
  { key: "transaction", label: "Transactions", icon: "transactions", defaultInApp: true, defaultWa: false, locked: false },
  { key: "debt", label: "Debt & Repayments", icon: "credit", defaultInApp: true, defaultWa: true, locked: false },
  { key: "savings", label: "Savings", icon: "savings", defaultInApp: true, defaultWa: false, locked: false },
  { key: "business", label: "Business & Credit", icon: "business", defaultInApp: true, defaultWa: true, locked: false },
  { key: "ai", label: "AI Insights", icon: "coach", defaultInApp: true, defaultWa: false, locked: false },
  { key: "billing", label: "Billing & Plan", icon: "wallet", defaultInApp: true, defaultWa: true, locked: false },
  { key: "system", label: "WhatsApp & Sync", icon: "info", defaultInApp: true, defaultWa: false, locked: false },
  { key: "security", label: "Security & Account", icon: "shield", defaultInApp: true, defaultWa: true, locked: true },
];

export const POPUP_LEVELS = {
  CRITICAL: 1, // Never suppressed: security, session expiry, payment failures, sync conflicts
  REQUIRED: 2, // Deferred during active forms/modals: compulsory monthly budget setup, pending verifications
  CONTEXTUAL: 3, // Rate-limited & centre-logged: 80%/100%/exceeded budgets, overdue debts, milestones, toasts
  PROMOTIONAL: 4, // Suppressed whenever Levels 1-3 active or inside forms/modals
};

export const POPUP_LEVEL_LABELS = {
  1: "Critical",
  2: "Action Required",
  3: "Update",
  4: "Promotion",
};

export const DEFAULT_NOTIFICATION_PREFS = {
  channels: Object.fromEntries(
    NOTIFICATION_CATEGORIES.map((c) => [c.key, { inApp: c.defaultInApp, whatsapp: c.defaultWa }])
  ),
  quietHours: {
    enabled: false,
    start: "22:00",
    end: "07:00",
  },
};

export function sanitizeNotificationPrefs(raw) {
  const channels = {};
  for (const cat of NOTIFICATION_CATEGORIES) {
    const incoming = raw?.channels?.[cat.key];
    if (cat.locked) {
      channels[cat.key] = { inApp: true, whatsapp: true };
    } else {
      channels[cat.key] = {
        inApp: typeof incoming?.inApp === "boolean" ? incoming.inApp : cat.defaultInApp,
        whatsapp: typeof incoming?.whatsapp === "boolean" ? incoming.whatsapp : cat.defaultWa,
      };
    }
  }
  const qStart = /^\d{2}:\d{2}$/.test(raw?.quietHours?.start || "") ? raw.quietHours.start : "22:00";
  const qEnd = /^\d{2}:\d{2}$/.test(raw?.quietHours?.end || "") ? raw.quietHours.end : "07:00";
  return {
    channels,
    quietHours: {
      enabled: Boolean(raw?.quietHours?.enabled),
      start: qStart,
      end: qEnd,
    },
  };
}

export function classifyNotificationCategory(kind = "") {
  const k = String(kind || "").toLowerCase();
  if (/security|auth|session|password|login|breach|conflict/.test(k)) return "security";
  if (/billing|plan|subscription|paystack|invoice|payment_fail/.test(k)) return "billing";
  if (/budget|spend_limit/.test(k)) return "budget";
  if (/debt|loan|owed|repay|overdue|due_soon/.test(k)) return "debt";
  if (/saving|goal|milestone/.test(k)) return "savings";
  if (/business|sale|customer|credit|receivable|supplier/.test(k)) return "business";
  if (/ai|coach|insight|forecast|anomaly/.test(k)) return "ai";
  if (/whatsapp|sync|offline|backup|system/.test(k)) return "system";
  return "transaction";
}

export function priorityOfNotification(n) {
  if (n && Number.isInteger(n.priority) && n.priority >= 1 && n.priority <= 4) {
    return n.priority;
  }
  const category = n?.category || classifyNotificationCategory(n?.kind);
  const k = String(n?.kind || "").toLowerCase();
  if (category === "security" || /fail|critical|expired|conflict/.test(k)) {
    return POPUP_LEVELS.CRITICAL;
  }
  if (/budget_setup|manual_verify|required|pending_approval/.test(k)) {
    return POPUP_LEVELS.REQUIRED;
  }
  if (/promo|banner|marketing|offer/.test(k)) {
    return POPUP_LEVELS.PROMOTIONAL;
  }
  return POPUP_LEVELS.CONTEXTUAL;
}

export function notificationRoute(n) {
  if (n?.route) return n.route;
  const cat = n?.category || classifyNotificationCategory(n?.kind);
  if (cat === "budget") return "/budgets";
  if (cat === "debt") return "/owed";
  if (cat === "savings") return "/savings";
  if (cat === "business") return n?.businessId ? `/business?ws=${n.businessId}` : "/business";
  if (cat === "ai") return "/coach";
  if (cat === "billing") return "/settings#billing";
  if (cat === "system" || cat === "security") return "/settings#notifications";
  return "/transactions";
}

export function isInQuietHours(prefs, now = new Date()) {
  if (!prefs?.quietHours?.enabled) return false;
  const [sh, sm] = String(prefs.quietHours.start || "22:00").split(":").map(Number);
  const [eh, em] = String(prefs.quietHours.end || "07:00").split(":").map(Number);
  if ([sh, sm, eh, em].some((x) => !Number.isFinite(x))) return false;
  const curMin = now.getHours() * 60 + now.getMinutes();
  const startMin = sh * 60 + sm;
  const endMin = eh * 60 + em;
  if (startMin === endMin) return false;
  if (startMin < endMin) {
    return curMin >= startMin && curMin < endMin;
  }
  return curMin >= startMin || curMin < endMin;
}

/**
 * 4-level pop-up suppression gate.
 * Level 1 (Critical) is NEVER suppressed — even inside active forms, modals, or quiet hours.
 * Level 2 (Required) is deferred while user is typing in a form or another modal is open.
 * Level 3 (Contextual) respects category muting, quiet hours, and active Level 1 critical alerts.
 * Level 4 (Promotional) is hidden whenever Levels 1-3 are active or user is inside a form/modal.
 */
export function shouldSuppressPopup({
  level = POPUP_LEVELS.CONTEXTUAL,
  category = "transaction",
  prefs = DEFAULT_NOTIFICATION_PREFS,
  activeLevels = [],
  isFormFocused = false,
  hasOpenModal = false,
  now = new Date(),
} = {}) {
  const safePrefs = sanitizeNotificationPrefs(prefs);
  if (level === POPUP_LEVELS.CRITICAL || category === "security") {
    return false;
  }
  const hasHigherOrEq = (maxLevel) => activeLevels.some((l) => Number(l) <= maxLevel);

  if (level === POPUP_LEVELS.REQUIRED) {
    if (isFormFocused || hasOpenModal) return true;
    if (hasHigherOrEq(POPUP_LEVELS.CRITICAL)) return true;
    return false;
  }

  if (level === POPUP_LEVELS.CONTEXTUAL) {
    if (safePrefs.channels[category]?.inApp === false) return true;
    if (isInQuietHours(safePrefs, now)) return true;
    if (hasHigherOrEq(POPUP_LEVELS.CRITICAL)) return true;
    return false;
  }

  // Promotional (Level 4)
  if (isFormFocused || hasOpenModal) return true;
  if (hasHigherOrEq(POPUP_LEVELS.CONTEXTUAL)) return true;
  if (isInQuietHours(safePrefs, now)) return true;
  return false;
}

export function filterNotifications(items = [], { category = "all", unreadOnly = false } = {}) {
  return (items || []).filter((n) => {
    if (unreadOnly && n.read) return false;
    if (category && category !== "all" && n.category !== category) return false;
    return true;
  });
}

/**
 * Merges persisted DB notifications with deduplicated real-time derived alerts
 * (overdue debts, 80%/100%/exceeded budgets, achieved savings goals, sync/auth alerts).
 */
export function buildLiveNotifications({
  persisted = [],
  unifiedDebt = null,
  budgets = [],
  categories = [],
  transactions = [],
  goals = [],
  currency = "NGN",
  readKeys = [],
  dismissedKeys = [],
  prefs = DEFAULT_NOTIFICATION_PREFS,
  syncStatus = null,
  budgetSetup = null,
  now = new Date(),
} = {}) {
  const safePrefs = sanitizeNotificationPrefs(prefs);
  const readSet = new Set(readKeys || []);
  const dismissedSet = new Set(dismissedKeys || []);
  const seen = new Set();
  const out = [];
  const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const fmt = (m) => fmtMinor(m, currency);

  const push = (item) => {
    const key = item.dedupKey || item.id;
    if (!key || seen.has(key) || dismissedSet.has(key)) return;
    seen.add(key);
    const category = item.category || classifyNotificationCategory(item.kind);
    const priority = priorityOfNotification({ ...item, category });
    // Security alerts can never be muted
    if (category !== "security" && safePrefs.channels[category]?.inApp === false && !item.persisted) {
      return;
    }
    const read = Boolean(item.read) || readSet.has(key);
    out.push({
      id: item.id,
      dedupKey: key,
      persisted: Boolean(item.persisted),
      kind: item.kind || "general",
      category,
      priority,
      title: item.title,
      body: item.body || "",
      businessId: item.businessId || null,
      route: notificationRoute({ ...item, category }),
      read,
      createdAt: item.createdAt || now.toISOString(),
    });
  };

  // 1. Persisted notifications from PostgreSQL/IndexedDB
  for (const n of persisted || []) {
    if (n.deleted) continue;
    push({
      id: n.id,
      dedupKey: n.id,
      persisted: true,
      kind: n.kind,
      title: n.title,
      body: n.body || "",
      businessId: n.businessId || null,
      read: Boolean(n.read),
      createdAt: n.createdAt || new Date(n.updatedAt || now.getTime()).toISOString(),
    });
  }

  // 2. Critical session/sync auth alert (Level 1 — non-suppressible)
  if (syncStatus === "auth") {
    push({
      id: "live:sync_auth_expired",
      dedupKey: "live:sync_auth_expired",
      kind: "security_session_expired",
      category: "security",
      priority: POPUP_LEVELS.CRITICAL,
      title: "Session expired — sign in to sync",
      body: "Your local changes are safe on this device. Sign in again to resume syncing.",
      route: "/login",
      createdAt: now.toISOString(),
    });
  }

  // 2b. Compulsory monthly budget setup reminder (Level 2 — Action Required)
  if (budgetSetup?.needsSetup && budgetSetup.dedupKey) {
    const names = budgetSetup.pendingWorkspaces.map((w) => w.name).join(", ");
    const isOverdue = budgetSetup.stage === "overdue";
    push({
      id: budgetSetup.dedupKey,
      dedupKey: budgetSetup.dedupKey,
      kind: "budget_setup_required",
      category: "budget",
      priority: POPUP_LEVELS.REQUIRED,
      title: isOverdue
        ? `Set up your ${budgetSetup.target.label} budget`
        : `${budgetSetup.target.label} budget setup (${budgetSetup.stageBadge})`,
      body: `Pending workspace${budgetSetup.pendingWorkspaces.length === 1 ? "" : "s"}: ${names}. Confirm limits, carry forward last month, or explicitly skip.`,
      route: "/budgets?setup=1",
      createdAt: now.toISOString(),
    });
  }

  // 3. Budget thresholds (80%, 100%, exceeded) for current month
  if (Array.isArray(budgets) && budgets.length > 0) {
    const report = budgetPeriodReport({
      budgets,
      transactions,
      categories,
      mode: "month",
      year: now.getFullYear(),
      month: now.getMonth(),
      now,
    });
    for (const item of report.items || []) {
      if (item.limitMinor <= 0) continue;
      if (item.spentMinor > item.limitMinor) {
        const over = item.spentMinor - item.limitMinor;
        push({
          id: `live:budget_over:${item.categoryId}:${monthKey}`,
          dedupKey: `live:budget_over:${item.categoryId}:${monthKey}`,
          kind: "budget_exceeded",
          category: "budget",
          priority: POPUP_LEVELS.CONTEXTUAL,
          title: `${item.name} budget exceeded`,
          body: `You are ${fmt(over)} over your ${fmt(item.limitMinor)} monthly limit (${item.pctRounded}%).`,
          route: "/budgets",
          createdAt: now.toISOString(),
        });
      } else if (item.pct >= 1) {
        push({
          id: `live:budget_100:${item.categoryId}:${monthKey}`,
          dedupKey: `live:budget_100:${item.categoryId}:${monthKey}`,
          kind: "budget_reached",
          category: "budget",
          priority: POPUP_LEVELS.CONTEXTUAL,
          title: `${item.name} reached 100%`,
          body: `You have used your full ${fmt(item.limitMinor)} monthly limit for ${item.name}.`,
          route: "/budgets",
          createdAt: now.toISOString(),
        });
      } else if (item.pct >= 0.8) {
        push({
          id: `live:budget_80:${item.categoryId}:${monthKey}`,
          dedupKey: `live:budget_80:${item.categoryId}:${monthKey}`,
          kind: "budget_warning",
          category: "budget",
          priority: POPUP_LEVELS.CONTEXTUAL,
          title: `${item.name} at ${item.pctRounded}% of budget`,
          body: `${fmt(item.remainingMinor)} remaining from ${fmt(item.limitMinor)} this month.`,
          route: "/budgets",
          createdAt: now.toISOString(),
        });
      }
    }
  }

  // 4. Overdue unified debt summary
  if (unifiedDebt && unifiedDebt.totalOverdueMinor > 0) {
    const overdueCount = (unifiedDebt.contacts || []).filter((c) => c.totalOverdueMinor > 0).length;
    push({
      id: `live:debt_overdue:${monthKey}:${overdueCount}`,
      dedupKey: `live:debt_overdue:${monthKey}:${overdueCount}`,
      kind: "debt_overdue",
      category: "debt",
      priority: POPUP_LEVELS.CONTEXTUAL,
      title: `${fmt(unifiedDebt.totalOverdueMinor)} overdue balance${overdueCount === 1 ? "" : "s"}`,
      body: `${overdueCount} contact${overdueCount === 1 ? " has" : "s have"} past-due balances awaiting follow-up or settlement.`,
      route: "/owed",
      createdAt: now.toISOString(),
    });
  }

  // 5. Savings milestones reached
  for (const g of goals || []) {
    const target = Number.isSafeInteger(g.targetAmountMinor)
      ? g.targetAmountMinor
      : Math.round((Number(g.targetAmount) || 0) * 100);
    const current = Number.isSafeInteger(g.currentAmountMinor)
      ? g.currentAmountMinor
      : Math.round((Number(g.currentAmount) || 0) * 100);
    if (target > 0 && current >= target) {
      push({
        id: `live:goal_done:${g.id}`,
        dedupKey: `live:goal_done:${g.id}`,
        kind: "savings_milestone",
        category: "savings",
        priority: POPUP_LEVELS.CONTEXTUAL,
        title: `Goal reached: ${g.title}`,
        body: `You saved ${fmt(current)} toward your ${fmt(target)} target.`,
        route: "/savings",
        createdAt: now.toISOString(),
      });
    }
  }

  return out.sort((a, b) => {
    if (a.read !== b.read) return a.read ? 1 : -1;
    if (a.priority !== b.priority) return a.priority - b.priority;
    return String(b.createdAt).localeCompare(String(a.createdAt));
  });
}
