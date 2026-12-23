import { GoogleGenAI } from "@google/genai";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../db/index.ts";
import {
  bizExpenses,
  budgets,
  businesses,
  categories,
  customers,
  externalProjects,
  knowledgeChunks,
  obligations,
  payments,
  personalObligations,
  personalRepayments,
  projectEntries,
  sales,
  savingsGoals,
  transactions,
} from "../db/schema.ts";
import { APP_KNOWLEDGE_DOCS } from "./ragDocs.ts";
import { projectState } from "../../shared/ledger.js";
import { fmtMinor } from "../../shared/money.js";

const EMBEDDING_MODEL = "gemini-embedding-2";
const EMBEDDING_DIM = 768;

let _indexingPromise: Promise<void> | null = null;
let _lastIndexedAt = 0;
const REINDEX_INTERVAL_MS = 30 * 60 * 1000;

function getGeminiClient() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

async function embedText(text: string): Promise<number[] | null> {
  const ai = getGeminiClient();
  if (!ai) return null;
  try {
    const res = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: text,
      config: { outputDimensionality: EMBEDDING_DIM },
    });
    const values = res?.embeddings?.[0]?.values;
    if (Array.isArray(values) && values.length === EMBEDDING_DIM) {
      return values.map((v) => (Number.isFinite(v) ? v : 0));
    }
    return null;
  } catch (err: any) {
    console.warn("[rag] embedding failed, using keyword fallback:", err?.message || err);
    return null;
  }
}

/**
 * Ensures the strictly non-secret app_docs corpus is indexed inside PostgreSQL pgvector.
 * Safe to invoke repeatedly; skips work if recently indexed.
 */
export async function ensureAppKnowledgeIndexed(force = false): Promise<{ indexed: number; vectorized: number }> {
  if (!force && Date.now() - _lastIndexedAt < REINDEX_INTERVAL_MS) {
    return { indexed: APP_KNOWLEDGE_DOCS.length, vectorized: 0 };
  }
  if (_indexingPromise) {
    await _indexingPromise;
    return { indexed: APP_KNOWLEDGE_DOCS.length, vectorized: 0 };
  }

  let vectorized = 0;
  _indexingPromise = (async () => {
    try {
      const existing = await db
        .select({ id: knowledgeChunks.id, hasVec: sql<boolean>`${knowledgeChunks.embedding} IS NOT NULL` })
        .from(knowledgeChunks)
        .where(eq(knowledgeChunks.scope, "app_docs"));

      const existingMap = new Map(existing.map((r) => [r.id, Boolean(r.hasVec)]));

      for (const doc of APP_KNOWLEDGE_DOCS) {
        const alreadyHasVec = existingMap.get(doc.id) === true;
        if (!force && existingMap.has(doc.id) && (alreadyHasVec || !process.env.GEMINI_API_KEY)) {
          continue;
        }
        const vec = await embedText(`${doc.title}\n${doc.content}`);
        if (vec) vectorized += 1;

        await db
          .insert(knowledgeChunks)
          .values({
            id: doc.id,
            scope: "app_docs",
            sourcePath: doc.sourcePath,
            title: doc.title,
            content: doc.content,
            metadataJson: JSON.stringify({ category: doc.category }),
            embedding: vec,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: knowledgeChunks.id,
            set: {
              sourcePath: doc.sourcePath,
              title: doc.title,
              content: doc.content,
              metadataJson: JSON.stringify({ category: doc.category }),
              ...(vec ? { embedding: vec } : {}),
              updatedAt: new Date(),
            },
          });
      }
      _lastIndexedAt = Date.now();
    } catch (err) {
      console.warn("[rag] index sync warning:", err);
    } finally {
      _indexingPromise = null;
    }
  })();

  await _indexingPromise;
  return { indexed: APP_KNOWLEDGE_DOCS.length, vectorized };
}

export type RagSource = {
  kind: "live_financial" | "app_docs";
  title: string;
  ref: string;
  snippet?: string;
};

/**
 * Classifies whether the user's question is about app usage/technical architecture,
 * personal/business financial numbers, or both.
 */
export function classifyQuestionIntent(question: string): "live_financial" | "app_docs" | "hybrid" {
  const q = String(question || "").toLowerCase();
  const appSignals = /(how do|how does|where is|feature|schema|table|database|route|api|export|pdf|excel|csv|share|privacy|whatsapp|rag|pgvector|vector|embedding|reminder|snooze|accounting rule|difference between|loan received|principal repayment|held fund|third-party)/i;
  const financeSignals = /(balance|spent|spend|income|expense|profit|revenue|budget|save|saving|goal|owe|owed|debt|loan|receivable|overdue|customer|sales|this month|last month|trend|how much|who owes|total|my money|cash|project)/i;

  const asksApp = appSignals.test(q);
  const asksFin = financeSignals.test(q);
  if (asksApp && asksFin) return "hybrid";
  if (asksApp) return "app_docs";
  return "hybrid";
}

