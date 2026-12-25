import { useEffect, useMemo, useState } from "react";
import Select from "./Select.jsx";
import Icon from "./Icon.jsx";

const VOW_STATUS_LABEL = {
  paid: "Paid in full",
  partial: "Part paid",
  overdue: "Overdue",
  unpaid: "Unpaid",
};

export default function VowGroupsHub({
  summary,
  mf,
  activeGroupKey,
  onSelectGroup,
  onSaveGroup,
  onRenameGroup,
  onRemoveSavedGroup,
  onDeleteGroup,
  onDeleteFund,
  onStartNewFundForGroup,
  onOpenIndividualFund,
  onStartAddVowForFund,
  onCollectVow,
}) {
  const { groups, totals } = summary;
  const [groupSubView, setGroupSubView] = useState("funds"); // "funds" | "people"
  const [peopleSearch, setPeopleSearch] = useState("");
  const [peopleFundFilter, setPeopleFundFilter] = useState("all");
  const [peopleStatusFilter, setPeopleStatusFilter] = useState("all");

  // Save Group modal
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saveNote, setSaveNote] = useState("");
  const [saveErr, setSaveErr] = useState("");

  // Rename Group modal
  const [renamingGroup, setRenamingGroup] = useState(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameNote, setRenameNote] = useState("");
  const [renameErr, setRenameErr] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);

  const selectedGroup = useMemo(
    () => (activeGroupKey ? groups.find((g) => g.key === activeGroupKey) || null : null),
    [groups, activeGroupKey]
  );

  // Close modals on Escape
  useEffect(() => {
    if (!showSaveModal && !renamingGroup) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape" && !renameBusy) {
        setShowSaveModal(false);
        setRenamingGroup(null);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [showSaveModal, renamingGroup, renameBusy]);

  const filteredGroupVows = useMemo(() => {
    if (!selectedGroup) return [];
    const q = peopleSearch.trim().toLowerCase();
    return selectedGroup.allVows.filter((v) => {
      if (peopleFundFilter !== "all" && v.fundId !== peopleFundFilter) return false;
      if (peopleStatusFilter !== "all" && v.status !== peopleStatusFilter) return false;
      if (!q) return true;
      return (
        v.name.toLowerCase().includes(q) ||
        (v.phone || "").toLowerCase().includes(q) ||
        (v.fundName || "").toLowerCase().includes(q)
      );
    });
  }, [selectedGroup, peopleSearch, peopleFundFilter, peopleStatusFilter]);

  function openGroup(key) {
    onSelectGroup(key);
    setGroupSubView("funds");
    setPeopleSearch("");
    setPeopleFundFilter("all");
    setPeopleStatusFilter("all");
  }

  function handleSubmitSaveGroup(e) {
    e.preventDefault();
    setSaveErr("");
    const clean = saveName.trim();
    if (!clean) return setSaveErr("Enter a group, church, or fellowship name.");
    onSaveGroup({ name: clean, note: saveNote.trim() });
    setSaveName("");
    setSaveNote("");
    setShowSaveModal(false);
  }

  async function handleSubmitRename(e) {
    e.preventDefault();
    if (!renamingGroup || renameBusy) return;
    setRenameErr("");
    const clean = renameValue.trim();
    if (!clean) return setRenameErr("Enter a group or church name.");
    setRenameBusy(true);
    try {
      await onRenameGroup(renamingGroup, clean, renameNote.trim());
      setRenamingGroup(null);
    } catch (err) {
      setRenameErr(err.message || "Could not rename group.");
    } finally {
      setRenameBusy(false);
    }
  }

  function openRename(group) {
    setRenamingGroup(group);
    setRenameValue(group.name);
    setRenameNote(group.note || "");
    setRenameErr("");
  }

  return (
    <section className="panel vow-hub" aria-label="Saved groups and churches vow summary">
      {groups.length === 0 ? (
        <div className="vow-hub__empty-bar">
          <div>
            <p className="eyebrow" style={{ marginBottom: 4 }}>Saved groups &amp; churches</p>
            <strong style={{ display: "block", fontSize: 15 }}>
              Group multiple vows under one church or community
            </strong>
            <span className="muted-text">
              Save a church or group once to track Building, Burial, Harvest, and future pledges in one central summary.
            </span>
          </div>
          <button
            type="button"
            className="btn btn--secondary btn--small"
            onClick={() => {
              setSaveErr("");
              setShowSaveModal(true);
            }}
          >
            <Icon name="plus" size={14} /> Save Group / Church
          </button>
        </div>
      ) : !selectedGroup ? (
        <>
          <div className="vow-hub__head">
            <div>
              <p className="eyebrow" style={{ marginBottom: 3 }}>Central vow &amp; pledge summary</p>
              <h2 style={{ margin: 0 }}>Saved Groups &amp; Churches</h2>
              <span className="muted-text tabular-nums">
                {totals.groupCount} {totals.groupCount === 1 ? "group" : "groups"} · {totals.fundCount}{" "}
                {totals.fundCount === 1 ? "vow fund" : "vow funds"} · {totals.vowCount}{" "}
                {totals.vowCount === 1 ? "person" : "people"}
              </span>
            </div>
            <button
              type="button"
              className="btn btn--secondary btn--small"
              onClick={() => {
                setSaveErr("");
                setShowSaveModal(true);
              }}
            >
              <Icon name="plus" size={14} /> Save Group / Church
            </button>
          </div>

          <div className="vow-hub__totals">
            <div className="vow-hub__metric">
              <span>Total pledged</span>
              <strong className="tabular-nums">{mf(totals.totalPledgedMinor)}</strong>
            </div>
            <div className="vow-hub__metric">
              <span>Total collected</span>
              <strong className="tabular-nums text-pos">{mf(totals.totalCollectedMinor)}</strong>
            </div>
            <div className="vow-hub__metric">
              <span>Left to collect</span>
              <strong className={`tabular-nums ${totals.outstandingMinor > 0 ? "text-neg" : ""}`}>
                {mf(totals.outstandingMinor)}
              </strong>
            </div>
            <div className="vow-hub__metric">
              <span>Currently held</span>
              <strong className="tabular-nums">{mf(totals.heldBalanceMinor)}</strong>
            </div>
          </div>

          {totals.totalPledgedMinor > 0 && (
            <div className="vow-progress vow-hub__progress">
              <div className="bar">
                <div className="bar__fill bar__fill--ok" style={{ width: `${totals.pctCollected}%` }} />
              </div>
              <span className="muted-text tabular-nums">
                {totals.pctCollected}% collected across all groups
                {totals.overdueCount > 0 ? ` · ${totals.overdueCount} overdue` : ""}
              </span>
            </div>
          )}

          <div className="vow-group-grid">
            {groups.map((g) => (
              <article key={g.key} className="vow-group-card">
                <div className="vow-group-card__top">
                  <div className="vow-group-card__title">
                    <button
                      type="button"
                      className="vow-group-card__link"
                      onClick={() => openGroup(g.key)}
                    >
                      {g.name}
                    </button>
                    {g.note && <span className="muted-text">{g.note}</span>}
                    <span className="vow-group-card__campaigns">
                      {g.fundCount === 0
                        ? "No vow funds yet"
                        : `${g.fundCount} ${g.fundCount === 1 ? "vow fund" : "vow funds"} · ${g.funds
                            .slice(0, 2)
                            .map((f) => f.name)
                            .join(", ")}${g.fundCount > 2 ? ` +${g.fundCount - 2} more` : ""}`}
                    </span>
                  </div>
                  <div className="vow-group-card__icons">
                    <button
                      type="button"
                      className="btn btn--ghost btn--small"
                      aria-label={`Rename ${g.name}`}
                      title={`Rename ${g.name}`}
                      onClick={() => openRename(g)}
                    >
                      <Icon name="edit" size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost btn--small btn--danger"
                      aria-label={g.fundCount === 0 ? `Remove saved group ${g.name}` : `Delete group ${g.name} and its vow funds`}
                      title={g.fundCount === 0 ? `Remove saved group ${g.name}` : `Delete group ${g.name} and all ${g.fundCount} vow fund(s)`}
                      onClick={() => (g.fundCount === 0 ? onRemoveSavedGroup(g.key, g.name) : onDeleteGroup?.(g))}
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  </div>
                </div>

                {g.fundCount > 0 ? (
                  <>
                    <div className="vow-group-card__nums tabular-nums">
                      <span>Pledged <b>{mf(g.totalPledgedMinor)}</b></span>
                      <span>Collected <b className="text-pos">{mf(g.totalCollectedMinor)}</b></span>
                      <span>Left <b className={g.outstandingMinor > 0 ? "text-neg" : ""}>{mf(g.outstandingMinor)}</b></span>
                      <span>Held <b>{mf(g.heldBalanceMinor)}</b></span>
                    </div>
                    <div className="vow-progress">
                      <div className="bar">
                        <div className="bar__fill bar__fill--ok" style={{ width: `${g.pctCollected}%` }} />
                      </div>
                      <span className="muted-text tabular-nums">
                        {g.pctCollected}% · {g.vowCount} {g.vowCount === 1 ? "person" : "people"}
                        {g.overdueCount > 0 ? ` · ${g.overdueCount} overdue` : ""}
                      </span>
                    </div>
                  </>
                ) : (
                  <p className="muted-text" style={{ margin: "4px 0 0" }}>
                    Ready for your first vow fund (e.g. Building, Burial, Harvest).
                  </p>
                )}

                <div className="vow-group-card__actions">
                  {g.fundCount > 0 && (
                    <button
                      type="button"
                      className="btn btn--secondary btn--small"
                      onClick={() => openGroup(g.key)}
                    >
                      View all vows <Icon name="chevronRight" size={13} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn--primary btn--small"
                    onClick={() => onStartNewFundForGroup(g.name)}
                  >
                    <Icon name="plus" size={13} /> New Vow Fund
                  </button>
                </div>
              </article>
            ))}
          </div>
        </>
      ) : (
        <div className="vow-group-detail">
          <div className="vow-hub__head">
            <div>
              <button
                type="button"
                className="vow-back-link"
                onClick={() => onSelectGroup("")}
              >
                <Icon name="chevronLeft" size={14} /> All groups &amp; churches
              </button>
              <h2 style={{ margin: "4px 0 0" }}>{selectedGroup.name}</h2>
              <span className="muted-text tabular-nums">
                {selectedGroup.note ? `${selectedGroup.note} · ` : ""}
                {selectedGroup.fundCount} {selectedGroup.fundCount === 1 ? "vow fund" : "vow funds"} ·{" "}
                {selectedGroup.vowCount} {selectedGroup.vowCount === 1 ? "person" : "people"}
              </span>
            </div>
            <div className="vow-group-detail__cta">
              <button
                type="button"
                className="btn btn--ghost btn--small"
                onClick={() => openRename(selectedGroup)}
              >
                <Icon name="edit" size={14} /> Rename
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--small btn--danger"
                onClick={() =>
                  selectedGroup.fundCount === 0
                    ? onRemoveSavedGroup(selectedGroup.key, selectedGroup.name)
                    : onDeleteGroup?.(selectedGroup)
                }
                aria-label={`Delete group ${selectedGroup.name}`}
              >
                <Icon name="trash" size={14} /> Delete group
              </button>
              <button
                type="button"
                className="btn btn--primary btn--small"
                onClick={() => onStartNewFundForGroup(selectedGroup.name)}
              >
                <Icon name="plus" size={14} /> Add Vow Fund
              </button>
            </div>
          </div>

          <div className="vow-hub__totals">
            <div className="vow-hub__metric">
              <span>Total pledged</span>
              <strong className="tabular-nums">{mf(selectedGroup.totalPledgedMinor)}</strong>
            </div>
            <div className="vow-hub__metric">
              <span>Collected</span>
              <strong className="tabular-nums text-pos">{mf(selectedGroup.totalCollectedMinor)}</strong>
            </div>
            <div className="vow-hub__metric">
              <span>Left to collect</span>
              <strong className={`tabular-nums ${selectedGroup.outstandingMinor > 0 ? "text-neg" : ""}`}>
                {mf(selectedGroup.outstandingMinor)}
              </strong>
            </div>
            <div className="vow-hub__metric">
              <span>Held balance</span>
              <strong className="tabular-nums">{mf(selectedGroup.heldBalanceMinor)}</strong>
            </div>
          </div>

          {selectedGroup.totalPledgedMinor > 0 && (
            <div className="vow-progress vow-hub__progress">
              <div className="bar">
                <div className="bar__fill bar__fill--ok" style={{ width: `${selectedGroup.pctCollected}%` }} />
              </div>
              <span className="muted-text tabular-nums">
                {selectedGroup.pctCollected}% collected
                {selectedGroup.totalDisbursedMinor > 0
                  ? ` · ${mf(selectedGroup.totalDisbursedMinor)} disbursed`
                  : ""}
                {selectedGroup.overdueCount > 0 ? ` · ${selectedGroup.overdueCount} overdue` : ""}
              </span>
            </div>
          )}

          <div className="vow-detail-tabs" role="tablist" aria-label="Group view mode">
            <button
              type="button"
              role="tab"
              aria-selected={groupSubView === "funds"}
              className={`chip ${groupSubView === "funds" ? "chip--active" : ""}`}
              onClick={() => setGroupSubView("funds")}
            >
              By Vow Fund ({selectedGroup.fundCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={groupSubView === "people"}
              className={`chip ${groupSubView === "people" ? "chip--active" : ""}`}
              onClick={() => setGroupSubView("people")}
            >
              All People &amp; Vows ({selectedGroup.vowCount})
            </button>
          </div>

          {groupSubView === "funds" ? (
            selectedGroup.funds.length === 0 ? (
              <p className="muted-text" style={{ margin: "12px 0 0" }}>
                No vow funds created under {selectedGroup.name} yet. Click <b>Add Vow Fund</b> to create one.
              </p>
            ) : (
              <div className="vow-group-grid">
                {selectedGroup.funds.map((f) => {
                  const pct =
                    f.totalPledgedMinor > 0
                      ? Math.min(100, Math.round((f.totalVowCollectedMinor / f.totalPledgedMinor) * 100))
                      : 0;
                  return (
                    <article key={f.id} className="vow-group-card vow-group-card--fund">
                      <div className="vow-group-card__top">
                        <div className="vow-group-card__title">
                          <strong>{f.name}</strong>
                          <span className="vow-group-card__campaigns">
                            {f.status === "settled" ? "Settled" : "Active"} · {f.vowCount || 0}{" "}
                            {f.vowCount === 1 ? "person" : "people"}
                            {f.notes ? ` · ${f.notes}` : ""}
                          </span>
                        </div>
                      </div>
                      <div className="vow-group-card__nums tabular-nums">
                        <span>Pledged <b>{mf(f.totalPledgedMinor)}</b></span>
                        <span>Collected <b className="text-pos">{mf(f.totalVowCollectedMinor)}</b></span>
                        <span>Left <b className={f.outstandingPledgeMinor > 0 ? "text-neg" : ""}>{mf(f.outstandingPledgeMinor)}</b></span>
                        <span>Held <b>{mf(f.heldBalanceMinor)}</b></span>
                      </div>
                      <div className="vow-progress">
                        <div className="bar">
                          <div className="bar__fill bar__fill--ok" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="muted-text tabular-nums">{pct}% collected</span>
                      </div>
                      <div className="vow-group-card__actions">
                        <button
                          type="button"
                          className="btn btn--secondary btn--small"
                          onClick={() => onOpenIndividualFund(f.id)}
                        >
                          Open individual view
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost btn--small"
                          onClick={() => onStartAddVowForFund(f.id)}
                        >
                          <Icon name="plus" size={13} /> Add vow
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost btn--small btn--danger"
                          onClick={() => onDeleteFund?.(f)}
                          aria-label={`Delete vow fund ${f.name}`}
                        >
                          <Icon name="trash" size={13} /> Delete fund
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )
          ) : (
            <div className="vow-roster vow-roster--central">
              <div className="vow-central-filters">
                <input
                  type="search"
                  className="vow-roster__search"
                  value={peopleSearch}
                  onChange={(e) => setPeopleSearch(e.target.value)}
                  placeholder="Search person, phone, or vow fund…"
                  aria-label={`Search all vows under ${selectedGroup.name}`}
                />
                {selectedGroup.funds.length > 1 && (
                  <Select
                    value={peopleFundFilter}
                    onChange={(e) => setPeopleFundFilter(e.target.value)}
                    aria-label="Filter by vow fund"
                  >
                    <option value="all">All vow funds</option>
                    {selectedGroup.funds.map((f) => (
                      <option key={f.id} value={f.id}>{f.name}</option>
                    ))}
                  </Select>
                )}
              </div>

              <div className="vow-status-filters" role="group" aria-label="Filter by payment status">
                {[
                  ["all", `All (${selectedGroup.vowCount})`],
                  ["overdue", `Overdue (${selectedGroup.overdueCount})`],
                  ["partial", `Part paid (${selectedGroup.partialCount})`],
                  ["unpaid", `Unpaid (${selectedGroup.unpaidCount})`],
                  ["paid", `Paid (${selectedGroup.paidCount})`],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`chip chip--sm ${peopleStatusFilter === key ? "chip--active" : ""}`}
                    onClick={() => setPeopleStatusFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {filteredGroupVows.length === 0 ? (
                <p className="muted-text" style={{ margin: "10px 0 4px" }}>
                  No vows match your current filter.
                </p>
              ) : (
                filteredGroupVows.map((v) => {
                  const avatarTone =
                    v.status === "paid"
                      ? "income"
                      : v.status === "overdue"
                        ? "expense"
                        : v.status === "partial"
                          ? "savings"
                          : "held";
                  const initials =
                    String(v.name || "?")
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((w) => w[0]?.toUpperCase() || "")
                      .join("") || "?";
                  return (
                    <div key={`${v.fundId}:${v.id}`} className={`vow-row vow-row--${v.status}`}>
                      <span className={`tx-avatar tx-avatar--sm tx-avatar--${avatarTone}`} aria-hidden="true">
                        {initials}
                      </span>
                      <div className="vow-row__main">
                        <div className="vow-row__top">
                          <strong>{v.name}</strong>
                          <span className="vow-fund-label">{v.fundName}</span>
                          <span className={`vow-status vow-status--${v.status}`}>
                            {VOW_STATUS_LABEL[v.status] || v.status}
                          </span>
                        </div>
                        <span className="muted-text tabular-nums">
                          Vowed {mf(v.pledgedMinor)} · Paid {mf(v.paidMinor)}
                          {v.balanceMinor > 0 ? ` · Left ${mf(v.balanceMinor)}` : ""}
                          {v.phone ? ` · ${v.phone}` : ""}
                          {v.dueDate ? ` · Due ${new Date(v.dueDate).toLocaleDateString()}` : ""}
                        </span>
                        <div className="vow-row__bar">
                          <div style={{ width: `${v.pctPaid}%` }} />
                        </div>
                      </div>
                      <div className="vow-row__actions">
                        {v.balanceMinor > 0 && (
                          <button
                            type="button"
                            className="btn btn--secondary btn--small"
                            onClick={() => onCollectVow(v.fundId, v)}
                          >
                            Collect
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}

      {showSaveModal && (
        <div
          className="modal-backdrop modal-backdrop--sheet-mobile"
          role="dialog"
          aria-modal="true"
          aria-label="Save group or church"
          onClick={() => setShowSaveModal(false)}
        >
          <div className="modal-card modal-card--compact" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__head">
              <div>
                <p className="eyebrow">Vow &amp; pledge groups</p>
                <h2 style={{ margin: 0 }}>Save group or church</h2>
              </div>
              <button
                type="button"
                className="btn btn--ghost btn--small"
                aria-label="Close save group modal"
                onClick={() => setShowSaveModal(false)}
              >
                <Icon name="x" size={16} />
              </button>
            </div>
            <p className="modal-card__lead">
              Save a church, fellowship, or family group once so you can attach multiple vows (like Building and Burial) under it and track them together.
            </p>
            <form className="tx-form" onSubmit={handleSubmitSaveGroup}>
              <label>
                Group, church or beneficiary name
                <input
                  value={saveName}
                  onChange={(e) => setSaveName(e.target.value)}
                  placeholder="e.g. Grace Parish / Youth Fellowship"
                  autoFocus
                  required
                />
              </label>
              <label>
                Note or contact (optional)
                <input
                  value={saveNote}
                  onChange={(e) => setSaveNote(e.target.value)}
                  placeholder="e.g. Parish branch or treasurer phone"
                />
              </label>
              {saveErr && <p className="form-error" role="alert">{saveErr}</p>}
              <div className="modal-card__foot">
                <button type="button" className="btn btn--ghost" onClick={() => setShowSaveModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn--primary">
                  Save Group
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {renamingGroup && (
        <div
          className="modal-backdrop modal-backdrop--sheet-mobile"
          role="dialog"
          aria-modal="true"
          aria-label={`Rename ${renamingGroup.name}`}
          onClick={() => !renameBusy && setRenamingGroup(null)}
        >
          <div className="modal-card modal-card--compact" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__head">
              <div>
                <p className="eyebrow">Update group / church</p>
                <h2 style={{ margin: 0 }}>Edit &ldquo;{renamingGroup.name}&rdquo;</h2>
              </div>
              <button
                type="button"
                className="btn btn--ghost btn--small"
                aria-label="Close rename modal"
                disabled={renameBusy}
                onClick={() => setRenamingGroup(null)}
              >
                <Icon name="x" size={16} />
              </button>
            </div>
            <p className="modal-card__lead">
              {renamingGroup.fundCount > 0
                ? `Renaming updates all ${renamingGroup.fundCount} vow fund${renamingGroup.fundCount === 1 ? "" : "s"} under this group across synced devices.`
                : "Update this saved group's name or note."}
            </p>
            <form className="tx-form" onSubmit={handleSubmitRename}>
              <label>
                Group / church name
                <input
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  autoFocus
                  required
                />
              </label>
              <label>
                Note or contact (optional)
                <input
                  value={renameNote}
                  onChange={(e) => setRenameNote(e.target.value)}
                  placeholder="e.g. Parish branch or treasurer phone"
                />
              </label>
              {renameErr && <p className="form-error" role="alert">{renameErr}</p>}
              <div className="modal-card__foot">
                <button
                  type="button"
                  className="btn btn--ghost"
                  disabled={renameBusy}
                  onClick={() => setRenamingGroup(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn--primary" disabled={renameBusy}>
                  {renameBusy ? "Saving..." : "Save changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
