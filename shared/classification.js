// Financial classification rules, protected system categories, and plain-language debt/capital intent detection.
// Ensures loans received, loans given, owner capital, and principal repayments never distort operating P&L.
const rid = () => globalThis.crypto.randomUUID();
const live = (a) => (a || []).filter((x) => !x.deleted);

export const CLASSIFICATION_META = {
  operating_income: {
    key: "operating_income",
    label: "Operating Income",
    txType: "income",
    affectsPnl: true,
    direction: "inflow",
    description: "Earned salary, sales, service fees, or regular personal income.",
  },
  operating_expense: {
    key: "operating_expense",
    label: "Operating Expense",
    txType: "expense",
    affectsPnl: true,
    direction: "outflow",
    description: "Day-to-day living or business operating costs.",
  },
  savings: {
    key: "savings",
    label: "Savings / Reserve",
    txType: "savings",
    affectsPnl: false,
    direction: "reserve",
    description: "Money set aside into savings goals.",
  },
  loan_received: {
    key: "loan_received",
    label: "Loan Received",
    txType: "income",
    affectsPnl: false,
    direction: "financing_inflow",
    description: "Borrowed money. Increases cash and creates a loan liability — not earned income.",
  },
  loan_given: {
    key: "loan_given",
    label: "Loan Given",
    txType: "expense",
    affectsPnl: false,
    direction: "lending_outflow",
    description: "Money lent to someone. Decreases cash and creates a receivable — not an expense.",
  },
  owner_capital: {
    key: "owner_capital",
    label: "Owner Capital Contribution",
    txType: "income",
    affectsPnl: false,
    direction: "equity_inflow",
    description: "Owner funds injected into a business. Increases cash — not business revenue.",
  },
  financing_inflow: {
    key: "financing_inflow",
    label: "Other Financing Inflow",
    txType: "income",
    affectsPnl: false,
    direction: "financing_inflow",
    description: "Non-operating cash inflow such as grant or capital advance.",
  },
  principal_repayment: {
    key: "principal_repayment",
    label: "Loan Principal Repayment",
    txType: "expense",
    affectsPnl: false,
    direction: "liability_reduction",
    description: "Repaying borrowed principal. Reduces loan liability — not an expense.",
  },
  interest_expense: {
    key: "interest_expense",
    label: "Interest Expense",
    txType: "expense",
    affectsPnl: true,
    direction: "outflow",
    description: "Interest paid on borrowed money. Counts as a financing expense.",
  },
  loan_fee: {
    key: "loan_fee",
    label: "Loan Fees",
    txType: "expense",
    affectsPnl: true,
    direction: "outflow",
    description: "Origination, processing, or late fees on borrowed money.",
  },
  receivable_collection: {
    key: "receivable_collection",
    label: "Receivable Collection",
    txType: "income",
    affectsPnl: false,
    direction: "asset_settlement",
    description: "Someone repaying money they owed you. Settles a receivable — not new revenue.",
  },
  opening_balance: {
    key: "opening_balance",
    label: "Opening Balance",
    txType: "income",
    affectsPnl: false,
    direction: "equity_inflow",
    description: "Starting cash and bank balance when you began tracking. Never inflates income or budgets.",
  },
  balance_adjustment: {
    key: "balance_adjustment",
    label: "Balance Adjustment",
    txType: "expense",
    affectsPnl: false,
    direction: "equity_adjustment",
    description: "Downward reconciliation to match real bank/cash balances. Never inflates expenses or budgets.",
  },
};

export const SYSTEM_CATEGORY_DEFS = [
  {
    systemKey: "loan_received",
    name: "Loan Received",
    type: "income",
    classification: "loan_received",
    color: "#393185",
    icon: "credit",
  },
  {
    systemKey: "loan_given",
    name: "Loan Given",
    type: "expense",
    classification: "loan_given",
    color: "#2563EB",
    icon: "wallet",
  },
  {
    systemKey: "owner_capital",
    name: "Owner Capital Contribution",
    type: "income",
    classification: "owner_capital",
    color: "#7C3AED",
    icon: "business",
  },
  {
    systemKey: "financing_inflow",
    name: "Other Financing Inflow",
    type: "income",
    classification: "financing_inflow",
    color: "#0284C7",
    icon: "trend",
  },
  {
    systemKey: "principal_repayment",
    name: "Loan Principal Repayment",
    type: "expense",
    classification: "principal_repayment",
    color: "#475569",
    icon: "arrowUp",
  },
  {
    systemKey: "interest_expense",
    name: "Interest Expense",
    type: "expense",
    classification: "interest_expense",
    color: "#D97706",
    icon: "tag",
  },
  {
    systemKey: "loan_fee",
    name: "Loan Fees",
    type: "expense",
    classification: "loan_fee",
    color: "#B45309",
    icon: "tag",
  },
  {
    systemKey: "receivable_collection",
    name: "Receivable Collection",
    type: "income",
    classification: "receivable_collection",
    color: "#059669",
    icon: "check",
  },
];