/**
 * Retrieves top-K application/technical docs strictly from scope = 'app_docs'
 * using PostgreSQL pgvector cosine similarity (<=>), with deterministic keyword fallback.
 */
export async function retrieveAppKnowledge(query: string, topK = 3): Promise<{ docs: Array<{ id: string; title: string; sourcePath: string; content: string; score: number }>; method: "pgvector" | "keyword" }> {
  await ensureAppKnowledgeIndexed();

  const queryVec = await embedText(query);
  if (queryVec) {
    try {
      const vecLiteral = `[${queryVec.map((v) => (Number.isFinite(v) ? v : 0)).join(",")}]`;
      const rows = await db
        .select({
          id: knowledgeChunks.id,
          title: knowledgeChunks.title,
          sourcePath: knowledgeChunks.sourcePath,
          content: knowledgeChunks.content,
          distance: sql<number>`${knowledgeChunks.embedding} <=> ${vecLiteral}::vector`,
        })
        .from(knowledgeChunks)
        .where(and(eq(knowledgeChunks.scope, "app_docs"), sql`${knowledgeChunks.embedding} IS NOT NULL`))
        .orderBy(sql`${knowledgeChunks.embedding} <=> ${vecLiteral}::vector`)
        .limit(topK);

      if (rows.length > 0) {
        return {
          method: "pgvector",
          docs: rows.map((r) => ({
            id: r.id,
            title: r.title,
            sourcePath: r.sourcePath,
            content: r.content,
            score: Math.max(0, 1 - Number(r.distance || 0)),
          })),
        };
      }
    } catch (err) {
      console.warn("[rag] pgvector search failed, falling back to keyword:", err);
    }
  }

  // Deterministic lexical fallback over non-secret app_docs
  const tokens = String(query || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3);

  const scored = APP_KNOWLEDGE_DOCS.map((doc) => {
    const hay = `${doc.title} ${doc.content} ${doc.sourcePath}`.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (hay.includes(tok)) score += doc.title.toLowerCase().includes(tok) ? 3 : 1;
    }
    return {
      id: doc.id,
      title: doc.title,
      sourcePath: doc.sourcePath,
      content: doc.content,
      score,
    };
  })
    .filter((d) => d.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);

  return { method: "keyword", docs: scored };
}

/**
 * Queries EXACT live permission-scoped financial metrics directly from PostgreSQL
 * for the authenticated userId. NEVER relies on stale vector embeddings for numbers.
 */
