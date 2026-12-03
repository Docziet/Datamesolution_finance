import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { STORES, getAll, get, put, getMeta, setMeta } from "./idb.js";
import { requestSync, startSyncEngine, syncNow, onDataChanged } from "./sync.js";
import { newId } from "./id.js";
import { makeFormatter } from "./format.js";
import { buildModel } from "./ai/categorize.js";
import { useAuth } from "../context/AuthContext.jsx";
import { api, hasAuthSession } from "../api.js";
import { businessData } from "../../../shared/business.js";
import {
  buildBusinessUpdate,
  buildCustomer,
  buildSale,
  buildExpense,
  buildRecurringInstance,
  buildLoan,
  buildPayment,
  buildReversal,
  buildObligationCancel,
  buildSaleCancel,
  newReference,
} from "../../../shared/ops.js";
import {
  buildExternalProject,
  buildPersonalObligation,
  buildPersonalObligationCancel,
  buildPersonalRepayment,
  buildPersonalRepaymentReversal,
  buildProjectEntry,
  buildProjectEntryReversal,
  effectiveTransactions,
  personalLedgerSummary,
} from "../../../shared/ledger.js";

const DataContext = createContext(null);

const EMPTY_TABLES = Object.fromEntries(STORES.map((s) => [s, []]));

/**
 * Offline-first data layer covering both personal and multi-business workspaces.
 * Every read and write hits IndexedDB on this device first; dirty records sync
 * automatically to PostgreSQL whenever the user is online.
 */
