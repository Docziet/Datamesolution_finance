// Business accounting engine — the single source of truth for every business figure. Reports, dashboards, the AI assistant
// and the WhatsApp bot ALL call these functions. Pure functions over plain arrays; money is integer minor units.
import { sod, addDays, diffDays, inPeriod, previousPeriod, buckets, granularityFor, pctChange } from "./periods.js";
import { sumMinor } from "./money.js";
import {
  allocatePersonalRepayments,
  effectivePersonalRepayments,
  effectiveProjectEntries,
  effectiveTransactions,
  personalLedgerSummary,
  personalObligationState,
  txMinor,
} from "./ledger.js";
const live = (a) => (a || []).filter((x) => !x.deleted);

export function effectivePayments(payments) {
  const all = live(payments); const reversed = new Set(all.filter((p) => p.reversalOf).map((p) => p.reversalOf));
  return all.filter((p) => !p.reversalOf && !reversed.has(p.id));
}
export const isReversed = (payment, payments) => live(payments).some((p) => p.reversalOf === payment.id);
export const interestOf = (ob) => (ob.interestMethod === "flat" && ob.interestRate > 0 ? Math.round((ob.principalMinor * ob.interestRate) / 100) : 0);

export function allocate(ob, payments) {
  let principalLeft = ob.principalMinor, interestLeft = interestOf(ob);
  const rows = effectivePayments(payments).filter((p) => p.obligationId === ob.id).sort((a, b) => new Date(a.date) - new Date(b.date) || String(a.id).localeCompare(b.id));
  return rows.map((p) => {
    if (Number.isSafeInteger(p.principalMinor)) {
      const principalPart = Math.min(Math.max(0, p.principalMinor), principalLeft);
      principalLeft -= principalPart;
      const interestPart = Math.max(0, p.interestMinor ?? 0);
      interestLeft = Math.max(0, interestLeft - Math.min(interestPart, interestLeft));
      const feePart = Math.max(0, p.feeMinor ?? 0);
      return { payment: p, principalPart, interestPart, feePart, unallocated: Math.max(0, p.amountMinor - principalPart - interestPart - feePart) };
    }
    const principalPart = Math.min(p.amountMinor, principalLeft); principalLeft -= principalPart;
    const interestPart = Math.min(p.amountMinor - principalPart, interestLeft); interestLeft -= interestPart;
    return { payment: p, principalPart, interestPart, feePart: 0, unallocated: p.amountMinor - principalPart - interestPart };
  });
}
export const STATUS_LABEL = { upcoming: "Upcoming", due_today: "Due today", partially_paid: "Partially paid", overdue: "Overdue", paid: "Paid", cancelled: "Cancelled" };