export async function retrieveLiveUserFinancialContext(userId: number, currency = "NGN") {
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const monthKey = `${monthStart.getFullYear()}-${String(monthStart.getMonth() + 1).padStart(2, "0")}`;

  const [
    userTxs,
    userCats,
    userBudgets,
    userGoals,
    userBiz,
    userCustomers,
    userSales,
    userBizExp,
    userObl,
    userPays,
    userPersObl,
    userPersRepay,
    userProjects,
    userProjEntries,
  ] = await Promise.all([
    db.select().from(transactions).where(and(eq(transactions.userId, userId), eq(transactions.deleted, 0))).orderBy(desc(transactions.date)).limit(500),
    db.select().from(categories).where(and(eq(categories.userId, userId), eq(categories.deleted, 0))),
    db.select().from(budgets).where(and(eq(budgets.userId, userId), eq(budgets.deleted, 0))),
    db.select().from(savingsGoals).where(and(eq(savingsGoals.userId, userId), eq(savingsGoals.deleted, 0))),
    db.select().from(businesses).where(and(eq(businesses.userId, userId), eq(businesses.deleted, 0))),
    db.select().from(customers).where(and(eq(customers.userId, userId), eq(customers.deleted, 0))),
    db.select().from(sales).where(and(eq(sales.userId, userId), eq(sales.deleted, 0))),
    db.select().from(bizExpenses).where(and(eq(bizExpenses.userId, userId), eq(bizExpenses.deleted, 0))),
    db.select().from(obligations).where(and(eq(obligations.userId, userId), eq(obligations.deleted, 0))),
    db.select().from(payments).where(and(eq(payments.userId, userId), eq(payments.deleted, 0))),
    db.select().from(personalObligations).where(and(eq(personalObligations.userId, userId), eq(personalObligations.deleted, 0))),
    db.select().from(personalRepayments).where(and(eq(personalRepayments.userId, userId), eq(personalRepayments.deleted, 0))),
    db.select().from(externalProjects).where(and(eq(externalProjects.userId, userId), eq(externalProjects.deleted, 0))),
    db.select().from(projectEntries).where(and(eq(projectEntries.userId, userId), eq(projectEntries.deleted, 0))),
  ]);

  const catMap = new Map(userCats.map((c) => [c.id, c.name]));
  const reversedTxIds = new Set(userTxs.filter((t) => t.reversalOf).map((t) => t.reversalOf));
  const activeTxs = userTxs.filter((t) => !t.reversalOf && !reversedTxIds.has(t.id));

  let lifetimeIncomeMinor = 0;
  let lifetimeExpenseMinor = 0;
  let monthIncomeMinor = 0;
  let monthExpenseMinor = 0;
  const monthCatSpend = new Map<string, number>();

  for (const t of activeTxs) {
    const minor = Number.isSafeInteger(t.amountMinor) ? Number(t.amountMinor) : Math.round((Number(t.amount) || 0) * 100);
    const inMonth = new Date(t.date).getTime() >= monthStart.getTime();
    if (t.type === "income") {
      lifetimeIncomeMinor += minor;
      if (inMonth) monthIncomeMinor += minor;
    } else if (t.type === "expense") {
      lifetimeExpenseMinor += minor;
      if (inMonth) {
        monthExpenseMinor += minor;
        const cName = (t.categoryId && catMap.get(t.categoryId)) || "Uncategorised";
        monthCatSpend.set(cName, (monthCatSpend.get(cName) || 0) + minor);
      }
    }
  }

  // Personal obligations summary (strictly separated from earned income/expense)
  const reversedRepayIds = new Set(userPersRepay.filter((r) => r.reversalOf).map((r) => r.reversalOf));
  const activeRepays = userPersRepay.filter((r) => !r.reversalOf && !reversedRepayIds.has(r.id));
  let personalOwedToMeMinor = 0;
  let personalIOweMinor = 0;
  let personalOverdueMinor = 0;
  const nowMs = Date.now();

  for (const ob of userPersObl) {
    if (ob.status === "cancelled") continue;
    const paid = activeRepays
      .filter((r) => r.obligationId === ob.id)
      .reduce((s, r) => s + (Number(r.amountMinor) || 0), 0);
    const remaining = Math.max(0, (Number(ob.principalMinor) || 0) - paid);
    if (ob.direction === "owed_to_me") personalOwedToMeMinor += remaining;
    else personalIOweMinor += remaining;
    if (remaining > 0 && ob.dueDate && new Date(ob.dueDate).getTime() < nowMs) {
      personalOverdueMinor += remaining;
    }
  }

  // External projects & held funds (third-party cash excluded from net worth)
  let thirdPartyHeldMinor = 0;
  let reimbursementReceivableMinor = 0;
  for (const p of userProjects) {
    const pEntries = userProjEntries.filter((e) => e.projectId === p.id);
    const st = projectState(p, pEntries, new Date());
    thirdPartyHeldMinor += Number(st.heldBalanceMinor) || 0;
    reimbursementReceivableMinor += Number(st.outstandingReimbursementMinor) || 0;
  }

  // Business summary
  const reversedPayIds = new Set(userPays.filter((p) => p.reversalOf).map((p) => p.reversalOf));
  const activePays = userPays.filter((p) => !p.reversalOf && !reversedPayIds.has(p.id));
  const activeSales = userSales.filter((s) => s.status !== "cancelled");
  const bizReceivablesMinor = userObl
    .filter((o) => o.status !== "cancelled")
    .reduce((sum, ob) => {
      const paid = activePays.filter((p) => p.obligationId === ob.id).reduce((s, p) => s + (Number(p.amountMinor) || 0), 0);
      return sum + Math.max(0, (Number(ob.amountMinor) || 0) - paid);
    }, 0);

  const monthSalesMinor = activeSales
    .filter((s) => new Date(s.date).getTime() >= monthStart.getTime())
    .reduce((s, x) => s + (Number(x.totalMinor) || 0), 0);

  const monthBizExpMinor = userBizExp
    .filter((e) => !e.reversalOf && new Date(e.date).getTime() >= monthStart.getTime())
    .reduce((s, x) => s + (Number(x.amountMinor) || 0), 0);

  const topCategories = [...monthCatSpend.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([category, minor]) => ({ category, amount: fmtMinor(minor, currency), amountMinor: minor }));

  const mf = (m: number) => fmtMinor(m, currency);

  return {
    asOf: new Date().toISOString(),
    monthKey,
    currency,
    personal: {
      totalTransactions: activeTxs.length,
      lifetimeIncome: mf(lifetimeIncomeMinor),
      lifetimeExpenses: mf(lifetimeExpenseMinor),
      availablePersonalCash: mf(lifetimeIncomeMinor - lifetimeExpenseMinor),
      thisMonthIncome: mf(monthIncomeMinor),
      thisMonthExpenses: mf(monthExpenseMinor),
      thisMonthNet: mf(monthIncomeMinor - monthExpenseMinor),
      topSpendingCategoriesThisMonth: topCategories,
      activeBudgetsCount: userBudgets.filter((b) => !b.monthKey || b.monthKey === monthKey).length,
      savingsGoalsCount: userGoals.length,
      savingsSavedTotal: mf(userGoals.reduce((s, g) => s + (Number(g.currentAmountMinor) || Math.round((Number(g.currentAmount) || 0) * 100)), 0)),
    },
    debtsAndHeldFunds: {
      personalOwedToMe: mf(personalOwedToMeMinor),
      personalIOwe: mf(personalIOweMinor),
      personalOverdue: mf(personalOverdueMinor),
      expectedReimbursements: mf(reimbursementReceivableMinor),
      thirdPartyFundsHeldExcludedFromNetWorth: mf(thirdPartyHeldMinor),
    },
    business: {
      workspaceCount: userBiz.length,
      names: userBiz.map((b) => `${b.name} (${b.currency})`),
      customerCount: userCustomers.length,
      thisMonthSales: mf(monthSalesMinor),
      thisMonthExpenses: mf(monthBizExpMinor),
      outstandingCustomerReceivables: mf(bizReceivablesMinor),
    },
  };
}

