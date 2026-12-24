import Icon from "./Icon.jsx";
import { CLASSIFICATION_META, resolveTxClassification } from "../../../shared/classification.js";

const ICON = {
  income: "arrowDown",
  expense: "arrowUp",
  savings: "savings",
  transfer: "transactions",
  loan: "credit",
  repayment: "check",
  held: "wallet",
};

function resolveVisualKind(type, cls) {
  if (cls === "transfer" || cls === "opening_balance" || cls === "balance_adjustment") return "transfer";
  if (cls === "loan_received" || cls === "loan_given" || cls === "borrowing" || cls === "lending") return "loan";
  if (cls === "loan_repayment" || cls === "debt_repayment" || cls === "repayment_received") return "repayment";
  if (cls === "third_party_inflow" || cls === "third_party_outflow" || cls === "third_party_held") return "held";
  if (type === "income" || type === "expense" || type === "savings") return type;
  return "transfer";
}

/** One transaction row — shared by Dashboard (read-only) and Transactions (edit / reverse / delete). */
export default function TxRow({ tx, category, fmt, isReversed = false, onEdit, onReverse, onDelete }) {
  const isReversal = Boolean(tx.reversalOf);
  const label = tx.note || category?.name || tx.type;
  const cls = resolveTxClassification(tx);
  const visualKind = resolveVisualKind(tx.type, cls);
  const isNonOperating =
    cls && cls !== "operating_income" && cls !== "operating_expense" && cls !== "savings";
  const clsLabel = isNonOperating ? CLASSIFICATION_META[cls]?.label : null;

  return (
    <li className={`tx-list__item tx-list__item--${tx.type} tx-list__item--v-${visualKind}${isReversed || isReversal ? " tx-list__item--reversed" : ""}`}>
      <span className={`tx-avatar tx-avatar--${visualKind}`} aria-hidden="true">
        <Icon name={ICON[visualKind] || ICON[tx.type] || "transactions"} size={18} stroke={2.2} />
      </span>
      <div className="tx-list__main">
        <span className="tx-list__note">{label}</span>
        <span className="tx-list__date">
          {new Date(tx.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
          {clsLabel ? ` · ${clsLabel}` : ""}
          {isReversal ? " · Reversal entry" : isReversed ? " · Reversed" : ""}
          {tx.dirty ? " · pending sync" : ""}
        </span>
      </div>
      <span className="tx-list__cat">
        {category ? <><i className="dot" style={{ background: category.color }} />{category.name}</> : <span className="muted-text">{tx.type === "savings" ? "Savings" : clsLabel || "Uncategorised"}</span>}
      </span>
      <span className="tx-list__amount tabular-nums">{tx.type === "expense" ? "−" : "+"}{fmt(tx.amount)}</span>
      {(onEdit || onReverse || onDelete) && (
        <div className="tx-list__actions">
          {onEdit && !isReversal && !isReversed && (
            <button type="button" className="btn btn--ghost btn--small" onClick={() => onEdit(tx)} aria-label={`Edit ${label}`}>
              Edit
            </button>
          )}
          {onReverse && !isReversal && !isReversed && (
            <button type="button" className="btn btn--ghost btn--small" onClick={() => onReverse(tx)} aria-label={`Reverse ${label}`}>
              Reverse
            </button>
          )}
          {onDelete && (
            <button type="button" className="btn btn--ghost btn--small btn--danger" onClick={() => onDelete(tx)} aria-label={`Delete ${label}`}>
              Delete
            </button>
          )}
        </div>
      )}
    </li>
  );
}