export function obligationState(ob, payments, now = new Date()) {
  const alloc = allocate(ob, payments); const repaid = sumMinor(alloc.map((a) => a.payment)); const interest = interestOf(ob); const totalDue = ob.principalMinor + interest;
  const daysToDue = diffDays(now, ob.dueDate);
  const principalPaidMinor = sumMinor(alloc, "principalPart");
  const interestPaidMinor = sumMinor(alloc, "interestPart");
  const principalOutstandingMinor = ob.cancelledAt ? 0 : Math.max(0, ob.principalMinor - principalPaidMinor);
  const interestOutstandingMinor = ob.cancelledAt ? 0 : Math.max(0, interest - interestPaidMinor);
  const outstanding = ob.cancelledAt ? 0 : principalOutstandingMinor + interestOutstandingMinor;
  let status = "upcoming";
  if (ob.cancelledAt) status = "cancelled"; else if (outstanding === 0) status = "paid"; else if (daysToDue < 0) status = "overdue"; else if (daysToDue === 0) status = "due_today"; else if (repaid > 0) status = "partially_paid";
  return { ...ob, interestMinor: interest, totalDueMinor: totalDue, repaidMinor: repaid, outstandingMinor: outstanding, principalPaidMinor, interestPaidMinor,
    principalOutstandingMinor, interestOutstandingMinor,
    status, label: STATUS_LABEL[status], partial: repaid > 0 && outstanding > 0, daysToDue, daysOverdue: status === "overdue" ? -daysToDue : 0, lastPaymentDate: alloc.length ? alloc[alloc.length - 1].payment.date : null, paymentCount: alloc.length };
}
export function installmentPlan(ob) {
  const n = Math.max(1, ob.installments || 1);
  if (!n || ob.frequency === "one_time" || !ob.frequency) return [{ n: 1, dueDate: ob.dueDate, amountMinor: ob.principalMinor + interestOf(ob) }];
  const total = ob.principalMinor + interestOf(ob), each = Math.floor(total / n), out = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(ob.dueDate), back = n - 1 - i;
    if (ob.frequency === "weekly") d.setDate(d.getDate() - 7 * back); else d.setMonth(d.getMonth() - back);
    out.push({ n: i + 1, dueDate: d.toISOString(), amountMinor: i === n - 1 ? total - each * (n - 1) : each });
  }
  return out;
}
export function saleState(sale, payments, obligations, now = new Date()) {
  const paidAtSale = sumMinor(effectivePayments(payments).filter((p) => p.kind === "sale" && p.saleId === sale.id));
  const ob = live(obligations).find((o) => o.kind === "credit_sale" && o.saleId === sale.id && !o.cancelledAt);
  const obState = ob ? obligationState(ob, payments, now) : null;
  const received = Math.min(sale.totalMinor, paidAtSale + (obState ? obState.principalPaidMinor : 0));
  const balance = sale.cancelled ? 0 : Math.max(0, sale.totalMinor - received);
  let status = "unpaid"; if (sale.cancelled) status = "cancelled"; else if (balance === 0) status = "paid"; else if (received > 0) status = "partial";
  return { ...sale, paidAtSaleMinor: paidAtSale, receivedMinor: received, balanceMinor: balance, status, obligation: obState };
}
export function customerState(customer, data, now = new Date()) {
  const obs = live(data.obligations)
    .filter((o) => o.customerId === customer.id)
    .map((o) => obligationState(o, data.payments, now));
  const active = obs.filter((o) => o.status !== "cancelled");
  const creditActive = active.filter((o) => o.kind === "credit_sale");
  const loanActive = active.filter((o) => o.kind === "cash_loan");
  const sales = live(data.sales).filter((s) => s.customerId === customer.id && !s.cancelled);
  const saleStates = sales.map((s) => saleState(s, data.payments, data.obligations, now));

  const saleIds = new Set(sales.map((s) => s.id));
  const obIds = new Set(active.map((o) => o.id));
  const effPay = effectivePayments(data.payments).filter(
    (p) => (p.kind === "sale" && p.saleId && saleIds.has(p.saleId)) || (p.obligationId && obIds.has(p.obligationId))
  );

  const paidAtSaleMinor = sumMinor(saleStates, "paidAtSaleMinor");
  const creditRepaidMinor = sumMinor(creditActive, "repaidMinor");
  const loanRepaidMinor = sumMinor(loanActive, "repaidMinor");
  const totalPaymentsMinor = paidAtSaleMinor + creditRepaidMinor + loanRepaidMinor;

  const totalPurchasesMinor = sumMinor(sales, "totalMinor");
  const outstandingCreditMinor = sumMinor(creditActive, "outstandingMinor");
  const totalLoansPrincipalMinor = sumMinor(loanActive, "principalMinor");
  const totalLoansDueMinor = sumMinor(loanActive, "totalDueMinor");
  const outstandingLoanMinor = sumMinor(loanActive, "outstandingMinor");
  const outstandingMinor = outstandingCreditMinor + outstandingLoanMinor;
  const overdueMinor = sumMinor(active.filter((o) => o.status === "overdue"), "outstandingMinor");
  const overdueCount = active.filter((o) => o.status === "overdue").length;

  const lastSaleDate = sales.map((s) => s.date).sort().pop() || null;
  const lastLoanDate = loanActive.map((o) => o.issuedDate).sort().pop() || null;
  const lastPaymentDate = effPay.map((p) => p.date).sort().pop() || null;
  const lastTransactionDate = [lastSaleDate, lastLoanDate, lastPaymentDate].filter(Boolean).sort().pop() || null;
  const earliestActivity = [
    ...sales.map((s) => s.date),
    ...obs.map((o) => o.issuedDate),
    customer.createdAt || null,
  ]
    .filter(Boolean)
    .sort()[0];
  const dateAdded =
    customer.createdAt ||
    earliestActivity ||
    (customer.updatedAt ? new Date(customer.updatedAt).toISOString() : new Date().toISOString());

  return {
    ...customer,
    obligations: obs,
    sales: saleStates,
    totalPurchasesMinor,
    lifetimeSalesMinor: totalPurchasesMinor,
    totalPaymentsMinor,
    paidAtSaleMinor,
    creditRepaidMinor,
    loanRepaidMinor,
    totalLoansPrincipalMinor,
    totalLoansDueMinor,
    outstandingCreditMinor,
    outstandingLoanMinor,
    outstandingMinor,
    overdueMinor,
    overdueCount,
    salesCount: sales.length,
    loansCount: loanActive.length,
    totalTransactionsCount: sales.length + loanActive.length,
    paymentCount: effPay.length,
    lastSaleDate,
    lastLoanDate,
    lastPaymentDate,
    lastTransactionDate,
    dateAdded,
    hasBalance: outstandingMinor > 0,
  };
}

export function customerDirectorySummary(custRows = []) {
  return {
    totalCustomers: custRows.length,
    withOutstandingCount: custRows.filter((c) => c.outstandingMinor > 0).length,
    overdueCount: custRows.filter((c) => c.overdueMinor > 0).length,
    settledCount: custRows.filter((c) => c.outstandingMinor === 0).length,
    totalOutstandingMinor: sumMinor(custRows, "outstandingMinor"),
    totalOverdueMinor: sumMinor(custRows, "overdueMinor"),
    totalPurchasesMinor: sumMinor(custRows, "totalPurchasesMinor"),
    totalPaymentsMinor: sumMinor(custRows, "totalPaymentsMinor"),
  };
}

