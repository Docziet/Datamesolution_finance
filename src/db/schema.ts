import {
  bigint,
  boolean,
  customType,
  doublePrecision,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

const pgVector768 = customType<{ data: number[] | null; driverData: string | null }>({
  dataType() {
    return "vector(768)";
  },
  toDriver(value) {
    if (!value || !Array.isArray(value) || value.length === 0) return null;
    return `[${value.map((v) => (Number.isFinite(v) ? v : 0)).join(",")}]`;
  },
  fromDriver(value) {
    if (!value || typeof value !== "string") return null;
    const trimmed = value.trim().replace(/^\[|\]$/g, "");
    if (!trimmed) return null;
    return trimmed.split(",").map((n) => Number(n));
  },
});

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  uid: text("uid").notNull().unique(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash"),
  currency: text("currency").notNull().default("NGN"),
  accountType: text("account_type").notNull().default("personal"),
  onboardingCompleted: boolean("onboarding_completed").notNull().default(false),
  role: text("role").notNull().default("user"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const businesses = pgTable(
  "businesses",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    name: text("name").notNull(),
    kind: text("kind").notNull(),
    description: text("description"),
    industry: text("industry"),
    currency: text("currency").notNull().default("NGN"),
    location: text("location"),
    phone: text("phone"),
    email: text("email"),
    logo: text("logo"),
    paymentDetails: text("payment_details"),
    reminderTemplates: text("reminder_templates"),
    openingBalanceMinor: bigint("opening_balance_minor", { mode: "number" }).default(0),
    fyStartMonth: integer("fy_start_month").default(1),
    accounting: text("accounting").default("accrual"),
    archived: integer("archived").default(0),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [index("idx_biz_sync").on(t.userId, t.syncedAt)]
);

export const contacts = pgTable(
  "contacts",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    displayName: text("display_name").notNull(),
    primaryPhone: text("primary_phone"),
    normalizedPhone: text("normalized_phone"),
    primaryEmail: text("primary_email"),
    normalizedEmail: text("normalized_email"),
    address: text("address"),
    notes: text("notes"),
    mergedIntoContactId: text("merged_into_contact_id"),
    optOut: integer("opt_out").default(0),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [
    index("idx_contacts_sync").on(t.userId, t.syncedAt),
    index("idx_contacts_phone").on(t.userId, t.normalizedPhone),
    index("idx_contacts_email").on(t.userId, t.normalizedEmail),
  ]
);

export const contactMethods = pgTable(
  "contact_methods",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    contactId: text("contact_id").notNull(),
    kind: text("kind").notNull(),
    rawValue: text("raw_value").notNull(),
    normalizedValue: text("normalized_value").notNull(),
    verified: integer("verified").default(0),
    isPrimary: integer("is_primary").default(0),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [
    index("idx_contact_methods_sync").on(t.userId, t.syncedAt),
    index("idx_contact_methods_norm").on(t.userId, t.kind, t.normalizedValue),
  ]
);

export const categories = pgTable(
  "categories",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    businessId: text("business_id"),
    name: text("name").notNull(),
    type: text("type").notNull(),
    classification: text("classification"),
    isSystem: integer("is_system").default(0),
    systemKey: text("system_key"),
    color: text("color").notNull().default("#393185"),
    icon: text("icon"),
    archived: integer("archived").default(0),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [
    index("idx_cat_sync").on(t.userId, t.syncedAt),
    uniqueIndex("uq_cat_user_scope_syskey")
      .on(t.userId, sql`COALESCE(${t.businessId}, '')`, t.systemKey)
      .where(sql`${t.deleted} = 0 AND ${t.systemKey} IS NOT NULL`),
    uniqueIndex("uq_cat_user_scope_name")
      .on(t.userId, sql`COALESCE(${t.businessId}, '')`, sql`LOWER(TRIM(${t.name}))`)
      .where(sql`${t.deleted} = 0`),
  ]
);

export const transactions = pgTable(
  "transactions",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    categoryId: text("category_id"),
    type: text("type").notNull(),
    classification: text("classification"),
    workspaceId: text("workspace_id").default("personal"),
    contactId: text("contact_id"),
    obligationId: text("obligation_id"),
    interestMinor: bigint("interest_minor", { mode: "number" }).default(0),
    feeMinor: bigint("fee_minor", { mode: "number" }).default(0),
    amount: doublePrecision("amount").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }),
    note: text("note"),
    date: text("date").notNull(),
    reversalOf: text("reversal_of"),
    cancelled: integer("cancelled").default(0),
    cancelReason: text("cancel_reason"),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [
    index("idx_tx_sync").on(t.userId, t.syncedAt),
    index("idx_tx_date").on(t.userId, t.date),
  ]
);

export const savingsGoals = pgTable(
  "savings_goals",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    title: text("title").notNull(),
    targetAmount: doublePrecision("target_amount").notNull(),
    targetAmountMinor: bigint("target_amount_minor", { mode: "number" }),
    currentAmount: doublePrecision("current_amount").notNull().default(0),
    currentAmountMinor: bigint("current_amount_minor", { mode: "number" }),
    deadline: text("deadline"),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [index("idx_goal_sync").on(t.userId, t.syncedAt)]
);

export const budgets = pgTable(
  "budgets",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    categoryId: text("category_id").notNull(),
    workspaceId: text("workspace_id").default("personal"),
    monthlyLimit: doublePrecision("monthly_limit").notNull(),
    monthlyLimitMinor: bigint("monthly_limit_minor", { mode: "number" }),
    period: text("period").notNull().default("monthly"),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [index("idx_budget_sync").on(t.userId, t.syncedAt)]
);

export const budgetPeriods = pgTable(
  "budget_periods",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    workspaceId: text("workspace_id").notNull().default("personal"),
    monthKey: text("month_key").notNull(),
    status: text("status").notNull(),
    completedAt: text("completed_at").notNull(),
    note: text("note"),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [
    index("idx_budper_sync").on(t.userId, t.syncedAt),
    uniqueIndex("uq_budper_user_ws_month")
      .on(t.userId, t.workspaceId, t.monthKey)
      .where(sql`${t.deleted} = 0`),
  ]
);

export const customers = pgTable(
  "customers",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    businessId: text("business_id").notNull(),
    contactId: text("contact_id"),
    name: text("name").notNull(),
    phone: text("phone"),
    email: text("email"),
    address: text("address"),
    reference: text("reference"),
    notes: text("notes"),
    optOut: integer("opt_out").default(0),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [index("idx_cust_sync").on(t.userId, t.syncedAt)]
);

export const channels = pgTable(
  "channels",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    businessId: text("business_id").notNull(),
    name: text("name").notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [index("idx_chan_sync").on(t.userId, t.syncedAt)]
);

export const sales = pgTable(
  "sales",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    businessId: text("business_id").notNull(),
    title: text("title").notNull(),
    quantity: doublePrecision("quantity").notNull(),
    unitPriceMinor: bigint("unit_price_minor", { mode: "number" }).notNull(),
    totalMinor: bigint("total_minor", { mode: "number" }).notNull(),
    costMinor: bigint("cost_minor", { mode: "number" }),
    date: text("date").notNull(),
    customerId: text("customer_id"),
    channel: text("channel"),
    reference: text("reference"),
    notes: text("notes"),
    categoryId: text("category_id"),
    cancelled: integer("cancelled").default(0),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [index("idx_sales_sync").on(t.userId, t.syncedAt)]
);

export const obligations = pgTable(
  "obligations",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    businessId: text("business_id").notNull(),
    customerId: text("customer_id").notNull(),
    contactId: text("contact_id"),
    kind: text("kind").notNull(),
    saleId: text("sale_id"),
    principalMinor: bigint("principal_minor", { mode: "number" }).notNull(),
    interestRate: doublePrecision("interest_rate"),
    interestMethod: text("interest_method"),
    issuedDate: text("issued_date").notNull(),
    dueDate: text("due_date").notNull(),
    frequency: text("frequency"),
    installments: integer("installments").default(1),
    remindersEnabled: integer("reminders_enabled").default(1),
    reminderDays: text("reminder_days").default("3,0,-3"),
    notes: text("notes"),
    cancelledAt: text("cancelled_at"),
    cancelReason: text("cancel_reason"),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [index("idx_oblig_sync").on(t.userId, t.syncedAt)]
);

export const payments = pgTable(
  "payments",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    businessId: text("business_id").notNull(),
    kind: text("kind").notNull(),
    saleId: text("sale_id"),
    obligationId: text("obligation_id"),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    principalMinor: bigint("principal_minor", { mode: "number" }),
    interestMinor: bigint("interest_minor", { mode: "number" }).default(0),
    feeMinor: bigint("fee_minor", { mode: "number" }).default(0),
    allocationGroupId: text("allocation_group_id"),
    date: text("date").notNull(),
    channel: text("channel"),
    reference: text("reference").notNull(),
    reversalOf: text("reversal_of"),
    note: text("note"),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [index("idx_pay_sync").on(t.userId, t.syncedAt)]
);

export const bizExpenses = pgTable(
  "biz_expenses",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    businessId: text("business_id").notNull(),
    title: text("title").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    categoryId: text("category_id"),
    date: text("date").notNull(),
    channel: text("channel"),
    supplier: text("supplier"),
    description: text("description"),
    recurring: text("recurring").default("none"),
    recurringOf: text("recurring_of"),
    receipt: text("receipt"),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [index("idx_bizexp_sync").on(t.userId, t.syncedAt)]
);

export const transfers = pgTable(
  "transfers",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    fromWorkspace: text("from_workspace").notNull(),
    toWorkspace: text("to_workspace").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    date: text("date").notNull(),
    note: text("note"),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [index("idx_xfer_sync").on(t.userId, t.syncedAt)]
);

export const personalObligations = pgTable(
  "personal_obligations",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    contactId: text("contact_id"),
    workspaceId: text("workspace_id").default("personal"),
    kind: text("kind").notNull(),
    counterparty: text("counterparty").notNull(),
    phone: text("phone"),
    email: text("email"),
    principalMinor: bigint("principal_minor", { mode: "number" }).notNull(),
    interestRate: doublePrecision("interest_rate"),
    interestMethod: text("interest_method"),
    feeMinor: bigint("fee_minor", { mode: "number" }).default(0),
    issuedDate: text("issued_date").notNull(),
    dueDate: text("due_date").notNull(),
    remindersEnabled: integer("reminders_enabled").default(1),
    optOut: integer("opt_out").default(0),
    notes: text("notes"),
    cancelledAt: text("cancelled_at"),
    cancelReason: text("cancel_reason"),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [index("idx_persob_sync").on(t.userId, t.syncedAt)]
);

export const personalRepayments = pgTable(
  "personal_repayments",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    obligationId: text("obligation_id").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    principalMinor: bigint("principal_minor", { mode: "number" }),
    interestMinor: bigint("interest_minor", { mode: "number" }).default(0),
    feeMinor: bigint("fee_minor", { mode: "number" }).default(0),
    allocationGroupId: text("allocation_group_id"),
    date: text("date").notNull(),
    channel: text("channel"),
    reference: text("reference").notNull(),
    reversalOf: text("reversal_of"),
    note: text("note"),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [index("idx_persrep_sync").on(t.userId, t.syncedAt)]
);

export const obligationAllocations = pgTable(
  "obligation_allocations",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    allocationGroupId: text("allocation_group_id").notNull(),
    contactId: text("contact_id"),
    paymentId: text("payment_id"),
    personalRepaymentId: text("personal_repayment_id"),
    obligationType: text("obligation_type").notNull(),
    obligationId: text("obligation_id").notNull(),
    workspaceId: text("workspace_id").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    principalMinor: bigint("principal_minor", { mode: "number" }).notNull(),
    interestMinor: bigint("interest_minor", { mode: "number" }).default(0),
    feeMinor: bigint("fee_minor", { mode: "number" }).default(0),
    strategy: text("strategy").notNull(),
    date: text("date").notNull(),
    reversalOf: text("reversal_of"),
    note: text("note"),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [
    index("idx_oballoc_sync").on(t.userId, t.syncedAt),
    index("idx_oballoc_group").on(t.userId, t.allocationGroupId),
  ]
);

export const externalProjects = pgTable(
  "external_projects",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    name: text("name").notNull(),
    sponsor: text("sponsor").notNull(),
    kind: text("kind").notNull(),
    currency: text("currency").notNull().default("NGN"),
    status: text("status").notNull().default("active"),
    notes: text("notes"),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [index("idx_extproj_sync").on(t.userId, t.syncedAt)]
);

export const projectEntries = pgTable(
  "project_entries",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    projectId: text("project_id").notNull(),
    entryKind: text("entry_kind").notNull(),
    description: text("description").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    expectedReimbursementMinor: bigint("expected_reimbursement_minor", { mode: "number" }),
    date: text("date").notNull(),
    dueDate: text("due_date"),
    sourceWorkspace: text("source_workspace").notNull().default("personal"),
    channel: text("channel"),
    reference: text("reference").notNull(),
    status: text("status"),
    attachment: text("attachment"),
    reversalOf: text("reversal_of"),
    notes: text("notes"),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [index("idx_projent_sync").on(t.userId, t.syncedAt)]
);

export const notifications = pgTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    businessId: text("business_id"),
    refId: text("ref_id"),
    read: integer("read").default(0),
    createdAt: text("created_at").notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [index("idx_notif_sync").on(t.userId, t.syncedAt)]
);

