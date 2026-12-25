import { useState } from "react";
import { useData } from "../lib/store.jsx";
import { goalEta } from "../lib/ai/insights.js";
import EmptyState from "../components/EmptyState.jsx";
import StatCard from "../components/StatCard.jsx";
import Icon from "../components/Icon.jsx";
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
  const [confirmDeleteGoal, setConfirmDeleteGoal] = useState(null);

  if (!ready) return <PageSkeleton />;

  const totalSaved = goals.reduce((s, g) => s + (Number(g.currentAmount) || 0), 0);
  const totalTarget = goals.reduce((s, g) => s + (Number(g.targetAmount) || 0), 0);
  const overallPct = totalTarget > 0 ? Math.min(100, Math.round((totalSaved / totalTarget) * 100)) : 0;
  const reachedCount = goals.filter((g) => (Number(g.currentAmount) || 0) >= (Number(g.targetAmount) || 0) && g.targetAmount > 0).length;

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
      <div className="page__header">
        <div>
          <p className="eyebrow">Personal wealth goals</p>
          <h1>Savings</h1>
        </div>
      </div>

      <section className="stat-grid" aria-label="Savings summary">
        <StatCard
          label="Total Saved"
          value={fmt(totalSaved)}
          tone="income"
          icon="savings"
          hint={goals.length ? `Across ${goals.length} goal${goals.length === 1 ? "" : "s"}` : "No active goals"}
        />
        <StatCard
          label="Combined Target"
          value={fmt(totalTarget)}
          tone="net"
          icon="wallet"
          hint={totalTarget > totalSaved ? `${fmt(totalTarget - totalSaved)} remaining` : "All targets funded"}
        />
        <StatCard
          label="Overall Progress"
          value={`${overallPct}%`}
          tone="projected"
          icon="trend"
          hint={totalTarget > 0 ? `${fmt(totalSaved)} of ${fmt(totalTarget)}` : "Create a target to begin"}
        />
        <StatCard
          label="Completed Goals"
          value={`${reachedCount} / ${goals.length}`}
          tone="savings"
          icon="check"
          hint={reachedCount === goals.length && goals.length > 0 ? "Every goal reached" : "Keep contributing steadily"}
        />
      </section>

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
          <div className="panel__head" style={{ marginBottom: 14 }}>
            <h2 style={{ margin: 0 }}>Your goals ({goals.length})</h2>
          </div>
          {goals.length === 0 ? (
            <EmptyState icon="savings" title="No goals yet">Create a goal — a laptop, an emergency fund, a trip — and track your progress toward it.</EmptyState>
          ) : (
            <ul className="goal-list">
              {goals.map((g) => {
                const targetNum = Number(g.targetAmount) || 0;
                const pct = targetNum > 0 ? Math.min(100, Math.round(((Number(g.currentAmount) || 0) / targetNum) * 100)) : 0;
                const eta = goalEta(g, transactions);
                return (
                  <li key={g.id} className="goal-card">
                    <div className="goal-card__header">
                      <h3>{g.title}</h3>
                      <button
                        type="button"
                        className="btn btn--ghost btn--small btn--danger"
                        onClick={() => setConfirmDeleteGoal(g)}
                        aria-label={`Delete goal ${g.title}`}
                      >
                        <Icon name="trash" size={13} /> Delete
                      </button>
                    </div>
                    <div className="goal-card__bar"><div className="goal-card__bar-fill" style={{ width: `${pct}%` }} /></div>
                    <div className="goal-card__meta tabular-nums">
                      <span><strong>{fmt(g.currentAmount)}</strong> of {fmt(g.targetAmount)} · {pct}%</span>
                      {g.deadline && <span>Due {new Date(g.deadline).toLocaleDateString()}</span>}
                    </div>
                    <p className={`muted goal-card__eta ${eta.reached ? "status-text--pos" : ""}`}>
                      {eta.reached
                        ? "Goal reached."
                        : eta.date
                          ? `At your recent pace (~${fmt(eta.monthly)}/month), estimated completion is ${eta.date.toLocaleDateString(undefined, { month: "long", year: "numeric" })}.`
                          : "Add a contribution to estimate your completion date."}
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

      {confirmDeleteGoal && (
        <div
          className="modal-backdrop modal-backdrop--sheet-mobile"
          role="dialog"
          aria-modal="true"
          aria-label={`Delete goal ${confirmDeleteGoal.title}`}
          onClick={() => setConfirmDeleteGoal(null)}
        >
          <div className="modal-card modal-card--compact" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__head">
              <div>
                <p className="eyebrow">Savings goal</p>
                <h2 style={{ margin: 0 }}>Delete &ldquo;{confirmDeleteGoal.title}&rdquo;?</h2>
              </div>
              <button
                type="button"
                className="btn btn--ghost btn--small"
                aria-label="Close delete goal confirmation"
                onClick={() => setConfirmDeleteGoal(null)}
              >
                <Icon name="x" size={16} />
              </button>
            </div>
            <p className="modal-card__lead">
              This removes the goal ({fmt(confirmDeleteGoal.currentAmount)} saved of {fmt(confirmDeleteGoal.targetAmount)}). Recorded savings transactions in your ledger stay intact.
            </p>
            <div className="modal-card__foot">
              <button type="button" className="btn btn--ghost" onClick={() => setConfirmDeleteGoal(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn--danger-solid"
                onClick={async () => {
                  const targetGoal = confirmDeleteGoal;
                  setConfirmDeleteGoal(null);
                  await deleteGoal(targetGoal.id);
                  toast.info(`Goal “${targetGoal.title}” deleted`);
                }}
              >
                <Icon name="trash" size={14} /> Delete goal
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