const localDay = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function customerLedgerEntries(
  customer,
  data,
  { typeFilter = "all", fromDate = "", toDate = "", now = new Date() } = {}
) {
  if (!customer) return [];
  const allSales = live(data.sales).filter((s) => s.customerId === customer.id);
  const allObs = live(data.obligations).filter((o) => o.customerId === customer.id);
  const saleMap = new Map(allSales.map((s) => [s.id, s]));
  const obMap = new Map(allObs.map((o) => [o.id, obligationState(o, data.payments, now)]));
  const allPayments = live(data.payments);
  const reversedPaymentIds = new Set(allPayments.filter((p) => p.reversalOf).map((p) => p.reversalOf));

  const entries = [];

  for (const s of allSales) {
    const st = saleState(s, data.payments, data.obligations, now);
    const remaining = st.cancelled ? 0 : st.obligation ? st.obligation.outstandingMinor : st.balanceMinor;
    const isCredit = Boolean(st.obligation || st.balanceMinor > 0);
    const kind = st.cancelled ? "adjustment" : isCredit ? "credit_purchase" : "paid_purchase";
    entries.push({
      id: `sale-${s.id}`,
      sourceId: s.id,
      date: s.date,
      kind,
      typeLabel: st.cancelled
        ? "Cancelled sale / return"
        : isCredit
          ? "Credit purchase"
          : "Paid purchase",
      description: s.title,
      reference: s.reference || null,
      amountMinor: s.totalMinor,
      paidMinor: st.receivedMinor,
      remainingBalanceMinor: remaining,
      status: st.cancelled ? "cancelled" : st.obligation ? st.obligation.status : st.status,
      statusLabel: st.cancelled
        ? "Cancelled"
        : st.obligation
          ? st.obligation.label
          : st.status === "paid"
            ? "Paid in full"
            : "Partial",
      dueDate: st.obligation?.dueDate || null,
      channel: s.channel || null,
      notes: s.notes || null,
      saleId: s.id,
      obligationId: st.obligation?.id || null,
    });
  }

  for (const ob of allObs) {
    if (ob.kind !== "cash_loan") continue;
    const st = obMap.get(ob.id);
    entries.push({
      id: `loan-${ob.id}`,
      sourceId: ob.id,
      date: ob.issuedDate,
      kind: ob.cancelledAt ? "adjustment" : "loan_given",
      typeLabel: ob.cancelledAt ? "Cancelled loan" : "Loan given",
      description: ob.notes ? `Cash loan — ${ob.notes}` : "Cash loan issued",
      reference: null,
      amountMinor: st.totalDueMinor,
      paidMinor: st.repaidMinor,
      remainingBalanceMinor: st.outstandingMinor,
      status: st.status,
      statusLabel: st.label,
      dueDate: ob.dueDate,
      channel: null,
      notes: ob.cancelReason || ob.notes || null,
      saleId: null,
      obligationId: ob.id,
    });
  }

  for (const p of allPayments) {
    const belongsToSale = p.saleId && saleMap.has(p.saleId);
    const belongsToOb = p.obligationId && obMap.has(p.obligationId);
    if (!belongsToSale && !belongsToOb) continue;

    const linkedOb = p.obligationId ? obMap.get(p.obligationId) : null;
    const linkedSale = p.saleId ? saleMap.get(p.saleId) : linkedOb?.saleId ? saleMap.get(linkedOb.saleId) : null;
    const isRev = Boolean(p.reversalOf);
    const wasReversed = reversedPaymentIds.has(p.id);
    const kind = isRev ? "adjustment" : "repayment";

    entries.push({
      id: `pay-${p.id}`,
      sourceId: p.id,
      date: p.date,
      kind,
      typeLabel: isRev ? "Payment reversal" : p.kind === "sale" ? "Sale payment" : "Repayment",
      description:
        p.note ||
        (linkedSale
          ? `${p.kind === "sale" ? "Paid at sale" : "Repayment"} for ${linkedSale.title}`
          : "Customer loan repayment"),
      reference: p.reference,
      amountMinor: p.amountMinor,
      paidMinor: isRev ? 0 : p.amountMinor,
      remainingBalanceMinor: linkedOb ? linkedOb.outstandingMinor : null,
      status: isRev ? "reversal" : wasReversed ? "reversed" : "posted",
      statusLabel: isRev ? "Reversal entry" : wasReversed ? "Reversed" : "Posted",
      dueDate: linkedOb?.dueDate || null,
      channel: p.channel || "Cash",
      notes: p.note || null,
      saleId: p.saleId || null,
      obligationId: p.obligationId || null,
      reversalOf: p.reversalOf || null,
    });
  }

  return entries
    .filter((e) => {
      if (typeFilter === "purchases" && e.kind !== "paid_purchase" && e.kind !== "credit_purchase") return false;
      if (typeFilter === "credit" && e.kind !== "credit_purchase") return false;
      if (typeFilter === "loans" && e.kind !== "loan_given") return false;
      if (typeFilter === "repayments" && e.kind !== "repayment") return false;
      if (typeFilter === "adjustments" && e.kind !== "adjustment") return false;
      const day = localDay(e.date);
      if (fromDate && day < fromDate) return false;
      if (toDate && day > toDate) return false;
      return true;
    })
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime() || a.id.localeCompare(b.id));
}
function core(data, period, now) {
  const sales = live(data.sales), expenses = live(data.expenses), obligations = live(data.obligations); const eff = effectivePayments(data.payments);
  const inP = (iso) => (period ? inPeriod(iso, period) : true);
  const salesIn = sales.filter((s) => !s.cancelled && inP(s.date)); const revenue = sumMinor(salesIn, "totalMinor"); const cogs = sumMinor(salesIn, "costMinor");
  const expIn = expenses.filter((e) => inP(e.date)); const expenseTotal = sumMinor(expIn, "amountMinor"); const salePay = eff.filter((p) => p.kind === "sale" && inP(p.date));
  let creditRepayPrincipal = 0, loanRepayPrincipal = 0, interestIncome = 0; const repayRows = [];
  for (const ob of obligations) for (const a of allocate(ob, data.payments)) {
    if (!inP(a.payment.date)) continue; repayRows.push({ ...a, ob });
    if (ob.kind === "credit_sale") creditRepayPrincipal += a.principalPart; else loanRepayPrincipal += a.principalPart;
    interestIncome += a.interestPart + (a.feePart || 0) + a.unallocated;
  }
  const cashFromSales = sumMinor(salePay) + creditRepayPrincipal;
  const loansIssued = sumMinor(obligations.filter((o) => o.kind === "cash_loan" && !o.cancelledAt && inP(o.issuedDate)), "principalMinor");
  const ws = data.business.id; const tr = live(data.transfers);
  const transfersIn = sumMinor(tr.filter((t) => t.toWorkspace === ws && inP(t.date))), transfersOut = sumMinor(tr.filter((t) => t.fromWorkspace === ws && inP(t.date)));
  const projEnt = effectiveProjectEntries(data.projectEntries).filter((e) => e.status !== "cancelled" && e.sourceWorkspace === ws && inP(e.date));
  const projectPaidOut = sumMinor(projEnt.filter((e) => e.entryKind === "expense_paid"));
  const projectReimbIn = sumMinor(projEnt.filter((e) => e.entryKind === "reimbursement_received"));

  // Business-scoped borrowing liabilities (Loan Received for business + principal vs interest/fee repayments)
  const bizBorrowedObs = live(data.borrowedObligations).filter((o) => o.kind === "borrowed" && !o.cancelledAt);
  const bizBorrowedIn = sumMinor(bizBorrowedObs.filter((o) => inP(o.issuedDate)), "principalMinor");
  let bizBorrowedRepaidPrincipal = 0;
  let bizBorrowedInterestFeeExpense = 0;
  for (const ob of bizBorrowedObs) {
    for (const a of allocatePersonalRepayments(ob, data.personalRepayments || [])) {
      if (!inP(a.repayment.date)) continue;
      bizBorrowedRepaidPrincipal += a.principalPart;
      bizBorrowedInterestFeeExpense += a.interestPart + a.feePart + a.unallocated;
    }
  }
  const bizBorrowedRepaidTotal = bizBorrowedRepaidPrincipal + bizBorrowedInterestFeeExpense;

  // Business-scoped owner capital / financing transactions (not counted as sales revenue)
  const bizTx = effectiveTransactions(data.businessTransactions || []).filter(
    (t) => t.workspaceId === ws && inP(t.date)
  );
  const bizCapitalInflow = bizTx
    .filter((t) => t.type === "income" && !t.obligationId && (t.classification === "owner_capital" || t.classification === "financing_inflow"))
    .reduce((s, t) => s + txMinor(t), 0);

  const totalExpensesWithFinancing = expenseTotal + bizBorrowedInterestFeeExpense;
  const grossProfit = revenue - cogs;
  const accrualProfit = grossProfit - totalExpensesWithFinancing + interestIncome;
  const cashProfit = cashFromSales + interestIncome - cogs - totalExpensesWithFinancing;
  const cashIn = cashFromSales + loanRepayPrincipal + interestIncome + projectReimbIn + bizBorrowedIn + bizCapitalInflow;
  const cashOut = expenseTotal + loansIssued + projectPaidOut + bizBorrowedRepaidTotal;
  return {
    revenue, cogs, grossProfit, expenses: totalExpensesWithFinancing, operatingExpenses: expenseTotal,
    borrowingInterestFeeExpense: bizBorrowedInterestFeeExpense, interestIncome,
    accrualProfit, cashProfit, netProfit: data.business.accounting === "cash" ? cashProfit : accrualProfit,
    cashFromSales, cashIn, cashOut, loansIssued, loanRepayments: loanRepayPrincipal, creditRepayments: creditRepayPrincipal,
    bizBorrowedIn, bizBorrowedRepaidPrincipal, bizBorrowedRepaidTotal, bizCapitalInflow,
    projectPaidOut, projectReimbIn, transfersIn, transfersOut,
    netCashMovement: cashIn - cashOut + transfersIn - transfersOut, salesCount: salesIn.length, salesIn, expIn, salePay, repayRows,
  };
}
export function businessSummary(data, period, { now = new Date(), gran = "auto" } = {}) {
  const c = core(data, period, now), prev = core(data, previousPeriod(period), now); const cats = live(data.categories), customers = live(data.customers);
  const name = (list, id, fb) => list.find((x) => x.id === id)?.name || fb;
  const obStates = live(data.obligations).map((o) => obligationState(o, data.payments, now));
  const open = obStates.filter((o) => o.status !== "cancelled" && o.outstandingMinor > 0); const creditOut = open.filter((o) => o.kind === "credit_sale"), loanOut = open.filter((o) => o.kind === "cash_loan"); const overdue = open.filter((o) => o.status === "overdue");
  const borrowedStates = live(data.borrowedObligations)
    .filter((o) => o.kind === "borrowed")
    .map((o) => personalObligationState(o, data.personalRepayments || [], now));
  const openBorrowed = borrowedStates.filter((o) => o.status !== "cancelled" && o.outstandingMinor > 0);
  const overdueBorrowed = openBorrowed.filter((o) => o.status === "overdue");
  const life = core(data, null, now); const cashPosition = (data.business.openingBalanceMinor || 0) + life.netCashMovement;
  const byChannel = {};
  for (const p of [...c.salePay, ...c.repayRows.map((r) => r.payment)]) { const k = p.channel || "Unspecified"; (byChannel[k] ||= { channel: k, amountMinor: 0, count: 0 }); byChannel[k].amountMinor += p.amountMinor; byChannel[k].count += 1; }
  const channelList = Object.values(byChannel).sort((a, b) => b.amountMinor - a.amountMinor); const channelTotal = sumMinor(channelList, "amountMinor");
  const expCat = {};
  for (const e of c.expIn) { const k = e.categoryId || "none"; (expCat[k] ||= { id: k, name: name(cats, e.categoryId, "Uncategorised"), color: cats.find((x) => x.id === e.categoryId)?.color || "#94A3B8", totalMinor: 0, count: 0 }); expCat[k].totalMinor += e.amountMinor; expCat[k].count += 1; }
  if (c.borrowingInterestFeeExpense > 0) {
    expCat.interest_charges = { id: "interest_charges", name: "Interest & Loan Fees", color: "#D97706", totalMinor: c.borrowingInterestFeeExpense, count: 1 };
  }
  const expenseByCategory = Object.values(expCat).sort((a, b) => b.totalMinor - a.totalMinor).map((x) => ({ ...x, pct: c.expenses ? Math.round((x.totalMinor / c.expenses) * 100) : 0 }));
  const cust = {};
  for (const s of c.salesIn) { const k = s.customerId || "walkin"; (cust[k] ||= { id: k, name: s.customerId ? name(customers, s.customerId, "Customer") : "Walk-in / no customer", totalMinor: 0, count: 0 }); cust[k].totalMinor += s.totalMinor; cust[k].count += 1; }
  const prod = {};
  for (const s of c.salesIn) { const k = s.title.trim().toLowerCase(); (prod[k] ||= { name: s.title.trim(), totalMinor: 0, quantity: 0, count: 0 }); prod[k].totalMinor += s.totalMinor; prod[k].quantity += s.quantity; prod[k].count += 1; }
  const g = granularityFor(period, gran);
  const series = buckets(period, g).map((b) => { const inB = (iso) => { const d = new Date(iso); return d >= b.start && d < b.end; };
    return { label: b.label, revenue: sumMinor(c.salesIn.filter((s) => inB(s.date)), "totalMinor"), expenses: sumMinor(c.expIn.filter((e) => inB(e.date)), "amountMinor"), cash: sumMinor(c.salePay.filter((p) => inB(p.date))) + sumMinor(c.repayRows.filter((r) => inB(r.payment.date)).map((r) => r.payment)) }; });
  const pick = (k) => ({ value: c[k], previous: prev[k], changePct: pctChange(c[k], prev[k]) });
  const creditPrincipalMinor = sumMinor(creditOut, "principalOutstandingMinor");
  const loansPrincipalMinor = sumMinor(loanOut, "principalOutstandingMinor");
  const totalOutMinor = sumMinor(open, "outstandingMinor");
  const totalPrincipalOutMinor = creditPrincipalMinor + loansPrincipalMinor;
  const borrowedOutstandingMinor = sumMinor(openBorrowed, "outstandingMinor");
  const borrowedPrincipalMinor = sumMinor(openBorrowed, "principalOutstandingMinor");
  return {
    period, previous: previousPeriod(period), gran: g, currency: data.business.currency, accounting: data.business.accounting || "accrual",
    ...Object.fromEntries(["revenue", "cogs", "grossProfit", "expenses", "operatingExpenses", "borrowingInterestFeeExpense", "netProfit", "accrualProfit", "cashProfit", "cashIn", "cashOut", "cashFromSales", "interestIncome", "netCashMovement", "bizBorrowedIn", "bizBorrowedRepaidPrincipal", "bizBorrowedRepaidTotal", "bizCapitalInflow"].map((k) => [k, c[k]])),
    loansIssued: c.loansIssued, loanRepayments: c.loanRepayments, creditRepayments: c.creditRepayments, projectPaidOut: c.projectPaidOut, projectReimbIn: c.projectReimbIn, transfersIn: c.transfersIn, transfersOut: c.transfersOut,
    changes: { revenue: pick("revenue"), expenses: pick("expenses"), netProfit: pick("netProfit"), cashIn: pick("cashIn") },
    salesCount: c.salesCount, avgSaleMinor: c.salesCount ? Math.round(c.revenue / c.salesCount) : 0,
    creditSalesIssued: sumMinor(live(data.obligations).filter((o) => o.kind === "credit_sale" && !o.cancelledAt && inPeriod(o.issuedDate, period)), "principalMinor"),
    repaymentsMinor: c.creditRepayments + c.loanRepayments + c.interestIncome, cashPosition,
    outstanding: { creditMinor: sumMinor(creditOut, "outstandingMinor"), creditPrincipalMinor, loansMinor: sumMinor(loanOut, "outstandingMinor"), loansPrincipalMinor, totalMinor: totalOutMinor, principalMinor: totalPrincipalOutMinor, chargesMinor: Math.max(0, totalOutMinor - totalPrincipalOutMinor), count: open.length, customers: new Set(open.map((o) => o.customerId)).size },
    liabilities: {
      borrowedOutstandingMinor,
      borrowedPrincipalMinor,
      borrowedChargesMinor: Math.max(0, borrowedOutstandingMinor - borrowedPrincipalMinor),
      borrowedOverdueMinor: sumMinor(overdueBorrowed, "outstandingMinor"),
      borrowedCount: openBorrowed.length,
      items: openBorrowed,
    },
    overdue: { minor: sumMinor(overdue, "outstandingMinor"), count: overdue.length, items: overdue.sort((a, b) => b.daysOverdue - a.daysOverdue) },
    dueSoon: open.filter((o) => o.status !== "overdue" && o.daysToDue >= 0 && o.daysToDue <= 7).sort((a, b) => a.daysToDue - b.daysToDue),
    byChannel: channelList.map((x) => ({ ...x, pct: channelTotal ? Math.round((x.amountMinor / channelTotal) * 100) : 0 })), expenseByCategory,
    topCustomers: Object.values(cust).sort((a, b) => b.totalMinor - a.totalMinor).slice(0, 5), topProducts: Object.values(prod).sort((a, b) => b.totalMinor - a.totalMinor).slice(0, 5), series,
    cogsRecorded: c.salesIn.some((s) => s.costMinor > 0), activePayments: effectivePayments(data.payments).length,
  };
}
export function businessData(tables, business) {
  const mine = (t) => live(tables[t]).filter((x) => x.businessId === business.id);
  return { business, sales: mine("sales"), payments: mine("payments"), obligations: mine("obligations"), expenses: mine("biz_expenses"), customers: mine("customers"), categories: mine("categories"), channels: mine("channels"),
    borrowedObligations: live(tables.personal_obligations).filter((o) => o.workspaceId === business.id),
    personalRepayments: live(tables.personal_repayments),
    businessTransactions: live(tables.transactions).filter((t) => t.workspaceId === business.id),
    transfers: live(tables.transfers).filter((t) => t.fromWorkspace === business.id || t.toWorkspace === business.id),
    projectEntries: live(tables.project_entries).filter((e) => e.sourceWorkspace === business.id) };
}
export const DEFAULT_CHANNELS = ["Cash", "Bank transfer", "POS", "Mobile money", "Cheque", "Online payment", "Card"];
export function channelsFor(data) { return [...new Set([...DEFAULT_CHANNELS, ...live(data.channels).map((c) => c.name)])]; }

