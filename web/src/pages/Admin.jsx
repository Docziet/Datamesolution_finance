import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useToast } from "../components/Toast.jsx";
import StatCard from "../components/StatCard.jsx";
import SectionHubPopup from "../components/SectionHubPopup.jsx";
import EmptyState from "../components/EmptyState.jsx";
import Icon from "../components/Icon.jsx";
import { PageSkeleton } from "../components/Skeleton.jsx";

const ngn = (v) =>
  new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(Number(v) || 0);

const PLAN_LABELS = {
  free: "Free",
  personal_pro: "Personal Pro",
  business_pro: "Business Pro",
  business_growth: "Business Growth",
  enterprise: "Enterprise",
};

export default function Admin() {
  const { user } = useAuth();
  const toast = useToast();

  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("payments");
  const [overview, setOverview] = useState(null);
  const [usersList, setUsersList] = useState([]);
  const [userSearch, setUserSearch] = useState("");
  const [payments, setPayments] = useState([]);
  const [paymentStatus, setPaymentStatus] = useState("pending");
  const [reviewNotes, setReviewNotes] = useState({});
  const [actionBusy, setActionBusy] = useState({});

  const [resetTarget, setResetTarget] = useState(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resetBusy, setResetBusy] = useState(false);

  const isAdmin = user?.role === "admin";

  const loadAll = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const [ovRes, usersRes, payRes] = await Promise.all([
        api.adminOverview(),
        api.adminUsers(userSearch),
        api.adminPayments(paymentStatus),
      ]);
      setOverview(ovRes);
      setUsersList(usersRes.users || []);
      setPayments(payRes.payments || []);
    } catch (err) {
      toast.error(err.message || "Failed to load admin console");
    } finally {
      setLoading(false);
    }
  }, [isAdmin, paymentStatus, toast, userSearch]);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!isAdmin) {
        if (active) setLoading(false);
        return;
      }
      try {
        const [ovRes, usersRes, payRes] = await Promise.all([
          api.adminOverview(),
          api.adminUsers(userSearch),
          api.adminPayments(paymentStatus),
        ]);
        if (!active) return;
        setOverview(ovRes);
        setUsersList(usersRes.users || []);
        setPayments(payRes.payments || []);
      } catch (err) {
        if (active) toast.error(err.message || "Failed to load admin console");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [isAdmin, paymentStatus, toast, userSearch]);

  const metrics = overview?.metrics || {
    totalUsers: 0,
    newUsers7d: 0,
    newUsers30d: 0,
    paidSubscriptions: 0,
    pendingManualPayments: 0,
    approvedManualRevenueNgn: 0,
    totalBusinesses: 0,
    totalTransactions: 0,
    totalSales: 0,
    totalCustomers: 0,
    totalObligations: 0,
    monthlyAiRequests: 0,
  };

  const maxPlanCount = useMemo(
    () => Math.max(1, ...(overview?.planBreakdown || []).map((p) => p.count)),
    [overview]
  );

  if (!isAdmin) {
    return (
      <div className="page">
        <section className="panel">
          <EmptyState
            icon="shield"
            title="Administrator access required"
            action={<Link to="/" className="btn btn--primary">Back to Dashboard</Link>}
          >
            This console is restricted to Datamesolution Finance administrators.
          </EmptyState>
        </section>
      </div>
    );
  }

  if (loading && !overview) return <PageSkeleton />;

  async function handlePaymentDecision(paymentId, decision) {
    setActionBusy((p) => ({ ...p, [paymentId]: true }));
    try {
      const note = reviewNotes[paymentId] || "";
      if (decision === "approve") {
        await api.adminApprovePayment(paymentId, note);
        toast.success("Manual payment approved and subscription activated");
      } else {
        await api.adminRejectPayment(paymentId, note);
        toast.info("Manual payment rejected");
      }
      setReviewNotes((p) => {
        const next = { ...p };
        delete next[paymentId];
        return next;
      });
      await loadAll();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setActionBusy((p) => ({ ...p, [paymentId]: false }));
    }
  }

  async function handleResetPassword(e) {
    e.preventDefault();
    if (!resetTarget) return;
    if (newPassword.length < 6) {
      return toast.error("Password must be at least 6 characters");
    }
    if (newPassword !== confirmPassword) {
      return toast.error("Passwords do not match");
    }
    setResetBusy(true);
    try {
      const res = await api.adminResetPassword(resetTarget.id, newPassword);
      toast.success(res.message || "Password reset successfully");
      setResetTarget(null);
      setNewPassword("");
      setConfirmPassword("");
      await loadAll();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setResetBusy(false);
    }
  }

  async function handleRoleToggle(targetUser) {
    const nextRole = targetUser.role === "admin" ? "user" : "admin";
    setActionBusy((p) => ({ ...p, [`role-${targetUser.id}`]: true }));
    try {
      await api.adminUpdateRole(targetUser.id, nextRole);
      toast.success(`Updated ${targetUser.email} role to ${nextRole}`);
      await loadAll();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setActionBusy((p) => ({ ...p, [`role-${targetUser.id}`]: false }));
    }
  }

  const bank = overview?.bankAccount || {
    bankName: "Moniepoint MFB",
    accountName: "Datame Solution Technologies",
    accountNumber: "6497468351",
  };

  return (
    <div className="page">
      <div className="page__header">
        <div>
          <p className="eyebrow">Product tracking &amp; approvals</p>
          <h1>Admin Console</h1>
        </div>
        <div className="coach-toolbar">
          <Link to="/settings" className="btn btn--ghost btn--small">
            Billing Settings
          </Link>
          <button type="button" className="btn btn--primary btn--small" onClick={loadAll}>
            Refresh Metrics
          </button>
        </div>
      </div>

      <div className="stat-grid stat-grid--3">
        <StatCard
          label="Total Users"
          value={metrics.totalUsers}
          tone="net"
          icon="users"
          hint={`${metrics.newUsers7d} new in 7d · ${metrics.newUsers30d} in 30d`}
        />
        <StatCard
          label="Active Paid Plans"
          value={metrics.paidSubscriptions}
          tone="income"
          icon="credit"
          hint={`Manual approved: ${ngn(metrics.approvedManualRevenueNgn)}`}
        />
        <StatCard
          label="Pending Approvals"
          value={metrics.pendingManualPayments}
          tone={metrics.pendingManualPayments > 0 ? "savings" : "projected"}
          icon="alert"
          hint={`${bank.bankName} · ${bank.accountNumber}`}
        />
        <StatCard
          label="Business Workspaces"
          value={metrics.totalBusinesses}
          tone="projected"
          icon="business"
          hint={`${metrics.totalCustomers} customers · ${metrics.totalObligations} loans/credit`}
        />
        <StatCard
          label="Ledger Activity"
          value={metrics.totalTransactions + metrics.totalSales}
          tone="income"
          icon="transactions"
          hint={`${metrics.totalTransactions} personal · ${metrics.totalSales} sales`}
        />
        <StatCard
          label="AI Queries (Month)"
          value={metrics.monthlyAiRequests}
          tone="net"
          icon="coach"
          hint="Gemini / Claude / Live sessions"
        />
      </div>

      <div style={{ marginBottom: 20 }}>
        <SectionHubPopup
          eyebrow="Admin console"
          title="Admin Sections"
          triggerLabel="Admin Sections"
          triggerIcon="shield"
          triggerVariant="primary"
          activeId={tab}
          items={[
            {
              id: "payments",
              label: "Manual Approvals",
              count: metrics.pendingManualPayments,
              description: "Review bank transfers & activate plans",
              icon: "credit",
              tone: metrics.pendingManualPayments > 0 ? "savings" : "income",
              onClick: () => setTab("payments"),
            },
            {
              id: "users",
              label: "Users & Password Reset",
              count: usersList.length,
              description: "Manage accounts, roles & password resets",
              icon: "users",
              tone: "loan",
              onClick: () => setTab("users"),
            },
            {
              id: "analytics",
              label: "Plans & Audit Trail",
              description: "Subscription mix & platform history",
              icon: "reports",
              tone: "transfer",
              onClick: () => setTab("analytics"),
            },
          ]}
        />
      </div>

      {tab === "payments" && (
        <section className="panel">
          <div className="panel__head" style={{ flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
            <div>
              <h2 style={{ marginBottom: 4 }}>Manual Subscription Transfers</h2>
              <p className="muted" style={{ marginTop: 0 }}>
                Verify bank transfers received into <strong>{bank.bankName}</strong> ·{" "}
                <strong>{bank.accountName}</strong> (<code>{bank.accountNumber}</code>) before activating plans.
              </p>
            </div>
            <div className="tx-form__type" role="group" aria-label="Filter payments by status">
              {[
                ["pending", "Pending"],
                ["approved", "Approved"],
                ["rejected", "Rejected"],
                ["all", "All"],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`chip ${paymentStatus === id ? "chip--active" : ""}`}
                  onClick={() => setPaymentStatus(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {payments.length === 0 ? (
            <EmptyState icon="credit" title={`No ${paymentStatus === "all" ? "" : paymentStatus} manual payments`}>
              Bank transfer notifications submitted from user Settings appear here for verification.
            </EmptyState>
          ) : (
            <div className="ob-list">
              {payments.map((p) => (
                <article key={p.id} className="ob-card">
                  <div className="ob-card__head">
                    <div>
                      <strong>
                        {p.userName} ({p.userEmail})
                      </strong>
                      <span className="muted-text">
                        Submitted {new Date(p.createdAt).toLocaleString()} · {PLAN_LABELS[p.planCode] || p.planCode} ({p.billingCycle})
                      </span>
                    </div>
                    <span
                      className={`pill pill--${
                        p.status === "approved" ? "ok" : p.status === "rejected" ? "over" : "warn"
                      }`}
                    >
                      {p.status}
                    </span>
                  </div>

                  <div className="ob-card__nums">
                    <span>
                      Expected Amount: <b>{ngn(p.amountNgn)}</b>
                    </span>
                    <span>
                      Sender Name: <b>{p.senderName}</b>
                    </span>
                    <span>
                      Transfer Reference: <b>{p.transferReference}</b>
                    </span>
                    <span>
                      Destination: <b>{p.bankName} · {p.accountNumber}</b>
                    </span>
                  </div>

                  {p.note && (
                    <p className="muted" style={{ marginTop: 0 }}>
                      User note: “{p.note}”
                    </p>
                  )}

                  {p.status === "pending" ? (
                    <div className="ob-card__actions">
                      <input
                        type="text"
                        placeholder="Optional verification note (e.g. Verified on Moniepoint)"
                        aria-label={`Verification note for ${p.transferReference}`}
                        value={reviewNotes[p.id] || ""}
                        onChange={(e) =>
                          setReviewNotes((prev) => ({ ...prev, [p.id]: e.target.value }))
                        }
                        style={{ flex: "1 1 240px" }}
                      />
                      <button
                        type="button"
                        className="btn btn--primary btn--small"
                        disabled={Boolean(actionBusy[p.id])}
                        onClick={() => handlePaymentDecision(p.id, "approve")}
                      >
                        <Icon name="check" size={14} /> Approve &amp; Activate
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--danger btn--small"
                        disabled={Boolean(actionBusy[p.id])}
                        onClick={() => handlePaymentDecision(p.id, "reject")}
                      >
                        <Icon name="x" size={14} /> Reject
                      </button>
                    </div>
                  ) : (
                    <p className="muted" style={{ marginTop: 0 }}>
                      {p.reviewNote || "Reviewed"}{" "}
                      {p.reviewedAt ? `· ${new Date(p.reviewedAt).toLocaleString()}` : ""}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === "users" && (
        <section className="panel">
          <div className="panel__head" style={{ flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
            <h2 style={{ marginBottom: 0 }}>Registered Users ({usersList.length})</h2>
            <div className="filters" style={{ marginBottom: 0, flex: "1 1 280px", maxWidth: 420 }}>
              <span className="filters__searchwrap">
                <Icon name="search" size={16} />
                <input
                  className="filters__search"
                  placeholder="Search by name or email…"
                  aria-label="Search users"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                />
              </span>
            </div>
          </div>

          {usersList.length === 0 ? (
            <EmptyState icon="users" title="No matching users">
              Try a different name or email search query.
            </EmptyState>
          ) : (
            <ul className="ledger-list">
              {usersList.map((u) => {
                const isSelf = u.id === user.id;
                return (
                  <li key={u.id} className="ledger-row admin-user-row">
                    <div>
                      <strong>
                        {u.name}{" "}
                        <span className={`pill ${u.role === "admin" ? "pill--ok" : ""}`} style={{ marginLeft: 6 }}>
                          {u.role}
                        </span>
                      </strong>
                      <span className="muted-text" style={{ textTransform: "none" }}>
                        {u.email} · {u.authProvider} · Plan: <b>{PLAN_LABELS[u.planCode] || u.planCode}</b>
                      </span>
                      <span className="muted-text" style={{ textTransform: "none" }}>
                        {u.businessCount} business{u.businessCount === 1 ? "" : "es"} · {u.transactionCount} transaction{u.transactionCount === 1 ? "" : "s"} · Joined {new Date(u.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="ledger-row__right">
                      <button
                        type="button"
                        className="btn btn--ghost btn--small"
                        onClick={() => {
                          setResetTarget(u);
                          setNewPassword("");
                          setConfirmPassword("");
                        }}
                      >
                        Reset Password
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--small"
                        disabled={isSelf || Boolean(actionBusy[`role-${u.id}`])}
                        title={isSelf ? "You cannot remove your own admin access" : undefined}
                        onClick={() => handleRoleToggle(u)}
                      >
                        {u.role === "admin" ? "Set Standard User" : "Make Admin"}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {tab === "analytics" && (
        <div className="two-col two-col--even">
          <section className="panel">
            <h2>Subscription Plan Distribution</h2>
            <ul className="budget-list">
              {(overview?.planBreakdown || []).map((p) => {
                const pct = Math.round((p.count / maxPlanCount) * 100);
                return (
                  <li key={p.code}>
                    <div className="budget__head">
                      <strong>{p.name}</strong>
                      <b>{p.count}</b>
                    </div>
                    <div className="bar bar--lg">
                      <div className="bar__fill" style={{ width: `${Math.max(4, pct)}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="panel">
            <h2>Recent System Audit Events</h2>
            {(overview?.recentAudit || []).length === 0 ? (
              <EmptyState icon="info" title="No recent events">
                Account changes, payment approvals, and password resets are logged here.
              </EmptyState>
            ) : (
              <ul className="ledger-list">
                {overview.recentAudit.map((l) => (
                  <li key={l.id} className="ledger-row">
                    <div>
                      <strong>{l.summary}</strong>
                      <span className="muted-text" style={{ textTransform: "none" }}>
                        {l.action} · User #{l.userId} · {l.workspaceId}
                      </span>
                    </div>
                    <span className="muted-text" style={{ textTransform: "none" }}>
                      {new Date(l.createdAt).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {resetTarget && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-pw-title"
          onClick={() => setResetTarget(null)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__head">
              <div>
                <p className="eyebrow">Account security</p>
                <h2 id="reset-pw-title" style={{ margin: 0 }}>
                  Reset Password
                </h2>
              </div>
              <button
                type="button"
                className="btn btn--ghost btn--small"
                aria-label="Close password reset modal"
                onClick={() => setResetTarget(null)}
              >
                <Icon name="x" size={16} />
              </button>
            </div>
            <p className="modal-card__lead">
              Set a new sign-in password for <strong>{resetTarget.name}</strong> ({resetTarget.email}).
            </p>
            <form className="tx-form" onSubmit={handleResetPassword}>
              <label>
                New password (minimum 6 characters)
                <input
                  type="password"
                  minLength={6}
                  maxLength={128}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  autoFocus
                />
              </label>
              <label>
                Confirm new password
                <input
                  type="password"
                  minLength={6}
                  maxLength={128}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />
              </label>
              <div className="modal-card__foot">
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setResetTarget(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn--primary" disabled={resetBusy}>
                  {resetBusy ? "Updating…" : "Update Password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
