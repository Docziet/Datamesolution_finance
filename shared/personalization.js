// User focus personalization helpers: lets each user tailor Dashboard shortcuts & first-run guidance
// to their main financial activities without hiding any part of the app.

export const USER_FOCUS_OPTIONS = [
  {
    id: "daily_budget",
    label: "Personal Spending & Budgets",
    description: "Log daily income & expenses, watch monthly category limits, and see what's safe to spend.",
    icon: "budgets",
    primaryRoute: "/transactions",
  },
  {
    id: "savings_wealth",
    label: "Savings Goals & Net Worth",
    description: "Grow emergency funds and targets, track assets, and review financial progress reports.",
    icon: "savings",
    primaryRoute: "/savings",
  },
  {
    id: "business_sales",
    label: "Small Business & Customers",
    description: "Record sales, expenses, customer credit, invoices, and business profit separately.",
    icon: "business",
    primaryRoute: "/business",
  },
  {
    id: "held_vows",
    label: "Held Funds, Churches & Vows",
    description: "Manage pledges, church groups, escrow funds, and Google Sheet / Excel imports cleanly.",
    icon: "users",
    primaryRoute: "/transactions?tab=projects",
  },
  {
    id: "debts_loans",
    label: "Borrowing & Lending",
    description: "Track money owed to you or by you, part repayments, and due dates across contacts.",
    icon: "credit",
    primaryRoute: "/transactions?tab=obligations",
  },
];

const VALID_IDS = new Set(USER_FOCUS_OPTIONS.map((o) => o.id));
const KEY_PREFIX = "dm_user_focus_v1";

function storageKey(userId) {
  return `${KEY_PREFIX}:${userId || "anon"}`;
}

export function loadUserFocus(userId, storage = typeof localStorage !== "undefined" ? localStorage : null) {
  if (!storage) return { selectedIds: [], dismissed: false, configured: false };
  try {
    const raw = storage.getItem(storageKey(userId));
    if (!raw) return { selectedIds: [], dismissed: false, configured: false };
    const parsed = JSON.parse(raw);
    const selectedIds = Array.isArray(parsed?.selectedIds)
      ? parsed.selectedIds.filter((id) => VALID_IDS.has(id))
      : [];
    return {
      selectedIds,
      dismissed: Boolean(parsed?.dismissed),
      configured: selectedIds.length > 0 || Boolean(parsed?.configured),
    };
  } catch {
    return { selectedIds: [], dismissed: false, configured: false };
  }
}

export function saveUserFocus(
  userId,
  selectedIds,
  { dismissed = false } = {},
  storage = typeof localStorage !== "undefined" ? localStorage : null
) {
  const clean = Array.isArray(selectedIds)
    ? [...new Set(selectedIds.filter((id) => VALID_IDS.has(id)))]
    : [];
  const payload = {
    selectedIds: clean,
    dismissed: Boolean(dismissed),
    configured: clean.length > 0,
    updatedAt: new Date().toISOString(),
  };
  if (storage) {
    try {
      storage.setItem(storageKey(userId), JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }
  return payload;
}

export function getFocusShortcuts(selectedIds = [], { hasBusinesses = false, hasVowFunds = false } = {}) {
  const ids = selectedIds.length > 0 ? selectedIds : ["daily_budget", "savings_wealth"];
  const map = {
    daily_budget: {
      id: "daily_budget",
      label: "Budgets",
      hint: "Monthly spending limits",
      to: "/budgets",
      icon: "budgets",
    },
    savings_wealth: {
      id: "savings_wealth",
      label: "Savings Goals",
      hint: "Track your targets",
      to: "/savings",
      icon: "savings",
    },
    business_sales: {
      id: "business_sales",
      label: hasBusinesses ? "Business Desk" : "Start Business",
      hint: hasBusinesses ? "Sales, profit & credit" : "Separate business books",
      to: "/business",
      icon: "business",
    },
    held_vows: {
      id: "held_vows",
      label: hasVowFunds ? "Vows & Held Funds" : "Create Vow Fund",
      hint: "Import Excel / CSV sheets",
      to: "/transactions?tab=projects",
      icon: "users",
    },
    debts_loans: {
      id: "debts_loans",
      label: "Debts & Loans",
      hint: "Borrowed & lent money",
      to: "/transactions?tab=obligations",
      icon: "credit",
    },
  };
  return ids.filter((id) => map[id]).map((id) => map[id]);
}

export function getTailoredOnboardingSteps(selectedIds = [], counts = {}) {
  const focus = new Set(selectedIds || []);
  const steps = [
    {
      id: "tx",
      title: "Record your first transaction",
      hint: "Log an income or expense to bring your balance and reports alive.",
      done: (counts.txCount || 0) > 0,
      to: "/transactions?new=1",
    },
  ];

  if (focus.has("held_vows")) {
    steps.push({
      id: "vow",
      title: "Create a vow or held fund",
      hint: "Keep church vows, group pledges, or escrow funds separate — import from Excel or Google Sheets anytime.",
      done: (counts.projectCount || 0) > 0,
      to: "/transactions?tab=projects",
    });
  }
  if (focus.has("business_sales")) {
    steps.push({
      id: "biz",
      title: "Set up your business workspace",
      hint: "Keep business sales, expenses, and customer credit cleanly separated from personal cash.",
      done: (counts.businessCount || 0) > 0,
      to: "/business",
    });
  }
  if (focus.has("debts_loans")) {
    steps.push({
      id: "debt",
      title: "Track borrowing or lending",
      hint: "Record money you owe or lent out with due dates and partial repayment history.",
      done: (counts.obligationCount || 0) > 0,
      to: "/transactions?tab=obligations",
    });
  }
  if (focus.has("daily_budget") || (!focus.has("held_vows") && !focus.has("business_sales") && !focus.has("debts_loans"))) {
    steps.push({
      id: "budget",
      title: "Set a monthly budget",
      hint: "Give a spending category a limit so you can spot overspending early.",
      done: (counts.budgetCount || 0) > 0,
      to: "/budgets",
    });
  }
  if (focus.has("savings_wealth") || steps.length < 3) {
    steps.push({
      id: "goal",
      title: "Create a savings goal",
      hint: "Pick a target like an emergency fund or rent and track progress.",
      done: (counts.goalCount || 0) > 0,
      to: "/savings",
    });
  }

  return steps.slice(0, 4);
}
