export const MANUAL_BANK_ACCOUNT = {
  bankName: "Moniepoint MFB",
  accountName: "Datame Solution Technologies",
  accountNumber: "6497468351",
} as const;

export type SubscriptionPlan = {
  code: string;
  name: string;
  monthlyNgn: number;
  annualNgn: number;
  audience: string;
  recommended?: boolean;
  customPricing?: boolean;
  entitlements: {
    maxBusinesses: number;
    maxMonthlyAiRequests: number;
    whatsappEnabled: boolean;
    multiBranch: boolean;
    auditLogs: boolean;
  };
  highlights: string[];
};

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    code: "free",
    name: "Free",
    monthlyNgn: 0,
    annualNgn: 0,
    audience: "For individuals getting started",
    entitlements: {
      maxBusinesses: 1,
      maxMonthlyAiRequests: 25,
      whatsappEnabled: false,
      multiBranch: false,
      auditLogs: false,
    },
    highlights: [
      "Personal finance tracking & budgets",
      "Savings goals & offline PWA sync",
      "On-device AI categorisation & insights",
      "25 online Gemini AI coach queries / month",
    ],
  },
  {
    code: "personal_pro",
    name: "Personal Pro",
    monthlyNgn: 2500,
    annualNgn: 25000,
    audience: "For individuals wanting deeper AI intelligence",
    entitlements: {
      maxBusinesses: 1,
      maxMonthlyAiRequests: 250,
      whatsappEnabled: true,
      multiBranch: false,
      auditLogs: false,
    },
    highlights: [
      "Everything in Free",
      "250 online Gemini AI coach queries / month",
      "WhatsApp personal expense & report assistant",
      "Custom categories & full period exports",
    ],
  },
  {
    code: "business_pro",
    name: "Business Pro",
    monthlyNgn: 7500,
    annualNgn: 75000,
    audience: "For entrepreneurs & SMEs",
    recommended: true,
    entitlements: {
      maxBusinesses: 3,
      maxMonthlyAiRequests: 1000,
      whatsappEnabled: true,
      multiBranch: false,
      auditLogs: true,
    },
    highlights: [
      "Up to 3 independent business workspaces",
      "Sales, mixed payment channels & COGS profit",
      "Customer profiles, credit sales, loans & reminders",
      "WhatsApp business assistant & audit trails",
    ],
  },
  {
    code: "business_growth",
    name: "Business Growth",
    monthlyNgn: 18000,
    annualNgn: 180000,
    audience: "For multi-business & multi-branch teams",
    entitlements: {
      maxBusinesses: 10,
      maxMonthlyAiRequests: 3500,
      whatsappEnabled: true,
      multiBranch: true,
      auditLogs: true,
    },
    highlights: [
      "Up to 10 business workspaces & branches",
      "Consolidated multi-business reporting",
      "Team roles, approvals & expanded AI quota",
      "Automated WhatsApp overdue alerts",
    ],
  },
  {
    code: "enterprise",
    name: "Enterprise",
    monthlyNgn: 0,
    annualNgn: 0,
    customPricing: true,
    audience: "For organisations & holdings",
    entitlements: {
      maxBusinesses: 100,
      maxMonthlyAiRequests: 25000,
      whatsappEnabled: true,
      multiBranch: true,
      auditLogs: true,
    },
    highlights: [
      "Organisation-level isolation & consolidated P&L",
      "Custom approval thresholds & audit retention",
      "Dedicated Paystack / invoice settlement",
      "Custom AI & WhatsApp quotas",
    ],
  },
];

export type BillingCycle = "monthly" | "annual";

export function computeManualPaymentAmount(
  planCode: string,
  billingCycle: string
):
  | { ok: true; plan: SubscriptionPlan; billingCycle: BillingCycle; amountNgn: number; error?: string }
  | { ok: false; error: string; plan?: undefined; billingCycle?: undefined; amountNgn?: undefined } {
  const plan = SUBSCRIPTION_PLANS.find((p) => p.code === planCode);
  if (!plan) return { ok: false, error: "Unknown subscription plan" };
  if (plan.code === "free") {
    return { ok: false, error: "The Free plan does not require manual payment" };
  }
  if (plan.customPricing) {
    return { ok: false, error: "Enterprise plans require custom invoicing — contact support" };
  }
  if (billingCycle !== "monthly" && billingCycle !== "annual") {
    return { ok: false, error: "Billing cycle must be monthly or annual" };
  }
  const amountNgn = billingCycle === "annual" ? plan.annualNgn : plan.monthlyNgn;
  if (!Number.isInteger(amountNgn) || amountNgn <= 0) {
    return { ok: false, error: "Invalid subscription amount for selected plan" };
  }
  return { ok: true, plan, billingCycle, amountNgn };
}

export function validateManualPaymentInput(body: {
  planCode?: unknown;
  billingCycle?: unknown;
  senderName?: unknown;
  transferReference?: unknown;
  note?: unknown;
}):
  | {
      ok: true;
      plan: SubscriptionPlan;
      billingCycle: BillingCycle;
      amountNgn: number;
      senderName: string;
      transferReference: string;
      note: string | null;
      error?: string;
    }
  | { ok: false; error: string } {
  const planCode = typeof body?.planCode === "string" ? body.planCode.trim() : "";
  const billingCycle =
    typeof body?.billingCycle === "string" ? body.billingCycle.trim() : "monthly";
  const amountCheck = computeManualPaymentAmount(planCode, billingCycle);
  if (!amountCheck.ok) {
    return { ok: false, error: amountCheck.error || "Invalid payment plan" };
  }

  const senderName = typeof body?.senderName === "string" ? body.senderName.trim() : "";
  if (senderName.length < 2 || senderName.length > 120) {
    return { ok: false, error: "Enter the sender account name (2–120 characters)" };
  }

  const transferReference =
    typeof body?.transferReference === "string" ? body.transferReference.trim() : "";
  if (transferReference.length < 3 || transferReference.length > 80) {
    return { ok: false, error: "Enter a valid bank transfer reference (3–80 characters)" };
  }

  const rawNote = typeof body?.note === "string" ? body.note.trim() : "";
  const note = rawNote ? rawNote.slice(0, 300) : null;

  return {
    ok: true,
    plan: amountCheck.plan,
    billingCycle: amountCheck.billingCycle,
    amountNgn: amountCheck.amountNgn,
    senderName,
    transferReference,
    note,
  };
}

export function computeSubscriptionPeriodEnd(
  billingCycle: BillingCycle,
  fromDate = new Date()
): Date {
  const periodEnd = new Date(fromDate.getTime());
  periodEnd.setDate(periodEnd.getDate() + (billingCycle === "annual" ? 365 : 30));
  return periodEnd;
}

export function validatePasswordInput(
  password: unknown
): { ok: true; password: string; error?: string } | { ok: false; error: string } {
  if (typeof password !== "string" || password.length < 6) {
    return { ok: false, error: "Password must be at least 6 characters" };
  }
  if (password.length > 128) {
    return { ok: false, error: "Password must be 128 characters or fewer" };
  }
  return { ok: true, password };
}