export const reminderLog = pgTable(
  "reminder_log",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    businessId: text("business_id"),
    obligationId: text("obligation_id").notNull(),
    customerId: text("customer_id"),
    contactId: text("contact_id"),
    obligationType: text("obligation_type"),
    kind: text("kind").notNull(),
    channel: text("channel").notNull(),
    message: text("message").notNull(),
    sentAt: text("sent_at").notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [index("idx_remlog_sync").on(t.userId, t.syncedAt)]
);

export const debtAuditLogs = pgTable(
  "debt_audit_logs",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    action: text("action").notNull(),
    contactId: text("contact_id"),
    workspaceId: text("workspace_id"),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    beforeJson: text("before_json"),
    afterJson: text("after_json"),
    summary: text("summary").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [index("idx_debtaudit_sync").on(t.userId, t.syncedAt)]
);

export const aiUsageLogs = pgTable("ai_usage_logs", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id, { onDelete: "cascade" })
    .notNull(),
  workspaceId: text("workspace_id").notNull().default("personal"),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  promptChars: integer("prompt_chars").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const aiConversations = pgTable(
  "ai_conversations",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    workspaceId: text("workspace_id").notNull().default("personal"),
    title: text("title").notNull(),
    lastMessageAt: text("last_message_at").notNull(),
    createdAt: text("created_at").notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [index("idx_aiconv_sync").on(t.userId, t.syncedAt)]
);

