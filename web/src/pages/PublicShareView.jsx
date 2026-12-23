import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { fmtMinor } from "../../../shared/money.js";
import Brand from "../components/Brand.jsx";
import EmptyState from "../components/EmptyState.jsx";

export default function PublicShareView() {
  const { token } = useParams();
  const [state, setState] = useState({ loading: true, error: "", data: null });

  useEffect(() => {
    let active = true;
    fetch(`/api/shares/public/${encodeURIComponent(token || "")}`)
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error || "This link is unavailable.");
        return body;
      })
      .then((data) => {
        if (active) setState({ loading: false, error: "", data });
      })
      .catch((err) => {
        if (active) setState({ loading: false, error: err.message, data: null });
      });
    return () => {
      active = false;
    };
  }, [token]);

  const p = state.data?.payload;
  const cur = p?.currency || "NGN";
  const mf = (m) => fmtMinor(m || 0, cur);
  const isHeld = p?.resourceType === "held_fund";

  return (
    <div className="public-share-shell">
      <div className="public-share-card">
        <header className="public-share-head">
          <Brand size={34} onDark={false} />
          <span className="public-share-tag">Shared Summary</span>
        </header>

        {state.loading ? (
          <p className="muted" style={{ padding: "32px 0", textAlign: "center" }}>Loading shared summary…</p>
        ) : state.error || !p ? (
          <EmptyState
            icon="lock"
            title="Link unavailable"
            action={<Link to="/" className="btn btn--primary btn--small">Go to Datamesolution Finance</Link>}
          >
            {state.error || "This shared link may have expired or been revoked by its owner."}
          </EmptyState>
        ) : (
          <>
            <div className="public-share-title-block">
              <p className="eyebrow">{p.kindLabel}</p>
              <h1>{p.name}</h1>
              <p className="muted" style={{ margin: 0 }}>
                {[
                  p.sponsor ? `${isHeld ? "Owner" : "Sponsor"}: ${p.sponsor}` : null,
                  p.status ? `Status: ${p.status}` : null,
                  p.lastActivityDate ? `Last activity: ${p.lastActivityDate}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>

            {p.privacy?.includeAmounts && p.summary && (
              <div className="public-share-metrics">
                {isHeld ? (
                  <>
                    <div><span>Received to hold</span><strong>{mf(p.summary.totalHeldInMinor)}</strong></div>
                    <div><span>Disbursed</span><strong>{mf(p.summary.totalDisbursedMinor)}</strong></div>
                    <div><span>Held balance</span><strong className="text-pos">{mf(p.summary.heldBalanceMinor)}</strong></div>
                  </>
                ) : (
                  <>
                    <div><span>Paid on behalf</span><strong>{mf(p.summary.totalExpensePaidMinor)}</strong></div>
                    <div><span>Expected reimbursement</span><strong>{mf(p.summary.totalExpectedReimbursementMinor)}</strong></div>
                    <div><span>Reimbursed</span><strong className="text-pos">{mf(p.summary.totalReimbursedMinor)}</strong></div>
                    <div><span>Outstanding</span><strong>{mf(p.summary.outstandingReimbursementMinor)}</strong></div>
                  </>
                )}
              </div>
            )}

            {p.notes && (
              <div className="public-share-note">
                <p className="eyebrow" style={{ marginBottom: 4 }}>Notes</p>
                <p style={{ margin: 0 }}>{p.notes}</p>
              </div>
            )}

            {Array.isArray(p.entries) && p.entries.length > 0 && (
              <div className="public-share-entries">
                <p className="eyebrow" style={{ marginBottom: 8 }}>Included Entries ({p.entries.length})</p>
                <div className="ob-payments">
                  {p.entries.map((e, i) => (
                    <div key={i} className="ob-payment-row">
                      <span>
                        {[e.date, String(e.entryKind || "").replace(/_/g, " "), e.description, e.reference ? `(${e.reference})` : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      {e.amountMinor != null && <b>{mf(e.amountMinor)}</b>}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <footer className="public-share-foot">
              <span>Shared via Datamesolution Finance · Read-only privacy-filtered snapshot</span>
              {state.data?.expiresAt && (
                <span>Expires {new Date(state.data.expiresAt).toLocaleDateString()}</span>
              )}
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
