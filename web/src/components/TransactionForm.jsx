import { useEffect, useMemo, useState } from "react";
import { parseQuickEntry } from "../lib/ai/parse.js";
import { suggestCategory } from "../lib/ai/categorize.js";
import { inputDateToISO, toInputDate } from "../lib/dates.js";
import Select from "./Select.jsx";

/**
 * Add / edit form with two on-device AI helpers:
 *  - "Quick add": type a sentence ("spent 3500 on lunch yesterday") and it fills everything in
 *  - category auto-suggestion as you type a note
 */
export default function TransactionForm({ categories, model, fmt, onSubmit, initial, onCancel, presetType }) {
  const editing = Boolean(initial);
  const [nl, setNl] = useState("");
  const [type, setType] = useState(initial?.type || "expense");
  const [amount, setAmount] = useState(initial ? String(initial.amount) : "");
  const [categoryId, setCategoryId] = useState(initial?.categoryId || "");
  const [note, setNote] = useState(initial?.note || "");
  const [date, setDate] = useState(toInputDate(initial ? new Date(initial.date) : new Date()));
  const [touchedCat, setTouchedCat] = useState(editing);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { // reset when switching which transaction is being edited
    if (!initial) return;
    setType(initial.type); setAmount(String(initial.amount)); setCategoryId(initial.categoryId || "");
    setNote(initial.note || ""); setDate(toInputDate(new Date(initial.date))); setTouchedCat(true);
  }, [initial]);

  useEffect(() => {
    if (editing || !presetType?.type) return;
    setType(presetType.type);
    setCategoryId("");
    setTouchedCat(false);
  }, [presetType, editing]);

  const parsed = useMemo(() => (nl.trim() ? parseQuickEntry(nl, { model }) : null), [nl, model]);
  const suggestion = useMemo(() => (note.trim() && type !== "savings" ? suggestCategory(model, note, type) : null), [note, type, model]);

  // Auto-apply a confident suggestion until the user picks a category themselves.
  useEffect(() => {
    if (!touchedCat && suggestion && suggestion.confidence >= 0.45) setCategoryId(suggestion.categoryId);
  }, [suggestion, touchedCat]);

  const catName = (id) => categories.find((c) => c.id === id)?.name;
  const options = categories.filter((c) => c.type === type && (!c.archived || c.id === categoryId));

  async function submit(fields) {
    setError(""); setBusy(true);
    try { await onSubmit(fields); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const n = Number(amount);
    if (!n || n <= 0) return setError("Enter an amount greater than 0.");
    await submit({ type, amount: n, categoryId: type === "savings" ? null : categoryId || null, note: note.trim() || null, date: inputDateToISO(date) });
    if (!editing) { setAmount(""); setNote(""); setTouchedCat(false); setCategoryId(""); }
  }

  async function addParsed() {
    await submit({ type: parsed.type, amount: parsed.amount, categoryId: parsed.categoryId, note: parsed.note || null, date: parsed.date });
    setNl("");
  }

  return (
    <div className="tx-form">
      {!editing && (
        <div className="nl-box">
          <label>
            <span className="nl-box__title">✨ Quick add <em>on-device AI</em></span>
            <input id="quick-add-input" value={nl} onChange={(e) => setNl(e.target.value)} placeholder='e.g. "spent 3500 on lunch yesterday"' />
          </label>
          {nl.trim() && (parsed ? (
            <div className="nl-box__preview">
              <span className={`pill pill--${parsed.type}`}>{parsed.type}</span>
              <strong>{fmt(parsed.amount)}</strong>
              <span>{catName(parsed.categoryId) || "no category"}</span>
              <span>{new Date(parsed.date).toLocaleDateString()}</span>
              {parsed.note && <span className="muted">“{parsed.note}”</span>}
              <button type="button" className="btn btn--secondary btn--small" disabled={busy} onClick={addParsed}>Add</button>
            </div>
          ) : <p className="muted nl-box__hint">Include an amount, e.g. “bolt 1,200” or “received 250k salary”.</p>)}
        </div>
      )}

      <form onSubmit={handleSubmit} className="tx-form">
        <div className="tx-form__type">
          {["income", "expense", "savings"].map((t) => (
            <button key={t} type="button" className={`chip ${type === t ? "chip--active" : ""}`} onClick={() => { setType(t); setCategoryId(""); setTouchedCat(false); }}>{t}</button>
          ))}
        </div>
        <div className="tx-form__row">
          <label>Amount<input type="number" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" required /></label>
          <label>Date<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
        </div>
        <label>Note<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What was this for?" /></label>
        {type !== "savings" && (
          <label>Category
            <Select value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setTouchedCat(true); }} aria-label="Category">
              <option value="">Uncategorised</option>
              {options.map((c) => <option key={c.id} value={c.id} data-color={c.color}>{c.name}</option>)}
            </Select>
            {suggestion && suggestion.confidence >= 0.45 && categoryId === suggestion.categoryId && !editing && (
              <span className="muted suggest">✨ Suggested from your note ({Math.round(suggestion.confidence * 100)}% sure)</span>
            )}
          </label>
        )}
        {error && <p className="form-error">{error}</p>}
        <div className="tx-form__actions">
          <button className="btn btn--primary" type="submit" disabled={busy}>{editing ? "Save changes" : `Add ${type}`}</button>
          {editing && <button type="button" className="btn btn--ghost" onClick={onCancel}>Cancel</button>}
        </div>
      </form>
    </div>
  );
}
