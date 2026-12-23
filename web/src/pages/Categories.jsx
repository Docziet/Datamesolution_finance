import { useMemo, useState } from "react";
import { useData } from "../lib/store.jsx";
import { isSystemCategory } from "../../../shared/classification.js";
import EmptyState from "../components/EmptyState.jsx";
import { PageSkeleton } from "../components/Skeleton.jsx";
import { useToast } from "../components/Toast.jsx";
import Icon from "../components/Icon.jsx";
import InlineSelectorBar from "../components/InlineSelectorBar.jsx";

const SWATCHES = ["#393185", "#2563EB", "#15803D", "#DC2626", "#D97706", "#7C3AED", "#0F766E", "#475569"];

export default function Categories() {
  const {
    allCategories,
    transactions,
    bizExpenses,
    sales,
    businesses,
    ready,
    addCategory,
    updateCategory,
    archiveCategory,
    restoreCategory,
  } = useData();
  const toast = useToast();

  const [scope, setScope] = useState("personal");
  const [name, setName] = useState("");
  const [type, setType] = useState("expense");
  const [color, setColor] = useState("#393185");
  const [editing, setEditing] = useState(null);
  const [showArchived, setShowArchived] = useState(false);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");

  const usageMap = useMemo(() => {
    const map = new Map();
    const bump = (id) => {
      if (id) map.set(id, (map.get(id) || 0) + 1);
    };
    transactions.forEach((t) => bump(t.categoryId));
    bizExpenses.forEach((e) => bump(e.categoryId));
    sales.forEach((s) => bump(s.categoryId));
    return map;
  }, [transactions, bizExpenses, sales]);

  const scopedCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allCategories.filter((c) => {
      if (isSystemCategory(c)) return false;
      const matchScope = scope === "personal" ? !c.businessId : c.businessId === scope;
      const matchArch = showArchived ? true : !c.archived;
      const matchQ = !q || c.name.toLowerCase().includes(q) || c.type.toLowerCase().includes(q);
      return matchScope && matchArch && matchQ;
    });
  }, [allCategories, scope, showArchived, search]);

  if (!ready) return <PageSkeleton />;

  const activeBizName = scope === "personal" ? "Personal" : businesses.find((b) => b.id === scope)?.name || "Business";

  async function handleSubmit(e) {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) return setError("Category name is required.");
    setError("");

    try {
      if (editing) {
        await updateCategory(editing.id, { name: clean, type, color });
        toast.success(`Updated category “${clean}”`);
        setEditing(null);
      } else {
        await addCategory({
          name: clean,
          type,
          color,
          businessId: scope === "personal" ? null : scope,
        });
        toast.success(`Added category “${clean}”`);
      }
      setName("");
    } catch (err) {
      setError(err?.message || "Could not save category.");
    }
  }

  function startEdit(c) {
    setError("");
    setEditing(c);
    setName(c.name);
    setType(c.type);
    setColor(c.color || "#393185");
  }

  async function toggleArchive(c) {
    try {
      if (c.archived) {
        await restoreCategory(c.id);
        toast.success(`Restored “${c.name}”`);
      } else {
        await archiveCategory(c.id);
        toast.info(`Archived “${c.name}” — historical transactions stay intact`);
      }
    } catch (err) {
      toast.error(err?.message || "Could not update category.");
    }
  }

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Organise your ledger</p>
          <h1>Categories</h1>
          <InlineSelectorBar
            items={[
              {
                id: "scope",
                icon: "tag",
                value: scope,
                label: scope === "personal" ? "Personal categories" : `${activeBizName}`,
                ariaLabel: "Category workspace",
                options: [
                  { value: "personal", label: "Personal categories" },
                  ...businesses.map((b) => ({ value: b.id, label: `${b.name} categories` })),
                ],
                onChange: (next) => {
                  setScope(next);
                  setEditing(null);
                  setName("");
                  setError("");
                },
              },
            ]}
          />
        </div>
        <div className="coach-toolbar">
          <label className="checkbox-inline">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
            <span>Show archived</span>
          </label>
        </div>
      </div>

      <div className="cat-info-banner" role="note">
        <Icon name="info" size={16} />
        <span>
          Loan and financing types (such as Loan Received, Loan Given, Owner Capital, and Repayments) are handled directly inside the transaction form under <strong>Accounting Classification</strong> — keeping your categories clean and focused on how you earn and spend.
        </span>
      </div>

      <div className="two-col">
        <section className="panel">
          <div className="panel__head" style={{ marginBottom: 12 }}>
            <h2 style={{ margin: 0 }}>{editing ? "Edit category" : "New category"}</h2>
            <span className="cat-scope-meta">{activeBizName}</span>
          </div>
          <form className="tx-form" onSubmit={handleSubmit}>
            <label>
              Name
              <input
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError("");
                }}
                placeholder="e.g. Logistics, Groceries, Inventory"
                maxLength={60}
                required
              />
            </label>
            <div className="tx-form__type">
              {["expense", "income"].map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`chip ${type === t ? "chip--active" : ""}`}
                  onClick={() => setType(t)}
                >
                  {t === "expense" ? "Expense" : "Income"}
                </button>
              ))}
            </div>
            <div>
              <span className="field-label">Badge colour</span>
              <div className="swatch-row">
                {SWATCHES.map((sw) => (
                  <button
                    key={sw}
                    type="button"
                    className={`swatch ${color === sw ? "swatch--active" : ""}`}
                    style={{ background: sw }}
                    onClick={() => setColor(sw)}
                    aria-label={`Select colour ${sw}`}
                  />
                ))}
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  aria-label="Custom colour"
                  className="swatch-picker"
                />
              </div>
            </div>
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="tx-form__actions">
              <button className="btn btn--primary" type="submit">
                {editing ? "Save changes" : "Add category"}
              </button>
              {editing && (
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => {
                    setEditing(null);
                    setName("");
                    setError("");
                  }}
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
          <p className="muted" style={{ marginTop: 12 }}>
            Archiving hides a category from new entries while keeping historical transactions and reports intact.
          </p>
        </section>

        <section className="panel">
          <div className="panel__head" style={{ flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
            <h2 style={{ margin: 0 }}>
              {activeBizName} categories ({scopedCategories.length})
            </h2>
            <div className="cat-search-box">
              <Icon name="search" size={14} />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter categories…"
                aria-label="Filter categories"
              />
            </div>
          </div>

          {scopedCategories.length === 0 ? (
            <EmptyState icon="tag" title={search.trim() ? "No matching categories" : "No custom categories yet"}>
              {search.trim()
                ? "Try a different keyword or clear the search filter."
                : `Create your first ${activeBizName.toLowerCase()} category for income or expenses on the left.`}
            </EmptyState>
          ) : (
            <ul className="cat-list">
              {scopedCategories.map((c) => {
                const count = usageMap.get(c.id) || 0;
                return (
                  <li key={c.id} className={`cat-row ${c.archived ? "cat-row--archived" : ""}`}>
                    <div className="cat-row__main">
                      <i className="dot" style={{ background: c.color || "#393185" }} />
                      <div>
                        <strong>{c.name}</strong>
                        <span className="muted-text">
                          {c.type} · {count} record{count === 1 ? "" : "s"}
                          {c.archived ? " · Archived" : ""}
                        </span>
                      </div>
                    </div>
                    <div className="cat-row__actions">
                      <button type="button" className="btn btn--ghost btn--small" onClick={() => startEdit(c)}>
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--small"
                        onClick={() => toggleArchive(c)}
                      >
                        <Icon name={c.archived ? "check" : "x"} size={13} />
                        {c.archived ? "Restore" : "Archive"}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