function makeEmptyCurrencyBucket(currency) {
  return {
    currency,
    assets: {
      personalOwnCashMinor: 0,
      earmarkedSavingsMinor: 0,
      businessCashMinor: 0,
      totalOwnCashMinor: 0,
      customerCreditReceivableMinor: 0,
      customerCreditPrincipalMinor: 0,
      customerLoanReceivableMinor: 0,
      customerLoanPrincipalMinor: 0,
      customerReceivablesMinor: 0,
      customerOverdueMinor: 0,
      personalLendingReceivableMinor: 0,
      personalLendingPrincipalMinor: 0,
      personalLendingChargesMinor: 0,
      personalLendingOverdueMinor: 0,
      reimbursementsReceivableMinor: 0,
      reimbursementsOverdueMinor: 0,
      totalReceivablesMinor: 0,
      totalAssetsMinor: 0,
      thirdPartyCashHeldMinor: 0,
      totalPhysicalCashMinor: 0,
    },
    liabilities: {
      personalBorrowingPayableMinor: 0,
      personalBorrowingPrincipalMinor: 0,
      personalBorrowingChargesMinor: 0,
      personalBorrowingOverdueMinor: 0,
      businessBorrowingPayableMinor: 0,
      businessBorrowingPrincipalMinor: 0,
      businessBorrowingOverdueMinor: 0,
      totalLiabilitiesMinor: 0,
      thirdPartyFundsLiabilityMinor: 0,
      totalObligationsInclCustodialMinor: 0,
    },
    netWorthMinor: 0,
    reconciliationCheckMinor: 0,
  };
}