const NON_OPERATING_INFLOW_CLASSES = new Set([
  "loan_received",
  "owner_capital",
  "financing_inflow",
  "receivable_collection",
  "opening_balance",
]);

const NON_OPERATING_OUTFLOW_CLASSES = new Set([
  "loan_given",
  "principal_repayment",
  "balance_adjustment",
]);

export function resolveTxClassification(tx, categoryLookup = null) {
  if (!tx) return "operating_expense";
  if (tx.classification) return tx.classification;
  const cat = categoryLookup && tx.categoryId ? categoryLookup.get(tx.categoryId) : null;
  if (cat?.classification) return cat.classification;
  if (tx.type === "income") return "operating_income";
  if (tx.type === "savings") return "savings";
  return "operating_expense";
}

export function isOperatingIncomeClassification(cls) {
  return !cls || cls === "operating_income";
}

export function isOperatingExpenseClassification(cls) {
  return !cls || cls === "operating_expense" || cls === "interest_expense" || cls === "loan_fee";
}

export function isFinancingClassification(cls) {
  return NON_OPERATING_INFLOW_CLASSES.has(cls) || NON_OPERATING_OUTFLOW_CLASSES.has(cls);
}

/**
 * Generates any missing protected system categories for a workspace ("personal" => businessId: null, or businessId).
 */
export function missingSystemCategories(existingCategories = [], businessId = null, nowMs = Date.now()) {
  const scoped = live(existingCategories).filter((c) => (businessId ? c.businessId === businessId : !c.businessId));
  const out = [];
  for (let i = 0; i < SYSTEM_CATEGORY_DEFS.length; i++) {
    const def = SYSTEM_CATEGORY_DEFS[i];
    const exists = scoped.some(
      (c) =>
        c.systemKey === def.systemKey ||
        c.classification === def.classification ||
        c.name.trim().toLowerCase() === def.name.toLowerCase()
    );
    if (!exists) {
      out.push({
        table: "categories",
        record: {
          id: rid(),
          businessId: businessId || null,
          name: def.name,
          type: def.type,
          classification: def.classification,
          isSystem: 1,
          systemKey: def.systemKey,
          color: def.color,
          icon: def.icon,
          archived: 0,
          updatedAt: nowMs + i,
          deleted: 0,
        },
      });
    }
  }
  return out;
}

export function isSystemCategory(category) {
  return Boolean(category && (Number(category.isSystem) === 1 || category.isSystem === true || category.systemKey));
}

/**
 * Protects system accounting categories from deletion, archiving, or changing accounting classification.
 * Renaming and colour changes remain permitted.
 */
export function validateCategoryMutation(category, action = "delete", patch = {}) {
  if (!category) return { ok: false, error: "Category not found." };
  const isProtected = isSystemCategory(category);
  if (!isProtected) return { ok: true };

  if (action === "delete" || action === "archive") {
    return {
      ok: false,
      error: `"${category.name}" is a protected system accounting category and cannot be deleted or archived.`,
    };
  }
  if (action === "update") {
    if (patch.type && patch.type !== category.type) {
      return {
        ok: false,
        error: `Cannot change transaction direction on system category "${category.name}".`,
      };
    }
    if (patch.classification !== undefined && patch.classification !== category.classification) {
      return {
        ok: false,
        error: `Cannot change accounting classification on system category "${category.name}".`,
      };
    }
  }
  return { ok: true };
}

/**
 * Plain-language keyword detector for smart debt, loan, and capital classification prompts.
 */
