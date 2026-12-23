// Strictly allowlisted, non-secret application & technical knowledge corpus for RAG indexing.
// SECURITY RULE: Never include .env values, API keys, credentials, tokens, or password hashes here.

export type KnowledgeDoc = {
  id: string;
  sourcePath: string;
  title: string;
  category: "architecture" | "accounting" | "schema" | "feature" | "security";
  content: string;
};

export const APP_KNOWLEDGE_DOCS: KnowledgeDoc[] = [
  {
    id: "arch-overview",
    sourcePath: "app://architecture/overview",
    title: "Datamesolution Finance Architecture & Routes",
    category: "architecture",
    content: [
      "Datamesolution Finance is a full-stack personal and multi-business finance application built with React + Vite (/web), Express (/server.ts), Drizzle ORM, and Cloud SQL PostgreSQL with pgvector.",
      "Core client routes: Dashboard (/), Ledger (/transactions and /ledger alias), My Money Owed (/owed), Unified Contact Profile (/contacts/:contactId), Business Hub (/business), Customer Profile (/business/:businessId/customers/:customerId), Budgets (/budgets), Savings (/savings), Reports (/reports), AI Assistant (/coach), Categories (/categories), Settings & Billing (/settings), and Admin (/admin).",
      "Public read-only shared summary route: /share/:token for privacy-filtered Held Funds and External Projects snapshots.",
      "Offline support uses IndexedDB synced bidirectionally with POST /api/sync using per-user ownership checks and last-write-wins timestamps.",
    ].join(" "),
  },
  {
    id: "acct-rules",
    sourcePath: "shared/ledger.js#accounting-rules",
    title: "Strict Accounting Separation Rules",
    category: "accounting",
    content: [
      "Earned Income and Sales Revenue are strictly separated from financing inflows.",
      "Loan Received creates a liability and is NOT personal income or business revenue.",
      "Owner Capital Contribution is an equity inflow and is NOT sales revenue.",
      "Loan Given creates a receivable asset and is NOT an operating expense.",
      "Loan Principal Repayment reduces a liability and is NOT an ordinary expense; only Interest/Fee charges count as financing expense.",
      "Third-Party Funds Held (such as money held on behalf of another person or sponsor) are excluded from the user's personal net worth and available own cash.",
      "Reimbursable External Project expenses paid on behalf of a sponsor track expected reimbursement receivables rather than inflating personal consumption spending.",
      "Internal transfers between Personal and Business workspaces adjust cash positions without creating duplicate income or expense.",
    ].join(" "),
  },
  {
    id: "schema-personal",
    sourcePath: "src/db/schema.ts#personal-tables",
    title: "Database Schema: Personal Finance Tables",
    category: "schema",
    content: [
      "Personal tables scoped by user_id: users (profile, currency, account_type, role — authentication fields excluded from AI knowledge), categories (name, type, color, scope, system_key), transactions (date, type income/expense, amount, amount_minor, category_id, note, reversal_of), savings_goals (name, target_amount, current_amount, target_date), budgets (category_id, workspace_id, month_key, monthly_limit_minor), budget_periods (workspace_id, month_key, status completed/opted_out), budget_reminder_states (user_id, month_key, status snoozed/dismissed, snooze_until).",
    ].join(" "),
  },
  {
    id: "schema-business-debt",
    sourcePath: "src/db/schema.ts#business-debt-tables",
    title: "Database Schema: Business, Contacts, Loans & Held Funds",
    category: "schema",
    content: [
      "Multi-business tables scoped by user_id: businesses (name, kind, currency, accounting_mode), customers (business_id, name, phone, email, contact_id), channels (payment channels), sales (title, quantity, unit_price, paid_amount, due_date, status), obligations (credit sales and customer cash loans), payments (repayments and reversals), biz_expenses (operating expenses and recurring costs), transfers (workspace-to-workspace cash transfers).",
      "Unified contacts & personal debt tables: contacts (display_name, notes), contact_methods (phone/email), personal_obligations (direction owed_to_me/i_owe, kind loan/payable/receivable, principal_minor, due_date), personal_repayments, obligation_allocations, debt_audit_logs.",
      "Held funds & projects tables: external_projects (kind reimbursable_project/third_party_fund, sponsor, currency, status), project_entries (expense_paid, reimbursement_received, fund_held, fund_disbursed, amount_minor, channel, reversal_of), shared_links (token, resource_type, privacy_json, payload_json, expires_at, revoked_at, view_count).",
    ].join(" "),
  },
  {
    id: "feat-sharing",
    sourcePath: "web/src/components/ProjectShareModal.jsx",
    title: "Held Funds & External Projects Sharing & Exports",
    category: "feature",
    content: [
      "Users can share any Held Fund or External Project using a branded Datamesolution Finance share card generated with the official Datamesolution logo (/brand/datame-logo-1024.png).",
      "Export options include PNG card download, WhatsApp share link, device Web Share API, downloadable PDF (via jsPDF + AutoTable), CSV, and Excel (.xlsx).",
      "Before sharing, users review explicit privacy toggles to show or hide amounts, status, timeline dates, sponsor/owner name, line-item entries, private notes, and internal references. Receipt attachments and internal database IDs are never shared.",
      "Optional read-only web links created via POST /api/shares support 24h, 7d, 30d, or no expiry, and can be revoked immediately via POST /api/shares/:token/revoke.",
    ].join(" "),
  },
  {
    id: "feat-ledger",
    sourcePath: "web/src/pages/Transactions.jsx",
    title: "First-Class Unified Ledger & Exports",
    category: "feature",
    content: [
      "The Ledger (accessible from main navigation as Ledger and Dashboard quick actions) unifies Personal Transactions, Loans & Debts, External Projects & Held Funds, Business Sales & Expenses, and Audit History.",
      "Users can filter by type, category, search term, date range, and period preset, then export the currently filtered view to CSV, Excel (.xlsx), or PDF.",
      "Reversals preserve an immutable audit trail rather than silently altering historical records.",
    ].join(" "),
  },
  {
    id: "feat-budget-reminders",
    sourcePath: "src/routes/budgetReminders.ts",
    title: "Monthly Budget Setup Reminder Policy",
    category: "feature",
    content: [
      "Budget setup reminders distinguish four states: (1) budget completed for month, (2) explicitly skipped/opted out for the current month (stored in budget_periods, resets next month), (3) temporarily dismissed/snoozed (persisted server-side in budget_reminder_states with a 3-day snooze_until cooldown so refreshing or logging back in does not repeat the popup immediately), and (4) pending/due.",
      "Users can always launch budget setup manually from the Budgets page or Settings regardless of snooze state.",
    ].join(" "),
  },
  {
    id: "feat-whatsapp",
    sourcePath: "web/src/components/WhatsAppActionModal.jsx",
    title: "WhatsApp Click-to-Chat Integration",
    category: "feature",
    content: [
      "Across Loans, Debts, Receivables, Customer Profiles, Unified Contact Profiles, and Ledger contacts, users can open WhatsApp with normalized Nigerian/international numbers (wa.me click-to-chat links) using editable templates: direct chat, repayment reminder, outstanding balance summary, payment confirmation, transaction/debt summary, or custom message.",
      "Datamesolution Finance never auto-sends WhatsApp messages behind the user's back; the user always reviews and presses Send inside WhatsApp. Automated background sending requires separate WhatsApp Business Platform API credentials from Meta.",
    ].join(" "),
  },
  {
    id: "feat-rag-security",
    sourcePath: "src/lib/rag.ts",
    title: "Dual-Source RAG & Data Isolation",
    category: "security",
    content: [
      "The AI Assistant uses a dual-source Retrieval-Augmented Generation (RAG) architecture.",
      "Live user and business financial numbers (balances, totals, overdue amounts, budgets, transactions) are ALWAYS fetched directly from permission-scoped live PostgreSQL SQL queries filtered by the authenticated user_id — never from stale vector embeddings.",
      "Application and technical knowledge (routes, schema catalog, accounting rules, feature docs) is retrieved semantically via pgvector embeddings (scope = app_docs) using gemini-embedding-2, with keyword fallback when embeddings are unavailable.",
      "Environment variables, API keys, credentials, password hashes, and other users' records are strictly excluded from both the vector index and prompt context.",
    ].join(" "),
  },
];
