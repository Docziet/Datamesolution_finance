import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "./Icon.jsx";

function storageKey(userId) {
  return `dm_onboarding_dismissed_v1:${userId || "anon"}`;
}

function readDismissed(userId) {
  try {
    return window.localStorage.getItem(storageKey(userId)) === "1";
  } catch {
    return false;
  }
}

/**
 * Non-intrusive first-run onboarding checklist displayed on Dashboard for new accounts.
 * All step completion flags are derived live from real synced records — never hardcoded.
 */
export default function OnboardingChecklist({
  user,
  txCount = 0,
  budgetCount = 0,
  budgetPeriodCount = 0,
  goalCount = 0,
  projectCount = 0,
  businessCount = 0,
  obligationCount = 0,
  focusIds = [],
  aiConversationCount = 0,
  onAddTransaction,
}) {
  const userId = user?.id;
  const [dismissed, setDismissed] = useState(() => readDismissed(userId));

  const steps = useMemo(() => {
    const focus = new Set(focusIds || []);
    const list = [
      {
        id: "tx",
        title: "Log your first income or expense",
        hint: txCount > 0 ? `${txCount} personal transaction${txCount === 1 ? "" : "s"} recorded` : "Start tracking where your money goes",
        done: txCount > 0,
        action: onAddTransaction,
        cta: "Add entry",
      },
    ];

    if (focus.has("held_vows")) {
      list.push({
        id: "vows",
        title: "Create a vow or held fund",
        hint: projectCount > 0 ? `${projectCount} fund${projectCount === 1 ? "" : "s"} active` : "Track church pledges or import from Excel / Google Sheets",
        done: projectCount > 0,
        to: "/transactions?tab=projects",
        cta: "Open funds",
      });
    }
    if (focus.has("business_sales")) {
      list.push({
        id: "biz",
        title: "Set up your business workspace",
        hint: businessCount > 0 ? `${businessCount} business${businessCount === 1 ? "" : "es"} ready` : "Keep sales & customer credit separate from personal cash",
        done: businessCount > 0,
        to: "/business",
        cta: "Open business",
      });
    }
    if (focus.has("debts_loans")) {
      list.push({
        id: "debt",
        title: "Track borrowing or lending",
        hint: obligationCount > 0 ? `${obligationCount} loan record${obligationCount === 1 ? "" : "s"} tracked` : "Log money borrowed or lent with due dates",
        done: obligationCount > 0,
        to: "/transactions?tab=obligations",
        cta: "Add loan",
      });
    }
    if (focus.has("daily_budget") || list.length < 3) {
      list.push({
        id: "budget",
        title: "Plan your monthly budget",
        hint:
          budgetCount > 0
            ? `${budgetCount} category limit${budgetCount === 1 ? "" : "s"} active`
            : budgetPeriodCount > 0
              ? "Budget period preference saved"
              : "Set spending limits to avoid surprises",
        done: budgetCount > 0 || budgetPeriodCount > 0,
        to: "/budgets?setup=1",
        cta: "Set budget",
      });
    }
    if (focus.has("savings_wealth") || list.length < 4) {
      list.push({
        id: "goal",
        title: "Create a savings goal",
        hint: goalCount > 0 ? `${goalCount} savings goal${goalCount === 1 ? "" : "s"} tracked` : "Emergency fund, equipment, or travel",
        done: goalCount > 0,
        to: "/savings",
        cta: "Add goal",
      });
    }
    if (list.length < 5 && !focus.has("held_vows") && !focus.has("business_sales")) {
      list.push({
        id: "coach",
        title: "Ask your AI Financial Coach",
        hint: aiConversationCount > 0 ? "Conversation started" : "Get instant answers from your own ledger",
        done: aiConversationCount > 0,
        to: "/coach",
        cta: "Open Coach",
      });
    }
    return list.slice(0, 5);
  }, [
    txCount,
    budgetCount,
    budgetPeriodCount,
    goalCount,
    projectCount,
    businessCount,
    obligationCount,
    focusIds,
    aiConversationCount,
    onAddTransaction,
  ]);

  const completedCount = steps.filter((s) => s.done).length;
  const pct = Math.round((completedCount / steps.length) * 100);
  const allDone = completedCount === steps.length;

  // Don't show to established accounts (4+ steps done already and dismissed, or all 5 done with >= 3 transactions).
  if (dismissed) return null;
  if (allDone && txCount >= 3) return null;

  function handleDismiss() {
    setDismissed(true);
    try {
      window.localStorage.setItem(storageKey(userId), "1");
    } catch {
      // Ignore storage errors
    }
  }

  return (
    <section className="panel onboarding-card" aria-label="Getting started checklist">
      <div className="onboarding-card__head">
        <div>
          <p className="eyebrow" style={{ marginBottom: 4 }}>Getting started</p>
          <h2 className="onboarding-card__title">
            {allDone ? "You are all set up" : "Set up Datamesolution Finance"}
          </h2>
          <p className="muted" style={{ margin: "2px 0 0" }}>
            {completedCount} of {steps.length} complete
            {allDone ? " · Every core workspace is ready to use." : " · Finish these quick steps to unlock full insights."}
          </p>
        </div>
        <button
          type="button"
          className="onboarding-card__dismiss"
          onClick={handleDismiss}
          aria-label="Hide getting started checklist"
          title="Hide checklist"
        >
          <Icon name="x" size={16} />
        </button>
      </div>

      <div className="onboarding-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="onboarding-progress__fill" style={{ width: `${pct}%` }} />
      </div>

      <ul className="onboarding-steps">
        {steps.map((step) => (
          <li key={step.id} className={`onboarding-step${step.done ? " onboarding-step--done" : ""}`}>
            <span className="onboarding-step__check" aria-hidden="true">
              {step.done && <Icon name="check" size={13} stroke={2.8} />}
            </span>
            <div className="onboarding-step__copy">
              <strong>{step.title}</strong>
              <small>{step.hint}</small>
            </div>
            {!step.done && (
              step.action ? (
                <button type="button" className="btn btn--ghost btn--small" onClick={step.action}>
                  {step.cta}
                </button>
              ) : (
                <Link to={step.to} className="btn btn--ghost btn--small">
                  {step.cta}
                </Link>
              )
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
