import { useState } from "react";
import { useData } from "../lib/store.jsx";
import { goalEta } from "../lib/ai/insights.js";
import EmptyState from "../components/EmptyState.jsx";
import { PageSkeleton } from "../components/Skeleton.jsx";
import { useToast } from "../components/Toast.jsx";

export default function Savings() {
  const { goals, transactions, fmt, ready, addGoal, deleteGoal, contribute } = useData();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [target, setTarget] = useState("");
  const [deadline, setDeadline] = useState("");
  const [amounts, setAmounts] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyGoalId, setBusyGoalId] = useState(null);

  if (!ready) return <PageSkeleton />;

  async function create(e) {
    e.preventDefault();
    if (busy) return;
    const t = Number(target);
    if (!title.trim() || !t || t <= 0) return setError("Give the goal a title and a target above 0.");
    setError("");
    setBusy(true);
    try {
      await addGoal({ title: title.trim(), targetAmount: t, deadline: deadline ? new Date(deadline).toISOString() : null });
      toast.success(`Goal “${title.trim()}” created`);
      setTitle(""); setTarget(""); setDeadline("");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="page__header"><div><p className="eyebrow">Goals</p><h1>Savings</h1></div></div>
      <div className="two-col">
        <section className="panel">
          <h2>New goal</h2>
          <form className="tx-form" onSubmit={create}>
            <label>Title<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Emergency fund" /></label>
            <label>Target amount<input type="number" min="0" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
            <label>Deadline (optional)<input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="btn btn--primary" type="submit" disabled={busy}>{busy ? "Creating…" : "Create goal"}</button>
          </form>
        </section>
        <section className="panel">
          <h2>Your goals</h2>
          {goals.length === 0 ? (
            <EmptyState icon="savings" title="No goals yet">Create a goal — a laptop, an emergency fund, a trip — and track your progress toward it.</EmptyState>
          ) : (
            <ul className="goal-list">
              {goals.map((g) => {
                const pct = Math.min(100, Math.round((g.currentAmount / g.targetAmount) * 100));
                const eta = goalEta(g, transactions);
                return (
                  <li key={g.id} className="goal-card">
                    <div className="goal-card__header"><h3>{g.title}</h3><button className="btn btn--ghost btn--small" onClick={async () => { await deleteGoal(g.id); toast.info(`Goal “${g.title}” deleted`); }}>Delete</button></div>
                    <div className="goal-card__bar"><div className="goal-card__bar-fill" style={{ width: `${pct}%` }} /></div>
                    <div className="goal-card__meta"><span>{fmt(g.currentAmount)} of {fmt(g.targetAmount)} ({pct}%)</span>{g.deadline && <span>by {new Date(g.deadline).toLocaleDateString()}</span>}</div>
                    <p className="muted goal-card__eta">
                      {eta.reached ? "🎉 Goal reached!" : eta.date ? `✨ At your recent pace (~${fmt(eta.monthly)}/month) you'll get there around ${eta.date.toLocaleDateString(undefined, { month: "long", year: "numeric" })}.` : "✨ Add a contribution and we'll estimate when you'll reach this goal."}
                    </p>
                    <div className="goal-card__contribute">
                      <input type="number" min="0" placeholder="Add amount" aria-label={`Contribution to ${g.title}`} value={amounts[g.id] || ""} onChange={(e) => setAmounts((p) => ({ ...p, [g.id]: e.target.value }))} />
                      <button
                        type="button"
                        className="btn btn--secondary btn--small"
                        disabled={busyGoalId === g.id}
                        onClick={async () => {
                          if (busyGoalId === g.id) return;
                          const n = Number(amounts[g.id]);
                          if (!n || n <= 0) return;
                          setBusyGoalId(g.id);
                          try {
                            await contribute(g, n);
                            toast.success(`${fmt(n)} added to “${g.title}”`);
                            setAmounts((p) => ({ ...p, [g.id]: "" }));
                          } finally {
                            setBusyGoalId(null);
                          }
                        }}
                      >
                        {busyGoalId === g.id ? "Adding…" : "Contribute"}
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
