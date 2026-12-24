import { useEffect, useMemo, useState } from "react";
import { api, hasAuthSession } from "../api.js";
import { useData } from "../lib/store.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { fmtMinor } from "../../../shared/money.js";
import { txMinor } from "../../../shared/ledger.js";
import EmptyState from "./EmptyState.jsx";
import Icon from "./Icon.jsx";

export default function PersonalAuditPanel() {
  const { user } = useAuth();
  const {
    allTransactions,
    personalObligations,
    personalRepayments,
    externalProjects,
    projectEntries,
  } = useData();
  const [serverLogs, setServerLogs] = useState([]);
  const [loadingServer, setLoadingServer] = useState(
    () => Boolean(hasAuthSession() && (typeof navigator === "undefined" || navigator.onLine !== false))
  );
  const cur = user?.currency || "NGN";

  useEffect(() => {
    if (!hasAuthSession() || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
    let alive = true;
    api
      .auditLogs()
      .then((res) => {
        if (alive) setServerLogs(res.logs || []);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoadingServer(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const localEvents = useMemo(() => {
    const items = [];
    const reversedTxIds = new Set(allTransactions.filter((t) => t.reversalOf).map((t) => t.reversalOf));
    for (const t of allTransactions) {
      if (t.reversalOf || reversedTxIds.has(t.id) || t.cancelled) {
        items.push({
          id: `tx-${t.id}`,
          date: t.date,
          scope: "Personal",
          kind: t.reversalOf ? "Transaction reversal" : "Reversed transaction",
          summary: `${t.note || t.type}${t.cancelReason ? ` (${t.cancelReason})` : ""}`,
          amountMinor: txMinor(t),
        });
      }
    }
    for (const o of personalObligations) {
      if (o.cancelledAt) {
        items.push({
          id: `pob-${o.id}`,
          date: o.cancelledAt,
          scope: "Borrowing / Lending",
          kind: "Cancelled obligation",
          summary: `${o.kind === "borrowed" ? "Borrowed from" : "Lent to"} ${o.counterparty}: ${o.cancelReason || "Cancelled"}`,
          amountMinor: o.principalMinor,
        });
      }
    }
    for (const r of personalRepayments) {
      if (r.reversalOf) {
        items.push({
          id: `prep-${r.id}`,
          date: r.date,
          scope: "Borrowing / Lending",
          kind: "Repayment reversal",
          summary: `${r.reference} — ${r.note || "Reversed repayment"}`,
          amountMinor: r.amountMinor,
        });
      }
    }
    const projName = new Map(externalProjects.map((p) => [p.id, p.name]));
    for (const e of projectEntries) {
      if (e.reversalOf) {
        items.push({
          id: `pe-${e.id}`,
          date: e.date,
          scope: projName.get(e.projectId) || "External Project",
          kind: "Project entry reversal",
          summary: `${e.reference} — ${e.description}`,
          amountMinor: e.amountMinor,
        });
      }
    }
    return items.sort((a, b) => new Date(b.date) - new Date(a.date));
  }, [allTransactions, personalObligations, personalRepayments, externalProjects, projectEntries]);

  return (
    <div className="two-col two-col--even">
      <section className="panel">
        <div className="panel__head">
          <h2>Reversals &amp; Cancellations ({localEvents.length})</h2>
        </div>
        {localEvents.length === 0 ? (
          <EmptyState icon="transactions" title="No reversals or cancellations yet">
            When you reverse a posted transaction, repayment, or project entry, both the original and reversal records remain preserved here.
          </EmptyState>
        ) : (
          <ul className="ledger-list">
            {localEvents.map((ev) => (
              <li key={ev.id} className="ledger-row ledger-row--styled ledger-row--expense">
                <span className="tx-avatar tx-avatar--sm tx-avatar--expense" aria-hidden="true">
                  <Icon name="alert" size={14} stroke={2.1} />
                </span>
                <div className="ledger-row__main">
                  <strong>{ev.kind}</strong>
                  <span className="muted-text">
                    {new Date(ev.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })} · {ev.scope} · {ev.summary}
                  </span>
                </div>
                <div className="ledger-row__right">
                  <b className="tabular-nums">{fmtMinor(ev.amountMinor, cur)}</b>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel">
        <div className="panel__head">
          <h2>Account Activity Log ({serverLogs.length})</h2>
          {loadingServer && <span className="muted-text">Refreshing…</span>}
        </div>
        {serverLogs.length === 0 ? (
          <EmptyState icon="shield" title="No synced audit events yet">
            Material changes across personal ledgers, obligations, external projects, and business workspaces appear here when online.
          </EmptyState>
        ) : (
          <ul className="ledger-list">
            {serverLogs.map((log) => (
              <li key={log.id} className="ledger-row ledger-row--styled ledger-row--repayment">
                <span className="tx-avatar tx-avatar--sm tx-avatar--repayment" aria-hidden="true">
                  <Icon name="shield" size={14} stroke={2.1} />
                </span>
                <div className="ledger-row__main">
                  <strong>{log.summary}</strong>
                  <span className="muted-text">
                    {new Date(log.createdAt).toLocaleString()} · {log.workspaceId} · {log.action}
                  </span>
                </div>
                <div className="ledger-row__right">
                  <Icon name="check" size={16} className="muted-text" />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
