import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { useData } from "../lib/store.jsx";
import { subscribeSync } from "../lib/sync.js";
import { evaluateMonthlyBudgetSetup } from "../../../shared/budgets.js";
import { DEFAULT_BUDGET_SNOOZE_DAYS, evaluateBudgetReminderPolicy } from "../../../shared/phase1.js";
import { api } from "../api.js";
import {
  DEFAULT_NOTIFICATION_PREFS,
  POPUP_LEVELS,
  buildLiveNotifications,
  sanitizeNotificationPrefs,
  shouldSuppressPopup,
} from "../../../shared/notifications.js";

const PopupContext = createContext(null);

const PREFS_KEY = "dm_notif_prefs_v1";
const READ_KEYS_KEY = "dm_notif_read_keys_v1";
const DISMISSED_KEYS_KEY = "dm_notif_dismissed_keys_v1";
const BUDGET_SNOOZE_KEY = "dm_budget_setup_snooze_v1";

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore storage failures
  }
}

/**
 * Coordinates the In-App Notification Centre, compulsory monthly budget setup prompt,
 * user channel preferences, quiet hours, and the 4-level pop-up priority queue.
 */
export function PopupProvider({ children }) {
  const { user } = useAuth();
  const {
    ready,
    tables,
    categories,
    transactions,
    budgets,
    budgetPeriods,
    businesses,
    goals,
    unifiedDebt,
    markNotificationRead,
    markAllNotificationsRead,
  } = useData();

  const [todayAnchor] = useState(() => new Date());
  const [centreOpen, setCentreOpen] = useState(false);
  const [budgetWizardOpen, setBudgetWizardOpen] = useState(false);
  const [budgetWizardWorkspaceId, setBudgetWizardWorkspaceId] = useState("personal");
  const [snoozeState, setSnoozeState] = useState(() => loadJson(BUDGET_SNOOZE_KEY, null));
  const [reminderLoaded, setReminderLoaded] = useState(false);

  const [prefs, setPrefsState] = useState(() =>
    sanitizeNotificationPrefs(loadJson(PREFS_KEY, DEFAULT_NOTIFICATION_PREFS))
  );
  const [readKeys, setReadKeys] = useState(() => {
    const arr = loadJson(READ_KEYS_KEY, []);
    return Array.isArray(arr) ? arr.slice(-200) : [];
  });
  const [dismissedKeys, setDismissedKeys] = useState(() => {
    const arr = loadJson(DISMISSED_KEYS_KEY, []);
    return Array.isArray(arr) ? arr.slice(-200) : [];
  });
  const [syncStatus, setSyncStatus] = useState(null);
  const [isFormFocused, setIsFormFocused] = useState(false);
  const [hasOpenModal, setHasOpenModal] = useState(false);
  const [manualLevels, setManualLevels] = useState({});

  useEffect(() => subscribeSync((s) => setSyncStatus(s?.status || null)), []);

  // Track active form focus so Level 2 & Level 4 pop-ups never interrupt typing
  useEffect(() => {
    const isField = (el) => {
      if (!el || !el.tagName) return false;
      const tag = el.tagName.toUpperCase();
      if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") return false;
      return Boolean(el.closest("form"));
    };
    const onFocusIn = (e) => {
      if (isField(e.target)) setIsFormFocused(true);
    };
    const onFocusOut = () => {
      setTimeout(() => {
        setIsFormFocused(isField(document.activeElement));
      }, 60);
    };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);

  // Observe visible modal dialogs so lower-priority overlays stand down cleanly
  useEffect(() => {
    const check = () => {
      const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
      setHasOpenModal(dialogs.length > 0);
    };
    check();
    const obs = new MutationObserver(check);
    obs.observe(document.body, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, []);

  const workspaces = useMemo(() => {
    const base = [{ id: "personal", name: "Personal", currency: user?.currency || "NGN" }];
    for (const b of businesses || []) {
      if (b.deleted || b.archived) continue;
      base.push({ id: b.id, name: b.name, currency: b.currency || user?.currency || "NGN" });
    }
    return base;
  }, [businesses, user?.currency]);

  const budgetSetup = useMemo(
    () =>
      evaluateMonthlyBudgetSetup({
        budgetPeriods: budgetPeriods || [],
        workspaces,
        now: todayAnchor,
      }),
    [budgetPeriods, workspaces, todayAnchor]
  );

  // Load persisted server-side budget reminder state for current user + month
  useEffect(() => {
    let active = true;
    const mk = budgetSetup?.target?.monthKey;
    if (!user?.id || !mk) {
      setReminderLoaded(true);
      return undefined;
    }
    api
      .getBudgetReminders(mk)
      .then((res) => {
        if (!active) return;
        const found = Array.isArray(res?.states) ? res.states[0] : null;
        if (found) {
          const synced = {
            monthKey: found.monthKey,
            status: found.status,
            stage: found.stage,
            snoozeUntil: found.snoozeUntil,
          };
          setSnoozeState(synced);
          saveJson(`${BUDGET_SNOOZE_KEY}_${user.id}`, synced);
        } else {
          const local = loadJson(`${BUDGET_SNOOZE_KEY}_${user.id}`, null);
          if (local && local.monthKey === mk) setSnoozeState(local);
        }
      })
      .catch(() => {
        if (!active) return;
        const local = loadJson(`${BUDGET_SNOOZE_KEY}_${user.id}`, null);
        if (local && local.monthKey === mk) setSnoozeState(local);
      })
      .finally(() => {
        if (active) setReminderLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [user?.id, budgetSetup?.target?.monthKey]);

  const reminderPolicy = useMemo(
    () =>
      evaluateBudgetReminderPolicy({
        needsSetup: Boolean(ready && reminderLoaded && budgetSetup.needsSetup),
        monthKey: budgetSetup.target.monthKey,
        reminderState: snoozeState,
        now: todayAnchor,
      }),
    [ready, reminderLoaded, budgetSetup.needsSetup, budgetSetup.target.monthKey, snoozeState, todayAnchor]
  );

  const budgetPromptSnoozed = Boolean(
    ready && budgetSetup.needsSetup && !reminderPolicy.shouldPrompt
  );

  const openBudgetWizard = useCallback(
    (workspaceId) => {
      const fallbackWs = budgetSetup.pendingWorkspaces[0]?.id || "personal";
      setBudgetWizardWorkspaceId(workspaceId || fallbackWs);
      setBudgetWizardOpen(true);
    },
    [budgetSetup.pendingWorkspaces]
  );

  const closeBudgetWizard = useCallback(() => {
    setBudgetWizardOpen(false);
  }, []);

  const snoozeBudgetPrompt = useCallback(async (days = DEFAULT_BUDGET_SNOOZE_DAYS) => {
    const snoozeUntil = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
    const next = {
      monthKey: budgetSetup.target.monthKey,
      status: "snoozed",
      stage: budgetSetup.stage,
      snoozeUntil,
    };
    setSnoozeState(next);
    if (user?.id) saveJson(`${BUDGET_SNOOZE_KEY}_${user.id}`, next);
    setBudgetWizardOpen(false);
    try {
      await api.saveBudgetReminder({
        monthKey: budgetSetup.target.monthKey,
        status: "snoozed",
        stage: budgetSetup.stage,
        snoozeDays: days,
      });
    } catch {
      // local fallback already saved
    }
  }, [budgetSetup.target.monthKey, budgetSetup.stage, user?.id]);

  const updatePrefs = useCallback((updater) => {
    setPrefsState((prev) => {
      const rawNext = typeof updater === "function" ? updater(prev) : updater;
      const clean = sanitizeNotificationPrefs(rawNext);
      saveJson(PREFS_KEY, clean);
      return clean;
    });
  }, []);

  const notifications = useMemo(
    () =>
      buildLiveNotifications({
        persisted: tables.notifications || [],
        unifiedDebt,
        budgets,
        categories,
        transactions,
        goals,
        currency: user?.currency || "NGN",
        readKeys,
        dismissedKeys,
        prefs,
        syncStatus,
        budgetSetup: ready ? budgetSetup : null,
        now: todayAnchor,
      }),
    [tables.notifications, unifiedDebt, budgets, categories, transactions, goals, user?.currency, readKeys, dismissedKeys, prefs, syncStatus, budgetSetup, ready, todayAnchor]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const activeLevels = useMemo(() => {
    const levels = new Set(Object.values(manualLevels));
    if (syncStatus === "auth") levels.add(POPUP_LEVELS.CRITICAL);
    if (budgetWizardOpen) levels.add(POPUP_LEVELS.REQUIRED);
    for (const n of notifications) {
      if (!n.read && n.priority <= POPUP_LEVELS.REQUIRED) {
        levels.add(n.priority);
      }
    }
    return [...levels];
  }, [manualLevels, syncStatus, budgetWizardOpen, notifications]);

  const registerPopupLevel = useCallback((key, level) => {
    setManualLevels((prev) => {
      if (prev[key] === level) return prev;
      return { ...prev, [key]: level };
    });
  }, []);

  const unregisterPopupLevel = useCallback((key) => {
    setManualLevels((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const canShowLevel = useCallback(
    (level, category = "system") =>
      !shouldSuppressPopup({
        level,
        category,
        prefs,
        activeLevels,
        isFormFocused,
        hasOpenModal,
        now: todayAnchor,
      }),
    [prefs, activeLevels, isFormFocused, hasOpenModal, todayAnchor]
  );

  const markRead = useCallback(
    async (item) => {
      if (!item) return;
      if (item.persisted) {
        await markNotificationRead(item.id);
      } else {
        setReadKeys((prev) => {
          if (prev.includes(item.dedupKey)) return prev;
          const next = [...prev.slice(-199), item.dedupKey];
          saveJson(READ_KEYS_KEY, next);
          return next;
        });
      }
    },
    [markNotificationRead]
  );

  const dismissNotification = useCallback(
    async (item) => {
      if (!item) return;
      if (item.persisted) {
        await markNotificationRead(item.id);
      }
      setDismissedKeys((prev) => {
        if (prev.includes(item.dedupKey)) return prev;
        const next = [...prev.slice(-199), item.dedupKey];
        saveJson(DISMISSED_KEYS_KEY, next);
        return next;
      });
    },
    [markNotificationRead]
  );

  const markAllRead = useCallback(async () => {
    await markAllNotificationsRead();
    const liveKeys = notifications.filter((n) => !n.persisted).map((n) => n.dedupKey);
    if (liveKeys.length > 0) {
      setReadKeys((prev) => {
        const merged = [...new Set([...prev, ...liveKeys])].slice(-200);
        saveJson(READ_KEYS_KEY, merged);
        return merged;
      });
    }
  }, [markAllNotificationsRead, notifications]);

  const value = useMemo(
    () => ({
      centreOpen,
      openCentre: () => setCentreOpen(true),
      closeCentre: () => setCentreOpen(false),
      toggleCentre: () => setCentreOpen((o) => !o),
      notifications,
      unreadCount,
      prefs,
      updatePrefs,
      markRead,
      markAllRead,
      dismissNotification,
      activeLevels,
      isFormFocused,
      hasOpenModal,
      registerPopupLevel,
      unregisterPopupLevel,
      canShowLevel,
      workspaces,
      budgetSetup,
      budgetPromptSnoozed,
      budgetWizardOpen,
      budgetWizardWorkspaceId,
      openBudgetWizard,
      closeBudgetWizard,
      snoozeBudgetPrompt,
    }),
    [
      centreOpen,
      notifications,
      unreadCount,
      prefs,
      updatePrefs,
      markRead,
      markAllRead,
      dismissNotification,
      activeLevels,
      isFormFocused,
      hasOpenModal,
      registerPopupLevel,
      unregisterPopupLevel,
      canShowLevel,
      workspaces,
      budgetSetup,
      budgetPromptSnoozed,
      budgetWizardOpen,
      budgetWizardWorkspaceId,
      openBudgetWizard,
      closeBudgetWizard,
      snoozeBudgetPrompt,
    ]
  );

  return <PopupContext.Provider value={value}>{children}</PopupContext.Provider>;
}

export function usePopup() {
  return useContext(PopupContext);
}