export const aiMessages = pgTable(
  "ai_messages",
  {
    id: text("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    conversationId: text("conversation_id").notNull(),
    role: text("role").notNull(),
    content: text("content").notNull(),
    provider: text("provider"),
    model: text("model"),
    createdAt: text("created_at").notNull(),
    updatedAt: bigint("updated_at", { mode: "number" }).notNull(),
    syncedAt: bigint("synced_at", { mode: "number" }).notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (t) => [
    index("idx_aimsg_sync").on(t.userId, t.syncedAt),
    index("idx_aimsg_conv").on(t.userId, t.conversationId),
  ]
);

export const whatsappLinks = pgTable("whatsapp_links", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id, { onDelete: "cascade" })
    .notNull()
    .unique(),
  phoneNumber: text("phone_number"),
  linkCode: text("link_code"),
  defaultBusinessId: text("default_business_id"),
  verified: boolean("verified").notNull().default(false),
  notificationsEnabled: boolean("notifications_enabled").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const subscriptions = pgTable("subscriptions", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id, { onDelete: "cascade" })
    .notNull()
    .unique(),
  planCode: text("plan_code").notNull().default("free"),
  billingCycle: text("billing_cycle").notNull().default("monthly"),
  status: text("status").notNull().default("active"),
  paystackReference: text("paystack_reference"),
  currentPeriodEnd: timestamp("current_period_end"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const manualPayments = pgTable(
  "manual_payments",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    planCode: text("plan_code").notNull(),
    billingCycle: text("billing_cycle").notNull().default("monthly"),
    amountNgn: integer("amount_ngn").notNull(),
    bankName: text("bank_name").notNull().default("Moniepoint MFB"),
    accountName: text("account_name").notNull().default("Datame Solution Technologies"),
    accountNumber: text("account_number").notNull().default("6497468351"),
    senderName: text("sender_name").notNull(),
    transferReference: text("transfer_reference").notNull(),
    note: text("note"),
    status: text("status").notNull().default("pending"),
    reviewedByUserId: integer("reviewed_by_user_id"),
    reviewNote: text("review_note"),
    reviewedAt: timestamp("reviewed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_manpay_user").on(t.userId),
    index("idx_manpay_status").on(t.status),
  ]
);

export const auditLogs = pgTable("audit_logs", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id, { onDelete: "cascade" })
    .notNull(),
  workspaceId: text("workspace_id").notNull().default("personal"),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  summary: text("summary").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const sharedLinks = pgTable(
  "shared_links",
  {
    id: serial("id").primaryKey(),
    token: text("token").notNull().unique(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    resourceType: text("resource_type").notNull(), // 'external_project' | 'held_fund'
    resourceId: text("resource_id").notNull(),
    title: text("title").notNull(),
    payloadJson: text("payload_json").notNull(),
    privacyJson: text("privacy_json").notNull(),
    expiresAt: timestamp("expires_at"),
    revokedAt: timestamp("revoked_at"),
    viewCount: integer("view_count").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_shared_links_user").on(t.userId),
    index("idx_shared_links_res").on(t.userId, t.resourceId),
  ]
);

export const budgetReminderStates = pgTable(
  "budget_reminder_states",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    monthKey: text("month_key").notNull(),
    status: text("status").notNull().default("snoozed"), // 'snoozed' | 'dismissed'
    stage: text("stage"),
    snoozeUntil: timestamp("snooze_until").notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("idx_budget_rem_user_month").on(t.userId, t.monthKey),
  ]
);

export const knowledgeChunks = pgTable(
  "knowledge_chunks",
  {
    id: text("id").primaryKey(),
    scope: text("scope").notNull().default("app_docs"), // strictly non-secret app/technical knowledge
    sourcePath: text("source_path").notNull(),
    title: text("title").notNull(),
    content: text("content").notNull(),
    metadataJson: text("metadata_json").notNull().default("{}"),
    embedding: pgVector768("embedding"),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("idx_knowledge_scope").on(t.scope),
    index("idx_knowledge_source").on(t.sourcePath),
  ]
);

export const usersRelations = relations(users, ({ many, one }) => ({
  businesses: many(businesses),
  contacts: many(contacts),
  contactMethods: many(contactMethods),
  categories: many(categories),
  transactions: many(transactions),
  savingsGoals: many(savingsGoals),
  budgets: many(budgets),
  budgetPeriods: many(budgetPeriods),
  personalObligations: many(personalObligations),
  personalRepayments: many(personalRepayments),
  obligationAllocations: many(obligationAllocations),
  debtAuditLogs: many(debtAuditLogs),
  externalProjects: many(externalProjects),
  projectEntries: many(projectEntries),
  sharedLinks: many(sharedLinks),
  budgetReminderStates: many(budgetReminderStates),
  subscription: one(subscriptions),
  manualPayments: many(manualPayments),
  whatsappLink: one(whatsappLinks),
}));
