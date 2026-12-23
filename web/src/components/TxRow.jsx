import Icon from "./Icon.jsx";
import { CLASSIFICATION_META, resolveTxClassification } from "../../../shared/classification.js";

const ICON = { income: "arrowDown", expense: "arrowUp", savings: "savings" };

/** One transaction row — shared by Dashboard (read-only) and Transactions (edit / reverse / delete). */
export default function TxRow({ tx, category, fmt, isReversed = false, onEdit, onReverse, onDelete }) {
  const isReversal = Boolean(tx.reversalOf);
  const label = tx.note || category?.name || tx.type;
  const cls = resolveTxClassification(tx);
  const isNonOperating =
    cls && cls !== "operating_income" && cls !== "operating_expense" && cls !== "savings";
  const clsLabel = isNonOperating ? CLASSIFICATION_META[cls]?.label : null;

  return (
    <li className={`tx-list__item tx-list__item--${tx.type}${isReversed || isReversal ? " tx-list__item--reversed" : ""}`}>
      <span className={`tx-avatar tx-avatar--${tx.type}`}><Icon name={ICON[tx.type]} size={18} stroke={2.2} /></span>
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
        {category ? <><i className="dot" style={{ background: category.color }} />{category.name}</> : <span className="muted-text">{tx.type === "savings" ? "Savings" : "Uncategorised"}</span>}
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
