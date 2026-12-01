import { useMemo, useState } from "react";
import { useData } from "../lib/store.jsx";
import EmptyState from "../components/EmptyState.jsx";
import { PageSkeleton } from "../components/Skeleton.jsx";
import { useToast } from "../components/Toast.jsx";
import Icon from "../components/Icon.jsx";
import Select from "../components/Select.jsx";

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
    return allCategories.filter((c) => {
      const matchScope = scope === "personal" ? !c.businessId : c.businessId === scope;
      const matchArch = showArchived ? true : !c.archived;
      return matchScope && matchArch;
    });
  }, [allCategories, scope, showArchived]);

  if (!ready) return <PageSkeleton />;

  async function handleSubmit(e) {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) return setError("Category name is required.");
    setError("");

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
  }

  function startEdit(c) {
    setEditing(c);
    setName(c.name);
    setType(c.type);
    setColor(c.color || "#393185");
  }

  async function toggleArchive(c) {
    if (c.archived) {
      await restoreCategory(c.id);
      toast.success(`Restored “${c.name}”`);
    } else {
      await archiveCategory(c.id);
      toast.info(`Archived “${c.name}” — historical transactions stay intact`);
    }
  }

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Organise your ledger</p>
          <h1>Categories</h1>
        </div>
        <div className="coach-toolbar">
          <Select value={scope} onChange={(e) => { setScope(e.target.value); setEditing(null); setName(""); }} aria-label="Category workspace">
            <option value="personal">Personal categories</option>
            {businesses.map((b) => (
              <option key={b.id} value={b.id}>{b.name} categories</option>
            ))}
          </Select>
          <label className="checkbox-inline">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
            <span>Show archived</span>
          </label>
        </div>
      </div>

      <div className="two-col">
        <section className="panel">
          <h2>{editing ? "Edit category" : "New category"}</h2>
          <form className="tx-form" onSubmit={handleSubmit}>
            <label>
              Name
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Logistics, Groceries, Inventory" required />
            </label>
            <div className="tx-form__type">
              {["expense", "income"].map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`chip ${type === t ? "chip--active" : ""}`}
                  onClick={() => setType(t)}
                >
                  {t}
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
                <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Custom colour" className="swatch-picker" />
              </div>
            </div>
            {error && <p className="form-error">{error}</p>}
            <div className="tx-form__actions">
              <button className="btn btn--primary" type="submit">
                {editing ? "Save changes" : "Add category"}
              </button>
              {editing && (
                <button type="button" className="btn btn--ghost" onClick={() => { setEditing(null); setName(""); }}>
                  Cancel
                </button>
              )}
            </div>
          </form>
          <p className="muted">
            Safeguard: categories are archived instead of deleted so historical reports and past transactions never lose their labels.
          </p>
        </section>

        <section className="panel">
          <h2>{scope === "personal" ? "Personal" : businesses.find((b) => b.id === scope)?.name || "Business"} categories ({scopedCategories.length})</h2>
          {scopedCategories.length === 0 ? (
            <EmptyState icon="tag" title="No categories in this view">
              Create your first custom category for income or expenses on the left.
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
                      <button type="button" className="btn btn--ghost btn--small" onClick={() => toggleArchive(c)}>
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
