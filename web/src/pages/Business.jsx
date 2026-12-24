import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { useAuth } from "../context/AuthContext.jsx";
import { useData } from "../lib/store.jsx";
import {
  agingBuckets,
  businessData,
  businessSummary,
  channelsFor,
  customerDirectorySummary,
  customerState,
  generalOverview,
  obligationState,
  saleState,
} from "../../../shared/business.js";
import { fmtMinor, parseMoney } from "../../../shared/money.js";
import { dueRecurring } from "../../../shared/ops.js";
import { buildHistoryPeriodOptions, inPeriod, resolvePeriod } from "../../../shared/periods.js";
import { buildReminderPreview, mailLink, validateRenderedReminder, waLink } from "../../../shared/reminders.js";
import { isSystemCategory } from "../../../shared/classification.js";
import { inputDateToISO, toInputDate } from "../lib/dates.js";
import StatCard from "../components/StatCard.jsx";
import SectionHubPopup from "../components/SectionHubPopup.jsx";
import CustomerDirectoryPanel from "../components/CustomerDirectoryPanel.jsx";
import BusinessProfileTemplates from "../components/BusinessProfileTemplates.jsx";
import EmptyState from "../components/EmptyState.jsx";
import { PageSkeleton } from "../components/Skeleton.jsx";
import { useToast } from "../components/Toast.jsx";
import Icon from "../components/Icon.jsx";
import Select from "../components/Select.jsx";
import InlineSelectorBar from "../components/InlineSelectorBar.jsx";
import InlineCategoryModal from "../components/InlineCategoryModal.jsx";
import { ChartTooltip, compactAxisFmt, useChartPalette } from "../components/ChartTooltip.jsx";

const kfmt = (v) => compactAxisFmt(v / 100);
const todayInput = () => toInputDate(new Date());

