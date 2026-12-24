import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { fmtMinor } from "../../../shared/money.js";
import StatCard from "./StatCard.jsx";
import Select from "./Select.jsx";
import EmptyState from "./EmptyState.jsx";
import Icon from "./Icon.jsx";
import CustomerImportModal from "./CustomerImportModal.jsx";
import { useToast } from "./Toast.jsx";

export default function CustomerDirectoryPanel({
  business,
  custRows,
  summary,
  onAddCustomer,
  onImportCustomers,
}) {
  const toast = useToast();
  const cur = business?.currency || "NGN";
  const mf = (m) => fmtMinor(m, cur);

  const [importOpen, setImportOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all"); // all | owing | overdue | settled
  const [sortBy, setSortBy] = useState("amount_owed"); // amount_owed | name | recent | date_added

  const filtered = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const list = custRows.filter((c) => {
      if (filter === "owing" && c.outstandingMinor <= 0) return false;
      if (filter === "overdue" && c.overdueMinor <= 0) return false;
      if (filter === "settled" && c.outstandingMinor > 0) return false;
      if (ql) {
        const hay = `${c.name} ${c.phone || ""} ${c.email || ""} ${c.address || ""}`.toLowerCase();
        if (!hay.includes(ql)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "date_added") {
        return new Date(b.dateAdded).getTime() - new Date(a.dateAdded).getTime();
      }
      if (sortBy === "recent") {
        const ta = a.lastTransactionDate ? new Date(a.lastTransactionDate).getTime() : 0;
        const tb = b.lastTransactionDate ? new Date(b.lastTransactionDate).getTime() : 0;
        return tb - ta || a.name.localeCompare(b.name);
      }
      return b.outstandingMinor - a.outstandingMinor || a.name.localeCompare(b.name);
    });
  }, [custRows, q, filter, sortBy]);

  async function handleSubmit(e) {
    e.preventDefault();
    setFormError("");
    setBusy(true);
    try {
      await onAddCustomer({ name, phone, email, address, notes });
      setName("");
      setPhone("");
      setEmail("");
      setAddress("");
      setNotes("");
      toast.success("Customer added to directory");
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ledger-section">
      <div className="stat-grid">
        <StatCard
          label="Total Customers"
          value={String(summary.totalCustomers)}
          tone="net"
          icon="users"
          onClick={() => setFilter("all")}
          active={filter === "all"}
          ariaLabel={`Total Customers ${summary.totalCustomers} — Show all customers`}
          hint={`Settled: ${summary.settledCount}`}
        />
        <StatCard
          label="Customers Owing"
          value={String(summary.withOutstandingCount)}
          tone="savings"
          icon="credit"
          onClick={() => setFilter("owing")}
          active={filter === "owing"}
          ariaLabel={`Customers Owing ${summary.withOutstandingCount} — Filter customers with open balances`}
          hint={`With overdue: ${summary.overdueCount}`}
        />
        <StatCard
          label="Customer Receivables"
          value={mf(summary.totalOutstandingMinor)}
          tone="projected"
          icon="wallet"
          to={business ? `/business?ws=${business.id}&tab=credit` : undefined}
          ariaLabel={`Customer Receivables ${mf(summary.totalOutstandingMinor)} — Open Credit & Loans`}
          hint={`Purchases: ${mf(summary.totalPurchasesMinor)}`}
        />
        <StatCard
          label="Overdue Customer Debt"
          value={mf(summary.totalOverdueMinor)}
          tone="expense"
          icon="arrowDown"
          onClick={() => setFilter("overdue")}
          active={filter === "overdue"}
          ariaLabel={`Overdue Customer Debt ${mf(summary.totalOverdueMinor)} — Filter overdue customers`}
          hint={`Collected: ${mf(summary.totalPaymentsMinor)}`}
        />
      </div>

      <div className="two-col">
        <section className="panel">
          <h2>Add Customer</h2>
          <p className="muted" style={{ marginTop: 0, marginBottom: 14 }}>
            Create a customer profile to track credit sales, loans, repayments, and payment reminders accurately.
          </p>
          <form className="tx-form" onSubmit={handleSubmit}>
            <label>
              Full or business name
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Chinedu Okafor"
                required
              />
            </label>
            <div className="tx-form__row">
              <label>
                Phone (WhatsApp)
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+2348012345678"
                />
              </label>
              <label>
                Email (optional)
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="customer@example.com"
                />
              </label>
            </div>
            <label>
              Address (optional)
              <input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street, market, or city"
              />
            </label>
            <label>
              Notes (optional)
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Credit terms or contact preference"
              />
            </label>
            {formError && <p className="form-error" role="alert">{formError}</p>}
            <button className="btn btn--primary" type="submit" disabled={busy}>
              Save Customer
            </button>
          </form>
        </section>

        <section className="panel">
          <div className="panel__head" style={{ flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
            <h2 style={{ margin: 0 }}>Customer Directory ({filtered.length})</h2>
            <button
              type="button"
              className="btn btn--secondary btn--small"
              onClick={() => setImportOpen(true)}
            >
              <Icon name="upload" size={14} /> Import CSV
            </button>
          </div>

          <div className="filters">
            <span className="filters__searchwrap">
              <Icon name="search" size={16} />
              <input
                className="filters__search"
                aria-label="Search customers by name or phone"
                placeholder="Search name or phone…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </span>
            <Select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter customers">
              <option value="all">All customers</option>
              <option value="owing">With balance</option>
              <option value="overdue">Overdue</option>
              <option value="settled">Settled</option>
            </Select>
            <Select value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort customers">
              <option value="amount_owed">Sort: Amount owed</option>
              <option value="name">Sort: Name (A–Z)</option>
              <option value="recent">Sort: Recent activity</option>
              <option value="date_added">Sort: Date added</option>
            </Select>
          </div>

          {filtered.length === 0 ? (
            <EmptyState icon="user" title="No matching customers">
              {custRows.length === 0
                ? "Add your first customer on the left to start tracking balances and history."
                : "Try clearing the search query or changing the customer filter."}
            </EmptyState>
          ) : (
            <div className="cust-list">
              {filtered.map((c) => {
                const statusText =
                  c.overdueMinor > 0
                    ? `Overdue (${mf(c.overdueMinor)})`
                    : c.outstandingMinor > 0
                      ? "Balance open"
                      : "Settled";
                const tone = c.overdueMinor > 0 ? "overdue" : c.outstandingMinor > 0 ? "owing" : "clear";
                const avatarTone = tone === "overdue" ? "expense" : tone === "owing" ? "loan" : "income";
                const initials =
                  String(c.name || "?")
                    .trim()
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase() || "")
                    .join("") || "?";
                return (
                  <article key={c.id} className={`cust-row cust-row--${tone}`}>
                    <span className={`tx-avatar tx-avatar--${avatarTone}`} aria-hidden="true">
                      {initials}
                    </span>
                    <div className="cust-row__main">
                      <div className="cust-row__title">
                        <Link
                          to={`/business/${business.id}/customers/${c.id}`}
                          className="cust-row__name"
                        >
                          {c.name}
                        </Link>
                        <span className={`cust-row__status ${c.overdueMinor > 0 ? "text-neg" : ""}`}>
                          {statusText}
                        </span>
                      </div>
                      <div className="ledger-meta-line">
                        <span>{c.phone || "No phone"}</span>
                        {c.email && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{c.email}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>
                          {c.totalTransactionsCount} transaction{c.totalTransactionsCount === 1 ? "" : "s"}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {c.lastTransactionDate
                            ? `Last activity ${new Date(c.lastTransactionDate).toLocaleDateString()}`
                            : `Added ${new Date(c.dateAdded).toLocaleDateString()}`}
                        </span>
                      </div>
                      <div className="cust-row__metrics">
                        <span>Purchases: <b>{mf(c.totalPurchasesMinor)}</b></span>
                        <span>Paid: <b>{mf(c.totalPaymentsMinor)}</b></span>
                        <span>
                          Balance:{" "}
                          <b className={c.outstandingMinor > 0 ? "text-neg" : ""}>
                            {mf(c.outstandingMinor)}
                          </b>
                        </span>
                      </div>
                    </div>

                    <div className="cust-row__actions">
                      <Link
                        to={`/contacts/${encodeURIComponent(c.contactId || `cust:${c.id}`)}`}
                        className="btn btn--ghost btn--small"
                        aria-label={`Open unified contact profile for ${c.name}`}
                      >
                        Unified Profile
                      </Link>
                      <Link
                        to={`/business/${business.id}/customers/${c.id}`}
                        className="btn btn--ghost btn--small"
                        aria-label={`Open ledger for ${c.name}`}
                      >
                        Open Ledger
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <CustomerImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        business={business}
        existingCustomers={custRows}
        onImportBatch={onImportCustomers}
      />
    </div>
  );
}
