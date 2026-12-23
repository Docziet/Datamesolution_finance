import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useData } from "../lib/store.jsx";
import { usePopup } from "../context/PopupContext.jsx";
import Modal from "./Modal.jsx";
import TransactionForm from "./TransactionForm.jsx";
import Icon from "./Icon.jsx";
import { useToast } from "./Toast.jsx";

const HIDDEN_PREFIXES = ["/coach", "/admin"];

/**
 * Global floating Quick Entry action button (FAB) with radial/stack menu and
 * embedded TransactionForm bottom sheet so users can log income, expense, or savings from anywhere.
 */
export default function QuickEntryFab() {
  const location = useLocation();
  const navigate = useNavigate();
  const { categories, model, fmt, businesses, addTransaction } = useData();
  const popup = usePopup();
  const toast = useToast();

  const [menuOpen, setMenuOpen] = useState(false);
  const [entryType, setEntryType] = useState(null); // null | "expense" | "income" | "savings"
  const presetTypeObj = useMemo(() => (entryType ? { type: entryType } : null), [entryType]);

  const isHiddenRoute = HIDDEN_PREFIXES.some(
    (p) => location.pathname === p || location.pathname.startsWith(`${p}/`)
  );
  const overlayBlocking = Boolean(
    popup?.centreOpen || popup?.budgetWizardOpen || (popup?.hasOpenModal && !entryType)
  );

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  if (isHiddenRoute || overlayBlocking) return null;

  function openEntry(type) {
    setMenuOpen(false);
    setEntryType(type);
  }

  async function handleAddTx(payload) {
    await addTransaction(payload);
    toast.success(
      payload.type === "income"
        ? "Income recorded"
        : payload.type === "savings"
          ? "Savings logged"
          : "Expense recorded"
    );
    setEntryType(null);
  }

  return (
    <>
      {menuOpen && (
        <div
          className="fab-backdrop"
          aria-hidden="true"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <div className={`fab-dock fab-dock--entry ${menuOpen ? "is-open" : ""}`}>
        {menuOpen && (
          <div className="fab-menu" role="menu" aria-label="Quick entry actions">
            <button
              type="button"
              role="menuitem"
              className="fab-menu__item"
              onClick={() => openEntry("expense")}
            >
              <span className="fab-menu__label">Add expense</span>
              <span className="fab-menu__icon fab-menu__icon--expense" aria-hidden="true">
                <Icon name="arrowUp" size={16} />
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="fab-menu__item"
              onClick={() => openEntry("income")}
            >
              <span className="fab-menu__label">Add income</span>
              <span className="fab-menu__icon fab-menu__icon--income" aria-hidden="true">
                <Icon name="arrowDown" size={16} />
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="fab-menu__item"
              onClick={() => openEntry("savings")}
            >
              <span className="fab-menu__label">Log savings</span>
              <span className="fab-menu__icon fab-menu__icon--savings" aria-hidden="true">
                <Icon name="savings" size={16} />
              </span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="fab-menu__item"
              onClick={() => {
                setMenuOpen(false);
                navigate(businesses.length ? `/business?ws=${businesses[0].id}` : "/business");
              }}
            >
              <span className="fab-menu__label">Business workspace</span>
              <span className="fab-menu__icon fab-menu__icon--biz" aria-hidden="true">
                <Icon name="business" size={16} />
              </span>
            </button>
          </div>
        )}

        <button
          type="button"
          className={`fab-btn fab-btn--primary ${menuOpen ? "is-open" : ""}`}
          aria-label={menuOpen ? "Close quick entry menu" : "Quick entry"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((o) => !o)}
        >
          <Icon name="plus" size={24} />
        </button>
      </div>

      <Modal
        open={Boolean(entryType)}
        eyebrow="Quick Entry · Personal"
        title={
          entryType === "income"
            ? "Record income"
            : entryType === "savings"
              ? "Log savings"
              : "Record expense"
        }
        onClose={() => setEntryType(null)}
      >
        {entryType && (
          <TransactionForm
            categories={categories}
            model={model}
            fmt={fmt}
            presetType={presetTypeObj}
            onSubmit={handleAddTx}
            onCancel={() => setEntryType(null)}
          />
        )}
      </Modal>
    </>
  );
}
