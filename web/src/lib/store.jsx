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
  collectCascadeProjectEntryIds,
  collectProjectCascadeIds,
  effectiveTransactions,
  normalizeGroupKey,
  personalLedgerSummary,
} from "../../../shared/ledger.js";
import {
  validateCategoryMutation,
} from "../../../shared/classification.js";
import {
  buildAllocationBatch,
  buildContactMerge,
  buildUnifiedDebtOverview,
  ensureUnifiedContactRecords,
} from "../../../shared/contacts.js";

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
    Promise.resolve(syncNow()).catch(() => {});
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
        const payload =
          typeof nameOrObj === "object" && nameOrObj !== null
            ? {
                color: "#393185",
                archived: 0,
                businessId: null,
                ...nameOrObj,
              }
            : {
                name: nameOrObj,
                type: typeArg,
                color: colorArg,
                businessId: null,
                archived: 0,
              };
        const cleanName = String(payload.name || "").trim();
        if (!cleanName) throw new Error("Category name is required.");
        const scopeId = payload.businessId || null;
        const dup = tables.categories.find(
          (c) =>
            (c.businessId || null) === scopeId &&
            String(c.name || "").trim().toLowerCase() === cleanName.toLowerCase()
        );
        if (dup) {
          throw new Error(`A category named "${dup.name}" already exists in this workspace.`);
        }
        return save("categories", {
          ...payload,
          name: cleanName,
          businessId: scopeId,
        });
      },
      updateCategory: (id, patch) => {
        const existing = tables.categories.find((c) => c.id === id);
        if (existing) {
          const check = validateCategoryMutation(existing, "update", patch);
          if (!check.ok) throw new Error(check.error);
          if (patch.name !== undefined) {
            const cleanName = String(patch.name || "").trim();
            if (!cleanName) throw new Error("Category name is required.");
            const scopeId = existing.businessId || null;
            const dup = tables.categories.find(
              (c) =>
                c.id !== id &&
                (c.businessId || null) === scopeId &&
                String(c.name || "").trim().toLowerCase() === cleanName.toLowerCase()
            );
            if (dup) {
              throw new Error(`A category named "${dup.name}" already exists in this workspace.`);
            }
            patch = { ...patch, name: cleanName };
          }
        }
        return save("categories", { id, ...patch });
      },
      archiveCategory: (id) => {
        const existing = tables.categories.find((c) => c.id === id);
        if (existing) {
          const check = validateCategoryMutation(existing, "archive");
          if (!check.ok) throw new Error(check.error);
        }
        return save("categories", { id, archived: 1 });
      },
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
      setBudget(categoryId, monthlyLimit, workspaceId = "personal") {
        const ws = workspaceId || "personal";
        const existing = tables.budgets.find(
          (b) => b.categoryId === categoryId && (b.workspaceId || "personal") === ws
        );
        const monthlyLimitMinor = Math.round((Number(monthlyLimit) || 0) * 100);
        return save("budgets", {
          id: existing?.id,
          categoryId,
          workspaceId: ws,
          monthlyLimit: monthlyLimitMinor / 100,
          monthlyLimitMinor,
        });
      },
      deleteBudget: (id) => remove("budgets", id),
      async saveWorkspaceBudgetsBatch({
        workspaceId = "personal",
        monthKey,
        entries = [],
        status = "completed",
        note = null,
      }) {
        const ws = workspaceId || "personal";
        const nowMs = Date.now();
        const records = [];
        let seq = 0;

        for (const entry of entries || []) {
          if (!entry?.categoryId) continue;
          const limitMinor = Number.isSafeInteger(entry.monthlyLimitMinor)
            ? entry.monthlyLimitMinor
            : Math.round((Number(entry.monthlyLimit) || 0) * 100);
          const existing = tables.budgets.find(
            (b) => b.categoryId === entry.categoryId && (b.workspaceId || "personal") === ws
          );
          if (limitMinor <= 0) {
            if (existing && entry.removeWhenZero) {
              records.push({
                table: "budgets",
                record: {
                  ...existing,
                  deleted: 1,
                  updatedAt: Math.max(nowMs + seq++, (existing.updatedAt || 0) + 1),
                },
              });
            }
            continue;
          }
          records.push({
            table: "budgets",
            record: {
              id: existing?.id || newId(),
              categoryId: entry.categoryId,
              workspaceId: ws,
              monthlyLimit: limitMinor / 100,
              monthlyLimitMinor: limitMinor,
              deleted: 0,
              updatedAt: Math.max(nowMs + seq++, (existing?.updatedAt || 0) + 1),
            },
          });
        }

        if (monthKey) {
          const existingPeriod = (tables.budget_periods || []).find(
            (p) => (p.workspaceId || "personal") === ws && p.monthKey === monthKey
          );
          records.push({
            table: "budget_periods",
            record: {
              id: existingPeriod?.id || newId(),
              workspaceId: ws,
              monthKey,
              status: status === "opted_out" ? "opted_out" : "completed",
              completedAt: new Date(nowMs).toISOString(),
              note: note ? String(note).trim().slice(0, 500) : null,
              deleted: 0,
              updatedAt: Math.max(nowMs + seq++, (existingPeriod?.updatedAt || 0) + 1),
            },
          });
        }

        if (records.length > 0) await commitBatch(records);
      },
      async optOutBudgetPeriod({ workspaceId = "personal", monthKey, note = null }) {
        const ws = workspaceId || "personal";
        const existingPeriod = (tables.budget_periods || []).find(
          (p) => (p.workspaceId || "personal") === ws && p.monthKey === monthKey
        );
        return save("budget_periods", {
          id: existingPeriod?.id,
          workspaceId: ws,
          monthKey,
          status: "opted_out",
          completedAt: new Date().toISOString(),
          note: note ? String(note).trim().slice(0, 500) : null,
        });
      },

      // --- Personal & Business-scoped borrowing, lending, external projects & third-party funds ---
      async addPersonalObligation(input) {
        let contactId = input.contactId || null;
        let contactRecords = [];
        if (!contactId && (input.counterparty || "").trim()) {
          const ensured = ensureUnifiedContactRecords(
            {
              displayName: input.counterparty,
              phone: input.phone,
              email: input.email,
            },
            {
              contacts: tables.contacts,
              contactMethods: tables.contact_methods,
            }
          );
          if (ensured.ok) {
            contactId = ensured.contact.id;
            contactRecords = ensured.records || [];
          }
        }
        const res = buildPersonalObligation({ ...input, contactId });
        if (!res.ok) throw new Error(res.error);
        const rec = res.records[0].record;
        const wsId = rec.workspaceId || "personal";
        const allRecords = [...contactRecords, ...res.records];

        if (input.linkLedgerTransaction && wsId === "personal") {
          const cls = rec.kind === "borrowed" ? "loan_received" : "loan_given";
          const sysCat = tables.categories.find(
            (c) => !c.businessId && c.classification === cls && !c.archived
          );
          allRecords.push({
            table: "transactions",
            record: {
              id: newId(),
              workspaceId: "personal",
              type: rec.kind === "borrowed" ? "income" : "expense",
              classification: cls,
              amount: rec.principalMinor / 100,
              amountMinor: rec.principalMinor,
              categoryId: sysCat?.id || null,
              obligationId: rec.id,
              contactId,
              counterpartyName: rec.counterparty,
              note:
                input.ledgerNote ||
                `${rec.kind === "borrowed" ? "Loan received from" : "Loan given to"} ${rec.counterparty}${rec.notes ? ` · ${rec.notes}` : ""}`,
              date: rec.issuedDate,
              cancelled: 0,
              reversalOf: null,
              cancelReason: null,
              updatedAt: Date.now() + 5,
              deleted: 0,
            },
          });
        }

        await commitBatch(allRecords, {
          workspaceId: wsId,
          action: `personal_${rec.kind}.created`,
          entityType: "personal_obligation",
          entityId: rec.id,
          summary: `${rec.kind === "borrowed" ? "Loan received from" : "Loan given to"} ${rec.counterparty}`,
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
        const kindLabel =
          rec.kind === "vow_fund"
            ? "vow / pledge fund"
            : rec.kind === "third_party_fund"
              ? "third-party fund"
              : "external project";
        await commitBatch(res.records, {
          workspaceId: "external",
          action: "external_project.created",
          entityType: "external_project",
          entityId: rec.id,
          summary: `Created ${kindLabel} "${rec.name}" (${rec.sponsor})`,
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
      async recordVowWithOptionalPayment(input) {
        const pledgeRes = buildProjectEntry(
          {
            projectId: input.projectId,
            entryKind: "vow_pledged",
            description: input.name,
            amountMinor: input.pledgeMinor,
            date: input.date,
            dueDate: input.dueDate || null,
            phone: input.phone || "",
            notes: input.notes || "",
            channel: input.channel || "Cash",
          },
          {
            projects: tables.external_projects,
            entries: tables.project_entries,
          }
        );
        if (!pledgeRes.ok) throw new Error(pledgeRes.error);
        const pledgeRec = pledgeRes.records[0].record;
        const allRecords = [...pledgeRes.records];

        const initialPaidMinor = Number(input.initialPaidMinor) || 0;
        if (initialPaidMinor > 0) {
          if (initialPaidMinor > input.pledgeMinor) {
            throw new Error("Initial payment cannot exceed the pledged vow amount.");
          }
          const payRes = buildProjectEntry(
            {
              projectId: input.projectId,
              entryKind: "vow_payment",
              pledgeId: pledgeRec.id,
              description: input.name,
              amountMinor: initialPaidMinor,
              date: input.date,
              channel: input.channel || "Cash",
              notes: initialPaidMinor === input.pledgeMinor ? "Paid in full" : "Initial part payment",
            },
            {
              projects: tables.external_projects,
              entries: [...tables.project_entries, pledgeRec],
            }
          );
          if (!payRes.ok) throw new Error(payRes.error);
          allRecords.push(...payRes.records);
        }

        await commitBatch(allRecords, {
          workspaceId: "external",
          action: initialPaidMinor > 0 ? "vow_pledge_and_payment.recorded" : "vow_pledge.recorded",
          entityType: "project_entry",
          entityId: pledgeRec.id,
          summary: `Recorded vow for "${pledgeRec.description}"${initialPaidMinor > 0 ? " with initial payment" : ""}`,
        });
        return pledgeRec;
      },
      async importHeldFundBatch({ projectId, projectName, mode, records, importedCount }) {
        if (!Array.isArray(records) || records.length === 0) {
          return { importedRecords: 0 };
        }
        await commitBatch(records, {
          workspaceId: "external",
          action: mode === "vow_roster" ? "vow_roster.imported" : "held_fund_entries.imported",
          entityType: "external_project",
          entityId: projectId,
          summary: `Imported ${importedCount} ${mode === "vow_roster" ? "vow" : "entry"} row(s) into "${projectName || projectId}"`,
        });
        return { importedRecords: records.length };
      },
      async deleteExternalProject(projectId) {
        const prevProj = await get("external_projects", projectId);
        if (!prevProj) return { deletedEntries: 0 };
        const now = Date.now();
        const allEntries = await getAll("project_entries");
        const entryIds = collectProjectCascadeIds(projectId, allEntries);
        let deletedEntries = 0;
        for (let i = 0; i < entryIds.length; i++) {
          const prevEntry = await get("project_entries", entryIds[i]);
          if (prevEntry && !prevEntry.deleted) {
            await put("project_entries", {
              ...prevEntry,
              deleted: 1,
              updatedAt: Math.max(now + i, (prevEntry.updatedAt || 0) + 1),
              dirty: 1,
            });
            deletedEntries += 1;
          }
        }
        await put("external_projects", {
          ...prevProj,
          deleted: 1,
          updatedAt: Math.max(now + entryIds.length + 1, (prevProj.updatedAt || 0) + 1),
          dirty: 1,
        });
        await reload();
        requestSync();
        const kindLabel =
          prevProj.kind === "vow_fund"
            ? "vow / pledge fund"
            : prevProj.kind === "third_party_fund"
              ? "third-party held fund"
              : "external project";
        recordAudit(
          "external",
          "external_project.deleted",
          "external_project",
          projectId,
          `Deleted ${kindLabel} "${prevProj.name}" and ${deletedEntries} linked entr${deletedEntries === 1 ? "y" : "ies"}`
        );
        return { deletedEntries };
      },
      async deleteVowGroup(groupName) {
        const targetKey = normalizeGroupKey(groupName);
        if (!targetKey) return { deletedFunds: 0, deletedEntries: 0 };
        const [allProjects, allEntries] = await Promise.all([
          getAll("external_projects"),
          getAll("project_entries"),
        ]);
        const matchingFunds = allProjects.filter(
          (p) => p && !p.deleted && p.kind === "vow_fund" && normalizeGroupKey(p.sponsor) === targetKey
        );
        if (matchingFunds.length === 0) return { deletedFunds: 0, deletedEntries: 0 };
        const now = Date.now();
        let seq = 0;
        let deletedEntries = 0;
        for (const fund of matchingFunds) {
          const entryIds = collectProjectCascadeIds(fund.id, allEntries);
          for (const eid of entryIds) {
            const prevEntry = await get("project_entries", eid);
            if (prevEntry && !prevEntry.deleted) {
              await put("project_entries", {
                ...prevEntry,
                deleted: 1,
                updatedAt: Math.max(now + seq++, (prevEntry.updatedAt || 0) + 1),
                dirty: 1,
              });
              deletedEntries += 1;
            }
          }
          await put("external_projects", {
            ...fund,
            deleted: 1,
            updatedAt: Math.max(now + seq++, (fund.updatedAt || 0) + 1),
            dirty: 1,
          });
        }
        await reload();
        requestSync();
        recordAudit(
          "external",
          "vow_group.deleted",
          "external_project",
          matchingFunds[0].id,
          `Deleted vow group "${groupName}" (${matchingFunds.length} fund${matchingFunds.length === 1 ? "" : "s"}, ${deletedEntries} entr${deletedEntries === 1 ? "y" : "ies"})`
        );
        return { deletedFunds: matchingFunds.length, deletedEntries };
      },
      async deleteProjectEntry(entryId) {
        const prevEntry = await get("project_entries", entryId);
        if (!prevEntry) return { deletedCount: 0, deletedPayments: 0 };
        const now = Date.now();
        const allEntries = await getAll("project_entries");
        const { allIds, linkedPaymentIds } = collectCascadeProjectEntryIds(entryId, allEntries);
        let deletedCount = 0;
        for (let i = 0; i < allIds.length; i++) {
          const targetRec = await get("project_entries", allIds[i]);
          if (targetRec && !targetRec.deleted) {
            await put("project_entries", {
              ...targetRec,
              deleted: 1,
              updatedAt: Math.max(now + i, (targetRec.updatedAt || 0) + 1),
              dirty: 1,
            });
            deletedCount += 1;
          }
        }
        await reload();
        requestSync();
        recordAudit(
          "external",
          "project_entry.deleted",
          "project_entry",
          entryId,
          `Deleted project entry "${prevEntry.description || prevEntry.reference}"${linkedPaymentIds.length > 0 ? ` and ${linkedPaymentIds.length} linked payment(s)` : ""}`
        );
        return { deletedCount, deletedPayments: linkedPaymentIds.length };
      },
      async renameVowGroup(oldName, newName) {
        const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
        const targetKey = norm(oldName);
        const cleanNew = String(newName || "").trim();
        if (!targetKey) throw new Error("Choose a group or church to rename.");
        if (!cleanNew) throw new Error("Enter a valid group or church name.");
        const matching = tables.external_projects.filter(
          (p) => !p.deleted && p.kind === "vow_fund" && norm(p.sponsor) === targetKey
        );
        if (matching.length === 0) return { updatedCount: 0 };
        const now = Date.now();
        const records = matching.map((p, idx) => ({
          table: "external_projects",
          record: {
            ...p,
            sponsor: cleanNew,
            updatedAt: Math.max(now + idx, (p.updatedAt || 0) + 1),
            deleted: 0,
          },
        }));
        await commitBatch(records, {
          workspaceId: "external",
          action: "vow_group.renamed",
          entityType: "external_project",
          entityId: matching[0].id,
          summary: `Renamed vow group "${oldName}" to "${cleanNew}" (${matching.length} fund${matching.length === 1 ? "" : "s"})`,
        });
        return { updatedCount: matching.length };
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
        let contactId = input.contactId || null;
        let contactRecords = [];
        if (!contactId && (input.name || "").trim()) {
          const ensured = ensureUnifiedContactRecords(
            {
              displayName: input.name,
              phone: input.phone,
              email: input.email,
              address: input.address,
              notes: input.notes,
            },
            {
              contacts: tables.contacts,
              contactMethods: tables.contact_methods,
            }
          );
          if (ensured.ok) {
            contactId = ensured.contact.id;
            contactRecords = ensured.records || [];
          }
        }
        const res = buildCustomer({ ...input, contactId }, ctx);
        if (!res.ok) throw new Error(res.error);
        const rec = res.records[0].record;
        await commitBatch([...contactRecords, ...res.records], {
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
      async deleteBusinessExpense(business, expenseId) {
        const prev = await get("biz_expenses", expenseId);
        if (!prev) return;
        await remove("biz_expenses", expenseId);
        recordAudit(
          business.id,
          "expense.deleted",
          "biz_expense",
          expenseId,
          `Deleted business expense "${prev.title || expenseId}"`
        );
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

      async allocateContactPayment(payload) {
        const isOnline = typeof navigator === "undefined" ? true : navigator.onLine !== false;
        if (isOnline && hasAuthSession()) {
          await syncNow().catch(() => {});
          try {
            const apiRes = await api.allocateDebtPayment({
              contactId: payload.contactId || null,
              direction: payload.direction,
              totalAmountMinor: payload.totalAmountMinor,
              strategy: payload.strategy,
              obligationIds: (payload.obligations || []).map((o) => o.id),
              manualAllocations: payload.manualAllocations || [],
              explicitSplit: payload.explicitSplit || null,
              date: payload.date,
              channel: payload.channel || null,
              reference: payload.reference || null,
              note: payload.note || null,
            });
            if (apiRes?.records?.length) {
              for (const item of apiRes.records) {
                await put(item.table, {
                  ...item.record,
                  deleted: 0,
                  dirty: 0,
                });
              }
              await reload();
              return apiRes;
            }
          } catch (err) {
            if (typeof navigator !== "undefined" && navigator.onLine === false) {
              // Offline fallback below
            } else {
              throw err;
            }
          }
        }
        const batch = buildAllocationBatch(payload, new Date());
        if (!batch.ok) throw new Error(batch.error);
        await commitBatch(batch.records);
        return batch;
      },

      async mergeUnifiedContacts({ targetGroup, sourceGroups = [], reason = "Manual contact merge" }) {
        if (!targetGroup) throw new Error("Choose a primary contact to merge into.");
        let targetContactId = targetGroup.contactId || null;
        if (!targetContactId) {
          const ensured = ensureUnifiedContactRecords(
            {
              displayName: targetGroup.displayName,
              phone: targetGroup.phone,
              email: targetGroup.email,
              address: targetGroup.address,
            },
            {
              contacts: tables.contacts,
              contactMethods: tables.contact_methods,
            }
          );
          if (!ensured.ok) throw new Error(ensured.error);
          targetContactId = ensured.contact.id;
          await commitBatch(ensured.records);
        }

        const sourceContactIds = [];
        const customerIds = [...(targetGroup.linkedCustomers || []).map((c) => c.id)];
        const obligationIds = [...(targetGroup.obligations || []).filter((o) => o.obligationType === "business").map((o) => o.id)];
        const personalObligationIds = [...(targetGroup.obligations || []).filter((o) => o.obligationType === "personal").map((o) => o.id)];

        for (const sg of sourceGroups) {
          if (sg.contactId && sg.contactId !== targetContactId) sourceContactIds.push(sg.contactId);
          for (const c of sg.linkedCustomers || []) customerIds.push(c.id);
          for (const o of sg.obligations || []) {
            if (o.obligationType === "business") obligationIds.push(o.id);
            else personalObligationIds.push(o.id);
          }
        }

        const payload = {
          targetContactId,
          sourceContactIds: [...new Set(sourceContactIds)],
          customerIds: [...new Set(customerIds)],
          obligationIds: [...new Set(obligationIds)],
          personalObligationIds: [...new Set(personalObligationIds)],
          reason,
        };

        const isOnline = typeof navigator === "undefined" ? true : navigator.onLine !== false;
        if (isOnline && hasAuthSession()) {
          await syncNow().catch(() => {});
          try {
            const apiRes = await api.mergeContactsApi(payload);
            if (apiRes?.records?.length) {
              for (const item of apiRes.records) {
                await put(item.table, {
                  ...item.record,
                  deleted: item.record.deleted ? 1 : 0,
                  dirty: 0,
                });
              }
              await reload();
              return apiRes;
            }
          } catch (err) {
            if (typeof navigator !== "undefined" && navigator.onLine !== false) {
              throw err;
            }
          }
        }

        const mergeRes = buildContactMerge(payload, tables, new Date());
        if (!mergeRes.ok) throw new Error(mergeRes.error);
        await commitBatch(mergeRes.records);
        return mergeRes;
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
      async markAllNotificationsRead() {
        const unread = (tables.notifications || []).filter((n) => !n.deleted && !n.read);
        if (!unread.length) return;
        const now = Date.now();
        await commitBatch(
          unread.map((n, i) => ({
            table: "notifications",
            record: { ...n, read: 1, updatedAt: Math.max(now + i, (n.updatedAt || 0) + 1), deleted: 0 },
          }))
        );
      },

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
        categories: tables.categories,
        personalObligations: tables.personal_obligations,
        personalRepayments: tables.personal_repayments,
        externalProjects: tables.external_projects,
        projectEntries: tables.project_entries,
        transfers: tables.transfers,
      }),
    [
      tables.transactions,
      tables.categories,
      tables.personal_obligations,
      tables.personal_repayments,
      tables.external_projects,
      tables.project_entries,
      tables.transfers,
    ]
  );

  const unifiedDebt = useMemo(
    () =>
      buildUnifiedDebtOverview({
        userCurrency: user?.currency || "NGN",
        businesses: tables.businesses.filter((b) => !b.archived),
        tables,
      }),
    [user?.currency, tables]
  );

  const fmt = useMemo(() => makeFormatter(user?.currency), [user]);
  const model = useMemo(
    () => buildModel(activeTransactions, personalCategories),
    [activeTransactions, personalCategories]
  );

  const personalBudgets = useMemo(
    () => (tables.budgets || []).filter((b) => (b.workspaceId || "personal") === "personal"),
    [tables.budgets]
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
      budgets: personalBudgets,
      allBudgets: tables.budgets || [],
      budgetPeriods: tables.budget_periods || [],
      personalObligations: tables.personal_obligations,
      personalRepayments: tables.personal_repayments,
      externalProjects: tables.external_projects,
      projectEntries: tables.project_entries,
      personalLedger,
      unifiedDebt,
      // Business collections
      businesses: tables.businesses.filter((b) => !b.archived),
      allBusinesses: tables.businesses,
      contacts: tables.contacts || [],
      contactMethods: tables.contact_methods || [],
      obligationAllocations: tables.obligation_allocations || [],
      debtAuditLogs: tables.debt_audit_logs || [],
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
    [ready, tables, activeWorkspace, personalCategories, activePersonalCategories, activeTransactions, personalBudgets, personalLedger, unifiedDebt, fmt, model, actions]
  );

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

export const useData = () => {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useData must be used within DataProvider");
  return ctx;
};