function finalizePositionBucket(b) {
  const a = b.assets;
  const l = b.liabilities;
  a.totalOwnCashMinor = a.personalOwnCashMinor + a.businessCashMinor;
  a.customerReceivablesMinor = a.customerCreditReceivableMinor + a.customerLoanReceivableMinor;
  a.totalReceivablesMinor =
    a.customerReceivablesMinor + a.personalLendingReceivableMinor + a.reimbursementsReceivableMinor;
  a.totalAssetsMinor = a.totalOwnCashMinor + a.totalReceivablesMinor;
  a.totalPhysicalCashMinor = a.totalOwnCashMinor + a.thirdPartyCashHeldMinor;
  l.totalLiabilitiesMinor = l.personalBorrowingPayableMinor + l.businessBorrowingPayableMinor;
  l.totalObligationsInclCustodialMinor = l.totalLiabilitiesMinor + l.thirdPartyFundsLiabilityMinor;
  b.netWorthMinor = a.totalAssetsMinor - l.totalLiabilitiesMinor;
  const physicalLessCustodial =
    a.totalPhysicalCashMinor + a.totalReceivablesMinor - l.totalObligationsInclCustodialMinor;
  b.reconciliationCheckMinor = physicalLessCustodial - b.netWorthMinor;
  return b;
}