/**
 * Orchestrates Dual-Source RAG retrieval:
 *  - Live permission-checked SQL queries for exact user financial state
 *  - pgvector semantic search (with keyword fallback) for non-secret app/technical docs
 */
export async function buildDualSourceRagContext({
  userId,
  question,
  currency = "NGN",
  clientSummaryJson = "{}",
}: {
  userId: number;
  question: string;
  currency?: string;
  clientSummaryJson?: string;
}) {
  const intent = classifyQuestionIntent(question);
  const sources: RagSource[] = [];
  let liveData: Record<string, any> | null = null;
  let appDocs: Array<{ title: string; sourcePath: string; content: string }> = [];
  let vectorMethod: "pgvector" | "keyword" | "none" = "none";

  const tasks: Promise<void>[] = [];

  if (intent === "live_financial" || intent === "hybrid") {
    tasks.push(
      retrieveLiveUserFinancialContext(userId, currency).then((data) => {
        liveData = data;
        sources.push({
          kind: "live_financial",
          title: `Live PostgreSQL ledger (${data.monthKey})`,
          ref: "live_sql:user_scoped_aggregation",
        });
      })
    );
  }

  if (intent === "app_docs" || intent === "hybrid") {
    tasks.push(
      retrieveAppKnowledge(question, 3).then((res) => {
        vectorMethod = res.method;
        appDocs = res.docs;
        for (const d of res.docs) {
          sources.push({
            kind: "app_docs",
            title: d.title,
            ref: d.sourcePath,
            snippet: d.content.slice(0, 140),
          });
        }
      })
    );
  }

  await Promise.all(tasks);

  const sections: string[] = [];
  if (liveData) {
    sections.push(`=== AUTHORISED LIVE USER FINANCIAL DATA (PostgreSQL SQL, exact) ===\n${JSON.stringify(liveData)}`);
  }
  if (clientSummaryJson && clientSummaryJson !== "{}") {
    sections.push(`=== ACTIVE VIEW CONTEXT SUMMARY ===\n${clientSummaryJson.slice(0, 8000)}`);
  }
  if (appDocs.length > 0) {
    sections.push(
      `=== APPLICATION & TECHNICAL DOCUMENTATION (${vectorMethod}) ===\n${appDocs
        .map((d, i) => `[${i + 1}] ${d.title} (${d.sourcePath}): ${d.content}`)
        .join("\n\n")}`
    );
  }

  return {
    intent,
    vectorMethod,
    sources,
    contextBlock: sections.join("\n\n"),
  };
}
