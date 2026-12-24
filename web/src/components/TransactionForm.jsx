import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { parseQuickEntry } from "../lib/ai/parse.js";
import { suggestCategory } from "../lib/ai/categorize.js";
import { inputDateToISO, toInputDate } from "../lib/dates.js";
import { useData } from "../lib/store.jsx";
import {
  CLASSIFICATION_META,
  detectTransactionIntent,
  isSystemCategory,
  resolveTxClassification,
} from "../../../shared/classification.js";
import Select from "./Select.jsx";
import InlineCategoryModal from "./InlineCategoryModal.jsx";

const INCOME_CLASSIFICATIONS = [
  "operating_income",
  "loan_received",
  "owner_capital",
  "receivable_collection",
  "financing_inflow",
  "opening_balance",
];

const EXPENSE_CLASSIFICATIONS = [
  "operating_expense",
  "loan_given",
  "principal_repayment",
  "interest_expense",
  "loan_fee",
  "balance_adjustment",
];

const PAYMENT_METHODS = ["Bank transfer", "Cash", "POS / Card", "Mobile wallet"];
const PAY_METHOD_KEY = "dm_last_pay_method";

function readStoredPayMethod() {
  try {
    const v = globalThis.localStorage?.getItem(PAY_METHOD_KEY) || "";
    return PAYMENT_METHODS.includes(v) ? v : "";
  } catch {
    return "";
  }
}

function storePayMethod(v) {
  try {
    if (v) globalThis.localStorage?.setItem(PAY_METHOD_KEY, v);
    else globalThis.localStorage?.removeItem(PAY_METHOD_KEY);
  } catch {
    /* ignore storage limits */
  }
}

/**
 * Add / edit form with on-device Quick Add, smart classification / debt intent detection,
 * and automatic loan liability / receivable creation for Loan Received and Loan Given.
 */