export function calculateFinancialPosition({
  userCurrency = "NGN",
  personalTx = [],
  businesses = [],
  tables = {},
  now = new Date(),
  period = null,
}) {
  const tr = live(tables.transfers);
  const pl = personalLedgerSummary({
    transactions: personalTx,
    categories: tables.categories || [],
    personalObligations: tables.personal_obligations || [],
    personalRepayments: tables.personal_repayments || [],
    externalProjects: tables.external_projects || [],
    projectEntries: tables.project_entries || [],
    transfers: tr,
    period,
    now,
  });

  const activeBusinesses = (businesses || []).filter((b) => !b.archived && !b.deleted);
  const bucketsByCurrency = new Map();
  const getBucket = (code) => {
    const c = (code || userCurrency || "NGN").toUpperCase();
    if (!bucketsByCurrency.has(c)) bucketsByCurrency.set(c, makeEmptyCurrencyBucket(c));
    return bucketsByCurrency.get(c);
  };

  // Personal cash, personal borrowing, personal lending
  const persBucket = getBucket(userCurrency);
  persBucket.assets.personalOwnCashMinor = pl.userPersonalCashMinor;
  persBucket.assets.earmarkedSavingsMinor = pl.earmarkedSavingsAllTimeMinor;
  persBucket.assets.personalLendingReceivableMinor = pl.lentOutstandingMinor;
  persBucket.assets.personalLendingPrincipalMinor = pl.lentPrincipalOutstandingMinor;
  persBucket.assets.personalLendingChargesMinor = pl.lentChargesOutstandingMinor;
  persBucket.assets.personalLendingOverdueMinor = pl.lentOverdueMinor;
  persBucket.liabilities.personalBorrowingPayableMinor = pl.borrowedOutstandingMinor;
  persBucket.liabilities.personalBorrowingPrincipalMinor = pl.borrowedPrincipalOutstandingMinor;
  persBucket.liabilities.personalBorrowingChargesMinor = pl.borrowedChargesOutstandingMinor;
  persBucket.liabilities.personalBorrowingOverdueMinor = pl.borrowedOverdueMinor;

  // External projects & third-party held funds (grouped by each project's currency, defaulting to userCurrency)
  for (const p of pl.projects || []) {
    const pBucket = getBucket(p.currency || userCurrency);
    pBucket.assets.reimbursementsReceivableMinor += p.outstandingReimbursementMinor || 0;
    pBucket.assets.reimbursementsOverdueMinor += p.overdueReimbursementMinor || 0;
    pBucket.assets.thirdPartyCashHeldMinor += p.heldBalanceMinor || 0;
    pBucket.liabilities.thirdPartyFundsLiabilityMinor += p.heldBalanceMinor || 0;
  }

  // Active business workspaces (grouped by business currency)
  const bizPeriod = period || { start: new Date(1970, 0, 1), end: addDays(sod(now), 36500) };
  for (const b of activeBusinesses) {
    const sum = businessSummary(businessData(tables, b), bizPeriod, { now });
    const bBucket = getBucket(b.currency || userCurrency);
    bBucket.assets.businessCashMinor += sum.cashPosition;
    bBucket.assets.customerCreditReceivableMinor += sum.outstanding.creditMinor;
    bBucket.assets.customerCreditPrincipalMinor += sum.outstanding.creditPrincipalMinor;
    bBucket.assets.customerLoanReceivableMinor += sum.outstanding.loansMinor;
    bBucket.assets.customerLoanPrincipalMinor += sum.outstanding.loansPrincipalMinor;
    bBucket.assets.customerOverdueMinor += sum.overdue.minor;
    bBucket.liabilities.businessBorrowingPayableMinor += sum.liabilities?.borrowedOutstandingMinor || 0;
    bBucket.liabilities.businessBorrowingPrincipalMinor += sum.liabilities?.borrowedPrincipalMinor || 0;
    bBucket.liabilities.businessBorrowingOverdueMinor += sum.liabilities?.borrowedOverdueMinor || 0;
  }

  const byCurrency = {};
  for (const [code, b] of bucketsByCurrency.entries()) {
    byCurrency[code] = finalizePositionBucket(b);
  }
  const currencies = Object.keys(byCurrency);
  const primaryCode = (userCurrency || "NGN").toUpperCase();
  const primary = byCurrency[primaryCode] || byCurrency[currencies[0]] || finalizePositionBucket(makeEmptyCurrencyBucket(primaryCode));

  return {
    primaryCurrency: primaryCode,
    currencies,
    hasMixedCurrencies: currencies.length > 1,
    byCurrency,
    assets: primary.assets,
    liabilities: primary.liabilities,
    netWorthMinor: primary.netWorthMinor,
    reconciliationCheckMinor: primary.reconciliationCheckMinor,
  };
}

