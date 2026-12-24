// Pure shared helpers for Phase 1 product improvements:
// - Held Funds & External Projects privacy-safe share payload builder
// - Budget reminder cooldown policy (temporary snooze vs monthly opt-out)
// - WhatsApp contact message presets (click-to-chat, never auto-sent)
// - Transaction Breakdown & deterministic real-data insights

import { fmtMinor } from "./money.js";
import { parseVowNote } from "./ledger.js";
import { inPeriod, previousPeriod } from "./periods.js";

export const DEFAULT_PROJECT_PRIVACY = {
  includeAmounts: true,
  includeStatus: true,
  includeDates: true,
  includeSponsor: true,
  includeEntries: false,
  includeNotes: false,
  includeReferences: false,
};

/**
 * Builds a privacy-filtered shareable representation of an external project or held fund.
 * Never includes base64 receipt attachments or internal database IDs.
 */
export function buildProjectSharePayload(project, entries = [], privacyInput = {}, currency = "NGN") {
  const privacy = { ...DEFAULT_PROJECT_PRIVACY, ...(privacyInput || {}) };
  const isVowFund = project.kind === "vow_fund";
  const isThirdParty = project.kind === "third_party_fund" || isVowFund;
  const safeEntries = (entries || []).filter((e) => e && !e.deleted);

  const dates = [
    project.createdAt,
    ...safeEntries.map((e) => e.date),
  ]
    .filter(Boolean)
    .map((d) => new Date(d).getTime())
    .filter((t) => Number.isFinite(t))
    .sort((a, b) => a - b);

  const firstDate = dates.length ? new Date(dates[0]).toISOString().slice(0, 10) : null;
  const lastDate = dates.length ? new Date(dates[dates.length - 1]).toISOString().slice(0, 10) : null;

  const summary = {};
  if (privacy.includeAmounts) {
    if (isThirdParty) {
      summary.totalHeldInMinor = Number(project.totalHeldInMinor) || 0;
      summary.totalDisbursedMinor = Number(project.totalDisbursedMinor) || 0;
      summary.heldBalanceMinor = Number(project.heldBalanceMinor) || 0;
      if (isVowFund) {
        summary.totalPledgedMinor = Number(project.totalPledgedMinor) || 0;
        summary.outstandingPledgeMinor = Number(project.outstandingPledgeMinor) || 0;
      }
    } else {
      summary.totalExpensePaidMinor = Number(project.totalExpensePaidMinor) || 0;
      summary.totalExpectedReimbursementMinor = Number(project.totalExpectedReimbursementMinor) || 0;
      summary.totalReimbursedMinor = Number(project.totalReimbursedMinor) || 0;
      summary.outstandingReimbursementMinor = Number(project.outstandingReimbursementMinor) || 0;
    }
  }

  const publicEntries = privacy.includeEntries
    ? safeEntries
        .slice()
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .slice(0, 50)
        .map((e) => ({
          date: privacy.includeDates ? new Date(e.date).toISOString().slice(0, 10) : null,
          entryKind: e.entryKind,
          description: String(e.description || "").slice(0, 120),
          amountMinor: privacy.includeAmounts ? Number(e.amountMinor) || 0 : null,
          channel: e.channel || null,
          reference: privacy.includeReferences ? e.reference || null : null,
          notes: privacy.includeNotes ? parseVowNote(e.notes).text.slice(0, 240) || null : null,
          isReversal: Boolean(e.reversalOf),
        }))
    : [];

  return {
    resourceType: isThirdParty ? "held_fund" : "external_project",
    name: String(project.name || "Untitled").slice(0, 100),
    kindLabel: isVowFund
      ? "Vow / Pledge Fund"
      : isThirdParty
        ? "Third-Party Held Fund"
        : "External Project",
    currency: project.currency || currency || "NGN",
    sponsor: privacy.includeSponsor ? String(project.sponsor || "").slice(0, 100) : null,
    status: privacy.includeStatus
      ? isThirdParty
        ? project.status === "cancelled"
          ? "Cancelled"
          : (Number(project.heldBalanceMinor) || 0) > 0
            ? "Holding funds"
            : "Settled"
        : String(project.reimbursementStatus || project.status || "active").replace(/_/g, " ")
      : null,
    startDate: privacy.includeDates ? firstDate : null,
    lastActivityDate: privacy.includeDates ? lastDate : null,
    notes: privacy.includeNotes && project.notes ? String(project.notes).slice(0, 400) : null,
    entryCount: safeEntries.length,
    summary,
    entries: publicEntries,
    privacy,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Computes human-readable WhatsApp summary text for a privacy-filtered project payload.
 */
export function buildProjectWhatsAppText(payload, shareUrl = "") {
  if (!payload) return "";
  const cur = payload.currency || "NGN";
  const mf = (m) => fmtMinor(m, cur);
  const lines = [
    `*${payload.name}*`,
    `${payload.kindLabel}${payload.status ? ` · ${payload.status}` : ""}`,
  ];
  if (payload.sponsor) {
    lines.push(`${payload.resourceType === "held_fund" ? "Owner" : "Sponsor"}: ${payload.sponsor}`);
  }
  if (payload.privacy?.includeAmounts && payload.summary) {
    lines.push("");
    if (payload.resourceType === "held_fund") {
      lines.push(`Received to hold: ${mf(payload.summary.totalHeldInMinor || 0)}`);
      lines.push(`Disbursed: ${mf(payload.summary.totalDisbursedMinor || 0)}`);
      lines.push(`Held balance: ${mf(payload.summary.heldBalanceMinor || 0)}`);
    } else {
      lines.push(`Paid on behalf: ${mf(payload.summary.totalExpensePaidMinor || 0)}`);
      lines.push(`Expected reimbursement: ${mf(payload.summary.totalExpectedReimbursementMinor || 0)}`);
      lines.push(`Reimbursed: ${mf(payload.summary.totalReimbursedMinor || 0)}`);
      lines.push(`Outstanding receivable: ${mf(payload.summary.outstandingReimbursementMinor || 0)}`);
    }
  }
  if (payload.lastActivityDate) {
    lines.push("");
    lines.push(`Last activity: ${payload.lastActivityDate}`);
  }
  if (shareUrl) {
    lines.push("");
    lines.push(`View summary: ${shareUrl}`);
  }
  lines.push("");
  lines.push("Shared via Datamesolution Finance");
  return lines.join("\n");
}

export const DEFAULT_BUDGET_SNOOZE_DAYS = 3;

/**
 * Determines whether the monthly budget setup prompt should appear.
 * Distinguishes:
 * - completed / opted_out (already handled by evaluateMonthlyBudgetSetup -> needsSetup: false)
 * - snoozed (temporary dismissal persisted server-side with snoozeUntil timestamp)
 * - due (no active snooze and month still pending)
 */
export function evaluateBudgetReminderPolicy({
  needsSetup,
  monthKey,
  reminderState,
  now = new Date(),
}) {
  if (!needsSetup) {
    return { shouldPrompt: false, state: "resolved", snoozeUntil: null };
  }
  if (reminderState && reminderState.monthKey === monthKey && reminderState.snoozeUntil) {
    const untilMs = new Date(reminderState.snoozeUntil).getTime();
    if (Number.isFinite(untilMs) && untilMs > now.getTime()) {
      return {
        shouldPrompt: false,
        state: reminderState.status || "snoozed",
        snoozeUntil: new Date(untilMs).toISOString(),
      };
    }
  }
  return { shouldPrompt: true, state: "due", snoozeUntil: null };
}

/**
 * Generates editable WhatsApp click-to-chat message presets for contacts/customers/obligations.
 */
export function buildWhatsAppPresets({
  name = "there",
  senderName = "",
  currency = "NGN",
  receivableMinor = 0,
  payableMinor = 0,
  overdueMinor = 0,
  dueDate = null,
  lastAmountMinor = null,
  lastRef = null,
  contextTitle = "",
} = {}) {
  const mf = (m) => fmtMinor(Math.max(0, Number(m) || 0), currency);
  const sig = senderName ? `\n\nBest regards,\n${senderName}` : "\n\nSent via Datamesolution Finance";
  const dueText = dueDate ? ` (due ${new Date(dueDate).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })})` : "";
  const refText = lastRef ? ` (Ref: ${lastRef})` : "";

  return [
    {
      id: "direct_chat",
      label: "Direct chat",
      text: `Hello ${name}, I'm reaching out regarding ${contextTitle || "our account"}.${sig}`,
    },
    {
      id: "repayment_reminder",
      label: "Repayment reminder",
      text:
        receivableMinor > 0
          ? `Hello ${name}, this is a friendly reminder regarding the outstanding balance of ${mf(receivableMinor)}${dueText}${
              overdueMinor > 0 ? `, of which ${mf(overdueMinor)} is currently overdue` : ""
            }. Please let me know when payment is planned.${sig}`
          : `Hello ${name}, just checking in regarding our repayment schedule${dueText}.${sig}`,
    },
    {
      id: "balance_summary",
      label: "Balance summary",
      text: [
        `Hello ${name}, here is our current balance summary${contextTitle ? ` (${contextTitle})` : ""}:`,
        receivableMinor > 0 ? `• Amount owed to me: ${mf(receivableMinor)}` : null,
        payableMinor > 0 ? `• Amount I owe you: ${mf(payableMinor)}` : null,
        overdueMinor > 0 ? `• Overdue portion: ${mf(overdueMinor)}` : null,
        receivableMinor === 0 && payableMinor === 0 ? "• Current balance: Settled (0)" : null,
        `Please reply if you have any questions.${sig}`,
      ]
        .filter(Boolean)
        .join("\n"),
    },
    {
      id: "payment_confirmation",
      label: "Payment confirmation",
      text:
        lastAmountMinor != null && lastAmountMinor > 0
          ? `Hello ${name}, thank you — I confirm receipt of ${mf(lastAmountMinor)}${refText}.${
              receivableMinor > 0 ? ` Remaining balance: ${mf(receivableMinor)}.` : " Your balance is now settled."
            }${sig}`
          : `Hello ${name}, thank you for your recent payment${refText}. Please let me know if you need a receipt.${sig}`,
    },
    {
      id: "transaction_summary",
      label: "Transaction / debt summary",
      text: [
        `Hello ${name}, summary for ${contextTitle || "our recent record"}${refText}:`,
        lastAmountMinor != null && lastAmountMinor > 0 ? `• Latest amount: ${mf(lastAmountMinor)}` : null,
        receivableMinor > 0 ? `• Receivable remaining: ${mf(receivableMinor)}` : null,
        payableMinor > 0 ? `• Payable remaining: ${mf(payableMinor)}` : null,
        `Thank you.${sig}`,
      ]
        .filter(Boolean)
        .join("\n"),
    },
    {
      id: "custom",
      label: "Custom message",
      text: `Hello ${name}, `,
    },
  ];
}

/**
 * Deterministic breakdown & real-data insights for the Dashboard Transaction Summary modal/view.
 * Zero fabricated claims — every insight is strictly computed from the user's real records.
 */
export function buildTransactionBreakdown({
  transactions = [],
  categories = [],
  period,
  currency = "NGN",
  scopeLabel = "Personal Account",
}) {
  const safeTxs = (transactions || []).filter((t) => t && !t.deleted && !t.reversalOf);
  const currentTxs = period && period.id !== "all_time"
    ? safeTxs.filter((t) => inPeriod(t.date, period))
    : safeTxs;

  const prev = period && period.id !== "all_time" ? previousPeriod(period) : null;
  const prevTxs = prev ? safeTxs.filter((t) => inPeriod(t.date, prev)) : [];

  const minorOf = (t) =>
    Number.isSafeInteger(t.amountMinor) ? t.amountMinor : Math.round((Number(t.amount) || 0) * 100);

  let incomeMinor = 0;
  let expenseMinor = 0;
  let incomeCount = 0;
  let expenseCount = 0;
  const catTotals = new Map();
  const channelTotals = new Map();
  const dayBuckets = new Map();

  for (const t of currentTxs) {
    const amt = Math.max(0, minorOf(t));
    const dateKey = new Date(t.date).toISOString().slice(0, 10);
    const day = dayBuckets.get(dateKey) || { date: dateKey, incomeMinor: 0, expenseMinor: 0, count: 0 };
    day.count += 1;

    if (t.type === "income") {
      incomeMinor += amt;
      incomeCount += 1;
      day.incomeMinor += amt;
    } else if (t.type === "expense") {
      expenseMinor += amt;
      expenseCount += 1;
      day.expenseMinor += amt;
      const cat = categories.find((c) => c.id === t.categoryId);
      const key = cat?.id || "__uncat__";
      const prevCat = catTotals.get(key) || {
        id: key,
        name: cat?.name || "Uncategorised",
        color: cat?.color || "#64748b",
        amountMinor: 0,
        count: 0,
      };
      prevCat.amountMinor += amt;
      prevCat.count += 1;
      catTotals.set(key, prevCat);
    }
    dayBuckets.set(dateKey, day);

    const chName = (t.channel || t.paymentChannel || "Unspecified").trim() || "Unspecified";
    const ch = channelTotals.get(chName) || { channel: chName, amountMinor: 0, count: 0 };
    ch.amountMinor += amt;
    ch.count += 1;
    channelTotals.set(chName, ch);
  }

  let prevIncomeMinor = 0;
  let prevExpenseMinor = 0;
  for (const t of prevTxs) {
    const amt = Math.max(0, minorOf(t));
    if (t.type === "income") prevIncomeMinor += amt;
    else if (t.type === "expense") prevExpenseMinor += amt;
  }

  const totalVolumeMinor = incomeMinor + expenseMinor;
  const netCashFlowMinor = incomeMinor - expenseMinor;
  const topCategories = [...catTotals.values()]
    .sort((a, b) => b.amountMinor - a.amountMinor)
    .slice(0, 8)
    .map((c) => ({
      ...c,
      pct: expenseMinor > 0 ? Math.round((c.amountMinor / expenseMinor) * 100) : 0,
    }));

  const channels = [...channelTotals.values()]
    .sort((a, b) => b.amountMinor - a.amountMinor)
    .slice(0, 6)
    .map((c) => ({
      ...c,
      pct: totalVolumeMinor > 0 ? Math.round((c.amountMinor / totalVolumeMinor) * 100) : 0,
    }));

  const trend = [...dayBuckets.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-14)
    .map((d) => ({
      ...d,
      label: d.date.slice(5),
      income: d.incomeMinor / 100,
      expense: d.expenseMinor / 100,
    }));

  const recent = currentTxs
    .slice()
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 10);

  const insights = [];
  const mf = (m) => fmtMinor(m, currency);

  if (currentTxs.length === 0) {
    insights.push({
      tone: "info",
      title: "No activity in this period",
      detail: `Record an income or expense entry in ${scopeLabel} to unlock live trends and comparisons.`,
    });
  } else {
    if (netCashFlowMinor > 0) {
      const rate = incomeMinor > 0 ? Math.round((netCashFlowMinor / incomeMinor) * 100) : 0;
      insights.push({
        tone: "pos",
        title: "Positive net cash flow",
        detail: `You kept ${mf(netCashFlowMinor)} net${incomeMinor > 0 ? ` (${rate}% of recorded income)` : ""} across ${currentTxs.length} transaction${currentTxs.length === 1 ? "" : "s"}.`,
      });
    } else if (netCashFlowMinor < 0) {
      insights.push({
        tone: "danger",
        title: "Expenses exceeded income",
        detail: `Outflows exceeded inflows by ${mf(Math.abs(netCashFlowMinor))} in this period.`,
      });
    }

    if (topCategories[0]) {
      insights.push({
        tone: topCategories[0].pct >= 45 ? "warn" : "info",
        title: `Largest spend: ${topCategories[0].name}`,
        detail: `${mf(topCategories[0].amountMinor)} across ${topCategories[0].count} ${topCategories[0].count === 1 ? "entry" : "entries"} (${topCategories[0].pct}% of expenses).`,
      });
    }

    if (prev && prevTxs.length > 0 && prevExpenseMinor > 0) {
      const deltaPct = Math.round(((expenseMinor - prevExpenseMinor) / prevExpenseMinor) * 100);
      if (Math.abs(deltaPct) >= 5) {
        insights.push({
          tone: deltaPct > 0 ? "warn" : "pos",
          title: `Spending ${deltaPct > 0 ? "up" : "down"} ${Math.abs(deltaPct)}% vs prior period`,
          detail: `${mf(expenseMinor)} compared with ${mf(prevExpenseMinor)} in ${prev.label || "the previous period"}.`,
        });
      }
    }

    if (channels[0] && channels[0].channel !== "Unspecified") {
      insights.push({
        tone: "info",
        title: `Most used channel: ${channels[0].channel}`,
        detail: `${channels[0].count} transaction${channels[0].count === 1 ? "" : "s"} (${channels[0].pct}% of volume).`,
      });
    }
  }

  return {
    count: currentTxs.length,
    incomeCount,
    expenseCount,
    incomeMinor,
    expenseMinor,
    totalVolumeMinor,
    netCashFlowMinor,
    avgTxMinor: currentTxs.length > 0 ? Math.round(totalVolumeMinor / currentTxs.length) : 0,
    prevComparison: prev
      ? {
          label: prev.label || "Previous period",
          count: prevTxs.length,
          incomeMinor: prevIncomeMinor,
          expenseMinor: prevExpenseMinor,
          expenseDeltaMinor: expenseMinor - prevExpenseMinor,
          incomeDeltaMinor: incomeMinor - prevIncomeMinor,
        }
      : null,
    topCategories,
    channels,
    trend,
    recent,
    insights,
  };
}