export default function Business() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useToast();
  const palette = useChartPalette();
  const {
    ready,
    tables,
    businesses,
    allCategories,
    transactions,
    addBusiness,
    updateBusiness,
    addCustomer,
    importCustomersBatch,
    recordSale,
    cancelSale,
    recordBizExpense,
    deleteBusinessExpense,
    recordRecurringDue,
    recordLoan,
    recordRepayment,
    reversePayment,
    cancelObligation,
    addPersonalObligation,
    recordPersonalRepayment,
    reversePersonalRepayment,
    addTransfer,
    logReminder,
  } = useData();

  const [searchParams, setSearchParams] = useSearchParams();
  const wsParam = searchParams.get("ws");
  const tabParam = searchParams.get("tab");
  const selectedWs = wsParam || "consolidated";
  const tab = ["overview", "sales", "expenses", "customers", "credit", "profile"].includes(tabParam)
    ? tabParam
    : "overview";
  const setSelectedWs = (nextWs) => {
    setSearchParams((prev) => {
      const p = new URLSearchParams(prev);
      p.set("ws", nextWs);
      return p;
    });
  };
  const setTab = (nextTab) => {
    setSearchParams((prev) => {
      const p = new URLSearchParams(prev);
      p.set("tab", nextTab);
      return p;
    });
  };
  const [nowAnchor] = useState(() => new Date());
  const [periodId, setPeriodId] = useState("this_month");
  const [customFrom, setCustomFrom] = useState(() => toInputDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)));
  const [customTo, setCustomTo] = useState(() => todayInput());
  const [creatingBiz, setCreatingBiz] = useState(false);

  // New business form
  const [bizName, setBizName] = useState("");
  const [bizKind, setBizKind] = useState("Retail & Trading");
  const [bizCurrency, setBizCurrency] = useState(user?.currency || "NGN");
  const [bizAccounting, setBizAccounting] = useState("accrual");
  const [bizOpening, setBizOpening] = useState("0");

  // Transfer form (consolidated)
  const [trFrom, setTrFrom] = useState("personal");
  const [trTo, setTrTo] = useState("");
  const [trAmt, setTrAmt] = useState("");
  const [trNote, setTrNote] = useState("");

  // Sale form
  const [sTitle, setSTitle] = useState("");
  const [sQty, setSQty] = useState("1");
  const [sUnitPrice, setSUnitPrice] = useState("");
  const [sCost, setSCost] = useState("");
  const [sCustomerId, setSCustomerId] = useState("");
  const [sDate, setSDate] = useState(todayInput());
  const [sPaidMode, setSPaidMode] = useState("full"); // full | credit | split
  const [sPaidAmount, setSPaidAmount] = useState("");
  const [sChannel, setSChannel] = useState("Cash");
  const [sDueDate, setSDueDate] = useState(todayInput());
  const [sFormError, setSFormError] = useState("");
  const [splitRows, setSplitRows] = useState([
    { channel: "Cash", amount: "" },
    { channel: "Bank transfer", amount: "" },
  ]);

  // Expense form
  const [eTitle, setETitle] = useState("");
  const [eAmt, setEAmt] = useState("");
  const [eCatId, setECatId] = useState("");
  const [eChannel, setEChannel] = useState("Cash");
  const [eSupplier, setESupplier] = useState("");
  const [eRecurring, setERecurring] = useState("none");
  const [eDate, setEDate] = useState(todayInput());

  // Customer form
  const [cName, setCName] = useState("");
  const [cPhone, setCPhone] = useState("");
  const [cEmail, setCEmail] = useState("");
  const [cAddress, setCAddress] = useState("");

  // Quick-add customer inline inside Sale / Loan forms ("sale" | "loan" | null)
  const [quickCustTarget, setQuickCustTarget] = useState(null);
  const [qcName, setQcName] = useState("");
  const [qcPhone, setQcPhone] = useState("");
  const [qcEmail, setQcEmail] = useState("");
  const [qcBusy, setQcBusy] = useState(false);
  const [qcError, setQcError] = useState("");

  // Loan form
  const [lCustId, setLCustId] = useState("");
  const [lPrincipal, setLPrincipal] = useState("");
  const [lRate, setLRate] = useState("0");
  const [lIssuedDate, setLIssuedDate] = useState(todayInput());
  const [lDueDate, setLDueDate] = useState(todayInput());
  const [lFreq, setLFreq] = useState("one_time");
  const [lInstallments, setLInstallments] = useState("1");
  const [lNotes, setLNotes] = useState("");
  const [lFormError, setLFormError] = useState("");

  // Business borrowing (Loan Received) form & repayment state
  const [bLender, setBLender] = useState("");
  const [bPhone, setBPhone] = useState("");
  const [bEmail, setBEmail] = useState("");
  const [bPrincipal, setBPrincipal] = useState("");
  const [bInterest, setBInterest] = useState("0");
  const [bFee, setBFee] = useState("0");
  const [bDueDate, setBDueDate] = useState(todayInput());
  const [bNotes, setBNotes] = useState("");
  const [bBusy, setBBusy] = useState(false);
  const [bRepaySplit, setBRepaySplit] = useState({}); // obId -> { p, i, f, channel }

  // Repayment inputs keyed by obligationId
  const [repayAmt, setRepayAmt] = useState({});
  const [repayChan, setRepayChan] = useState({});
  const [reminderPreview, setReminderPreview] = useState(null);
  const [bizBusy, setBizBusy] = useState(false);
  const [trBusy, setTrBusy] = useState(false);
  const [saleBusy, setSaleBusy] = useState(false);
  const [expBusy, setExpBusy] = useState(false);
  const [custBusy, setCustBusy] = useState(false);
  const [loanBusy, setLoanBusy] = useState(false);
  const [repayBusyId, setRepayBusyId] = useState(null);
  const [creatingCat, setCreatingCat] = useState(false);
  const [confirmDeleteExpense, setConfirmDeleteExpense] = useState(null);
  const [deleteExpBusy, setDeleteExpBusy] = useState(false);

  useEffect(() => {
    if (!confirmDeleteExpense) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape" && !deleteExpBusy) setConfirmDeleteExpense(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [confirmDeleteExpense, deleteExpBusy]);

  const periodOptions = useMemo(() => {
    const dates = [
      ...(tables.sales || []).map((s) => s.date),
      ...(tables.biz_expenses || []).map((e) => e.date),
      ...(tables.payments || []).map((p) => p.date),
      ...(tables.obligations || []).map((o) => o.issuedDate),
    ];
    return buildHistoryPeriodOptions(dates, {
      now: nowAnchor,
      includeAllTime: true,
      includeCustom: true,
      extraPresets: [
        { id: "last_30", label: "Last 30 days" },
        { id: "this_quarter", label: "This quarter" },
      ],
    });
  }, [tables.sales, tables.biz_expenses, tables.payments, tables.obligations, nowAnchor]);

  const period = useMemo(
    () => resolvePeriod(periodId, nowAnchor, { from: customFrom, to: customTo }),
    [periodId, nowAnchor, customFrom, customTo]
  );
  const activeBusiness = useMemo(() => {
    if (selectedWs === "consolidated") return null;
    return businesses.find((b) => b.id === selectedWs) || businesses[0] || null;
  }, [selectedWs, businesses]);

  const consolidated = useMemo(() => {
    return generalOverview({
      personalTx: transactions,
      businesses,
      tables,
      period,
      now: nowAnchor,
      userCurrency: user?.currency || "NGN",
    });
  }, [transactions, businesses, tables, period, nowAnchor, user?.currency]);

  const bizView = useMemo(() => {
    if (!activeBusiness) return null;
    const data = businessData(tables, activeBusiness);
    const summary = businessSummary(data, period, { now: nowAnchor });
    const channels = channelsFor(data);
    const dueRec = dueRecurring(data);
    const allSalesRows = [...data.sales]
      .sort((a, b) => yyyymmdd(b.date) - yyyymmdd(a.date))
      .map((s) => saleState(s, data.payments, data.obligations));
    const salesRows = allSalesRows.filter((s) => inPeriod(s.date, period));
    const expenseRows = [...data.expenses]
      .sort((a, b) => yyyymmdd(b.date) - yyyymmdd(a.date))
      .filter((e) => inPeriod(e.date, period));
    const obRows = [...data.obligations]
      .sort((a, b) => new Date(b.issuedDate) - new Date(a.issuedDate))
      .map((o) => ({
        ...obligationState(o, data.payments),
        customer: data.customers.find((c) => c.id === o.customerId),
        sale: o.saleId ? data.sales.find((s) => s.id === o.saleId) : null,
        payments: data.payments.filter((p) => p.obligationId === o.id),
      }));
    const custRows = data.customers.map((c) => customerState(c, data));
    const custSummary = customerDirectorySummary(custRows);
    const aging = agingBuckets(obRows);
    const bizCats = allCategories.filter(
      (c) => !c.archived && !isSystemCategory(c) && (!c.businessId || c.businessId === activeBusiness.id)
    );
    return {
      data,
      summary,
      channels,
      dueRec,
      allSalesCount: allSalesRows.length,
      salesRows,
      allExpensesCount: data.expenses.length,
      expenseRows,
      obRows,
      custRows,
      custSummary,
      aging,
      bizCats,
    };
  }, [activeBusiness, tables, period, nowAnchor, allCategories]);

  const reminderValidation = useMemo(() => {
    if (!reminderPreview) return { ok: true, errors: [] };
    const textCheck = validateRenderedReminder({ text: reminderPreview.text });
    const errors = [...new Set([...(reminderPreview.templateErrors || []), ...textCheck.errors])];
    return { ok: errors.length === 0, errors };
  }, [reminderPreview]);

  if (!ready) return <PageSkeleton />;

  const cur = activeBusiness?.currency || user?.currency || "NGN";
  const mf = (m) => fmtMinor(m, cur);

  async function handleCreateBiz(e) {
    e.preventDefault();
    if (!bizName.trim() || bizBusy) return;
    setBizBusy(true);
    try {
      const openingMinor = parseMoney(bizOpening || "0");
      const created = await addBusiness({
        name: bizName.trim(),
        kind: bizKind.trim() || "Retail & Services",
        currency: bizCurrency,
        accounting: bizAccounting,
        openingBalanceMinor: Number.isNaN(openingMinor) ? 0 : openingMinor,
      });
      setBizName("");
      setBizOpening("0");
      setCreatingBiz(false);
      setSelectedWs(created.id);
      toast.success(`Workspace “${created.name}” ready`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBizBusy(false);
    }
  }

  async function handleTransfer(e) {
    e.preventDefault();
    if (trBusy) return;
    const amt = parseMoney(trAmt);
    if (!trTo || trFrom === trTo || !Number.isSafeInteger(amt) || amt <= 0) {
      return toast.error("Select distinct workspaces and a valid transfer amount.");
    }
    setTrBusy(true);
    try {
      await addTransfer({
        fromWorkspace: trFrom,
        toWorkspace: trTo,
        amountMinor: amt,
        date: new Date().toISOString(),
        note: trNote.trim() || null,
      });
      setTrAmt("");
      setTrNote("");
      toast.success("Internal transfer recorded");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setTrBusy(false);
    }
  }

  async function handleAddSale(e) {
    e.preventDefault();
    if (!activeBusiness || saleBusy) return;
    setSFormError("");
    const qty = Number(sQty);
    const unitMinor = parseMoney(sUnitPrice);
    const costMinor = sCost.trim() ? parseMoney(sCost) : null;
    if (!Number.isSafeInteger(unitMinor) || unitMinor <= 0) return setSFormError("Enter a valid unit price.");
    const totalMinor = Math.round(qty * unitMinor);

    if (sPaidMode === "credit") {
      if (!sDueDate) return setSFormError("Set a due date for the credit balance.");
      if (sDueDate < sDate) {
        return setSFormError(
          "The due date cannot be earlier than the transaction date. Please select the transaction date or a future date."
        );
      }
    }

    setSaleBusy(true);
    try {
      let input = {
        title: sTitle,
        quantity: qty,
        unitPriceMinor: unitMinor,
        costMinor: costMinor != null && !Number.isNaN(costMinor) ? costMinor : null,
        customerId: sCustomerId || null,
        date: inputDateToISO(sDate),
        channel: sChannel,
        dueDate: sDueDate ? inputDateToISO(sDueDate) : null,
      };

      if (sPaidMode === "full") {
        input.paidMinor = totalMinor;
      } else if (sPaidMode === "credit") {
        const paid = sPaidAmount.trim() ? parseMoney(sPaidAmount) : 0;
        if (Number.isNaN(paid)) return setSFormError("Enter a valid deposit amount.");
        input.paidMinor = paid;
      } else {
        const legs = splitRows
          .map((r) => ({ channel: r.channel, amountMinor: r.amount.trim() ? parseMoney(r.amount) : 0 }))
          .filter((r) => r.amountMinor > 0);
        if (!legs.length) return setSFormError("Enter at least one split payment amount.");
        input.splitPayments = legs;
      }

      await recordSale(activeBusiness, input);
      setSTitle("");
      setSQty("1");
      setSUnitPrice("");
      setSCost("");
      setSPaidAmount("");
      toast.success("Sale recorded");
    } catch (err) {
      setSFormError(err.message);
    } finally {
      setSaleBusy(false);
    }
  }

  async function handleAddExpense(e) {
    e.preventDefault();
    if (!activeBusiness || expBusy) return;
    const amt = parseMoney(eAmt);
    if (!Number.isSafeInteger(amt) || amt <= 0) return toast.error("Enter a valid expense amount.");
    setExpBusy(true);
    try {
      await recordBizExpense(activeBusiness, {
        title: eTitle,
        amountMinor: amt,
        categoryId: eCatId || null,
        channel: eChannel,
        supplier: eSupplier,
        recurring: eRecurring,
        date: inputDateToISO(eDate),
      });
      setETitle("");
      setEAmt("");
      setESupplier("");
      toast.success("Business expense recorded");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setExpBusy(false);
    }
  }

  async function handleAddCustomer(e) {
    e.preventDefault();
    if (!activeBusiness || custBusy) return;
    setCustBusy(true);
    try {
      await addCustomer(activeBusiness, {
        name: cName,
        phone: cPhone,
        email: cEmail,
        address: cAddress,
      });
      setCName("");
      setCPhone("");
      setCEmail("");
      setCAddress("");
      toast.success("Customer added");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCustBusy(false);
    }
  }

  function openQuickCustomer(target) {
    setQcError("");
    setQuickCustTarget((cur) => (cur === target ? null : target));
  }

  async function handleQuickAddCustomer(target) {
    if (!activeBusiness || qcBusy) return;
    const trimmed = qcName.trim();
    if (!trimmed) {
      setQcError("Enter the customer name.");
      return;
    }
    setQcError("");
    setQcBusy(true);
    try {
      const created = await addCustomer(activeBusiness, {
        name: trimmed,
        phone: qcPhone.trim(),
        email: qcEmail.trim(),
        address: "",
      });
      if (target === "sale") {
        setSCustomerId(created.id);
      } else if (target === "loan") {
        setLCustId(created.id);
      }
      setQcName("");
      setQcPhone("");
      setQcEmail("");
      setQuickCustTarget(null);
      toast.success(`Customer “${created.name}” added & selected`);
    } catch (err) {
      setQcError(err.message || "Could not add customer.");
    } finally {
      setQcBusy(false);
    }
  }

  async function handleAddLoan(e) {
    e.preventDefault();
    if (!activeBusiness || loanBusy) return;
    setLFormError("");
    const principal = parseMoney(lPrincipal);
    if (!Number.isSafeInteger(principal) || principal <= 0) return setLFormError("Enter a valid loan principal.");
    if (!lIssuedDate || !lDueDate) return setLFormError("Select both the loan date and repayment due date.");
    if (lDueDate < lIssuedDate) {
      return setLFormError(
        "The due date cannot be earlier than the transaction date. Please select the transaction date or a future date."
      );
    }
    setLoanBusy(true);
    try {
      await recordLoan(activeBusiness, {
        customerId: lCustId,
        principalMinor: principal,
        interestRate: Number(lRate || 0),
        issuedDate: inputDateToISO(lIssuedDate),
        dueDate: inputDateToISO(lDueDate),
        frequency: lFreq,
        installments: Number(lInstallments || 1),
        notes: lNotes,
      });
      setLPrincipal("");
      setLRate("0");
      setLNotes("");
      toast.success("Cash loan recorded");
    } catch (err) {
      setLFormError(err.message);
    } finally {
      setLoanBusy(false);
    }
  }

  async function handleRepay(ob) {
    if (repayBusyId === ob.id) return;
    const raw = repayAmt[ob.id];
    const amt = parseMoney(raw);
    if (!Number.isSafeInteger(amt) || amt <= 0) return toast.error("Enter a valid repayment amount.");
    setRepayBusyId(ob.id);
    try {
      await recordRepayment(activeBusiness, {
        obligationId: ob.id,
        amountMinor: amt,
        channel: repayChan[ob.id] || "Cash",
      });
      setRepayAmt((p) => ({ ...p, [ob.id]: "" }));
      toast.success("Repayment recorded");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setRepayBusyId(null);
    }
  }

  function openReminder(ob) {
    if (ob.status === "paid" || ob.status === "cancelled" || ob.outstandingMinor <= 0) {
      return toast.info("This obligation is already settled or cancelled.");
    }
    const custTotalMinor = bizView?.custRows.find((c) => c.id === ob.customerId)?.outstandingMinor ?? ob.outstandingMinor;
    const instructions = activeBusiness.paymentDetails || "";
    const preview = buildReminderPreview({
      state: ob,
      customer: ob.customer,
      business: activeBusiness,
      sale: ob.sale,
      fmt: mf,
      paymentInstructions: instructions,
      customerOutstandingMinor: custTotalMinor,
    });
    setReminderPreview({
      ob,
      kind: preview.kind,
      instructions,
      custTotalMinor,
      text: preview.text,
      templateErrors: preview.errors || [],
    });
  }

  function updateReminderInstructions(nextInstr) {
    setReminderPreview((prev) => {
      if (!prev) return prev;
      const preview = buildReminderPreview({
        state: prev.ob,
        customer: prev.ob.customer,
        business: activeBusiness,
        sale: prev.ob.sale,
        fmt: mf,
        paymentInstructions: nextInstr,
        customerOutstandingMinor: prev.custTotalMinor,
      });
      return {
        ...prev,
        instructions: nextInstr,
        text: preview.text,
        templateErrors: preview.errors || [],
      };
    });
  }

  const reminderWaUrl =
    reminderPreview && reminderValidation.ok ? waLink(reminderPreview.ob.customer?.phone, reminderPreview.text) : null;
  const reminderMailUrl =
    reminderPreview && reminderValidation.ok && activeBusiness
      ? mailLink(reminderPreview.ob.customer?.email, `Payment reminder from ${activeBusiness.name}`, reminderPreview.text)
      : null;

  const showConsolidated = selectedWs === "consolidated" || !activeBusiness;

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Multi-business workspace</p>
          <h1>{showConsolidated ? "Business Hub & Overview" : activeBusiness.name}</h1>
          <InlineSelectorBar
            items={[
              {
                id: "workspace",
                icon: "business",
                value: showConsolidated ? "consolidated" : activeBusiness.id,
                label: showConsolidated
                  ? `All Businesses (${businesses.length})`
                  : `${activeBusiness.name}`,
                ariaLabel: "Select business workspace",
                options: [
                  { value: "consolidated", label: `Consolidated Overview (${businesses.length})` },
                  ...businesses.map((b) => ({ value: b.id, label: `${b.name} (${b.currency})` })),
                ],
                onChange: setSelectedWs,
              },
              {
                id: "period",
                icon: "calendar",
                value: periodId,
                label: periodOptions.find((o) => o.id === periodId)?.label || period.label,
                ariaLabel: "Reporting period",
                align: "right",
                keepOpenOnValues: ["custom"],
                options: periodOptions.map((opt) => ({ value: opt.id, label: opt.label })),
                onChange: setPeriodId,
              },
            ]}
            extra={
              periodId === "custom" ? (
                <div className="dash-inline-dates">
                  <input
                    type="date"
                    className="filters__date"
                    aria-label="From date"
                    value={customFrom}
                    max={customTo || undefined}
                    onChange={(e) => setCustomFrom(e.target.value)}
                  />
                  <input
                    type="date"
                    className="filters__date"
                    aria-label="To date"
                    value={customTo}
                    min={customFrom || undefined}
                    onChange={(e) => setCustomTo(e.target.value)}
                  />
                </div>
              ) : null
            }
          />
        </div>
        <div className="coach-toolbar">
          {!showConsolidated && activeBusiness && (
            <button
              type="button"
              className="btn btn--ghost btn--small"
              onClick={() => setTab("profile")}
            >
              <Icon name="edit" size={14} /> Edit Business
            </button>
          )}
          <button type="button" className="btn btn--primary btn--small" onClick={() => setCreatingBiz((v) => !v)}>
            <Icon name="plus" size={14} /> New Business
          </button>
        </div>
      </div>

      {(creatingBiz || businesses.length === 0) && (
        <section className="panel" style={{ marginBottom: 24 }}>
          <div className="panel__head">
            <h2>{businesses.length === 0 ? "Create your first business workspace" : "New business workspace"}</h2>
            {businesses.length > 0 && (
              <button type="button" className="btn btn--ghost btn--small" onClick={() => setCreatingBiz(false)}>Close</button>
            )}
          </div>
          <form className="tx-form" onSubmit={handleCreateBiz}>
            <div className="tx-form__row">
              <label>Business name<input value={bizName} onChange={(e) => setBizName(e.target.value)} placeholder="e.g. Datame Gadgets Store" required /></label>
              <label>Category / industry<input value={bizKind} onChange={(e) => setBizKind(e.target.value)} placeholder="Retail, Services, Logistics..." /></label>
            </div>
            <div className="tx-form__row">
              <label>Currency
                <Select value={bizCurrency} onChange={(e) => setBizCurrency(e.target.value)} aria-label="Business currency">
                  <option value="NGN">NGN (₦)</option>
                  <option value="USD">USD ($)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GHS">GHS (₵)</option>
                  <option value="KES">KES (KSh)</option>
                </Select>
              </label>
              <label>Accounting basis
                <Select value={bizAccounting} onChange={(e) => setBizAccounting(e.target.value)} aria-label="Accounting basis">
                  <option value="accrual">Accrual (profit on sales earned)</option>
                  <option value="cash">Cash (profit on cash collected)</option>
                </Select>
              </label>
            </div>
            <label>Opening cash balance<input type="number" step="0.01" value={bizOpening} onChange={(e) => setBizOpening(e.target.value)} /></label>
            <button className="btn btn--primary" type="submit" disabled={bizBusy}>
              {bizBusy ? "Creating…" : "Create Business Workspace"}
            </button>
          </form>
        </section>
      )}

      {showConsolidated && businesses.length > 0 && (
        <>
          <div className="stat-grid">
            <StatCard
              label="Personal Net"
              value={fmtMinor(consolidated.personal.net, user?.currency)}
              tone="income"
              icon="wallet"
              to="/transactions"
              ariaLabel={`Personal Net ${fmtMinor(consolidated.personal.net, user?.currency)} — Open Personal Ledger`}
              hint="Open personal ledger"
            />
            <StatCard
              label="Business Profit"
              value={fmtMinor(consolidated.combined.businessProfit, user?.currency)}
              tone="net"
              icon="business"
              to="/reports"
              ariaLabel={`Business Profit ${fmtMinor(consolidated.combined.businessProfit, user?.currency)} — View Financial Reports`}
              hint="View consolidated reports"
            />
            <StatCard
              label="Credit & Loans Due"
              value={fmtMinor(consolidated.combined.outstandingCredit, user?.currency)}
              tone="savings"
              icon="credit"
              to={businesses[0] ? `/business?ws=${businesses[0].id}&tab=credit` : "/business"}
              ariaLabel={`Credit and Loans Due ${fmtMinor(consolidated.combined.outstandingCredit, user?.currency)} — Open Credit and Loans`}
              hint={`Net worth: ${fmtMinor(consolidated.combined.netWorth, user?.currency)}`}
            />
            <StatCard
              label="Combined Cash"
              value={fmtMinor(consolidated.combined.cash, user?.currency)}
              tone="projected"
              icon="trend"
              to="/reports"
              ariaLabel={`Combined Cash ${fmtMinor(consolidated.combined.cash, user?.currency)} — View Financial Reports`}
              hint={
                consolidated.combined.hasMixedCurrencies
                  ? `Primary ${user?.currency || "NGN"} · Overdue: ${fmtMinor(consolidated.combined.overdue, user?.currency)}`
                  : `Overdue: ${fmtMinor(consolidated.combined.overdue, user?.currency)}`
              }
            />
          </div>

          <div className="two-col two-col--even">
            <section className="panel">
              <h2>Businesses ({consolidated.businesses.length})</h2>
              <div className="biz-list">
                {consolidated.businesses.map(({ business, summary }) => (
                  <article key={business.id} className="biz-card">
                    <div className="biz-card__head">
                      <div>
                        <h3>{business.name}</h3>
                        <span className="muted-text">{business.kind} · {business.accounting || "accrual"}</span>
                      </div>
                      <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                        <Link
                          to={`/business?ws=${business.id}&tab=profile`}
                          className="btn btn--ghost btn--small"
                          aria-label={`Edit ${business.name}`}
                        >
                          Edit
                        </Link>
                        <button type="button" className="btn btn--primary btn--small" onClick={() => setSelectedWs(business.id)}>
                          Open
                        </button>
                      </div>
                    </div>
                    <div className="biz-card__metrics">
                      <div><span>Revenue</span><b>{fmtMinor(summary.revenue, business.currency)}</b></div>
                      <div><span>Cash in</span><b>{fmtMinor(summary.cashIn, business.currency)}</b></div>
                      <div><span>Net profit</span><b>{fmtMinor(summary.netProfit, business.currency)}</b></div>
                      <div><span>Receivables</span><b>{fmtMinor(summary.outstanding.totalMinor, business.currency)}</b></div>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            <section className="panel">
              <h2>Internal Workspace Transfers</h2>
              <p className="muted" style={{ marginTop: 0, marginBottom: 14 }}>
                Move funds between your personal account and a business without inflating sales revenue or profit.
              </p>
              <form className="tx-form" onSubmit={handleTransfer}>
                <div className="tx-form__row">
                  <label>From
                    <Select value={trFrom} onChange={(e) => setTrFrom(e.target.value)} aria-label="Transfer from">
                      <option value="personal">Personal Account</option>
                      {businesses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </Select>
                  </label>
                  <label>To
                    <Select value={trTo} onChange={(e) => setTrTo(e.target.value)} required placeholder="Choose workspace…" aria-label="Transfer to">
                      <option value="">Choose workspace…</option>
                      <option value="personal">Personal Account</option>
                      {businesses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </Select>
                  </label>
                </div>
                <div className="tx-form__row">
                  <label>Amount<input type="number" step="0.01" min="0" value={trAmt} onChange={(e) => setTrAmt(e.target.value)} required /></label>
                  <label>Note<input value={trNote} onChange={(e) => setTrNote(e.target.value)} placeholder="Owner capital / drawings" /></label>
                </div>
                <button className="btn btn--primary" type="submit" disabled={trBusy}>
                  {trBusy ? "Recording…" : "Record Transfer"}
                </button>
              </form>
            </section>
          </div>
        </>
      )}

      {!showConsolidated && bizView && (
        <>
          <div style={{ marginBottom: 20 }}>
            <SectionHubPopup
              eyebrow="Business workspace"
              title={activeBusiness?.name || "Business Modules"}
              triggerLabel="Switch / Record"
              triggerIcon="business"
              triggerVariant="primary"
              activeId={tab}
              items={[
                {
                  id: "overview",
                  label: "Overview",
                  description: "Profit, revenue trends & overdue snapshot",
                  icon: "dashboard",
                  tone: "transfer",
                  onClick: () => setTab("overview"),
                },
                {
                  id: "sales",
                  label: "Sales",
                  count: bizView.salesRows.length,
                  description: "Record cash or credit sales & receipts",
                  icon: "arrowDown",
                  tone: "income",
                  onClick: () => setTab("sales"),
                },
                {
                  id: "expenses",
                  label: "Expenses",
                  count: bizView.expenseRows.length,
                  description: "Log operating costs & supplier bills",
                  icon: "arrowUp",
                  tone: "expense",
                  onClick: () => setTab("expenses"),
                },
                {
                  id: "customers",
                  label: "Customers",
                  count: bizView.custRows.length,
                  description: "Directory, statements & payment reminders",
                  icon: "users",
                  tone: "loan",
                  onClick: () => setTab("customers"),
                },
                {
                  id: "credit",
                  label: "Credit & Loans",
                  count: bizView.obRows.length,
                  description: "Collect receivables & settle business loans",
                  icon: "credit",
                  tone: "savings",
                  onClick: () => setTab("credit"),
                },
                {
                  id: "profile",
                  label: "Profile & Templates",
                  description: "Business details, currency & message templates",
                  icon: "settings",
                  tone: "held",
                  onClick: () => setTab("profile"),
                },
              ]}
            />
          </div>

          {tab === "overview" && (
            <>
              <div className="stat-grid">
                <StatCard
                  label="Sales Revenue"
                  value={mf(bizView.summary.revenue)}
                  tone="income"
                  icon="arrowDown"
                  changePct={bizView.summary.changes.revenue.changePct}
                  compare="previous period"
                  onClick={() => setTab("sales")}
                  ariaLabel={`Sales Revenue ${mf(bizView.summary.revenue)} — Open Sales ledger`}
                />
                <StatCard
                  label="Net Profit"
                  value={mf(bizView.summary.netProfit)}
                  tone="net"
                  icon="wallet"
                  to="/reports"
                  ariaLabel={`Net Profit ${mf(bizView.summary.netProfit)} — Open Financial Reports`}
                  hint={`Gross profit: ${mf(bizView.summary.grossProfit)}`}
                />
                <StatCard
                  label="Cash Collected"
                  value={mf(bizView.summary.cashIn)}
                  tone="projected"
                  icon="trend"
                  onClick={() => setTab("sales")}
                  ariaLabel={`Cash Collected ${mf(bizView.summary.cashIn)} — View Sales and collections`}
                  hint={`Cash balance: ${mf(bizView.summary.cashPosition)}`}
                />
                <StatCard
                  label="Credit & Loans Due"
                  value={mf(bizView.summary.outstanding.totalMinor)}
                  tone="savings"
                  icon="credit"
                  onClick={() => setTab("credit")}
                  ariaLabel={`Credit and Loans Due ${mf(bizView.summary.outstanding.totalMinor)} — Open Credit and Loans`}
                  hint={
                    bizView.summary.liabilities?.borrowedOutstandingMinor > 0
                      ? `Loans owed by business: ${mf(bizView.summary.liabilities.borrowedOutstandingMinor)}`
                      : `Overdue: ${mf(bizView.summary.overdue.minor)}`
                  }
                />
              </div>

              <div className="two-col two-col--even">
                <section className="panel">
                  <div className="panel__head" style={{ flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                    <h2 style={{ marginBottom: 0 }}>Revenue, Expenses &amp; Cash Flow</h2>
                    <div className="chart-legend" aria-hidden="true">
                      <span><i className="chart-legend__dot" style={{ background: "#4f46e5" }} />Sales</span>
                      <span><i className="chart-legend__dot" style={{ background: palette.income }} />Cash</span>
                      <span><i className="chart-legend__dot" style={{ background: palette.expense }} />Expenses</span>
                    </div>
                  </div>
                  <div className="chart-wrap">
                    <ResponsiveContainer>
                      <BarChart data={bizView.summary.series} margin={{ left: -4, right: 8, top: 8, bottom: 2 }} barGap={4}>
                        <defs>
                          <linearGradient id="bizSalesGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#6366f1" />
                            <stop offset="100%" stopColor="#393185" />
                          </linearGradient>
                          <linearGradient id="bizCashGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#22c55e" />
                            <stop offset="100%" stopColor="#15803d" />
                          </linearGradient>
                          <linearGradient id="bizExpGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#f87171" />
                            <stop offset="100%" stopColor="#dc2626" />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke={palette.grid} strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="label" stroke={palette.axis} fontSize={11} tickLine={false} axisLine={false} />
                        <YAxis stroke={palette.axis} fontSize={11} width={48} tickLine={false} axisLine={false} tickFormatter={kfmt} />
                        <Tooltip cursor={{ fill: palette.cursor }} content={<ChartTooltip formatter={mf} />} />
                        <Bar dataKey="revenue" name="Sales" fill="url(#bizSalesGrad)" radius={[6, 6, 0, 0]} maxBarSize={20} isAnimationActive={false} />
                        <Bar dataKey="cash" name="Cash Collected" fill="url(#bizCashGrad)" radius={[6, 6, 0, 0]} maxBarSize={20} isAnimationActive={false} />
                        <Bar dataKey="expenses" name="Expenses" fill="url(#bizExpGrad)" radius={[6, 6, 0, 0]} maxBarSize={20} isAnimationActive={false} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                <section className="panel">
                  <h2>Payment Channels &amp; Receivables</h2>
                  {bizView.summary.byChannel.length === 0 ? (
                    <EmptyState icon="credit" title="No payments collected yet">Record a sale or repayment to see channel totals.</EmptyState>
                  ) : (
                    <ul className="aging-list">
                      {bizView.summary.byChannel.map((c) => (
                        <li key={c.channel} className="aging-row">
                          <div className="aging-row__top">
                            <span>{c.channel} ({c.count})</span>
                            <b>{mf(c.amountMinor)} <small>{c.pct}%</small></b>
                          </div>
                          <div className="aging-track" aria-hidden="true">
                            <div
                              className="aging-fill aging-fill--channel"
                              style={{ width: `${Math.max(4, Math.min(100, Number(c.pct) || 0))}%` }}
                            />
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  <h3 className="subhead">Credit &amp; Loan Aging</h3>
                  {(() => {
                    const totalAging = bizView.aging.reduce((acc, b) => acc + Math.max(0, b.minor || 0), 0);
                    return (
                      <ul className="aging-list">
                        {bizView.aging.map((b, idx) => {
                          const pct = totalAging > 0 ? Math.round((Math.max(0, b.minor || 0) / totalAging) * 100) : 0;
                          const labelLower = String(b.label || "").toLowerCase();
                          const fillTone =
                            labelLower.includes("60+") || labelLower.includes("90")
                              ? "d90"
                              : labelLower.includes("31") || labelLower.includes("60")
                                ? "d60"
                                : labelLower.includes("1–") || labelLower.includes("1-") || labelLower.includes("30")
                                  ? "d30"
                                  : idx === 0
                                    ? "current"
                                    : idx === 1
                                      ? "d30"
                                      : idx === 2
                                        ? "d60"
                                        : "d90";
                          return (
                            <li key={b.id} className="aging-row">
                              <div className="aging-row__top">
                                <span>{b.label} ({b.count})</span>
                                <b>{mf(b.minor)}{totalAging > 0 ? <small>{pct}%</small> : null}</b>
                              </div>
                              <div className="aging-track" aria-hidden="true">
                                <div
                                  className={`aging-fill aging-fill--${fillTone}`}
                                  style={{ width: `${b.minor > 0 ? Math.max(4, pct) : 0}%` }}
                                />
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    );
                  })()}
                </section>
              </div>
            </>
          )}

          {tab === "sales" && (
            <div className="two-col">
              <section className="panel">
                <h2>Record Sale</h2>
                <form className="tx-form" onSubmit={handleAddSale}>
                  <label>Item / service sold<input value={sTitle} onChange={(e) => setSTitle(e.target.value)} placeholder="e.g. 50GB Data Reseller Pack / Printer" required /></label>
                  <div className="tx-form__row">
                    <label>Quantity<input type="number" step="0.01" min="0.01" value={sQty} onChange={(e) => setSQty(e.target.value)} required /></label>
                    <label>Unit price<input type="number" step="0.01" min="0" value={sUnitPrice} onChange={(e) => setSUnitPrice(e.target.value)} required /></label>
                  </div>
                  <div className="tx-form__row">
                    <label>Cost / COGS (optional)<input type="number" step="0.01" min="0" value={sCost} onChange={(e) => setSCost(e.target.value)} placeholder="0" /></label>
                    <label>Date<input type="date" value={sDate} onChange={(e) => {
                      const nextDate = e.target.value;
                      setSDate(nextDate);
                      if (sDueDate && nextDate && sDueDate < nextDate) {
                        setSDueDate(nextDate);
                      }
                    }} required /></label>
                  </div>
                  <div className="field-with-action">
                    <div className="field-with-action__head">
                      <label htmlFor="sale-customer-select">
                        Customer {sPaidMode === "credit" ? "(required for credit)" : "(optional)"}
                      </label>
                      <button
                        type="button"
                        className="inline-add-link"
                        onClick={() => openQuickCustomer("sale")}
                      >
                        <Icon name={quickCustTarget === "sale" ? "x" : "plus"} size={13} />
                        {quickCustTarget === "sale" ? "Close" : "New customer"}
                      </button>
                    </div>
                    <Select
                      id="sale-customer-select"
                      value={sCustomerId}
                      onChange={(e) => setSCustomerId(e.target.value)}
                      required={sPaidMode === "credit"}
                      placeholder="Walk-in customer"
                      aria-label="Sale customer"
                    >
                      <option value="">Walk-in customer</option>
                      {bizView.custRows.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </Select>
                    {quickCustTarget === "sale" && (
                      <div className="quick-cust-box" role="region" aria-label="Quick add customer">
                        <div className="quick-cust-box__title">Add customer &amp; select for this sale</div>
                        <input
                          type="text"
                          placeholder="Customer name (required)"
                          aria-label="New customer name"
                          value={qcName}
                          onChange={(e) => { setQcName(e.target.value); setQcError(""); }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleQuickAddCustomer("sale");
                            }
                          }}
                        />
                        <div className="tx-form__row">
                          <input
                            type="tel"
                            placeholder="Phone (WhatsApp, optional)"
                            aria-label="New customer phone"
                            value={qcPhone}
                            onChange={(e) => setQcPhone(e.target.value)}
                          />
                          <input
                            type="email"
                            placeholder="Email (optional)"
                            aria-label="New customer email"
                            value={qcEmail}
                            onChange={(e) => setQcEmail(e.target.value)}
                          />
                        </div>
                        {qcError && <p className="form-error" role="alert">{qcError}</p>}
                        <div className="quick-cust-box__actions">
                          <button
                            type="button"
                            className="btn btn--ghost btn--small"
                            onClick={() => { setQuickCustTarget(null); setQcError(""); }}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="btn btn--primary btn--small"
                            disabled={qcBusy}
                            onClick={() => handleQuickAddCustomer("sale")}
                          >
                            {qcBusy ? "Saving…" : "Save & Select"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="tx-form__type">
                    {[["full", "Paid in full"], ["credit", "Part-paid / Credit"], ["split", "Split channels"]].map(([id, lbl]) => (
                      <button key={id} type="button" className={`chip ${sPaidMode === id ? "chip--active" : ""}`} onClick={() => setSPaidMode(id)}>
                        {lbl}
                      </button>
                    ))}
                  </div>

                  {sPaidMode === "full" && (
                    <label>Payment channel
                      <Select value={sChannel} onChange={(e) => setSChannel(e.target.value)} aria-label="Payment channel">
                        {bizView.channels.map((c) => <option key={c} value={c}>{c}</option>)}
                      </Select>
                    </label>
                  )}

                  {sPaidMode === "credit" && (
                    <div className="tx-form__row">
                      <label>Amount paid now<input type="number" step="0.01" min="0" value={sPaidAmount} onChange={(e) => setSPaidAmount(e.target.value)} placeholder="0" /></label>
                      <label>Balance due date<input type="date" value={sDueDate} min={sDate || undefined} onChange={(e) => { setSDueDate(e.target.value); setSFormError(""); }} onInvalid={(e) => { if (sDueDate && sDate && sDueDate < sDate) { e.preventDefault(); setSFormError("The due date cannot be earlier than the transaction date. Please select the transaction date or a future date."); } }} required /></label>
                    </div>
                  )}

                  {sPaidMode === "split" && (
                    <div className="split-box">
                      {splitRows.map((row, idx) => (
                        <div key={idx} className="tx-form__row" style={{ marginBottom: 8 }}>
                          <Select
                            value={row.channel}
                            onChange={(e) => setSplitRows((prev) => prev.map((r, i) => (i === idx ? { ...r, channel: e.target.value } : r)))}
                            aria-label={`Split payment channel ${idx + 1}`}
                          >
                            {bizView.channels.map((c) => <option key={c} value={c}>{c}</option>)}
                          </Select>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="Amount"
                            value={row.amount}
                            onChange={(e) => setSplitRows((prev) => prev.map((r, i) => (i === idx ? { ...r, amount: e.target.value } : r)))}
                          />
                        </div>
                      ))}
                      <button
                        type="button"
                        className="btn btn--ghost btn--small"
                        onClick={() => setSplitRows((p) => [...p, { channel: "POS", amount: "" }])}
                      >
                        + Add split channel
                      </button>
                    </div>
                  )}

                  {sFormError && <p className="form-error" role="alert">{sFormError}</p>}
                  <button className="btn btn--primary" type="submit" disabled={saleBusy}>
                    {saleBusy ? "Saving…" : "Save Sale"}
                  </button>
                </form>
              </section>

              <section className="panel">
                <div className="panel__head" style={{ flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                  <h2 style={{ margin: 0 }}>Sales Ledger · {period.label} ({bizView.salesRows.length})</h2>
                  <strong className="text-pos" style={{ fontVariantNumeric: "tabular-nums" }}>
                    {mf(bizView.summary.revenue)}
                  </strong>
                </div>
                {bizView.salesRows.length === 0 ? (
                  <EmptyState
                    icon="business"
                    title={bizView.allSalesCount > 0 ? `No sales in ${period.label}` : "No sales recorded yet"}
                    action={
                      bizView.allSalesCount > 0 && periodId !== "all_time" ? (
                        <button type="button" className="btn btn--ghost btn--small" onClick={() => setPeriodId("all_time")}>
                          View all time ({bizView.allSalesCount})
                        </button>
                      ) : null
                    }
                  >
                    {bizView.allSalesCount > 0
                      ? `Switch to All time or another period to inspect your ${bizView.allSalesCount} recorded sale(s).`
                      : "Log cash, transfer, POS, or credit sales on the left."}
                  </EmptyState>
                ) : (
                  <ul className="ledger-list">
                    {bizView.salesRows.map((s) => (
                      <li
                        key={s.id}
                        className={`ledger-row ledger-row--styled ${s.status === "cancelled" ? "ledger-row--cancelled" : s.status === "paid" ? "ledger-row--income" : "ledger-row--loan"}`}
                      >
                        <span
                          className={`tx-avatar tx-avatar--${s.status === "cancelled" ? "transfer" : s.status === "paid" ? "income" : "loan"}`}
                          aria-hidden="true"
                        >
                          <Icon name={s.status === "paid" ? "arrowDown" : s.status === "cancelled" ? "x" : "credit"} size={17} stroke={2.1} />
                        </span>
                        <div className="ledger-row__main">
                          <strong>{s.title}</strong>
                          <span className="muted-text">
                            {new Date(s.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })} · Qty {s.quantity} · {s.reference}
                            {s.customerId && (
                              <>
                                {" · "}
                                <Link to={`/business/${activeBusiness.id}/customers/${s.customerId}`} className="link-inline">
                                  {bizView.custRows.find((c) => c.id === s.customerId)?.name || "Customer"}
                                </Link>
                              </>
                            )}
                          </span>
                        </div>
                        <div className="ledger-row__right">
                          <span className={`status-text status-text--${s.status === "paid" ? "ok" : s.status === "cancelled" ? "over" : "warn"}`}>
                            {s.status}
                          </span>
                          <b>{mf(s.totalMinor)}</b>
                          {s.balanceMinor > 0 && <small className="text-neg">Bal: {mf(s.balanceMinor)}</small>}
                          {!s.cancelled && (
                            <button
                              type="button"
                              className="btn btn--ghost btn--small"
                              onClick={async () => {
                                try {
                                  await cancelSale(activeBusiness, s.id, "Cancelled from ledger");
                                  toast.info("Sale cancelled");
                                } catch (err) {
                                  toast.error(err.message);
                                }
                              }}
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}

          {tab === "expenses" && (
            <div className="two-col">
              <section className="panel">
                <h2>Record Business Expense</h2>
                {bizView.dueRec.length > 0 && (
                  <div className="nl-box" style={{ marginBottom: 14 }}>
                    <strong className="nl-box__title">{bizView.dueRec.length} recurring expense(s) due</strong>
                    {bizView.dueRec.map((d) => (
                      <div key={d.template.id} className="nl-box__preview">
                        <span>{d.template.title} ({mf(d.template.amountMinor)})</span>
                        <button
                          type="button"
                          className="btn btn--secondary btn--small"
                          onClick={async () => {
                            await recordRecurringDue(activeBusiness, d);
                            toast.success(`Logged ${d.template.title}`);
                          }}
                        >
                          Log now
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <form className="tx-form" onSubmit={handleAddExpense}>
                  <label>Description<input value={eTitle} onChange={(e) => setETitle(e.target.value)} placeholder="e.g. Shop rent, Diesel, Staff wages" required /></label>
                  <div className="tx-form__row">
                    <label>Amount<input type="number" step="0.01" min="0" value={eAmt} onChange={(e) => setEAmt(e.target.value)} required /></label>
                    <label>Date<input type="date" value={eDate} onChange={(e) => setEDate(e.target.value)} required /></label>
                  </div>
                  <div className="tx-form__row">
                    <label>Category
                      <Select
                        value={eCatId}
                        onChange={(e) => setECatId(e.target.value)}
                        searchable={bizView.bizCats.filter((c) => c.type === "expense").length > 5}
                        searchPlaceholder="Search categories…"
                        actions={[
                          {
                            label: "Create new category",
                            icon: "plus",
                            accent: true,
                            onClick: () => setCreatingCat(true),
                          },
                          {
                            label: "Manage categories",
                            icon: "settings",
                            onClick: () => navigate("/categories"),
                          },
                        ]}
                        aria-label="Business expense category"
                      >
                        <option value="">Uncategorised</option>
                        {bizView.bizCats.filter((c) => c.type === "expense").map((c) => (
                          <option key={c.id} value={c.id} data-color={c.color}>{c.name}</option>
                        ))}
                      </Select>
                    </label>
                    <label>Channel
                      <Select value={eChannel} onChange={(e) => setEChannel(e.target.value)} aria-label="Business expense channel">
                        {bizView.channels.map((c) => <option key={c} value={c}>{c}</option>)}
                      </Select>
                    </label>
                  </div>
                  <div className="tx-form__row">
                    <label>Supplier (optional)<input value={eSupplier} onChange={(e) => setESupplier(e.target.value)} /></label>
                    <label>Recurring
                      <Select value={eRecurring} onChange={(e) => setERecurring(e.target.value)} aria-label="Recurring schedule">
                        <option value="none">One-time</option>
                        <option value="weekly">Weekly</option>
                        <option value="monthly">Monthly</option>
                        <option value="yearly">Yearly</option>
                      </Select>
                    </label>
                  </div>
                  <button className="btn btn--primary" type="submit" disabled={expBusy}>
                    {expBusy ? "Saving…" : "Save Business Expense"}
                  </button>
                </form>
              </section>

              <section className="panel">
                <div className="panel__head" style={{ flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                  <h2 style={{ margin: 0 }}>Expense History · {period.label} ({bizView.expenseRows.length})</h2>
                  <strong className="text-neg" style={{ fontVariantNumeric: "tabular-nums" }}>
                    -{mf(bizView.summary.expenses)}
                  </strong>
                </div>
                {bizView.expenseRows.length === 0 ? (
                  <EmptyState
                    icon="transactions"
                    title={bizView.allExpensesCount > 0 ? `No expenses in ${period.label}` : "No business expenses yet"}
                    action={
                      bizView.allExpensesCount > 0 && periodId !== "all_time" ? (
                        <button type="button" className="btn btn--ghost btn--small" onClick={() => setPeriodId("all_time")}>
                          View all time ({bizView.allExpensesCount})
                        </button>
                      ) : null
                    }
                  >
                    {bizView.allExpensesCount > 0
                      ? `Switch to All time or another period to view all ${bizView.allExpensesCount} recorded business expense(s).`
                      : "Record rent, inventory, utilities, or logistics costs."}
                  </EmptyState>
                ) : (
                  <ul className="ledger-list">
                    {bizView.expenseRows.map((ex) => (
                      <li key={ex.id} className="ledger-row ledger-row--styled ledger-row--expense">
                        <span className="tx-avatar tx-avatar--expense" aria-hidden="true">
                          <Icon name="arrowUp" size={17} stroke={2.1} />
                        </span>
                        <div className="ledger-row__main">
                          <strong>{ex.title}</strong>
                          <span className="muted-text">
                            {new Date(ex.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })} · {ex.channel || "Cash"}
                            {ex.supplier ? ` · ${ex.supplier}` : ""}
                            {ex.recurring && ex.recurring !== "none" ? ` · Repeats ${ex.recurring}` : ""}
                          </span>
                        </div>
                        <div className="ledger-row__right">
                          <b className="text-neg">-{mf(ex.amountMinor)}</b>
                          <button
                            type="button"
                            className="btn btn--ghost btn--small btn--danger"
                            onClick={() => setConfirmDeleteExpense(ex)}
                            aria-label={`Delete ${ex.title}`}
                          >
                            <Icon name="trash" size={13} /> Delete
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}

          {tab === "customers" && (
            <CustomerDirectoryPanel
              business={activeBusiness}
              custRows={bizView.custRows}
              summary={bizView.custSummary}
              onAddCustomer={(input) => addCustomer(activeBusiness, input)}
              onImportCustomers={(batch) => importCustomersBatch(activeBusiness, batch)}
            />
          )}

          {tab === "credit" && (
            <>
              <div className="two-col two-col--even">
                <section className="panel">
                  <h2>Add Customer</h2>
                  <form className="tx-form" onSubmit={handleAddCustomer}>
                    <label>Customer name<input value={cName} onChange={(e) => setCName(e.target.value)} placeholder="Full or business name" required /></label>
                    <div className="tx-form__row">
                      <label>Phone (WhatsApp)<input value={cPhone} onChange={(e) => setCPhone(e.target.value)} placeholder="+2348012345678" /></label>
                      <label>Email<input type="email" value={cEmail} onChange={(e) => setCEmail(e.target.value)} /></label>
                    </div>
                    <label>Address / Notes<input value={cAddress} onChange={(e) => setCAddress(e.target.value)} /></label>
                    <button className="btn btn--primary" type="submit" disabled={custBusy}>
                      {custBusy ? "Saving…" : "Save Customer"}
                    </button>
                  </form>
                </section>

                <section className="panel">
                  <h2>Issue Cash Loan / Credit Facility</h2>
                  <form className="tx-form" onSubmit={handleAddLoan}>
                    <div className="field-with-action">
                      <div className="field-with-action__head">
                        <label htmlFor="loan-customer-select">Customer</label>
                        <button
                          type="button"
                          className="inline-add-link"
                          onClick={() => openQuickCustomer("loan")}
                        >
                          <Icon name={quickCustTarget === "loan" ? "x" : "plus"} size={13} />
                          {quickCustTarget === "loan" ? "Close" : "New customer"}
                        </button>
                      </div>
                      <Select
                        id="loan-customer-select"
                        value={lCustId}
                        onChange={(e) => setLCustId(e.target.value)}
                        required
                        placeholder="Choose customer…"
                        aria-label="Loan customer"
                      >
                        <option value="">Choose customer…</option>
                        {bizView.custRows.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </Select>
                      {quickCustTarget === "loan" && (
                        <div className="quick-cust-box" role="region" aria-label="Quick add customer">
                          <div className="quick-cust-box__title">Add customer &amp; select for this loan</div>
                          <input
                            type="text"
                            placeholder="Customer name (required)"
                            aria-label="New customer name"
                            value={qcName}
                            onChange={(e) => { setQcName(e.target.value); setQcError(""); }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleQuickAddCustomer("loan");
                              }
                            }}
                          />
                          <div className="tx-form__row">
                            <input
                              type="tel"
                              placeholder="Phone (WhatsApp, optional)"
                              aria-label="New customer phone"
                              value={qcPhone}
                              onChange={(e) => setQcPhone(e.target.value)}
                            />
                            <input
                              type="email"
                              placeholder="Email (optional)"
                              aria-label="New customer email"
                              value={qcEmail}
                              onChange={(e) => setQcEmail(e.target.value)}
                            />
                          </div>
                          {qcError && <p className="form-error" role="alert">{qcError}</p>}
                          <div className="quick-cust-box__actions">
                            <button
                              type="button"
                              className="btn btn--ghost btn--small"
                              onClick={() => { setQuickCustTarget(null); setQcError(""); }}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="btn btn--primary btn--small"
                              disabled={qcBusy}
                              onClick={() => handleQuickAddCustomer("loan")}
                            >
                              {qcBusy ? "Saving…" : "Save & Select"}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="tx-form__row">
                      <label>Principal amount<input type="number" step="0.01" min="0" value={lPrincipal} onChange={(e) => setLPrincipal(e.target.value)} required /></label>
                      <label>Flat interest (%)<input type="number" step="0.1" min="0" value={lRate} onChange={(e) => setLRate(e.target.value)} /></label>
                    </div>
                    <div className="tx-form__row">
                      <label>Loan date<input type="date" value={lIssuedDate} onChange={(e) => {
                        const nextIssued = e.target.value;
                        setLIssuedDate(nextIssued);
                        if (lDueDate && nextIssued && lDueDate < nextIssued) {
                          setLDueDate(nextIssued);
                        }
                      }} required /></label>
                      <label>Repayment due date<input type="date" value={lDueDate} min={lIssuedDate || undefined} onChange={(e) => { setLDueDate(e.target.value); setLFormError(""); }} onInvalid={(e) => { if (lDueDate && lIssuedDate && lDueDate < lIssuedDate) { e.preventDefault(); setLFormError("The due date cannot be earlier than the transaction date. Please select the transaction date or a future date."); } }} required /></label>
                    </div>
                    <div className="tx-form__row">
                      <label>Schedule
                        <Select value={lFreq} onChange={(e) => setLFreq(e.target.value)} aria-label="Loan repayment schedule">
                          <option value="one_time">One-time</option>
                          <option value="weekly">Weekly</option>
                          <option value="monthly">Monthly</option>
                        </Select>
                      </label>
                      <label>Notes (optional)<input value={lNotes} onChange={(e) => setLNotes(e.target.value)} placeholder="Purpose or terms" /></label>
                    </div>
                    {lFreq !== "one_time" && (
                      <label>Number of instalments<input type="number" min="2" value={lInstallments} onChange={(e) => setLInstallments(e.target.value)} /></label>
                    )}
                    {lFormError && <p className="form-error" role="alert">{lFormError}</p>}
                    <button className="btn btn--primary" type="submit" disabled={loanBusy}>
                      {loanBusy ? "Recording…" : "Record Cash Loan"}
                    </button>
                  </form>
                </section>
              </div>

              <section className="panel" style={{ marginTop: 24 }}>
                <h2>Credit Sales &amp; Loans ({bizView.obRows.length})</h2>
                {bizView.obRows.length === 0 ? (
                  <EmptyState icon="credit" title="No active credit or loans">Part-paid credit sales and cash loans appear here with repayment tracking.</EmptyState>
                ) : (
                  <div className="ob-list">
                    {bizView.obRows.map((ob) => (
                      <article
                        key={ob.id}
                        className={`ob-card ${ob.status === "overdue" ? "ob-card--overdue" : ob.status === "paid" ? "ob-card--paid" : ob.kind === "cash_loan" ? "ob-card--loan" : "ob-card--credit"}`}
                      >
                        <div className="ob-card__head">
                          <div>
                            <strong>
                              {ob.customer ? (
                                <Link to={`/business/${activeBusiness.id}/customers/${ob.customer.id}`} className="link-inline">
                                  {ob.customer.name}
                                </Link>
                              ) : (
                                "Customer"
                              )}{" "}
                              — {ob.kind === "cash_loan" ? "Cash Loan" : `Credit Sale (${ob.sale?.title || ""})`}
                            </strong>
                            <span className="muted-text">
                              Issued {new Date(ob.issuedDate).toLocaleDateString()} · Due {new Date(ob.dueDate).toLocaleDateString()}
                            </span>
                          </div>
                          <span className={`status-text status-text--${ob.status === "paid" ? "ok" : ob.status === "overdue" || ob.status === "cancelled" ? "over" : "warn"}`}>
                            {ob.label}
                          </span>
                        </div>

                        <div className="ob-card__nums">
                          <span>Total due: <b>{mf(ob.totalDueMinor)}</b></span>
                          <span>Repaid: <b>{mf(ob.repaidMinor)}</b></span>
                          <span>Outstanding: <b className={ob.outstandingMinor > 0 ? "text-neg" : ""}>{mf(ob.outstandingMinor)}</b></span>
                        </div>

                        {ob.status !== "paid" && ob.status !== "cancelled" && (
                          <div className="ob-card__actions">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder="Repay amount"
                              value={repayAmt[ob.id] || ""}
                              onChange={(e) => setRepayAmt((p) => ({ ...p, [ob.id]: e.target.value }))}
                            />
                            <Select
                              value={repayChan[ob.id] || "Cash"}
                              onChange={(e) => setRepayChan((p) => ({ ...p, [ob.id]: e.target.value }))}
                              aria-label="Repayment channel"
                            >
                              {bizView.channels.map((c) => <option key={c} value={c}>{c}</option>)}
                            </Select>
                            <button
                              type="button"
                              className="btn btn--primary btn--small"
                              disabled={repayBusyId === ob.id}
                              onClick={() => handleRepay(ob)}
                            >
                              {repayBusyId === ob.id ? "Saving…" : "Record Repayment"}
                            </button>
                            <button
                              type="button"
                              className="btn btn--ghost btn--small"
                              onClick={() => setRepayAmt((p) => ({ ...p, [ob.id]: String(ob.outstandingMinor / 100) }))}
                            >
                              Fill Full
                            </button>
                            <button type="button" className="btn btn--ghost btn--small" onClick={() => openReminder(ob)}>
                              <Icon name="whatsapp" size={14} /> Reminder
                            </button>
                            {ob.repaidMinor === 0 && (
                              <button
                                type="button"
                                className="btn btn--ghost btn--small"
                                onClick={async () => {
                                  try {
                                    await cancelObligation(activeBusiness, ob.id, "Cancelled by owner");
                                    toast.info("Obligation cancelled");
                                  } catch (err) {
                                    toast.error(err.message);
                                  }
                                }}
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        )}

                        {ob.payments.length > 0 && (
                          <div className="ob-payments">
                            {ob.payments.map((p) => {
                              const isRev = Boolean(p.reversalOf) || ob.payments.some((x) => x.reversalOf === p.id);
                              return (
                                <div key={p.id} className={`ob-payment-row ob-payment-row--income${isRev ? " ob-payment-row--reversed" : ""}`}>
                                  <span className={`tx-avatar tx-avatar--sm tx-avatar--${isRev ? "transfer" : "income"}`} aria-hidden="true">
                                    <Icon name="check" size={14} stroke={2.2} />
                                  </span>
                                  <div className="ob-payment-row__main">
                                    <strong>Payment received</strong>
                                    <span className="ob-payment-row__meta">
                                      {new Date(p.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })} · {p.channel || "Cash"} · {p.reference}
                                      {p.reversalOf ? " · Reversal entry" : isRev ? " · Reversed" : ""}
                                    </span>
                                  </div>
                                  <div className="ob-payment-row__right">
                                    <b className="tabular-nums">+{mf(p.amountMinor)}</b>
                                  {!p.reversalOf && !ob.payments.some((x) => x.reversalOf === p.id) && (
                                    <button
                                      type="button"
                                      className="btn btn--ghost btn--small"
                                      onClick={async () => {
                                        try {
                                          await reversePayment(activeBusiness, p.id, "Reversed from ledger");
                                          toast.info(`Reversed ${p.reference}`);
                                        } catch (err) {
                                          toast.error(err.message);
                                        }
                                      }}
                                    >
                                      Reverse
                                    </button>
                                  )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <div className="two-col" style={{ marginTop: 24 }}>
                <section className="panel">
                  <h2>Record Business Loan Received</h2>
                  <p className="muted" style={{ marginTop: 2, marginBottom: 12 }}>
                    Funds borrowed for {activeBusiness.name} increase business cash &amp; loan liability — not sales revenue.
                  </p>
                  <form
                    className="tx-form"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!bLender.trim() || !bPrincipal || bBusy) return;
                      setBBusy(true);
                      try {
                        const pMinor = parseMoney(bPrincipal);
                        if (!Number.isSafeInteger(pMinor) || pMinor <= 0) {
                          throw new Error("Enter a principal amount above 0.");
                        }
                        const iMinor = parseMoney(bInterest || "0");
                        const fMinor = parseMoney(bFee || "0");
                        const safeIMinor = Number.isSafeInteger(iMinor) && iMinor > 0 ? iMinor : 0;
                        const safeFMinor = Number.isSafeInteger(fMinor) && fMinor > 0 ? fMinor : 0;
                        const interestRate = safeIMinor > 0 ? Number(((safeIMinor / pMinor) * 100).toFixed(6)) : 0;
                        await addPersonalObligation({
                          kind: "borrowed",
                          workspaceId: activeBusiness.id,
                          counterparty: bLender.trim(),
                          phone: bPhone.trim() || null,
                          email: bEmail.trim() || null,
                          principalMinor: pMinor,
                          interestRate,
                          feeMinor: safeFMinor,
                          dueDate: inputDateToISO(bDueDate || todayInput()),
                          notes: bNotes.trim() || null,
                        });
                        setBLender("");
                        setBPhone("");
                        setBEmail("");
                        setBPrincipal("");
                        setBInterest("0");
                        setBFee("0");
                        setBNotes("");
                        toast.success("Business loan liability recorded");
                      } catch (err) {
                        toast.error(err.message);
                      } finally {
                        setBBusy(false);
                      }
                    }}
                  >
                    <label>
                      Lender Name
                      <input value={bLender} onChange={(e) => setBLender(e.target.value)} placeholder="Bank, investor, or supplier" required />
                    </label>
                    <div className="tx-form__row">
                      <label>Phone (optional)<input value={bPhone} onChange={(e) => setBPhone(e.target.value)} placeholder="080..." /></label>
                      <label>Email (optional)<input type="email" value={bEmail} onChange={(e) => setBEmail(e.target.value)} /></label>
                    </div>
                    <div className="tx-form__row" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
                      <label>Principal<input type="number" step="0.01" min="0.01" value={bPrincipal} onChange={(e) => setBPrincipal(e.target.value)} required /></label>
                      <label>Interest<input type="number" step="0.01" min="0" value={bInterest} onChange={(e) => setBInterest(e.target.value)} /></label>
                      <label>Fee<input type="number" step="0.01" min="0" value={bFee} onChange={(e) => setBFee(e.target.value)} /></label>
                    </div>
                    <div className="tx-form__row">
                      <label>Due Date<input type="date" value={bDueDate} onChange={(e) => setBDueDate(e.target.value)} required /></label>
                      <label>Notes<input value={bNotes} onChange={(e) => setBNotes(e.target.value)} placeholder="Working capital facility" /></label>
                    </div>
                    <button type="submit" className="btn btn--primary" disabled={bBusy}>
                      {bBusy ? "Saving…" : "Record Loan Received"}
                    </button>
                  </form>
                </section>

                <section className="panel">
                  <div className="panel__head" style={{ marginBottom: 12 }}>
                    <h2 style={{ margin: 0 }}>
                      Business Loans Owed ({bizView.summary.liabilities?.borrowedCount || 0})
                    </h2>
                    <strong className={(bizView.summary.liabilities?.borrowedOutstandingMinor || 0) > 0 ? "text-neg tabular-nums" : "tabular-nums"}>
                      {mf(bizView.summary.liabilities?.borrowedOutstandingMinor || 0)}
                    </strong>
                  </div>
                  {!(bizView.summary.liabilities?.items?.length) ? (
                    <EmptyState icon="wallet" title="No active business loans">
                      Loans received for this business appear here with separate principal &amp; interest repayments.
                    </EmptyState>
                  ) : (
                    <div className="ob-list">
                      {bizView.summary.liabilities.items.map((st) => {
                        const sp = bRepaySplit[st.id] || { p: "", i: "", f: "", channel: bizView.channels[0] || "Bank transfer" };
                        return (
                          <article key={st.id} className="ob-card">
                            <div className="ob-card__head">
                              <div>
                                <strong>{st.counterparty}</strong>
                                <span className="muted-text">
                                  Due {new Date(st.dueDate).toLocaleDateString()} · {st.label}
                                </span>
                              </div>
                              <strong className={st.outstandingMinor > 0 ? "text-neg tabular-nums" : "tabular-nums"}>
                                {mf(st.outstandingMinor)}
                              </strong>
                            </div>
                            <div className="ob-card__nums">
                              <span>Principal left: <b>{mf(st.principalOutstandingMinor)}</b></span>
                              <span>Charges left: <b>{mf((st.interestOutstandingMinor || 0) + (st.feeOutstandingMinor || 0))}</b></span>
                            </div>
                            {st.outstandingMinor > 0 && (
                              <div className="ob-card__actions" style={{ flexWrap: "wrap" }}>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  placeholder="Principal"
                                  aria-label={`Principal repayment for ${st.counterparty}`}
                                  value={sp.p}
                                  onChange={(e) => setBRepaySplit((prev) => ({ ...prev, [st.id]: { ...sp, p: e.target.value } }))}
                                />
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  placeholder="Interest"
                                  aria-label={`Interest expense for ${st.counterparty}`}
                                  value={sp.i}
                                  onChange={(e) => setBRepaySplit((prev) => ({ ...prev, [st.id]: { ...sp, i: e.target.value } }))}
                                />
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  placeholder="Fee"
                                  aria-label={`Loan fee for ${st.counterparty}`}
                                  value={sp.f}
                                  onChange={(e) => setBRepaySplit((prev) => ({ ...prev, [st.id]: { ...sp, f: e.target.value } }))}
                                />
                                <Select
                                  value={sp.channel}
                                  onChange={(e) => setBRepaySplit((prev) => ({ ...prev, [st.id]: { ...sp, channel: e.target.value } }))}
                                  aria-label="Business loan repayment channel"
                                >
                                  {bizView.channels.map((c) => <option key={c} value={c}>{c}</option>)}
                                </Select>
                                <button
                                  type="button"
                                  className="btn btn--primary btn--small"
                                  disabled={repayBusyId === st.id}
                                  onClick={async () => {
                                    const pMinor = parseMoney(sp.p || "0") || 0;
                                    const iMinor = parseMoney(sp.i || "0") || 0;
                                    const fMinor = parseMoney(sp.f || "0") || 0;
                                    const tot = pMinor + iMinor + fMinor;
                                    if (tot <= 0) return toast.error("Enter principal, interest, or fee above 0.");
                                    setRepayBusyId(st.id);
                                    try {
                                      await recordPersonalRepayment({
                                        obligationId: st.id,
                                        amountMinor: tot,
                                        principalMinor: pMinor,
                                        interestMinor: iMinor,
                                        feeMinor: fMinor,
                                        channel: sp.channel,
                                        date: new Date().toISOString(),
                                      });
                                      setBRepaySplit((prev) => ({ ...prev, [st.id]: { ...sp, p: "", i: "", f: "" } }));
                                      toast.success("Business loan repayment recorded");
                                    } catch (err) {
                                      toast.error(err.message);
                                    } finally {
                                      setRepayBusyId(null);
                                    }
                                  }}
                                >
                                  {repayBusyId === st.id ? "Saving…" : "Record Split Repayment"}
                                </button>
                              </div>
                            )}
                            {st.repayments?.length > 0 && (
                              <div className="ob-payments">
                                {st.repayments.map((rp) => {
                                  const isRev = Boolean(rp.reversalOf) || st.repayments.some((x) => x.reversalOf === rp.id);
                                  return (
                                    <div key={rp.id} className={`ob-payment-row ob-payment-row--repayment${isRev ? " ob-payment-row--reversed" : ""}`}>
                                      <span className={`tx-avatar tx-avatar--sm tx-avatar--${isRev ? "transfer" : "repayment"}`} aria-hidden="true">
                                        <Icon name="check" size={14} stroke={2.2} />
                                      </span>
                                      <div className="ob-payment-row__main">
                                        <strong>Split repayment</strong>
                                        <span className="ob-payment-row__meta">
                                          {new Date(rp.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })} · {rp.channel || "Transfer"} · {rp.reference}
                                          {rp.reversalOf ? " · Reversal entry" : isRev ? " · Reversed" : ""}
                                        </span>
                                      </div>
                                      <div className="ob-payment-row__right">
                                        <b className="tabular-nums">{mf(rp.amountMinor)}</b>
                                      {!rp.reversalOf && !st.repayments.some((x) => x.reversalOf === rp.id) && (
                                        <button
                                          type="button"
                                          className="btn btn--ghost btn--small"
                                          onClick={async () => {
                                            try {
                                              await reversePersonalRepayment(rp.id, "Reversed from business credit tab");
                                              toast.info(`Reversed ${rp.reference}`);
                                            } catch (err) {
                                              toast.error(err.message);
                                            }
                                          }}
                                        >
                                          Reverse
                                        </button>
                                      )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            </>
          )}
          {tab === "profile" && (
            <BusinessProfileTemplates
              business={activeBusiness}
              onSave={updateBusiness}
            />
          )}
        </>
      )}

      {reminderPreview && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Payment reminder preview" onClick={() => setReminderPreview(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__head">
              <div>
                <p className="eyebrow">Owner review required · {activeBusiness.name}</p>
                <h2 style={{ margin: 0 }}>Payment Reminder Preview</h2>
              </div>
              <button type="button" className="btn btn--ghost btn--small" aria-label="Close reminder preview" onClick={() => setReminderPreview(null)}>
                <Icon name="x" size={16} />
              </button>
            </div>
            <div className="tx-form">
              <label>
                Payment details (optional)
                <input
                  value={reminderPreview.instructions}
                  onChange={(e) => updateReminderInstructions(e.target.value)}
                  placeholder="e.g. Moniepoint 6497468351 (Datame Stores)"
                />
              </label>
              <label>
                Message preview
                <textarea
                  className="reminder-textarea"
                  rows={5}
                  value={reminderPreview.text}
                  onChange={(e) =>
                    setReminderPreview((p) => ({
                      ...p,
                      text: e.target.value,
                      templateErrors: [],
                    }))
                  }
                />
              </label>
            </div>

            {!reminderValidation.ok && (
              <div className="tpl-alert tpl-alert--error" role="alert">
                <Icon name="alert" size={16} />
                <span>{reminderValidation.errors[0]}</span>
              </div>
            )}

            {!reminderPreview.ob.customer?.phone && (
              <p className="muted-text" style={{ margin: 0 }}>
                Customer has no phone number on file — add a WhatsApp number or copy the message manually.
              </p>
            )}

            <div className="modal-card__foot" style={{ gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn--ghost btn--small"
                disabled={!reminderValidation.ok}
                onClick={async () => {
                  if (!reminderValidation.ok) return;
                  try {
                    await navigator.clipboard.writeText(reminderPreview.text);
                    toast.success("Reminder copied to clipboard");
                  } catch {
                    toast.error("Copy failed — copy the text manually.");
                  }
                }}
              >
                Copy Message
              </button>
              {reminderWaUrl ? (
                <a
                  href={reminderWaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn--primary btn--small"
                  onClick={() =>
                    logReminder({
                      businessId: activeBusiness.id,
                      obligationId: reminderPreview.ob.id,
                      customerId: reminderPreview.ob.customerId,
                      kind: reminderPreview.kind,
                      channel: "whatsapp",
                      message: reminderPreview.text,
                    })
                  }
                >
                  <Icon name="whatsapp" size={14} /> Open in WhatsApp
                </a>
              ) : (
                <button
                  type="button"
                  className="btn btn--primary btn--small"
                  disabled
                  title={
                    !reminderValidation.ok
                      ? reminderValidation.errors[0]
                      : "Add a customer WhatsApp phone number to send via WhatsApp"
                  }
                >
                  <Icon name="whatsapp" size={14} /> Open in WhatsApp
                </button>
              )}
              {reminderMailUrl && (
                <a
                  href={reminderMailUrl}
                  className="btn btn--ghost btn--small"
                  onClick={() =>
                    logReminder({
                      businessId: activeBusiness.id,
                      obligationId: reminderPreview.ob.id,
                      customerId: reminderPreview.ob.customerId,
                      kind: reminderPreview.kind,
                      channel: "email",
                      message: reminderPreview.text,
                    })
                  }
                >
                  Open Email
                </a>
              )}
              <button
                type="button"
                className="btn btn--ghost btn--small"
                disabled={!reminderValidation.ok}
                onClick={async () => {
                  if (!reminderValidation.ok) return;
                  await logReminder({
                    businessId: activeBusiness.id,
                    obligationId: reminderPreview.ob.id,
                    customerId: reminderPreview.ob.customerId,
                    kind: reminderPreview.kind,
                    channel: "manual",
                    message: reminderPreview.text,
                  });
                  toast.success("Reminder logged to history");
                  setReminderPreview(null);
                }}
              >
                Log Only
              </button>
            </div>
          </div>
        </div>
      )}
      <InlineCategoryModal
        open={creatingCat && Boolean(activeBusiness)}
        defaultType="expense"
        lockType
        businessId={activeBusiness?.id || null}
        workspaceLabel={activeBusiness?.name || "Business"}
        onClose={() => setCreatingCat(false)}
        onCreated={(created) => {
          setECatId(created.id);
        }}
      />
      {confirmDeleteExpense && activeBusiness && (
        <div
          className="modal-backdrop modal-backdrop--sheet-mobile"
          role="dialog"
          aria-modal="true"
          aria-label="Delete business expense"
          onClick={() => !deleteExpBusy && setConfirmDeleteExpense(null)}
        >
          <div className="modal-card modal-card--compact" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__head">
              <div>
                <p className="eyebrow">{activeBusiness.name} · Business expense</p>
                <h2 style={{ margin: 0 }}>Delete &ldquo;{confirmDeleteExpense.title}&rdquo;?</h2>
              </div>
              <button
                type="button"
                className="btn btn--ghost btn--small"
                aria-label="Close delete confirmation"
                disabled={deleteExpBusy}
                onClick={() => setConfirmDeleteExpense(null)}
              >
                <Icon name="x" size={16} />
              </button>
            </div>
            <p className="modal-card__lead">
              Amount: <b>-{mf(confirmDeleteExpense.amountMinor)}</b> on{" "}
              {new Date(confirmDeleteExpense.date).toLocaleDateString()}. This removes the expense from{" "}
              {activeBusiness.name} and updates your totals across all synced devices.
            </p>
            <div className="modal-card__foot">
              <button
                type="button"
                className="btn btn--ghost"
                disabled={deleteExpBusy}
                onClick={() => setConfirmDeleteExpense(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn--danger-solid"
                disabled={deleteExpBusy}
                onClick={async () => {
                  if (deleteExpBusy) return;
                  setDeleteExpBusy(true);
                  try {
                    const target = confirmDeleteExpense;
                    await deleteBusinessExpense(activeBusiness, target.id);
                    setConfirmDeleteExpense(null);
                    toast.success(`Deleted expense "${target.title}"`);
                  } catch (err) {
                    toast.error(err.message || "Could not delete expense.");
                  } finally {
                    setDeleteExpBusy(false);
                  }
                }}
              >
                <Icon name="trash" size={14} />
                {deleteExpBusy ? "Deleting..." : "Delete expense"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function yyyymmdd(iso) {
  return new Date(iso).getTime() || 0;
}