export function detectTransactionIntent({ type = "expense", note = "", category = null } = {}) {
  if (category?.classification && category.classification !== "operating_income" && category.classification !== "operating_expense") {
    const meta = CLASSIFICATION_META[category.classification];
    return {
      suggestedClassification: category.classification,
      confidence: 0.95,
      title: meta?.label || "Financing Transaction",
      explanation: meta?.description || "",
      fromCategory: true,
    };
  }

  const text = String(note || "").trim().toLowerCase();
  if (!text) return null;

  // Borrowing / Loan Received
  if (
    type === "income" &&
    /\b(borrow(?:ed)?|loan\s+received|got\s+a?\s*loan|loan\s+from|credit\s+facility|overdraft|microfinance|moniepoint\s+loan|carbon\s+loan|fairmoney|branch\s+loan|palmcredit|bank\s+loan|borrowed\s+from)\b/i.test(
      text
    )
  ) {
    return {
      suggestedClassification: "loan_received",
      confidence: 0.9,
      title: "Looks like Loan Received (borrowed money)",
      explanation:
        "Borrowed money increases your cash balance and creates a loan liability — it will not inflate your earned income or profit.",
      fromCategory: false,
    };
  }

  // Owner capital injection
  if (
    type === "income" &&
    /\b(owner\s+capital|capital\s+contribution|capital\s+injection|equity\s+injection|invested\s+in\s+business|added\s+capital|my\s+capital)\b/i.test(
      text
    )
  ) {
    return {
      suggestedClassification: "owner_capital",
      confidence: 0.88,
      title: "Looks like Owner Capital Contribution",
      explanation:
        "Owner capital increases business cash without counting as sales revenue.",
      fromCategory: false,
    };
  }

  // Receivable collection / someone paying me back
  if (
    type === "income" &&
    /\b(repaid\s+me|paid\s+me\s+back|loan\s+repayment\s+from|debt\s+recovery|debt\s+collection|customer\s+repaid|settled\s+debt|settlement\s+from)\b/i.test(
      text
    )
  ) {
    return {
      suggestedClassification: "receivable_collection",
      confidence: 0.85,
      title: "Looks like Receivable Collection",
      explanation:
        "Collecting money owed to you settles a receivable and increases cash without double-counting revenue.",
      fromCategory: false,
    };
  }

  // Lending / Loan Given
  if (
    type === "expense" &&
    /\b(lent|loan\s+given|loan\s+to|gave\s+.*\s+loan|borrowed\s+me|advanced\s+cash|staff\s+loan|salary\s+advance)\b/i.test(
      text
    )
  ) {
    return {
      suggestedClassification: "loan_given",
      confidence: 0.88,
      title: "Looks like Loan Given (money lent out)",
      explanation:
        "Money you lend creates a loan receivable rather than counting as an ordinary expense.",
      fromCategory: false,
    };
  }

  // Repaying a loan
  if (
    type === "expense" &&
    /\b(repay|repaid|loan\s+repayment|paid\s+back\s+loan|loan\s+installment|loan\s+instalment|pay\s+back\s+debt|settled\s+loan)\b/i.test(
      text
    )
  ) {
    return {
      suggestedClassification: "principal_repayment",
      confidence: 0.86,
      title: "Looks like Loan Repayment",
      explanation:
        "Repaying principal reduces your loan liability. You can also split out any interest or fees separately.",
      fromCategory: false,
    };
  }

  // Pure interest or loan processing fee
  if (
    type === "expense" &&
    /\b(loan\s+interest|interest\s+charge|interest\s+expense|bank\s+interest)\b/i.test(text)
  ) {
    return {
      suggestedClassification: "interest_expense",
      confidence: 0.84,
      title: "Looks like Interest Expense",
      explanation: "Loan interest is tracked as a financing cost that lowers net profit.",
      fromCategory: false,
    };
  }

  if (
    type === "expense" &&
    /\b(loan\s+fee|origination\s+fee|processing\s+fee|late\s+fee|penalty\s+fee)\b/i.test(text)
  ) {
    return {
      suggestedClassification: "loan_fee",
      confidence: 0.82,
      title: "Looks like Loan Fee",
      explanation: "Loan fees are tracked separately as financing charges.",
      fromCategory: false,
    };
  }

  return null;
}