export function DataProvider({ children }) {
  const { user } = useAuth();
  const [tables, setTables] = useState(EMPTY_TABLES);
  const [ready, setReady] = useState(false);
  const [activeWorkspace, setActiveWorkspaceState] = useState("personal");

  const reload = useCallback(async () => {
    const [allLists, savedWs] = await Promise.all([
      Promise.all(STORES.map(getAll)),
      getMeta("activeWorkspace"),
    ]);
    const next = {};
    const live = (a) => (a || []).filter((r) => !r.deleted);
    STORES.forEach((storeName, idx) => {
      next[storeName] = live(allLists[idx]);
    });
    next.categories = [...next.categories].sort((x, y) => x.name.localeCompare(y.name));
    next.transactions = [...next.transactions].sort((x, y) => y.date.localeCompare(x.date));
    next.sales = [...next.sales].sort((x, y) => y.date.localeCompare(x.date));
    next.biz_expenses = [...next.biz_expenses].sort((x, y) => y.date.localeCompare(x.date));
    next.payments = [...next.payments].sort((x, y) => y.date.localeCompare(x.date));
    next.personal_obligations = [...next.personal_obligations].sort((x, y) => y.issuedDate.localeCompare(x.issuedDate));
    next.personal_repayments = [...next.personal_repayments].sort((x, y) => y.date.localeCompare(x.date));
    next.external_projects = [...next.external_projects].sort((x, y) => x.name.localeCompare(y.name));
    next.project_entries = [...next.project_entries].sort((x, y) => y.date.localeCompare(x.date));
    next.businesses = [...next.businesses].sort((x, y) => x.name.localeCompare(y.name));
    next.customers = [...next.customers].sort((x, y) => x.name.localeCompare(y.name));
    next.ai_conversations = [...(next.ai_conversations || [])].sort((x, y) =>
      String(y.lastMessageAt || y.createdAt || "").localeCompare(String(x.lastMessageAt || x.createdAt || ""))
    );
    next.ai_messages = [...(next.ai_messages || [])].sort((x, y) =>
      String(x.createdAt || "").localeCompare(String(y.createdAt || ""))
    );

    setTables(next);
    if (savedWs) setActiveWorkspaceState(savedWs);
    setReady(true);
  }, []);

  useEffect(() => {
    reload();
    const off = onDataChanged(reload);
    const stop = startSyncEngine();
    syncNow();
    return () => {
      off();
      stop();
    };
  }, [reload]);

  const setActiveWorkspace = useCallback(async (ws) => {
    setActiveWorkspaceState(ws);
    await setMeta("activeWorkspace", ws);
  }, []);

  const recordAudit = useCallback((workspaceId, action, entityType, entityId, summary) => {
    if (!hasAuthSession() || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
    api.addAuditLog({ workspaceId, action, entityType, entityId, summary }).catch(() => {});
  }, []);

  const save = useCallback(
    async (store, fields) => {
      const prev = fields.id ? await get(store, fields.id) : null;
      const rec = {
        ...prev,
        ...fields,
        id: fields.id || newId(),
        updatedAt: Math.max(Date.now(), (prev?.updatedAt || 0) + 1),
        deleted: 0,
        dirty: 1,
      };
      await put(store, rec);
      await reload();
      requestSync();
      return rec;
    },
    [reload]
  );

  const commitBatch = useCallback(
    async (records, auditInfo) => {
      const now = Date.now();
      for (let i = 0; i < records.length; i++) {
        const { table, record } = records[i];
        const prev = record.id ? await get(table, record.id) : null;
        await put(table, {
          ...record,
          updatedAt: Math.max(now + i, (prev?.updatedAt || 0) + 1, record.updatedAt || 0),
          deleted: 0,
          dirty: 1,
        });
      }
      await reload();
      requestSync();
      if (auditInfo) {
        recordAudit(
          auditInfo.workspaceId,
          auditInfo.action,
          auditInfo.entityType,
          auditInfo.entityId,
          auditInfo.summary
        );
      }
    },
    [reload, recordAudit]
  );

  const remove = useCallback(
    async (store, id) => {
      const prev = await get(store, id);
      if (!prev) return;
      await put(store, {
        ...prev,
        deleted: 1,
        updatedAt: Math.max(Date.now(), (prev.updatedAt || 0) + 1),
        dirty: 1,
      });
      await reload();
      requestSync();
    },
    [reload]
  );

  const personalCategories = useMemo(
    () => tables.categories.filter((c) => !c.businessId),
    [tables.categories]
  );

  const activePersonalCategories = useMemo(
    () => personalCategories.filter((c) => !c.archived),
    [personalCategories]
  );

  const actions = useMemo(
    () => ({
      setActiveWorkspace,

      // --- Personal transactions, budgets, goals & categories ---
      addTransaction(f) {
        const amountMinor = Number.isSafeInteger(f.amountMinor)
          ? f.amountMinor
          : Math.round((Number(f.amount) || 0) * 100);
        return save("transactions", {
          categoryId: null,
          note: null,
          cancelled: 0,
          reversalOf: null,
          cancelReason: null,
          ...f,
          amount: amountMinor / 100,
          amountMinor,
        });
      },
      updateTransaction(id, f) {
        const patch = { ...f, id };
        if (f.amount != null || f.amountMinor != null) {
          const minor = Number.isSafeInteger(f.amountMinor)
            ? f.amountMinor
            : Math.round((Number(f.amount) || 0) * 100);
          patch.amount = minor / 100;
          patch.amountMinor = minor;
        }
        return save("transactions", patch);
      },
      deleteTransaction: (id) => remove("transactions", id),
      restoreTransaction: (id) => save("transactions", { id }),
      async reverseTransaction(id, reason) {
        const orig = tables.transactions.find((t) => t.id === id);
        if (!orig) throw new Error("Transaction not found.");
        if (orig.reversalOf) throw new Error("A reversal entry cannot itself be reversed.");
        if (tables.transactions.some((t) => t.reversalOf === orig.id)) {
          throw new Error("This transaction has already been reversed.");
        }
        const minor = Number.isSafeInteger(orig.amountMinor)
          ? orig.amountMinor
          : Math.round((Number(orig.amount) || 0) * 100);
        const noteText = (reason || "").trim()
          ? `Reversal: ${reason.trim()}`
          : `Reversal of ${orig.note || orig.type}`;
        const rev = await save("transactions", {
          categoryId: orig.categoryId || null,
          type: orig.type,
          amount: minor / 100,
          amountMinor: minor,
          note: noteText.slice(0, 190),
          date: new Date().toISOString(),
          reversalOf: orig.id,
          cancelled: 0,
          cancelReason: (reason || "").trim() || null,
        });
        recordAudit(
          "personal",
          "transaction.reversed",
          "transaction",
          rev.id,
          `Reversed personal ${orig.type} (${orig.amount}): ${noteText}`
        );
        return rev;
      },

      addCategory: (nameOrObj, typeArg, colorArg = "#393185") => {
        if (typeof nameOrObj === "object" && nameOrObj !== null) {
          return save("categories", {
            color: "#393185",
            archived: 0,
            businessId: null,
            ...nameOrObj,
          });
        }
        return save("categories", {
          name: nameOrObj,
          type: typeArg,
          color: colorArg,
          businessId: null,
          archived: 0,
        });
      },
      updateCategory: (id, patch) => save("categories", { id, ...patch }),
      archiveCategory: (id) => save("categories", { id, archived: 1 }),
      restoreCategory: (id) => save("categories", { id, archived: 0 }),

      addGoal(f) {
        const targetAmountMinor = Number.isSafeInteger(f.targetAmountMinor)
          ? f.targetAmountMinor
          : Math.round((Number(f.targetAmount) || 0) * 100);
        const currentAmountMinor = Number.isSafeInteger(f.currentAmountMinor)
          ? f.currentAmountMinor
          : Math.round((Number(f.currentAmount) || 0) * 100);
        return save("savings_goals", {
          deadline: null,
          ...f,
          targetAmount: targetAmountMinor / 100,
          targetAmountMinor,
          currentAmount: currentAmountMinor / 100,
          currentAmountMinor,
        });
      },
      deleteGoal: (id) => remove("savings_goals", id),
      async contribute(goal, amount) {
        const deltaMinor = Math.round((Number(amount) || 0) * 100);
        const prevMinor = Number.isSafeInteger(goal.currentAmountMinor)
          ? goal.currentAmountMinor
          : Math.round((Number(goal.currentAmount) || 0) * 100);
        const nextMinor = prevMinor + deltaMinor;
        await save("savings_goals", {
          id: goal.id,
          currentAmount: nextMinor / 100,
          currentAmountMinor: nextMinor,
        });
        await save("transactions", {
          type: "savings",
          amount: deltaMinor / 100,
          amountMinor: deltaMinor,
          note: `Contribution to "${goal.title}"`,
          categoryId: null,
          date: new Date().toISOString(),
          reversalOf: null,
          cancelled: 0,
        });
      },
      setBudget(categoryId, monthlyLimit) {
        const existing = tables.budgets.find((b) => b.categoryId === categoryId);
        const monthlyLimitMinor = Math.round((Number(monthlyLimit) || 0) * 100);
        return save("budgets", {
          id: existing?.id,
          categoryId,
          monthlyLimit: monthlyLimitMinor / 100,
          monthlyLimitMinor,
        });
      },
      deleteBudget: (id) => remove("budgets", id),

      // --- Personal borrowing, lending, external projects & third-party funds ---
      async addPersonalObligation(input) {
        const res = buildPersonalObligation(input);
        if (!res.ok) throw new Error(res.error);
        const rec = res.records[0].record;
        await commitBatch(res.records, {
          workspaceId: "personal",
          action: `personal_${rec.kind}.created`,
          entityType: "personal_obligation",
          entityId: rec.id,
          summary: `${rec.kind === "borrowed" ? "Borrowed from" : "Lent to"} ${rec.counterparty}`,
        });
        return rec;
      },
      async recordPersonalRepayment(input) {
        const res = buildPersonalRepayment(input, {
          obligations: tables.personal_obligations,
          repayments: tables.personal_repayments,
        });
        if (!res.ok) throw new Error(res.error);
        const rec = res.records[0].record;
        await commitBatch(res.records, {
          workspaceId: "personal",
          action: "personal_repayment.recorded",
          entityType: "personal_repayment",
          entityId: rec.id,
          summary: `Recorded personal repayment ${rec.reference}`,
        });
        return res;
      },
      async reversePersonalRepayment(repaymentId, note) {
        const res = buildPersonalRepaymentReversal(
          repaymentId,
          { repayments: tables.personal_repayments },
          { note }
        );
        if (!res.ok) throw new Error(res.error);
        const rec = res.records[0].record;
        await commitBatch(res.records, {
          workspaceId: "personal",
          action: "personal_repayment.reversed",
          entityType: "personal_repayment",
          entityId: rec.id,
          summary: rec.note || `Reversed repayment ${repaymentId}`,
        });
        return rec;
      },
      async cancelPersonalObligation(obligationId, reason) {
        const res = buildPersonalObligationCancel(obligationId, reason, {
          obligations: tables.personal_obligations,
          repayments: tables.personal_repayments,
        });
        if (!res.ok) throw new Error(res.error);
        await commitBatch(res.records, {
          workspaceId: "personal",
          action: "personal_obligation.cancelled",
          entityType: "personal_obligation",
          entityId: obligationId,
          summary: `Cancelled personal debt/loan: ${reason}`,
        });
        return res;
      },

      async addExternalProject(input) {
        const res = buildExternalProject(input);
        if (!res.ok) throw new Error(res.error);
        const rec = res.records[0].record;
        await commitBatch(res.records, {
          workspaceId: "external",
          action: "external_project.created",
          entityType: "external_project",
          entityId: rec.id,
          summary: `Created ${rec.kind === "third_party_fund" ? "third-party fund" : "external project"} "${rec.name}" (${rec.sponsor})`,
        });
        return rec;
      },
      updateExternalProjectStatus: (id, status) => save("external_projects", { id, status }),
      async recordProjectEntry(input) {
        const res = buildProjectEntry(input, {
          projects: tables.external_projects,
          entries: tables.project_entries,
        });
        if (!res.ok) throw new Error(res.error);
        const rec = res.records[0].record;
        await commitBatch(res.records, {
          workspaceId: "external",
          action: `project_${rec.entryKind}.recorded`,
          entityType: "project_entry",
          entityId: rec.id,
          summary: `Recorded ${rec.entryKind.replace(/_/g, " ")}: ${rec.description}`,
        });
        return rec;
      },
      async reverseProjectEntry(entryId, note) {
        const res = buildProjectEntryReversal(
          entryId,
          { entries: tables.project_entries },
          { note }
        );
        if (!res.ok) throw new Error(res.error);
        const rec = res.records[0].record;
        await commitBatch(res.records, {
          workspaceId: "external",
          action: "project_entry.reversed",
          entityType: "project_entry",
          entityId: rec.id,
          summary: rec.notes || `Reversed project entry ${entryId}`,
        });
        return rec;
      },

      // --- Business workspaces & accounting operations ---
      async addBusiness(fields) {
        const cleanName = String(fields?.name || "").trim();
        if (!cleanName) throw new Error("Business name cannot be empty.");
        const biz = await save("businesses", {
          kind: "Retail / Services",
          currency: user?.currency || "NGN",
          openingBalanceMinor: 0,
          accounting: "accrual",
          fyStartMonth: 1,
          archived: 0,
          paymentDetails: null,
          reminderTemplates: null,
          ...fields,
          name: cleanName,
        });
        recordAudit(biz.id, "business.created", "business", biz.id, `Created business workspace ${biz.name}`);
        syncNow().catch(() => {});
        return biz;
      },
      async updateBusiness(id, patch) {
        const existing = tables.businesses.find((b) => b.id === id) || (await get("businesses", id));
        const res = buildBusinessUpdate(existing, patch);
        if (!res.ok) throw new Error(res.error);
        const rec = res.records[0].record;
        const biz = await save("businesses", rec);
        recordAudit(id, "business.updated", "business", id, `Updated business profile (${biz.name})`);
        await syncNow().catch(() => false);
        return biz;
      },

      async addCustomer(business, input) {
        const ctx = { business, data: businessData(tables, business) };
        const res = buildCustomer(input, ctx);
        if (!res.ok) throw new Error(res.error);
        const rec = res.records[0].record;
        await commitBatch(res.records, {
          workspaceId: business.id,
          action: input.id ? "customer.updated" : "customer.created",
          entityType: "customer",
          entityId: rec.id,
          summary: `${input.id ? "Updated" : "Added"} customer ${rec.name}`,
        });
        return rec;
      },

      async importCustomersBatch(business, batch) {
        const records = batch?.records || [];
        if (records.length === 0) return batch;
        const { importedCount = 0, updatedCount = 0, skippedCount = 0, failedCount = 0 } = batch.summary || {};
        await commitBatch(records, {
          workspaceId: business.id,
          action: "customers.csv_imported",
          entityType: "customer_import",
          entityId: business.id,
          summary: `CSV customer import: ${importedCount} created, ${updatedCount} updated, ${skippedCount} skipped, ${failedCount} failed`,
        });
        return batch;
      },

      async recordSale(business, input) {
        const ctx = { business, data: businessData(tables, business) };
        const splitLegs = Array.isArray(input.splitPayments)
          ? input.splitPayments.filter((p) => p.amountMinor > 0)
          : null;
        const paidMinor = splitLegs
          ? splitLegs.reduce((s, p) => s + p.amountMinor, 0)
          : input.paidMinor;

        const res = buildSale(
          {
            ...input,
            paidMinor,
            channel: splitLegs?.[0]?.channel || input.channel || null,
          },
          ctx
        );
        if (!res.ok) throw new Error(res.error);

        let records = res.records;
        if (splitLegs && splitLegs.length > 1) {
          const saleRec = records.find((r) => r.table === "sales").record;
          records = records.filter((r) => r.table !== "payments");
          splitLegs.forEach((leg, i) => {
            records.push({
              table: "payments",
              record: {
                id: newId(),
                businessId: business.id,
                kind: "sale",
                saleId: res.saleId,
                obligationId: null,
                amountMinor: leg.amountMinor,
                date: saleRec.date,
                channel: leg.channel || null,
                reference: leg.reference || `${newReference("PAY", saleRec.date)}-${i + 1}`,
                reversalOf: null,
                note: leg.note || "Split payment",
                updatedAt: Date.now() + i,
                deleted: 0,
              },
            });
          });
        }

        await commitBatch(records, {
          workspaceId: business.id,
          action: "sale.recorded",
          entityType: "sale",
          entityId: res.saleId,
          summary: `Recorded sale "${input.title}" (${res.creditMinor > 0 ? "partial/credit" : "paid"})`,
        });
        return res;
      },

      async cancelSale(business, saleId, reason) {
        const ctx = { business, data: businessData(tables, business) };
        const res = buildSaleCancel(saleId, reason, ctx);
        if (!res.ok) throw new Error(res.error);
        await commitBatch(res.records, {
          workspaceId: business.id,
          action: "sale.cancelled",
          entityType: "sale",
          entityId: saleId,
          summary: `Cancelled sale: ${reason}`,
        });
        return res;
      },

      async recordBizExpense(business, input) {
        const ctx = { business, data: businessData(tables, business) };
        const res = buildExpense(input, ctx);
        if (!res.ok) throw new Error(res.error);
        const rec = res.records[0].record;
        await commitBatch(res.records, {
          workspaceId: business.id,
          action: "expense.recorded",
          entityType: "biz_expense",
          entityId: rec.id,
          summary: `Recorded business expense "${rec.title}"`,
        });
        return rec;
      },

      async recordRecurringDue(business, due) {
        const ctx = { business, data: businessData(tables, business) };
        const res = buildRecurringInstance(due, ctx);
        if (!res.ok) throw new Error(res.error);
        await commitBatch(res.records, {
          workspaceId: business.id,
          action: "expense.recurring_logged",
          entityType: "biz_expense",
          entityId: res.records[0].record.id,
          summary: `Logged recurring expense "${due.template.title}"`,
        });
        return res;
      },

      async recordLoan(business, input) {
        const ctx = { business, data: businessData(tables, business) };
        const res = buildLoan(input, ctx);
        if (!res.ok) throw new Error(res.error);
        const rec = res.records[0].record;
        await commitBatch(res.records, {
          workspaceId: business.id,
          action: "loan.issued",
          entityType: "obligation",
          entityId: rec.id,
          summary: `Issued cash loan (${rec.id})`,
        });
        return rec;
      },

      async recordRepayment(business, input) {
        const ctx = { business, data: businessData(tables, business) };
        const res = buildPayment(input, ctx);
        if (!res.ok) throw new Error(res.error);
        const rec = res.records[0].record;
        await commitBatch(res.records, {
          workspaceId: business.id,
          action: "repayment.recorded",
          entityType: "payment",
          entityId: rec.id,
          summary: `Recorded repayment ${rec.reference}`,
        });
        return res;
      },

      async reversePayment(business, paymentId, note) {
        const ctx = { business, data: businessData(tables, business) };
        const res = buildReversal(paymentId, ctx, { note });
        if (!res.ok) throw new Error(res.error);
        const rec = res.records[0].record;
        await commitBatch(res.records, {
          workspaceId: business.id,
          action: "payment.reversed",
          entityType: "payment",
          entityId: rec.id,
          summary: rec.note || `Reversed payment ${paymentId}`,
        });
        return rec;
      },

      async cancelObligation(business, obligationId, reason) {
        const ctx = { business, data: businessData(tables, business) };
        const res = buildObligationCancel(obligationId, reason, ctx);
        if (!res.ok) throw new Error(res.error);
        await commitBatch(res.records, {
          workspaceId: business.id,
          action: "obligation.cancelled",
          entityType: "obligation",
          entityId: obligationId,
          summary: `Cancelled obligation: ${reason}`,
        });
        return res;
      },

      async addTransfer({ fromWorkspace, toWorkspace, amountMinor, date, note }) {
        const rec = await save("transfers", {
          fromWorkspace,
          toWorkspace,
          amountMinor,
          date: date || new Date().toISOString(),
          note: note || null,
        });
        recordAudit(
          toWorkspace,
          "transfer.recorded",
          "transfer",
          rec.id,
          `Internal transfer from ${fromWorkspace} to ${toWorkspace}`
        );
        return rec;
      },

      addChannel: (businessId, name) => save("channels", { businessId, name: name.trim() }),

      logReminder: ({ businessId, obligationId, customerId, kind, channel, message }) =>
        save("reminder_log", {
          businessId,
          obligationId,
          customerId: customerId || null,
          kind,
          channel,
          message,
          sentAt: new Date().toISOString(),
        }),

      markNotificationRead: (id) => save("notifications", { id, read: 1 }),

      // --- Persistent AI Coach conversations & messages ---
      async createAiConversation({ workspaceId = "personal", title = "New conversation" } = {}) {
        const nowIso = new Date().toISOString();
        const cleanTitle = String(title || "New conversation").trim().slice(0, 140) || "New conversation";
        return save("ai_conversations", {
          workspaceId: String(workspaceId || "personal").slice(0, 120),
          title: cleanTitle,
          lastMessageAt: nowIso,
          createdAt: nowIso,
        });
      },
      async renameAiConversation(id, title) {
        const cleanTitle = String(title || "").trim().slice(0, 140);
        if (!cleanTitle) throw new Error("Conversation title cannot be empty.");
        return save("ai_conversations", { id, title: cleanTitle });
      },
      async appendAiMessages(conversationId, entries = [], { workspaceId, titleIfPlaceholder } = {}) {
        const cleanEntries = (entries || []).filter((e) => e && String(e.content || "").trim());
        if (!cleanEntries.length) return null;
        let conv = tables.ai_conversations.find((c) => c.id === conversationId) || (await get("ai_conversations", conversationId));
        const nowMs = Date.now();
        const baseIso = new Date(nowMs).toISOString();
        const records = [];
        const targetId = conv?.id || conversationId || newId();
        const derivedTitle = String(
          titleIfPlaceholder ||
            cleanEntries.find((e) => e.role === "user")?.content ||
            "New conversation"
        )
          .trim()
          .slice(0, 90);
        const shouldReplaceTitle =
          !conv || !conv.title || conv.title === "New conversation" || conv.title === "Live Voice Conversation";
        const lastIso = cleanEntries[cleanEntries.length - 1]?.createdAt || baseIso;

        records.push({
          table: "ai_conversations",
          record: {
            ...(conv || { createdAt: baseIso }),
            id: targetId,
            workspaceId: String(workspaceId || conv?.workspaceId || "personal").slice(0, 120),
            title: shouldReplaceTitle && derivedTitle ? derivedTitle : conv?.title || derivedTitle || "Conversation",
            lastMessageAt: lastIso,
            updatedAt: Math.max(nowMs, (conv?.updatedAt || 0) + 1),
            deleted: 0,
          },
        });

        cleanEntries.forEach((entry, idx) => {
          records.push({
            table: "ai_messages",
            record: {
              id: entry.id || newId(),
              conversationId: targetId,
              role: entry.role === "user" ? "user" : "assistant",
              content: String(entry.content || "").trim().slice(0, 3900),
              provider: entry.provider ? String(entry.provider).slice(0, 80) : null,
              model: entry.model ? String(entry.model).slice(0, 80) : null,
              createdAt: entry.createdAt || new Date(nowMs + idx + 1).toISOString(),
              updatedAt: nowMs + idx + 1,
              deleted: 0,
            },
          });
        });

        await commitBatch(records);
        return targetId;
      },
      async deleteAiConversation(id) {
        const msgs = tables.ai_messages.filter((m) => m.conversationId === id);
        for (const m of msgs) {
          const prevMsg = await get("ai_messages", m.id);
          if (prevMsg) {
            await put("ai_messages", {
              ...prevMsg,
              deleted: 1,
              updatedAt: Math.max(Date.now(), (prevMsg.updatedAt || 0) + 1),
              dirty: 1,
            });
          }
        }
        await remove("ai_conversations", id);
      },
    }),
    [save, remove, commitBatch, setActiveWorkspace, recordAudit, tables, user?.currency]
  );

  const activeTransactions = useMemo(
    () => effectiveTransactions(tables.transactions),
    [tables.transactions]
  );

  const personalLedger = useMemo(
    () =>
      personalLedgerSummary({
        transactions: tables.transactions,
        personalObligations: tables.personal_obligations,
        personalRepayments: tables.personal_repayments,
        externalProjects: tables.external_projects,
        projectEntries: tables.project_entries,
        transfers: tables.transfers,
      }),
    [
      tables.transactions,
      tables.personal_obligations,
      tables.personal_repayments,
      tables.external_projects,
      tables.project_entries,
      tables.transfers,
    ]
  );

  const fmt = useMemo(() => makeFormatter(user?.currency), [user]);
  const model = useMemo(
    () => buildModel(activeTransactions, personalCategories),
    [activeTransactions, personalCategories]
  );

  const value = useMemo(
    () => ({
      ready,
      tables,
      activeWorkspace,
      // Personal convenience aliases preserved for existing pages/tests
      categories: personalCategories,
      activePersonalCategories,
      allCategories: tables.categories,
      transactions: activeTransactions,
      allTransactions: tables.transactions,
      goals: tables.savings_goals,
      budgets: tables.budgets,
      personalObligations: tables.personal_obligations,
      personalRepayments: tables.personal_repayments,
      externalProjects: tables.external_projects,
      projectEntries: tables.project_entries,
      personalLedger,
      // Business collections
      businesses: tables.businesses.filter((b) => !b.archived),
      allBusinesses: tables.businesses,
      customers: tables.customers,
      channels: tables.channels,
      sales: tables.sales,
      obligations: tables.obligations,
      payments: tables.payments,
      bizExpenses: tables.biz_expenses,
      transfers: tables.transfers,
      notifications: tables.notifications,
      reminderLogs: tables.reminder_log,
      aiConversations: tables.ai_conversations || [],
      aiMessages: tables.ai_messages || [],
      fmt,
      model,
      ...actions,
    }),
    [ready, tables, activeWorkspace, personalCategories, activePersonalCategories, activeTransactions, personalLedger, fmt, model, actions]
  );

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export const useData = () => {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useData must be used within DataProvider");
  return ctx;
};