export default function TransactionForm({
  categories,
  model,
  fmt,
  onSubmit,
  initial,
  onCancel,
  presetType,
  businessId = null,
  onOpenBalanceModal = null,
}) {
  const navigate = useNavigate();
  const { businesses, addPersonalObligation } = useData();
  const editing = Boolean(initial);
  const [nl, setNl] = useState("");
  const [type, setType] = useState(initial?.type || "expense");
  const [classification, setClassification] = useState(() =>
    initial ? resolveTxClassification(initial) : "operating_expense"
  );
  const [amount, setAmount] = useState(initial ? String(initial.amount) : "");
  const [categoryId, setCategoryId] = useState(initial?.categoryId || "");
  const [note, setNote] = useState(initial?.note || "");
  const [date, setDate] = useState(toInputDate(initial ? new Date(initial.date) : new Date()));
  const [touchedCat, setTouchedCat] = useState(editing);
  const [touchedCls, setTouchedCls] = useState(editing);
  const [showMoreModes, setShowMoreModes] = useState(false);
  const [payMethod, setPayMethod] = useState(() => (editing ? "" : readStoredPayMethod()));
  const [showAdvancedCls, setShowAdvancedCls] = useState(() => {
    if (!initial) return false;
    const c = resolveTxClassification(initial);
    return Boolean(c && c !== "operating_expense" && c !== "operating_income" && c !== "savings");
  });

  // Counterparty fields when recording Loan Received or Loan Given directly
  const [debtWs, setDebtWs] = useState("personal");
  const [counterparty, setCounterparty] = useState(initial?.counterpartyName || "");
  const [cpPhone, setCpPhone] = useState("");
  const [cpEmail, setCpEmail] = useState("");
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return toInputDate(d);
  });

  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [creatingCat, setCreatingCat] = useState(false);

  useEffect(() => {
    if (!initial) return;
    setType(initial.type);
    setClassification(resolveTxClassification(initial));
    setAmount(String(initial.amount));
    setCategoryId(initial.categoryId || "");
    setNote(initial.note || "");
    setCounterparty(initial.counterpartyName || "");
    setDate(toInputDate(new Date(initial.date)));
    setTouchedCat(true);
    setTouchedCls(true);
  }, [initial]);

  useEffect(() => {
    if (editing || !presetType?.type) return;
    setType(presetType.type);
    setClassification(
      presetType.type === "income"
        ? "operating_income"
        : presetType.type === "savings"
          ? "savings"
          : "operating_expense"
    );
    setCategoryId("");
    setTouchedCat(false);
    setTouchedCls(false);
  }, [presetType, editing]);

  const parsed = useMemo(() => (nl.trim() ? parseQuickEntry(nl, { model }) : null), [nl, model]);
  const selectedCat = useMemo(
    () => categories.find((c) => c.id === categoryId) || null,
    [categories, categoryId]
  );
  const suggestion = useMemo(
    () => (note.trim() && type !== "savings" ? suggestCategory(model, note, type) : null),
    [note, type, model]
  );

  // Sync classification when user picks a system financing category
  useEffect(() => {
    if (editing || touchedCls) return;
    if (selectedCat?.classification && CLASSIFICATION_META[selectedCat.classification]) {
      setClassification(selectedCat.classification);
    }
  }, [selectedCat, editing, touchedCls]);

  // Auto-apply category suggestion until user explicitly selects one
  useEffect(() => {
    if (!touchedCat && suggestion && suggestion.confidence >= 0.45) {
      setCategoryId(suggestion.categoryId);
    }
  }, [suggestion, touchedCat]);

  const intent = useMemo(() => {
    if (editing || type === "savings") return null;
    const detected = detectTransactionIntent({ type, note, category: selectedCat });
    if (!detected) return null;
    if (detected.suggestedClassification === classification) return null;
    return detected;
  }, [editing, type, note, selectedCat, classification]);

  const catName = (id) => categories.find((c) => c.id === id)?.name;
  const options = categories.filter(
    (c) =>
      c.type === type &&
      (!isSystemCategory(c) || c.id === categoryId) &&
      (!c.archived || c.id === categoryId)
  );
  const clsChoices =
    type === "income"
      ? INCOME_CLASSIFICATIONS
      : type === "expense"
        ? EXPENSE_CLASSIFICATIONS
        : ["savings"];
  const isLoanCreation = !editing && (classification === "loan_received" || classification === "loan_given");

  function switchType(nextType) {
    setType(nextType);
    setShowMoreModes(false);
    setCategoryId("");
    setTouchedCat(false);
    setTouchedCls(false);
    setClassification(
      nextType === "income"
        ? "operating_income"
        : nextType === "savings"
          ? "savings"
          : "operating_expense"
    );
  }

  function switchToLoan(loanClass = "loan_received") {
    setShowMoreModes(false);
    setTouchedCls(true);
    setTouchedCat(false);
    setCategoryId("");
    setType(loanClass === "loan_received" ? "income" : "expense");
    setClassification(loanClass);
  }

  function applyIntent(clsKey) {
    setTouchedCls(true);
    setClassification(clsKey);
    if (clsKey !== "operating_expense" && clsKey !== "operating_income" && clsKey !== "savings") {
      setShowAdvancedCls(true);
    }
  }

  function composeNoteWithMethod(rawNote) {
    const clean = (rawNote || "").trim();
    if (editing || !payMethod) return clean || null;
    if (clean.toLowerCase().includes(payMethod.toLowerCase())) return clean;
    return clean ? `${clean} · ${payMethod}` : payMethod;
  }

  async function submit(fields) {
    setError("");
    setBusy(true);
    try {
      await onSubmit(fields);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const n = Number(amount);
    if (!n || n <= 0) return setError("Enter an amount greater than 0.");

    if (isLoanCreation) {
      if (!counterparty.trim()) {
        return setError("Enter the lender or borrower name to track this loan balance.");
      }
      setError("");
      setBusy(true);
      try {
        await addPersonalObligation({
          kind: classification === "loan_received" ? "borrowed" : "lent",
          workspaceId: debtWs,
          counterparty: counterparty.trim(),
          phone: cpPhone.trim() || null,
          email: cpEmail.trim() || null,
          principalMinor: Math.round(n * 100),
          interestRate: 0,
          feeMinor: 0,
          issuedDate: inputDateToISO(date),
          dueDate: inputDateToISO(dueDate || date),
          notes: note.trim() || null,
          linkLedgerTransaction: debtWs === "personal",
          ledgerNote: note.trim() || undefined,
        });
        setAmount("");
        setNote("");
        setCounterparty("");
        setCpPhone("");
        setCpEmail("");
        setCategoryId("");
        setTouchedCat(false);
        setTouchedCls(false);
      } catch (err) {
        setError(err.message);
      } finally {
        setBusy(false);
      }
      return;
    }

    await submit({
      type,
      classification: type === "savings" ? "savings" : classification,
      amount: n,
      categoryId: type === "savings" ? null : categoryId || null,
      counterpartyName: counterparty.trim() || null,
      note: composeNoteWithMethod(note),
      date: inputDateToISO(date),
    });
    if (!editing) {
      setAmount("");
      setNote("");
      setCounterparty("");
      setTouchedCat(false);
      setTouchedCls(false);
      setCategoryId("");
    }
  }

  async function addParsed() {
    await submit({
      type: parsed.type,
      classification:
        parsed.type === "income"
          ? "operating_income"
          : parsed.type === "savings"
            ? "savings"
            : "operating_expense",
      amount: parsed.amount,
      categoryId: parsed.categoryId,
      note: parsed.note || null,
      date: parsed.date,
    });
    setNl("");
  }

  return (
    <div className="tx-form">
      {!editing && (
        <div className="nl-box">
          <label>
            <span className="nl-box__title">✨ Quick add <em>on-device AI</em></span>
            <input
              id="quick-add-input"
              value={nl}
              onChange={(e) => setNl(e.target.value)}
              placeholder='e.g. "spent 3500 on lunch yesterday"'
            />
          </label>
          {nl.trim() && (parsed ? (
            <div className="nl-box__preview">
              <span className={`pill pill--${parsed.type}`}>{parsed.type}</span>
              <strong>{fmt(parsed.amount)}</strong>
              <span>{catName(parsed.categoryId) || "no category"}</span>
              <span>{new Date(parsed.date).toLocaleDateString()}</span>
              {parsed.note && <span className="muted">“{parsed.note}”</span>}
              <button type="button" className="btn btn--secondary btn--small" disabled={busy} onClick={addParsed}>
                Add
              </button>
            </div>
          ) : (
            <p className="muted nl-box__hint">
              Include an amount, e.g. “bolt 1,200” or “received 250k salary”.
            </p>
          ))}
        </div>
      )}

      <form onSubmit={handleSubmit} className="tx-form">
        <div className="tx-form__type tx-intent-bar" role="group" aria-label="Entry type">
          {[
            { id: "expense", label: "Expense" },
            { id: "income", label: "Income" },
            { id: "savings", label: "Savings" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              className={`chip ${type === t.id && !isLoanCreation && !showMoreModes ? "chip--active" : ""}`}
              onClick={() => switchType(t.id)}
            >
              {t.label}
            </button>
          ))}
          {!editing && (
            <button
              type="button"
              className={`chip ${isLoanCreation && !showMoreModes ? "chip--active" : ""}`}
              onClick={() => switchToLoan(isLoanCreation ? classification : "loan_received")}
            >
              Loan
            </button>
          )}
          {!editing && (
            <button
              type="button"
              className={`chip ${showMoreModes ? "chip--active" : ""}`}
              onClick={() => setShowMoreModes((v) => !v)}
              aria-expanded={showMoreModes}
            >
              More
            </button>
          )}
        </div>

        {!editing && showMoreModes && (
          <div className="tx-more-grid" role="group" aria-label="Additional entry workflows">
            <button
              type="button"
              className="tx-more-card"
              onClick={() => {
                setShowMoreModes(false);
                if (onOpenBalanceModal) {
                  onOpenBalanceModal();
                } else {
                  setType("income");
                  setClassification("opening_balance");
                  setTouchedCls(true);
                  setShowAdvancedCls(true);
                  setNote("Opening balance");
                }
              }}
            >
              <strong>Opening balance</strong>
              <span>Set your starting bank &amp; cash</span>
            </button>
            <button
              type="button"
              className="tx-more-card"
              onClick={() => navigate("/transactions?tab=projects")}
            >
              <strong>Held fund / project</strong>
              <span>Keep others&rsquo; money separate</span>
            </button>
            <button
              type="button"
              className="tx-more-card"
              onClick={() => navigate("/business")}
            >
              <strong>Workspace transfer</strong>
              <span>Move money to/from business</span>
            </button>
          </div>
        )}

        {isLoanCreation && !showMoreModes && (
          <div className="tx-loan-toggle" role="group" aria-label="Loan direction">
            <button
              type="button"
              className={`tx-loan-toggle__btn ${classification === "loan_received" ? "is-active" : ""}`}
              onClick={() => switchToLoan("loan_received")}
            >
              I borrowed money
            </button>
            <button
              type="button"
              className={`tx-loan-toggle__btn ${classification === "loan_given" ? "is-active" : ""}`}
              onClick={() => switchToLoan("loan_given")}
            >
              I lent money
            </button>
          </div>
        )}

        <div className="tx-form__row">
          <label>
            Amount
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              required
            />
          </label>
          <label>
            Date
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </label>
        </div>

        <label>
          Note
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="What was this for? (e.g. Borrowed ₦50k from Chinedu)"
          />
        </label>

        {intent && (
          <div className="intent-banner" role="status">
            <div className="intent-banner__copy">
              <strong>{intent.title}</strong>
              <small>{intent.explanation}</small>
            </div>
            <button
              type="button"
              className="btn btn--primary btn--small"
              onClick={() => applyIntent(intent.suggestedClassification)}
            >
              Use {CLASSIFICATION_META[intent.suggestedClassification]?.label}
            </button>
          </div>
        )}

        {type !== "savings" && (
          <div className="tx-form__stack">
            <label>
              Category
              <Select
                value={categoryId}
                onChange={(e) => {
                  setCategoryId(e.target.value);
                  setTouchedCat(true);
                }}
                searchable={options.length > 5}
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
                aria-label="Category"
              >
                <option value="">Uncategorised</option>
                {options.map((c) => (
                  <option key={c.id} value={c.id} data-color={c.color}>
                    {c.name}
                  </option>
                ))}
              </Select>
              {suggestion && suggestion.confidence >= 0.45 && categoryId === suggestion.categoryId && !editing && (
                <span className="muted suggest">
                  ✨ Suggested from your note ({Math.round(suggestion.confidence * 100)}% sure)
                </span>
              )}
            </label>

            {!editing && (
              <div className="tx-method-row" role="group" aria-label="Payment method">
                <span className="tx-method-row__label">
                  {type === "income" ? "Received via" : "Paid via"}
                </span>
                <div className="tx-method-chips">
                  {PAYMENT_METHODS.map((pm) => {
                    const active = payMethod === pm;
                    return (
                      <button
                        key={pm}
                        type="button"
                        className={`tx-method-chip ${active ? "is-active" : ""}`}
                        onClick={() => {
                          const next = active ? "" : pm;
                          setPayMethod(next);
                          storePayMethod(next);
                        }}
                      >
                        {pm}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <button
              type="button"
              className="tx-adv-toggle"
              aria-expanded={showAdvancedCls}
              onClick={() => setShowAdvancedCls((v) => !v)}
            >
              <span>
                Advanced classification · <b>{CLASSIFICATION_META[classification]?.label || classification}</b>
              </span>
              <span>{showAdvancedCls ? "Hide" : "Change"}</span>
            </button>

            {showAdvancedCls && (
              <label>
                Accounting Classification
                <Select
                  value={classification}
                  onChange={(e) => {
                    setClassification(e.target.value);
                    setTouchedCls(true);
                  }}
                  aria-label="Accounting classification"
                >
                  {clsChoices.map((k) => (
                    <option key={k} value={k}>
                      {CLASSIFICATION_META[k]?.label || k}
                    </option>
                  ))}
                </Select>
                {CLASSIFICATION_META[classification]?.description && (
                  <span className="muted suggest">
                    {CLASSIFICATION_META[classification].description}
                  </span>
                )}
              </label>
            )}
          </div>
        )}

        {isLoanCreation && (
          <div style={{ padding: 12, borderRadius: 12, border: "1px solid var(--line)", background: "var(--bg)" }}>
            <div className="eyebrow" style={{ marginBottom: 8 }}>
              {classification === "loan_received" ? "Loan Received Liability Details" : "Loan Given Receivable Details"}
            </div>
            <div className="tx-form__row">
              <label>
                {classification === "loan_received" ? "Lender Name" : "Borrower Name"}
                <input
                  value={counterparty}
                  onChange={(e) => setCounterparty(e.target.value)}
                  placeholder="Person or business name"
                  required
                />
              </label>
              <label>
                Workspace
                <Select value={debtWs} onChange={(e) => setDebtWs(e.target.value)} aria-label="Loan workspace">
                  <option value="personal">Personal Account</option>
                  {businesses.map((b) => (
                    <option key={b.id} value={b.id}>
                      Business: {b.name}
                    </option>
                  ))}
                </Select>
              </label>
            </div>
            <div className="tx-form__row" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
              <label>
                Phone (optional)
                <input value={cpPhone} onChange={(e) => setCpPhone(e.target.value)} placeholder="080..." />
              </label>
              <label>
                Email (optional)
                <input type="email" value={cpEmail} onChange={(e) => setCpEmail(e.target.value)} />
              </label>
              <label>
                Due Date
                <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
              </label>
            </div>
          </div>
        )}

        {error && <p className="form-error">{error}</p>}
        <div className="tx-form__actions">
          <button className="btn btn--primary" type="submit" disabled={busy}>
            {editing
              ? "Save changes"
              : isLoanCreation
                ? `Save ${CLASSIFICATION_META[classification]?.label}`
                : `Add ${type}`}
          </button>
          {editing && (
            <button type="button" className="btn btn--ghost" onClick={onCancel}>
              Cancel
            </button>
          )}
        </div>
      </form>

      <InlineCategoryModal
        open={creatingCat}
        defaultType={type === "income" ? "income" : "expense"}
        lockType
        businessId={businessId}
        workspaceLabel={
          businessId
            ? businesses.find((b) => b.id === businessId)?.name || "Business"
            : "Personal"
        }
        onClose={() => setCreatingCat(false)}
        onCreated={(created) => {
          setCategoryId(created.id);
          setTouchedCat(true);
        }}
      />
    </div>
  );
}