export function generalOverview({ personalTx, businesses, tables = {}, period, now = new Date(), userCurrency = null }) {
  const inP = (iso) => inPeriod(iso, period);
  const tr = live(tables.transfers);
  const pl = personalLedgerSummary({
    transactions: personalTx,
    categories: tables.categories || [],
    personalObligations: tables.personal_obligations || [],
    personalRepayments: tables.personal_repayments || [],
    externalProjects: tables.external_projects || [],
    projectEntries: tables.project_entries || [],
    transfers: tr,
    period,
    now,
  });
  const personal = {
    income: pl.incomeMinor,
    expenses: pl.ordinaryExpenseMinor,
    savings: pl.savingsAllocatedMinor,
    earmarkedSavingsAllTime: pl.earmarkedSavingsAllTimeMinor,
    net: pl.netCashFlowMinor,
    transfersIn: pl.transfersInMinor,
    transfersOut: pl.transfersOutMinor,
    balance: pl.userPersonalCashMinor,
    borrowedOutstanding: pl.borrowedOutstandingMinor,
    borrowedPrincipalOutstanding: pl.borrowedPrincipalOutstandingMinor,
    borrowedOverdue: pl.borrowedOverdueMinor,
    lentOutstanding: pl.lentOutstandingMinor,
    lentPrincipalOutstanding: pl.lentPrincipalOutstandingMinor,
    lentOverdue: pl.lentOverdueMinor,
    reimbursementReceivable: pl.reimbursementReceivableMinor,
    reimbursementOverdue: pl.reimbursementOverdueMinor,
    thirdPartyHeld: pl.thirdPartyCashHeldMinor,
    totalCashOnHand: pl.totalCashOnHandMinor,
  };
  const activeBusinesses = (businesses || []).filter((b) => !b.archived);
  const biz = activeBusinesses.map((b) => ({ business: b, summary: businessSummary(businessData(tables, b), period, { now }) }));
  const primaryCurrency = (userCurrency || activeBusinesses[0]?.currency || "NGN").toUpperCase();
  const position = calculateFinancialPosition({
    userCurrency: primaryCurrency,
    personalTx,
    businesses: activeBusinesses,
    tables,
    now,
    period,
  });
  const sameCurrencyBiz = biz.filter((x) => (x.business.currency || primaryCurrency).toUpperCase() === primaryCurrency);
  const bizForCombined = position.hasMixedCurrencies ? sameCurrencyBiz : biz;
  return {
    personal,
    businesses: biz,
    position,
    hasMixedCurrencies: position.hasMixedCurrencies,
    currencies: position.currencies,
    combined: {
      income: personal.income + bizForCombined.reduce((a, x) => a + x.summary.revenue, 0),
      expenses: personal.expenses + bizForCombined.reduce((a, x) => a + x.summary.expenses, 0),
      businessProfit: bizForCombined.reduce((a, x) => a + x.summary.netProfit, 0),
      outstandingCredit: bizForCombined.reduce((a, x) => a + x.summary.outstanding.totalMinor, 0),
      personalReceivables: pl.lentOutstandingMinor + pl.reimbursementReceivableMinor,
      personalLiabilities: pl.borrowedOutstandingMinor,
      businessLiabilities: bizForCombined.reduce((a, x) => a + (x.summary.liabilities?.borrowedOutstandingMinor || 0), 0),
      thirdPartyHeld: pl.thirdPartyCashHeldMinor,
      overdue:
        bizForCombined.reduce((a, x) => a + x.summary.overdue.minor, 0) +
        bizForCombined.reduce((a, x) => a + (x.summary.liabilities?.borrowedOverdueMinor || 0), 0) +
        pl.lentOverdueMinor +
        pl.borrowedOverdueMinor +
        pl.reimbursementOverdueMinor,
      cash: personal.balance + bizForCombined.reduce((a, x) => a + x.summary.cashPosition, 0),
      totalAssets: position.assets.totalAssetsMinor,
      totalLiabilities: position.liabilities.totalLiabilitiesMinor,
      netWorth: position.netWorthMinor,
      hasMixedCurrencies: position.hasMixedCurrencies,
    },
    internalTransfers: sumMinor(tr.filter((t) => inP(t.date))),
  };
}
export function agingBuckets(states) {
  const defs = [["current", "Not yet due", (o) => o.daysOverdue === 0], ["d1_30", "1–30 days late", (o) => o.daysOverdue >= 1 && o.daysOverdue <= 30], ["d31_60", "31–60 days late", (o) => o.daysOverdue >= 31 && o.daysOverdue <= 60], ["d61_90", "61–90 days late", (o) => o.daysOverdue >= 61 && o.daysOverdue <= 90], ["d90", "Over 90 days late", (o) => o.daysOverdue > 90]];
  const open = states.filter((o) => o.status !== "cancelled" && o.outstandingMinor > 0);
  return defs.map(([id, label, test]) => { const rows = open.filter(test); return { id, label, count: rows.length, minor: sumMinor(rows, "outstandingMinor") }; });
}
