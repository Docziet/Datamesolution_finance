import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { useData } from "../lib/store.jsx";
import { fmtMinor, parseMoney } from "../../../shared/money.js";
import {
  buildVowGroupSummaries,
  normalizeGroupKey,
  parseVowNote,
  projectState,
} from "../../../shared/ledger.js";
import { inputDateToISO, toInputDate } from "../lib/dates.js";
import Select from "./Select.jsx";
import EmptyState from "./EmptyState.jsx";
import Icon from "./Icon.jsx";
import { useToast } from "./Toast.jsx";
import ProjectShareModal from "./ProjectShareModal.jsx";
import VowGroupsHub from "./VowGroupsHub.jsx";
import HeldFundImportModal from "./HeldFundImportModal.jsx";

const SAVED_GROUPS_KEY = "dm_saved_vow_groups_v1";
const GUIDE_DISMISSED_KEY = "dm_held_funds_guide_dismissed_v1";

function loadSavedVowGroups() {
  try {
    const raw = localStorage.getItem(SAVED_GROUPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) =>
        typeof item === "string"
          ? { name: item.trim(), note: "" }
          : { name: String(item?.name || "").trim(), note: String(item?.note || "").trim() }
      )
      .filter((item) => item.name);
  } catch {
    return [];
  }
}

function persistSavedVowGroups(list) {
  try {
    localStorage.setItem(SAVED_GROUPS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

const CHANNELS = ["Cash", "Bank transfer", "POS", "Mobile wallet", "Other"];

const REIMB_STATUS_LABEL = {
  pending_reimbursement: "Pending reimbursement",
  partially_reimbursed: "Partially reimbursed",
  fully_reimbursed: "Fully reimbursed",
  not_reimbursable: "Not reimbursable",
  cancelled: "Cancelled",
};

const ENTRY_KIND_LABEL = {
  expense_paid: "Expense paid on behalf",
  reimbursement_received: "Reimbursement received",
  fund_held: "Third-party funds held",
  fund_disbursed: "Disbursed from held funds",
  vow_pledged: "Vow / pledge recorded",
  vow_payment: "Vow payment collected",
};

const VOW_STATUS_LABEL = {
  paid: "Paid in full",
  partial: "Part paid",
  overdue: "Overdue",
  unpaid: "Unpaid",
};

const ENTRY_VISUAL = {
  expense_paid: { kind: "expense", icon: "arrowUp", sign: "−" },
  reimbursement_received: { kind: "income", icon: "arrowDown", sign: "+" },
  fund_held: { kind: "held", icon: "wallet", sign: "+" },
  fund_disbursed: { kind: "expense", icon: "send", sign: "−" },
  vow_pledged: { kind: "pledge", icon: "users", sign: "" },
  vow_payment: { kind: "income", icon: "check", sign: "+" },
};

function initialsOf(name) {
  return String(name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("") || "?";
}

export default function ExternalProjectsPanel() {
  const { user } = useAuth();
  const toast = useToast();
  const {
    externalProjects,
    projectEntries,
    personalLedger,
    addExternalProject,
    updateExternalProjectStatus,
    recordProjectEntry,
    recordVowWithOptionalPayment,
    reverseProjectEntry,
    deleteExternalProject,
    deleteVowGroup,
    deleteProjectEntry,
    renameVowGroup,
    importHeldFundBatch,
  } = useData();

  const cur = user?.currency || "NGN";
  const mf = (m) => fmtMinor(m, cur);
  const today = toInputDate(new Date());

  const createFormRef = useRef(null);
  const projNameInputRef = useRef(null);
  const entryFormRef = useRef(null);
  const listSectionRef = useRef(null);

  // Saved vow groups / churches (local bookmarks + auto-synced from vow_fund.sponsor)
  const [savedGroups, setSavedGroups] = useState(loadSavedVowGroups);
  const [activeGroupKey, setActiveGroupKey] = useState("");
  const [groupFilterKey, setGroupFilterKey] = useState("all");
  const [focusedProjId, setFocusedProjId] = useState("");
  const [useNewGroupInput, setUseNewGroupInput] = useState(false);
  const [saveNewGroupBookmark, setSaveNewGroupBookmark] = useState(true);

  // New project / fund form
  const [projName, setProjName] = useState("");
  const [projSponsor, setProjSponsor] = useState("");
  const [projKind, setProjKind] = useState("reimbursable_project");
  const [projNotes, setProjNotes] = useState("");
  const [projErr, setProjErr] = useState("");
  const [projBusy, setProjBusy] = useState(false);

  // New project entry form
  const [selectedProjId, setSelectedProjId] = useState("");
  const [entryKind, setEntryKind] = useState("expense_paid");
  const [desc, setDesc] = useState("");
  const [amt, setAmt] = useState("");
  const [date, setDate] = useState(today);
  const [dueDate, setDueDate] = useState("");
  const [isReimbursable, setIsReimbursable] = useState(true);
  const [expectedReimb, setExpectedReimb] = useState("");
  const [channel, setChannel] = useState("Bank transfer");
  const [notes, setNotes] = useState("");
  const [attachment, setAttachment] = useState("");
  const [attachmentName, setAttachmentName] = useState("");
  const [entryErr, setEntryErr] = useState("");
  const [entryBusy, setEntryBusy] = useState(false);

  // Vow-specific fields
  const [vowPhone, setVowPhone] = useState("");
  const [vowPayMode, setVowPayMode] = useState("none"); // "none" | "part" | "full"
  const [vowInitialAmt, setVowInitialAmt] = useState("");
  const [selectedPledgeId, setSelectedPledgeId] = useState("");
  const [vowSearch, setVowSearch] = useState({}); // projectId -> search string

  const [kindFilter, setKindFilter] = useState("all");
  const [previewAttachment, setPreviewAttachment] = useState(null);
  const [sharingProject, setSharingProject] = useState(null);
  const [confirmDeleteProj, setConfirmDeleteProj] = useState(null);
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState(null);
  const [removeBookmarkOnDelete, setRemoveBookmarkOnDelete] = useState(false);
  const [confirmDeleteEntry, setConfirmDeleteEntry] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importTargetId, setImportTargetId] = useState("");
  const [vowSortBy, setVowSortBy] = useState("sheet_order"); // sheet_order | newest | balance | name
  const [guideDismissed, setGuideDismissed] = useState(() => {
    try {
      return localStorage.getItem(GUIDE_DISMISSED_KEY) === "1";
    } catch {
      return false;
    }
  });

  function openImportModal(projId = "") {
    setImportTargetId(projId || activeProjects[0]?.id || "");
    setImportOpen(true);
  }

  function dismissGuide() {
    setGuideDismissed(true);
    try {
      localStorage.setItem(GUIDE_DISMISSED_KEY, "1");
    } catch {
      // ignore storage quota errors
    }
  }

  useEffect(() => {
    if (!confirmDeleteProj && !confirmDeleteEntry && !confirmDeleteGroup) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape" && !deleteBusy) {
        setConfirmDeleteProj(null);
        setConfirmDeleteEntry(null);
        setConfirmDeleteGroup(null);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [confirmDeleteProj, confirmDeleteEntry, confirmDeleteGroup, deleteBusy]);

  const projectRows = useMemo(() => {
    const now = new Date();
    return externalProjects.map((p) => {
      const st = projectState(p, projectEntries, now);
      const entries = projectEntries.filter((e) => e.projectId === p.id);
      return { ...st, entries };
    });
  }, [externalProjects, projectEntries]);

  const activeProjects = useMemo(
    () => projectRows.filter((p) => p.status !== "cancelled"),
    [projectRows]
  );

  const effectiveProjectId = useMemo(() => {
    if (selectedProjId && activeProjects.some((p) => p.id === selectedProjId)) return selectedProjId;
    return activeProjects[0]?.id || "";
  }, [selectedProjId, activeProjects]);

  const activeProj = useMemo(
    () => activeProjects.find((p) => p.id === effectiveProjectId) || null,
    [activeProjects, effectiveProjectId]
  );

  const availableEntryKinds = useMemo(() => {
    if (!activeProj) return ["expense_paid", "reimbursement_received"];
    if (activeProj.kind === "vow_fund") return ["vow_pledged", "vow_payment", "fund_disbursed"];
    return activeProj.kind === "third_party_fund"
      ? ["fund_held", "fund_disbursed"]
      : ["expense_paid", "reimbursement_received"];
  }, [activeProj]);

  const effectiveEntryKind = availableEntryKinds.includes(entryKind)
    ? entryKind
    : availableEntryKinds[0];

  const openVowPledges = useMemo(
    () => (activeProj?.vowPledges || []).filter((v) => v.balanceMinor > 0),
    [activeProj]
  );

  const effectivePledgeId = useMemo(() => {
    if (selectedPledgeId && openVowPledges.some((v) => v.id === selectedPledgeId)) {
      return selectedPledgeId;
    }
    return openVowPledges[0]?.id || "";
  }, [selectedPledgeId, openVowPledges]);

  const selectedPledge = useMemo(
    () => openVowPledges.find((v) => v.id === effectivePledgeId) || null,
    [openVowPledges, effectivePledgeId]
  );

  const vowGroupSummary = useMemo(
    () => buildVowGroupSummaries(projectRows, savedGroups),
    [projectRows, savedGroups]
  );

  function upsertSavedGroup({ name, note = "" }) {
    const clean = String(name || "").trim();
    const key = normalizeGroupKey(clean);
    if (!key) return;
    setSavedGroups((prev) => {
      const idx = prev.findIndex((g) => normalizeGroupKey(g.name) === key);
      const next =
        idx >= 0
          ? prev.map((g, i) => (i === idx ? { name: clean, note: note || g.note || "" } : g))
          : [...prev, { name: clean, note }];
      persistSavedVowGroups(next);
      return next;
    });
  }

  function handleSaveGroupModal({ name, note }) {
    upsertSavedGroup({ name, note });
    toast.success(`Saved "${name}" for future vows`);
  }

  function handleRemoveSavedGroup(key, name) {
    setSavedGroups((prev) => {
      const next = prev.filter((g) => normalizeGroupKey(g.name) !== key);
      persistSavedVowGroups(next);
      return next;
    });
    if (activeGroupKey === key) setActiveGroupKey("");
    if (groupFilterKey === key) setGroupFilterKey("all");
    toast.success(`Removed saved group "${name}"`);
  }

  async function handleRenameGroup(group, newName, newNote) {
    const cleanNew = String(newName || "").trim();
    const oldKey = group.key;
    const newKey = normalizeGroupKey(cleanNew);
    if (group.fundCount > 0 && (cleanNew !== group.name || oldKey !== newKey)) {
      await renameVowGroup(group.name, cleanNew);
    }
    setSavedGroups((prev) => {
      const withoutOld = prev.filter((g) => normalizeGroupKey(g.name) !== oldKey);
      const existingNew = withoutOld.findIndex((g) => normalizeGroupKey(g.name) === newKey);
      const next =
        existingNew >= 0
          ? withoutOld.map((g, i) => (i === existingNew ? { name: cleanNew, note: newNote } : g))
          : [...withoutOld, { name: cleanNew, note: newNote }];
      persistSavedVowGroups(next);
      return next;
    });
    if (activeGroupKey === oldKey) setActiveGroupKey(newKey);
    if (groupFilterKey === oldKey) setGroupFilterKey(newKey);
    toast.success(`Updated group to "${cleanNew}"`);
  }

  function handleStartNewFundForGroup(groupName) {
    setProjKind("vow_fund");
    setProjSponsor(groupName);
    setUseNewGroupInput(false);
    setProjErr("");
    createFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(() => projNameInputRef.current?.focus(), 250);
  }

  function handleOpenIndividualFund(fundId) {
    setKindFilter("vow_fund");
    setGroupFilterKey("all");
    setFocusedProjId(fundId);
    setSelectedProjId(fundId);
    listSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleStartAddVowForFund(fundId) {
    setSelectedProjId(fundId);
    setEntryKind("vow_pledged");
    setEntryErr("");
    entryFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleCollectFromCentral(fundId, vow) {
    setSelectedProjId(fundId);
    setEntryKind("vow_payment");
    setSelectedPledgeId(vow.id);
    setAmt(String(vow.balanceMinor / 100));
    setEntryErr("");
    entryFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const filteredProjects = useMemo(() => {
    if (focusedProjId) {
      return projectRows.filter((p) => p.id === focusedProjId);
    }
    return projectRows.filter((p) => {
      if (kindFilter !== "all" && p.kind !== kindFilter) return false;
      if (groupFilterKey !== "all") {
        if (p.kind !== "vow_fund") return false;
        if (normalizeGroupKey(p.sponsor) !== groupFilterKey) return false;
      }
      return true;
    });
  }, [projectRows, kindFilter, groupFilterKey, focusedProjId]);

  async function handleCreateProject(e) {
    e.preventDefault();
    setProjErr("");
    setProjBusy(true);
    try {
      const created = await addExternalProject({
        name: projName,
        sponsor: projSponsor,
        kind: projKind,
        currency: cur,
        notes: projNotes,
      });
      if (created.kind === "vow_fund" && saveNewGroupBookmark && projSponsor.trim()) {
        upsertSavedGroup({ name: projSponsor.trim() });
      }
      setProjName("");
      if (created.kind !== "vow_fund" || !useNewGroupInput) {
        setProjSponsor("");
      }
      setProjNotes("");
      setUseNewGroupInput(false);
      setFocusedProjId("");
      setSelectedProjId(created.id);
      setEntryKind(
        created.kind === "vow_fund"
          ? "vow_pledged"
          : created.kind === "third_party_fund"
            ? "fund_held"
            : "expense_paid"
      );
      toast.success(
        created.kind === "vow_fund"
          ? "Vow / pledge fund created"
          : created.kind === "third_party_fund"
            ? "Third-party held fund created"
            : "External project created"
      );
    } catch (err) {
      setProjErr(err.message);
    } finally {
      setProjBusy(false);
    }
  }

  function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) {
      setAttachment("");
      setAttachmentName("");
      return;
    }
    if (file.size > 240_000) {
      setEntryErr("Receipt attachment must be under 240 KB so it syncs reliably offline.");
      e.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setAttachment(reader.result);
        setAttachmentName(file.name);
        setEntryErr("");
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleCreateEntry(e) {
    e.preventDefault();
    setEntryErr("");
    if (!effectiveProjectId) return setEntryErr("Create or choose a project/fund first.");
    const amountMinor = parseMoney(amt);
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      return setEntryErr("Enter an amount greater than 0.");
    }
    if (effectiveEntryKind === "vow_pledged") {
      if (!desc.trim()) return setEntryErr("Enter the person's full name.");
      let initialPaidMinor = 0;
      if (vowPayMode === "full") {
        initialPaidMinor = amountMinor;
      } else if (vowPayMode === "part") {
        initialPaidMinor = parseMoney(vowInitialAmt);
        if (!Number.isSafeInteger(initialPaidMinor) || initialPaidMinor <= 0) {
          return setEntryErr("Enter the part payment received now (above 0).");
        }
        if (initialPaidMinor > amountMinor) {
          return setEntryErr("Initial payment cannot exceed the vowed amount.");
        }
      }
      if (dueDate && dueDate < date) {
        return setEntryErr("Promised due date cannot be earlier than the pledge date.");
      }
      setEntryBusy(true);
      try {
        await recordVowWithOptionalPayment({
          projectId: effectiveProjectId,
          name: desc.trim(),
          phone: vowPhone.trim(),
          pledgeMinor: amountMinor,
          initialPaidMinor,
          date: inputDateToISO(date),
          dueDate: dueDate ? inputDateToISO(dueDate) : null,
          channel,
          notes,
        });
        setDesc("");
        setAmt("");
        setVowPhone("");
        setVowPayMode("none");
        setVowInitialAmt("");
        setDueDate("");
        setNotes("");
        toast.success(
          initialPaidMinor === amountMinor
            ? "Vow recorded and marked paid in full"
            : initialPaidMinor > 0
              ? "Vow and initial part payment recorded"
              : "Vow pledge recorded"
        );
      } catch (err) {
        setEntryErr(err.message);
      } finally {
        setEntryBusy(false);
      }
      return;
    }

    if (effectiveEntryKind === "vow_payment") {
      if (!selectedPledge) return setEntryErr("No open vows left to collect on this fund.");
      if (amountMinor > selectedPledge.balanceMinor) {
        return setEntryErr(`Payment exceeds ${selectedPledge.name}'s remaining balance (${mf(selectedPledge.balanceMinor)}).`);
      }
      setEntryBusy(true);
      try {
        await recordProjectEntry({
          projectId: effectiveProjectId,
          entryKind: "vow_payment",
          pledgeId: selectedPledge.id,
          description: selectedPledge.name,
          amountMinor,
          date: inputDateToISO(date),
          channel,
          notes,
        });
        setAmt("");
        setNotes("");
        toast.success(
          amountMinor === selectedPledge.balanceMinor
            ? `${selectedPledge.name}'s vow is now paid in full`
            : `Part payment recorded for ${selectedPledge.name}`
        );
      } catch (err) {
        setEntryErr(err.message);
      } finally {
        setEntryBusy(false);
      }
      return;
    }

    if (effectiveEntryKind === "expense_paid" && dueDate && dueDate < date) {
      return setEntryErr(
        "The due date cannot be earlier than the transaction date. Please select the transaction date or a future date."
      );
    }

    let expectedReimbursementMinor = null;
    let status = null;
    if (effectiveEntryKind === "expense_paid") {
      if (!isReimbursable) {
        expectedReimbursementMinor = 0;
        status = "not_reimbursable";
      } else if (expectedReimb.trim()) {
        const expMinor = parseMoney(expectedReimb);
        if (Number.isNaN(expMinor) || expMinor < 0 || expMinor > amountMinor) {
          return setEntryErr("Expected reimbursement must be between 0 and the amount paid.");
        }
        expectedReimbursementMinor = expMinor;
      }
    }

    setEntryBusy(true);
    try {
      await recordProjectEntry({
        projectId: effectiveProjectId,
        entryKind: effectiveEntryKind,
        description: desc,
        amountMinor,
        expectedReimbursementMinor,
        status,
        date: inputDateToISO(date),
        dueDate: effectiveEntryKind === "expense_paid" && dueDate ? inputDateToISO(dueDate) : null,
        channel,
        notes,
        attachment: attachment || null,
      });
      setDesc("");
      setAmt("");
      setDueDate("");
      setExpectedReimb("");
      setNotes("");
      setAttachment("");
      setAttachmentName("");
      toast.success("Project entry recorded");
    } catch (err) {
      setEntryErr(err.message);
    } finally {
      setEntryBusy(false);
    }
  }

  async function handleReverseEntry(entry) {
    try {
      await reverseProjectEntry(entry.id, `Reversed ${entry.reference}`);
      toast.info(`Reversed ${entry.reference}`);
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function handleConfirmDeleteProject() {
    if (!confirmDeleteProj || deleteBusy) return;
    setDeleteBusy(true);
    try {
      const target = confirmDeleteProj;
      const targetGroupKey = normalizeGroupKey(target.sponsor);
      const isLastFundInGroup =
        target.kind === "vow_fund" &&
        projectRows.filter((p) => p.kind === "vow_fund" && normalizeGroupKey(p.sponsor) === targetGroupKey).length <= 1;
      const { deletedEntries } = await deleteExternalProject(target.id);
      if (selectedProjId === target.id) setSelectedProjId("");
      if (focusedProjId === target.id) setFocusedProjId("");
      if (isLastFundInGroup) {
        if (removeBookmarkOnDelete) {
          setSavedGroups((prev) => {
            const next = prev.filter((g) => normalizeGroupKey(g.name) !== targetGroupKey);
            persistSavedVowGroups(next);
            return next;
          });
          if (activeGroupKey === targetGroupKey) setActiveGroupKey("");
        }
        if (groupFilterKey === targetGroupKey) setGroupFilterKey("all");
      }
      setConfirmDeleteProj(null);
      setRemoveBookmarkOnDelete(false);
      toast.success(
        deletedEntries > 0
          ? `Removed "${target.name}" and ${deletedEntries} linked entr${deletedEntries === 1 ? "y" : "ies"}`
          : `Removed "${target.name}"`
      );
    } catch (err) {
      toast.error(err.message || "Could not delete held fund.");
    } finally {
      setDeleteBusy(false);
    }
  }

  async function handleConfirmDeleteGroup() {
    if (!confirmDeleteGroup || deleteBusy) return;
    setDeleteBusy(true);
    try {
      const target = confirmDeleteGroup;
      const { deletedFunds, deletedEntries } = await deleteVowGroup(target.name);
      setSavedGroups((prev) => {
        const next = prev.filter((g) => normalizeGroupKey(g.name) !== target.key);
        persistSavedVowGroups(next);
        return next;
      });
      if (activeGroupKey === target.key) setActiveGroupKey("");
      if (groupFilterKey === target.key) setGroupFilterKey("all");
      if (target.funds?.some((f) => f.id === focusedProjId)) setFocusedProjId("");
      if (target.funds?.some((f) => f.id === selectedProjId)) setSelectedProjId("");
      setConfirmDeleteGroup(null);
      toast.success(
        `Deleted "${target.name}" (${deletedFunds} vow fund${deletedFunds === 1 ? "" : "s"}, ${deletedEntries} entr${deletedEntries === 1 ? "y" : "ies"})`
      );
    } catch (err) {
      toast.error(err.message || "Could not delete group.");
    } finally {
      setDeleteBusy(false);
    }
  }

  async function handleConfirmDeleteEntry() {
    if (!confirmDeleteEntry || deleteBusy) return;
    setDeleteBusy(true);
    try {
      const { entry } = confirmDeleteEntry;
      const { deletedPayments } = await deleteProjectEntry(entry.id);
      setConfirmDeleteEntry(null);
      toast.success(
        deletedPayments > 0
          ? `Deleted "${entry.description}" and ${deletedPayments} linked payment${deletedPayments === 1 ? "" : "s"}`
          : `Deleted entry "${entry.description}"`
      );
    } catch (err) {
      toast.error(err.message || "Could not delete entry.");
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <div className="ledger-section">
      <div className="stat-grid">
        <div className="stat-card stat-card--projected">
          <div className="stat-card__top">
            <span className="stat-card__label">Expected Reimbursements</span>
            <span className="stat-card__icon"><Icon name="trend" size={16} /></span>
          </div>
          <div className="stat-card__value">{mf(personalLedger.reimbursementReceivableMinor)}</div>
          <div className="stat-card__hint">
            Receivable from sponsors (not personal expense)
          </div>
        </div>
        <div className="stat-card stat-card--savings">
          <div className="stat-card__top">
            <span className="stat-card__label">Third-Party Funds Held</span>
            <span className="stat-card__icon"><Icon name="users" size={16} /></span>
          </div>
          <div className="stat-card__value">{mf(personalLedger.thirdPartyCashHeldMinor)}</div>
          <div className="stat-card__hint">
            Belongs to others — excluded from your personal cash
          </div>
        </div>
        <div className="stat-card stat-card--income">
          <div className="stat-card__top">
            <span className="stat-card__label">Your Own Personal Cash</span>
            <span className="stat-card__icon"><Icon name="wallet" size={16} /></span>
          </div>
          <div className="stat-card__value">{mf(personalLedger.userPersonalCashMinor)}</div>
          <div className="stat-card__hint">
            Total cash on hand: {mf(personalLedger.totalCashOnHandMinor)}
          </div>
        </div>
      </div>

      {!guideDismissed && (
        <section className="hf-guide" aria-label="How held funds and vows work">
          <div className="hf-guide__head">
            <div>
              <strong>New here? How held funds &amp; vows stay separate</strong>
              <p className="muted" style={{ margin: "2px 0 0", fontSize: 13 }}>
                Money you collect or hold for a church, group, or project never mixes into your personal income or balance.
              </p>
            </div>
            <button
              type="button"
              className="btn btn--ghost btn--small"
              onClick={dismissGuide}
              aria-label="Hide guide"
            >
              Got it
            </button>
          </div>
          <div className="hf-guide__steps">
            <div className="hf-guide__step">
              <span className="hf-guide__num">1</span>
              <span><b>Create a fund</b> — pick Vow/Pledge Fund for church or group pledges, or Held Fund for escrow.</span>
            </div>
            <div className="hf-guide__step">
              <span className="hf-guide__num">2</span>
              <span><b>Add or import rows</b> — type entries or upload an Excel/CSV exported from Google Sheets. Order is preserved.</span>
            </div>
            <div className="hf-guide__step">
              <span className="hf-guide__num">3</span>
              <span><b>Collect &amp; share</b> — record part or full payments, share clean summaries, or delete a fund anytime.</span>
            </div>
          </div>
        </section>
      )}

      <VowGroupsHub
        summary={vowGroupSummary}
        mf={mf}
        activeGroupKey={activeGroupKey}
        onSelectGroup={setActiveGroupKey}
        onSaveGroup={handleSaveGroupModal}
        onRenameGroup={handleRenameGroup}
        onRemoveSavedGroup={handleRemoveSavedGroup}
        onDeleteGroup={(group) => setConfirmDeleteGroup(group)}
        onDeleteFund={(fund) => {
          setRemoveBookmarkOnDelete(false);
          setConfirmDeleteProj(fund);
        }}
        onStartNewFundForGroup={handleStartNewFundForGroup}
        onOpenIndividualFund={handleOpenIndividualFund}
        onStartAddVowForFund={handleStartAddVowForFund}
        onCollectVow={handleCollectFromCentral}
      />

      <div className="two-col">
        <div className="ledger-stack">
          <section className="panel" ref={createFormRef}>
            <h2>New Held Fund, Vow or Project</h2>
            <form className="tx-form" onSubmit={handleCreateProject}>
              <div className="tx-form__type" role="group" aria-label="Workspace scope">
                <button
                  type="button"
                  className={`chip ${projKind === "vow_fund" ? "chip--active" : ""}`}
                  onClick={() => setProjKind("vow_fund")}
                >
                  Vow / Pledge Fund
                </button>
                <button
                  type="button"
                  className={`chip ${projKind === "third_party_fund" ? "chip--active" : ""}`}
                  onClick={() => setProjKind("third_party_fund")}
                >
                  Third-Party Held Fund
                </button>
                <button
                  type="button"
                  className={`chip ${projKind === "reimbursable_project" ? "chip--active" : ""}`}
                  onClick={() => setProjKind("reimbursable_project")}
                >
                  Reimbursable Project
                </button>
              </div>
              <label>
                {projKind === "vow_fund"
                  ? "Vow / pledge fund name"
                  : projKind === "reimbursable_project"
                    ? "Project or activity name"
                    : "Fund / escrow name"}
                <input
                  ref={projNameInputRef}
                  value={projName}
                  onChange={(e) => setProjName(e.target.value)}
                  placeholder={
                    projKind === "vow_fund"
                      ? "e.g. Church Building Vows 2026"
                      : projKind === "reimbursable_project"
                        ? "e.g. Abuja Field Logistics"
                        : "e.g. Sister's Building Escrow"
                  }
                  required
                />
              </label>
              {projKind === "vow_fund" && vowGroupSummary.groupOptions.length > 0 && !useNewGroupInput ? (
                <label>
                  Saved group, church or beneficiary
                  <Select
                    value={
                      vowGroupSummary.groupOptions.some(
                        (g) => normalizeGroupKey(g) === normalizeGroupKey(projSponsor)
                      )
                        ? vowGroupSummary.groupOptions.find(
                            (g) => normalizeGroupKey(g) === normalizeGroupKey(projSponsor)
                          )
                        : ""
                    }
                    onChange={(e) => {
                      if (e.target.value === "__new__") {
                        setUseNewGroupInput(true);
                        setProjSponsor("");
                        setSaveNewGroupBookmark(true);
                      } else {
                        setProjSponsor(e.target.value);
                      }
                    }}
                    aria-label="Choose saved group or church"
                    required
                  >
                    <option value="">Choose a saved group / church…</option>
                    {vowGroupSummary.groupOptions.map((gName) => (
                      <option key={normalizeGroupKey(gName)} value={gName}>{gName}</option>
                    ))}
                    <option value="__new__">+ Add a new group / church…</option>
                  </Select>
                  <button
                    type="button"
                    className="link-small vow-inline-link"
                    onClick={() => {
                      setUseNewGroupInput(true);
                      setProjSponsor("");
                      setSaveNewGroupBookmark(true);
                    }}
                  >
                    + Type a new group or church instead
                  </button>
                </label>
              ) : (
                <label>
                  {projKind === "vow_fund"
                    ? "Group, church or beneficiary"
                    : projKind === "reimbursable_project"
                      ? "Organisation or supervisor responsible"
                      : "Owner of the funds"}
                  <input
                    value={projSponsor}
                    onChange={(e) => setProjSponsor(e.target.value)}
                    placeholder={
                      projKind === "vow_fund"
                        ? "e.g. Harvest Committee / Grace Parish"
                        : projKind === "reimbursable_project"
                          ? "e.g. Apex NGO / Supervisor"
                          : "e.g. Adaeze"
                    }
                    required
                  />
                  {projKind === "vow_fund" && (
                    <div className="vow-save-group-row">
                      <label className="checkbox-inline" style={{ flexDirection: "row" }}>
                        <input
                          type="checkbox"
                          checked={saveNewGroupBookmark}
                          onChange={(e) => setSaveNewGroupBookmark(e.target.checked)}
                        />
                        <span>Save this group for future vows</span>
                      </label>
                      {vowGroupSummary.groupOptions.length > 0 && (
                        <button
                          type="button"
                          className="link-small vow-inline-link"
                          onClick={() => setUseNewGroupInput(false)}
                        >
                          Pick saved group
                        </button>
                      )}
                    </div>
                  )}
                </label>
              )}
              <label>
                Notes (optional)
                <input
                  value={projNotes}
                  onChange={(e) => setProjNotes(e.target.value)}
                  placeholder={projKind === "vow_fund" ? "Target goal or event date" : "Purpose or reference details"}
                />
              </label>
              {projErr && <p className="form-error" role="alert">{projErr}</p>}
              <button className="btn btn--primary" type="submit" disabled={projBusy}>
                Create {projKind === "vow_fund" ? "Vow Fund" : projKind === "third_party_fund" ? "Held Fund" : "Project"}
              </button>
            </form>
          </section>

          <section className="panel" ref={entryFormRef}>
            <h2>Record Project Activity</h2>
            {activeProjects.length === 0 ? (
              <p className="muted" style={{ marginTop: 0 }}>
                Create a reimbursable project or third-party fund above before logging entries.
              </p>
            ) : (
              <form className="tx-form" onSubmit={handleCreateEntry}>
                <label>
                  Project or fund
                  <Select
                    value={effectiveProjectId}
                    onChange={(e) => setSelectedProjId(e.target.value)}
                    aria-label="Select project or third-party fund"
                  >
                    {activeProjects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.sponsor})
                      </option>
                    ))}
                  </Select>
                </label>

                <div className="tx-form__type" role="group" aria-label="Entry kind">
                  {availableEntryKinds.map((k) => (
                    <button
                      key={k}
                      type="button"
                      className={`chip ${effectiveEntryKind === k ? "chip--active" : ""}`}
                      onClick={() => {
                        setEntryKind(k);
                        setEntryErr("");
                      }}
                    >
                      {k === "vow_pledged"
                        ? "Add Vow"
                        : k === "vow_payment"
                          ? "Record Payment"
                          : k === "expense_paid"
                            ? "Expense Paid"
                            : k === "reimbursement_received"
                              ? "Reimbursement Received"
                              : k === "fund_held"
                                ? "Receive Held Funds"
                                : "Disburse Held Funds"}
                    </button>
                  ))}
                </div>

                {activeProj && effectiveEntryKind === "vow_payment" && (
                  openVowPledges.length === 0 ? (
                    <p className="muted" style={{ margin: 0 }}>
                      Every recorded vow on this fund is paid in full (or add a person&rsquo;s vow first).
                    </p>
                  ) : (
                    <label>
                      Person&rsquo;s vow to pay
                      <Select
                        value={effectivePledgeId}
                        onChange={(e) => {
                          setSelectedPledgeId(e.target.value);
                          setEntryErr("");
                        }}
                        aria-label="Select vow pledge"
                      >
                        {openVowPledges.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name} · Remaining {mf(v.balanceMinor)}
                          </option>
                        ))}
                      </Select>
                      {selectedPledge && (
                        <span className="muted" style={{ marginTop: 4, display: "block" }}>
                          Pledged: <b>{mf(selectedPledge.pledgedMinor)}</b> · Paid: <b>{mf(selectedPledge.paidMinor)}</b> · Remaining:{" "}
                          <b>{mf(selectedPledge.balanceMinor)}</b>{" "}
                          <button
                            type="button"
                            className="link-small btn-link-inline"
                            onClick={() => setAmt(String(selectedPledge.balanceMinor / 100))}
                          >
                            Fill full remaining
                          </button>
                        </span>
                      )}
                    </label>
                  )
                )}

                {activeProj && effectiveEntryKind === "reimbursement_received" && (
                  <p className="muted" style={{ margin: 0 }}>
                    Outstanding reimbursement receivable:{" "}
                    <strong>{mf(activeProj.outstandingReimbursementMinor)}</strong>{" "}
                    {activeProj.outstandingReimbursementMinor > 0 && (
                      <button
                        type="button"
                        className="link-small btn-link-inline"
                        onClick={() => setAmt(String(activeProj.outstandingReimbursementMinor / 100))}
                      >
                        Fill full remaining
                      </button>
                    )}
                  </p>
                )}

                {activeProj && effectiveEntryKind === "fund_disbursed" && (
                  <p className="muted" style={{ margin: 0 }}>
                    Available held balance: <strong>{mf(activeProj.heldBalanceMinor)}</strong>
                  </p>
                )}

                {effectiveEntryKind !== "vow_payment" && (
                  <label>
                    {effectiveEntryKind === "vow_pledged" ? "Person's full name" : "Description"}
                    <input
                      value={desc}
                      onChange={(e) => setDesc(e.target.value)}
                      placeholder={
                        effectiveEntryKind === "vow_pledged"
                          ? "e.g. Chinedu Okafor"
                          : effectiveEntryKind === "expense_paid"
                            ? "e.g. Fuel, dispatch rider, event supplies"
                            : effectiveEntryKind === "reimbursement_received"
                              ? "e.g. First reimbursement tranche"
                              : effectiveEntryKind === "fund_held"
                                ? "e.g. Deposit held for cement purchase"
                                : "e.g. Paid church treasurer / cement vendor"
                      }
                      required
                    />
                  </label>
                )}

                {effectiveEntryKind === "vow_pledged" && (
                  <div className="tx-form__row">
                    <label>
                      Phone number (optional)
                      <input
                        value={vowPhone}
                        onChange={(e) => setVowPhone(e.target.value)}
                        placeholder="e.g. 0803 123 4567"
                      />
                    </label>
                    <label>
                      Promised due date (optional)
                      <input
                        type="date"
                        value={dueDate}
                        min={date || undefined}
                        onChange={(e) => setDueDate(e.target.value)}
                      />
                    </label>
                  </div>
                )}

                <div className="tx-form__row">
                  <label>
                    Amount ({cur})
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={amt}
                      onChange={(e) => setAmt(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Date
                    <input
                      type="date"
                      value={date}
                      onChange={(e) => {
                        const next = e.target.value;
                        setDate(next);
                        if (dueDate && next && dueDate < next) setDueDate(next);
                      }}
                      required
                    />
                  </label>
                </div>

                <div className="tx-form__row">
                  <label>
                    Payment channel
                    <Select value={channel} onChange={(e) => setChannel(e.target.value)} aria-label="Project entry channel">
                      {CHANNELS.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </Select>
                  </label>
                  {effectiveEntryKind === "expense_paid" ? (
                    <label>
                      Reimbursement due date (optional)
                      <input
                        type="date"
                        value={dueDate}
                        min={date || undefined}
                        onChange={(e) => setDueDate(e.target.value)}
                      />
                    </label>
                  ) : (
                    <label>
                      Notes (optional)
                      <input value={notes} onChange={(e) => setNotes(e.target.value)} />
                    </label>
                  )}
                </div>

                {effectiveEntryKind === "expense_paid" && (
                  <>
                    <label className="checkbox-inline" style={{ flexDirection: "row" }}>
                      <input
                        type="checkbox"
                        checked={isReimbursable}
                        onChange={(e) => setIsReimbursable(e.target.checked)}
                      />
                      <span>Expect reimbursement from {activeProj?.sponsor || "sponsor"}</span>
                    </label>
                    {isReimbursable && (
                      <div className="tx-form__row">
                        <label>
                          Expected reimbursement ({cur}, blank = full amount)
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={expectedReimb}
                            onChange={(e) => setExpectedReimb(e.target.value)}
                            placeholder={amt || "Same as amount paid"}
                          />
                        </label>
                        <label>
                          Notes (optional)
                          <input value={notes} onChange={(e) => setNotes(e.target.value)} />
                        </label>
                      </div>
                    )}
                  </>
                )}

                {effectiveEntryKind === "vow_pledged" && (
                  <div className="vow-pay-init">
                    <span className="tx-method-row__label">Payment received right now</span>
                    <div className="tx-loan-toggle vow-pay-init__modes" role="group" aria-label="Initial payment option">
                      <button
                        type="button"
                        className={`tx-loan-toggle__btn ${vowPayMode === "none" ? "is-active" : ""}`}
                        onClick={() => setVowPayMode("none")}
                      >
                        Not yet paid
                      </button>
                      <button
                        type="button"
                        className={`tx-loan-toggle__btn ${vowPayMode === "part" ? "is-active" : ""}`}
                        onClick={() => setVowPayMode("part")}
                      >
                        Part payment
                      </button>
                      <button
                        type="button"
                        className={`tx-loan-toggle__btn ${vowPayMode === "full" ? "is-active" : ""}`}
                        onClick={() => setVowPayMode("full")}
                      >
                        Paid in full
                      </button>
                    </div>
                    {vowPayMode === "part" && (
                      <label style={{ marginTop: 8 }}>
                        Amount paid today ({cur})
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          value={vowInitialAmt}
                          onChange={(e) => setVowInitialAmt(e.target.value)}
                          placeholder="e.g. 20000"
                          required
                        />
                      </label>
                    )}
                  </div>
                )}

                {(effectiveEntryKind === "expense_paid" || effectiveEntryKind === "fund_disbursed") && (
                  <label>
                    Supporting receipt (optional, max 240 KB)
                    <input type="file" accept="image/*,application/pdf" onChange={handleFileChange} />
                    {attachmentName && (
                      <span className="muted" style={{ marginTop: 2 }}>Attached: {attachmentName}</span>
                    )}
                  </label>
                )}

                {entryErr && <p className="form-error" role="alert">{entryErr}</p>}
                <button
                  className="btn btn--primary"
                  type="submit"
                  disabled={entryBusy || (effectiveEntryKind === "vow_payment" && openVowPledges.length === 0)}
                >
                  {effectiveEntryKind === "vow_pledged"
                    ? "Save Vow"
                    : effectiveEntryKind === "vow_payment"
                      ? "Save Payment"
                      : "Save Entry"}
                </button>
              </form>
            )}
          </section>
        </div>

        <section className="panel" ref={listSectionRef}>
          <div className="panel__head" style={{ flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <h2 style={{ margin: 0 }}>
                {focusedProjId ? "Individual Vow Fund View" : `Held Funds, Vows & Projects (${filteredProjects.length})`}
              </h2>
              {focusedProjId && (
                <button
                  type="button"
                  className="btn btn--ghost btn--small"
                  onClick={() => setFocusedProjId("")}
                >
                  Show all
                </button>
              )}
            </div>
            <div className="vow-list-filters">
              <button
                type="button"
                className="btn btn--secondary btn--small"
                onClick={() => openImportModal(focusedProjId || activeProj?.id || "")}
              >
                <Icon name="upload" size={14} /> Import Excel / CSV
              </button>
              <Select
                value={kindFilter}
                onChange={(e) => {
                  setKindFilter(e.target.value);
                  setFocusedProjId("");
                  if (e.target.value !== "all" && e.target.value !== "vow_fund") {
                    setGroupFilterKey("all");
                  }
                }}
                aria-label="Filter projects by kind"
              >
                <option value="all">All scopes</option>
                <option value="vow_fund">Vow / pledge funds</option>
                <option value="third_party_fund">Third-party held funds</option>
                <option value="reimbursable_project">Reimbursable projects</option>
              </Select>
              {(kindFilter === "all" || kindFilter === "vow_fund") && vowGroupSummary.groups.length > 0 && (
                <Select
                  value={groupFilterKey}
                  onChange={(e) => {
                    setGroupFilterKey(e.target.value);
                    setFocusedProjId("");
                  }}
                  aria-label="Filter vows by group or church"
                >
                  <option value="all">All groups</option>
                  {vowGroupSummary.groups.map((g) => (
                    <option key={g.key} value={g.key}>{g.name}</option>
                  ))}
                </Select>
              )}
            </div>
          </div>

          {filteredProjects.length === 0 ? (
            <EmptyState icon="business" title="No held funds, vows, or projects yet">
              Create a public vow/pledge fund to record people&rsquo;s names and track full or partial payments separately from your personal money.
            </EmptyState>
          ) : (
            <div className="ob-list">
              {filteredProjects.map((p) => {
                const isVowFund = p.kind === "vow_fund";
                const isThirdParty = p.kind === "third_party_fund" || isVowFund;
                const vowQuery = (vowSearch[p.id] || "").trim().toLowerCase();
                const baseVows = isVowFund
                  ? (p.vowPledges || []).filter((v) =>
                      !vowQuery
                        ? true
                        : v.name.toLowerCase().includes(vowQuery) || (v.phone || "").toLowerCase().includes(vowQuery)
                    )
                  : [];
                const visibleVows = isVowFund
                  ? [...baseVows].sort((a, b) => {
                      if (vowSortBy === "newest") {
                        return new Date(b.date) - new Date(a.date);
                      }
                      if (vowSortBy === "balance") {
                        return b.balanceMinor - a.balanceMinor || a.name.localeCompare(b.name);
                      }
                      if (vowSortBy === "name") {
                        return a.name.localeCompare(b.name);
                      }
                      // sheet_order (default): projectState already orders by orderIndex asc, then date desc
                      return 0;
                    })
                  : [];
                const collectedPct =
                  isVowFund && p.totalPledgedMinor > 0
                    ? Math.min(100, Math.round((p.totalVowCollectedMinor / p.totalPledgedMinor) * 100))
                    : 0;
                return (
                  <article key={p.id} className={`ob-card ${isVowFund ? "ob-card--vow" : isThirdParty ? "ob-card--held" : "ob-card--project"}`}>
                    <div className="ob-card__head">
                      <div>
                        <strong>{p.name}</strong>
                        <span className="ledger-meta-line">
                          <span>
                            {isVowFund ? "Vow / pledge fund" : isThirdParty ? "Third-party fund" : "External project"}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {isVowFund ? (
                              <button
                                type="button"
                                className="vow-sponsor-link"
                                onClick={() => setActiveGroupKey(normalizeGroupKey(p.sponsor))}
                              >
                                {p.sponsor}
                              </button>
                            ) : isThirdParty ? (
                              `Owner: ${p.sponsor}`
                            ) : (
                              `Sponsor: ${p.sponsor}`
                            )}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {isVowFund
                              ? `${p.vowCount || 0} ${p.vowCount === 1 ? "person" : "people"}`
                              : isThirdParty
                                ? p.status === "cancelled"
                                  ? "Cancelled"
                                  : p.heldBalanceMinor > 0
                                    ? "Holding funds"
                                    : "Settled"
                                : REIMB_STATUS_LABEL[p.reimbursementStatus] || p.status}
                          </span>
                        </span>
                      </div>
                      <div className="ledger-row__right">
                        <b>
                          {mf(isThirdParty ? p.heldBalanceMinor : p.outstandingReimbursementMinor)}
                        </b>
                      </div>
                    </div>

                    {isVowFund ? (
                      <>
                        <div className="ob-card__nums">
                          <span>Total pledged: <b>{mf(p.totalPledgedMinor)}</b></span>
                          <span>Collected: <b className="text-pos">{mf(p.totalVowCollectedMinor)}</b></span>
                          <span>To collect: <b className={p.outstandingPledgeMinor > 0 ? "text-neg" : ""}>{mf(p.outstandingPledgeMinor)}</b></span>
                          <span>Held balance: <b>{mf(p.heldBalanceMinor)}</b></span>
                        </div>
                        {p.totalPledgedMinor > 0 && (
                          <div className="vow-progress">
                            <div className="bar">
                              <div className="bar__fill bar__fill--ok" style={{ width: `${collectedPct}%` }} />
                            </div>
                            <span className="muted-text tabular-nums">{collectedPct}% collected</span>
                          </div>
                        )}
                      </>
                    ) : isThirdParty ? (
                      <div className="ob-card__nums">
                        <span>Received to hold: <b>{mf(p.totalHeldInMinor)}</b></span>
                        <span>Disbursed: <b>{mf(p.totalDisbursedMinor)}</b></span>
                        <span>Held balance: <b>{mf(p.heldBalanceMinor)}</b></span>
                      </div>
                    ) : (
                      <div className="ob-card__nums">
                        <span>Paid on behalf: <b>{mf(p.totalExpensePaidMinor)}</b></span>
                        <span>Expected: <b>{mf(p.totalExpectedReimbursementMinor)}</b></span>
                        <span>Reimbursed: <b>{mf(p.totalReimbursedMinor)}</b></span>
                        <span>
                          Receivable:{" "}
                          <b className={p.outstandingReimbursementMinor > 0 ? "text-neg" : ""}>
                            {mf(p.outstandingReimbursementMinor)}
                          </b>
                        </span>
                      </div>
                    )}

                    <div className="ob-card__actions">
                      <button
                        type="button"
                        className="btn btn--secondary btn--small"
                        onClick={() => {
                          setSelectedProjId(p.id);
                          setEntryErr("");
                          setEntryKind(
                            isVowFund
                              ? "vow_pledged"
                              : isThirdParty
                                ? p.heldBalanceMinor > 0
                                  ? "fund_disbursed"
                                  : "fund_held"
                                : p.outstandingReimbursementMinor > 0
                                  ? "reimbursement_received"
                                  : "expense_paid"
                          );
                        }}
                      >
                        {isVowFund
                          ? "Add Vow / Collect"
                          : isThirdParty
                            ? "Log Hold / Disburse"
                            : "Log Expense / Reimburse"}
                      </button>
                      <button
                        type="button"
                        className="btn btn--secondary btn--small"
                        onClick={() => openImportModal(p.id)}
                      >
                        <Icon name="upload" size={14} /> Import Sheet
                      </button>
                      <button
                        type="button"
                        className="btn btn--primary btn--small"
                        onClick={() => setSharingProject(p)}
                      >
                        <Icon name="share" size={14} /> Share &amp; Export
                      </button>
                      {p.status !== "settled" && (
                        <button
                          type="button"
                          className="btn btn--ghost btn--small"
                          onClick={() => updateExternalProjectStatus(p.id, "settled")}
                        >
                          Mark Settled
                        </button>
                      )}
                      {p.status === "settled" && (
                        <button
                          type="button"
                          className="btn btn--ghost btn--small"
                          onClick={() => updateExternalProjectStatus(p.id, "active")}
                        >
                          Reopen
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn--ghost btn--small btn--danger"
                        onClick={() => {
                          setRemoveBookmarkOnDelete(false);
                          setConfirmDeleteProj(p);
                        }}
                        aria-label={`Delete entire ${isVowFund ? "vow fund" : isThirdParty ? "held fund" : "project"} ${p.name}`}
                      >
                        <Icon name="trash" size={13} />{" "}
                        {isVowFund ? "Delete vow fund" : isThirdParty ? "Delete held fund" : "Delete project"}
                      </button>
                    </div>

                    {isVowFund && (p.vowPledges || []).length > 0 && (
                      <div className="vow-roster">
                        <div className="vow-roster__head">
                          <span>People &amp; vows ({p.vowPledges.length})</span>
                          <div className="vow-roster__controls">
                            <Select
                              value={vowSortBy}
                              onChange={(e) => setVowSortBy(e.target.value)}
                              aria-label="Sort vow list"
                            >
                              <option value="sheet_order">Sheet / recorded order</option>
                              <option value="newest">Newest first</option>
                              <option value="balance">Highest balance</option>
                              <option value="name">Name A–Z</option>
                            </Select>
                            {p.vowPledges.length > 3 && (
                              <input
                                type="search"
                                className="vow-roster__search"
                                value={vowSearch[p.id] || ""}
                                onChange={(e) => setVowSearch((prev) => ({ ...prev, [p.id]: e.target.value }))}
                                placeholder="Search name or phone…"
                                aria-label={`Search vows in ${p.name}`}
                              />
                            )}
                          </div>
                        </div>
                        {visibleVows.map((v, idx) => {
                          const avatarTone =
                            v.status === "paid"
                              ? "income"
                              : v.status === "overdue"
                                ? "expense"
                                : v.status === "partial"
                                  ? "savings"
                                  : "held";
                          const orderBadge =
                            Number.isInteger(v.orderIndex) && v.orderIndex > 0
                              ? `#${v.orderIndex}`
                              : vowSortBy === "sheet_order" && !vowQuery
                                ? `#${idx + 1}`
                                : null;
                          return (
                            <div key={v.id} className={`vow-row vow-row--${v.status}`}>
                              <span className={`tx-avatar tx-avatar--sm tx-avatar--${avatarTone}`} aria-hidden="true">
                                {initialsOf(v.name)}
                              </span>
                              <div className="vow-row__main">
                                <div className="vow-row__top">
                                  {orderBadge && (
                                    <span className="vow-order-num tabular-nums">{orderBadge}</span>
                                  )}
                                  <strong>{v.name}</strong>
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
                                    onClick={() => {
                                      setSelectedProjId(p.id);
                                      setEntryKind("vow_payment");
                                      setSelectedPledgeId(v.id);
                                      setAmt(String(v.balanceMinor / 100));
                                      setEntryErr("");
                                    }}
                                  >
                                    Collect
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {p.entries.length > 0 && (
                      <div className="ob-payments">
                        {p.entries.map((e) => {
                          const reversed = p.entries.some((x) => x.reversalOf === e.id);
                          const isRev = Boolean(e.reversalOf) || reversed;
                          const cleanNote = parseVowNote(e.notes).text;
                          const vis = ENTRY_VISUAL[e.entryKind] || { kind: "transfer", icon: "transactions", sign: "" };
                          const avatarTone = vis.kind === "pledge" ? "repayment" : vis.kind;
                          return (
                            <div
                              key={e.id}
                              className={`ob-payment-row ob-payment-row--${vis.kind}${isRev ? " ob-payment-row--reversed" : ""}`}
                            >
                              <span className={`tx-avatar tx-avatar--sm tx-avatar--${isRev ? "transfer" : avatarTone}`} aria-hidden="true">
                                <Icon name={vis.icon} size={15} stroke={2.1} />
                              </span>
                              <div className="ob-payment-row__main">
                                <strong>{e.description}</strong>
                                <span className="ob-payment-row__meta">
                                  {new Date(e.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })} ·{" "}
                                  {ENTRY_KIND_LABEL[e.entryKind] || e.entryKind} · {e.reference}
                                  {cleanNote ? ` · ${cleanNote}` : ""}
                                  {e.reversalOf ? " · Reversal entry" : reversed ? " · Reversed" : ""}
                                </span>
                              </div>
                              <div className="ob-payment-row__right">
                                <b className="tabular-nums">
                                  {vis.sign}
                                  {mf(e.amountMinor)}
                                </b>
                                {e.attachment && (
                                  <button
                                    type="button"
                                    className="btn btn--ghost btn--small"
                                    onClick={() => setPreviewAttachment(e)}
                                  >
                                    Receipt
                                  </button>
                                )}
                                {!e.reversalOf && !reversed && (
                                  <button
                                    type="button"
                                    className="btn btn--ghost btn--small"
                                    onClick={() => handleReverseEntry(e)}
                                  >
                                    Reverse
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn--ghost btn--small btn--danger"
                                  onClick={() => setConfirmDeleteEntry({ project: p, entry: e })}
                                  aria-label={`Delete ${e.description}`}
                                >
                                  <Icon name="trash" size={13} /> Delete
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {previewAttachment && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Supporting receipt" onClick={() => setPreviewAttachment(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__head">
              <div>
                <p className="eyebrow">Supporting attachment</p>
                <h2 style={{ margin: 0 }}>{previewAttachment.description}</h2>
              </div>
              <button type="button" className="btn btn--ghost btn--small" aria-label="Close receipt preview" onClick={() => setPreviewAttachment(null)}>
                <Icon name="x" size={16} />
              </button>
            </div>
            {previewAttachment.attachment?.startsWith("data:image/") ? (
              <img
                src={previewAttachment.attachment}
                alt={previewAttachment.description}
                style={{ maxWidth: "100%", maxHeight: "55vh", objectFit: "contain", borderRadius: 10 }}
              />
            ) : (
              <p className="muted">
                Attached document ({previewAttachment.reference}).{" "}
                <a href={previewAttachment.attachment} download={`${previewAttachment.reference}-receipt`}>
                  Download receipt
                </a>
              </p>
            )}
          </div>
        </div>
      )}
      {sharingProject && (
        <ProjectShareModal
          project={sharingProject}
          entries={sharingProject.entries || []}
          onClose={() => setSharingProject(null)}
        />
      )}
      {confirmDeleteProj && (() => {
        const isVowFund = confirmDeleteProj.kind === "vow_fund";
        const isThirdParty = isVowFund || confirmDeleteProj.kind === "third_party_fund";
        const linkedCount = confirmDeleteProj.entries?.length || 0;
        const activeBalance = isThirdParty
          ? confirmDeleteProj.heldBalanceMinor
          : confirmDeleteProj.outstandingReimbursementMinor;
        const kindLabel = isVowFund
          ? "Vow / pledge fund"
          : isThirdParty
            ? "Third-party held fund"
            : "External project";
        const kindNoun = isVowFund
          ? "vow fund"
          : isThirdParty
            ? "held fund"
            : "project";
        return (
          <div
            className="modal-backdrop modal-backdrop--sheet-mobile"
            role="dialog"
            aria-modal="true"
            aria-label={`Delete ${confirmDeleteProj.name}`}
            onClick={() => !deleteBusy && setConfirmDeleteProj(null)}
          >
            <div className="modal-card modal-card--compact" onClick={(e) => e.stopPropagation()}>
              <div className="modal-card__head">
                <div>
                  <p className="eyebrow">{kindLabel}</p>
                  <h2 style={{ margin: 0 }}>Delete &ldquo;{confirmDeleteProj.name}&rdquo;?</h2>
                </div>
                <button
                  type="button"
                  className="btn btn--ghost btn--small"
                  aria-label="Close delete confirmation"
                  disabled={deleteBusy}
                  onClick={() => setConfirmDeleteProj(null)}
                >
                  <Icon name="x" size={16} />
                </button>
              </div>
              <p className="modal-card__lead">
                This will permanently remove this {kindNoun}
                {linkedCount > 0
                  ? ` and all ${linkedCount} linked entr${linkedCount === 1 ? "y" : "ies"}`
                  : ""}{" "}
                from your records and synced devices.
                {isThirdParty ? " Your Dashboard 'held for others' balance will update automatically." : ""}
              </p>
              {activeBalance > 0 && (
                <div className="delete-warning-box" role="note">
                  <Icon name="alert" size={16} />
                  <span>
                    {isVowFund
                      ? `This vow fund still shows a held balance of ${mf(activeBalance)}. Confirm only if all collected funds have been cleared.`
                      : isThirdParty
                        ? `This fund still shows a held balance of ${mf(activeBalance)}. Confirm only if it has already been cleared.`
                        : `This project still shows ${mf(activeBalance)} in pending reimbursement. Confirm only if it has already been settled.`}
                  </span>
                </div>
              )}
              {isVowFund &&
                projectRows.filter(
                  (p) => p.kind === "vow_fund" && normalizeGroupKey(p.sponsor) === normalizeGroupKey(confirmDeleteProj.sponsor)
                ).length <= 1 && (
                  <label className="checkbox-inline" style={{ flexDirection: "row", marginTop: 2 }}>
                    <input
                      type="checkbox"
                      checked={removeBookmarkOnDelete}
                      onChange={(e) => setRemoveBookmarkOnDelete(e.target.checked)}
                    />
                    <span>Also remove saved group &ldquo;{confirmDeleteProj.sponsor}&rdquo; from list</span>
                  </label>
                )}
              <div className="modal-card__foot">
                <button
                  type="button"
                  className="btn btn--ghost"
                  disabled={deleteBusy}
                  onClick={() => setConfirmDeleteProj(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn--danger-solid"
                  disabled={deleteBusy}
                  onClick={handleConfirmDeleteProject}
                >
                  <Icon name="trash" size={14} />
                  {deleteBusy ? "Deleting..." : `Delete ${kindNoun}`}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {confirmDeleteGroup && (
        <div
          className="modal-backdrop modal-backdrop--sheet-mobile"
          role="dialog"
          aria-modal="true"
          aria-label={`Delete group ${confirmDeleteGroup.name}`}
          onClick={() => !deleteBusy && setConfirmDeleteGroup(null)}
        >
          <div className="modal-card modal-card--compact" onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__head">
              <div>
                <p className="eyebrow">Delete entire church / group</p>
                <h2 style={{ margin: 0 }}>Delete &ldquo;{confirmDeleteGroup.name}&rdquo;?</h2>
              </div>
              <button
                type="button"
                className="btn btn--ghost btn--small"
                aria-label="Close delete group confirmation"
                disabled={deleteBusy}
                onClick={() => setConfirmDeleteGroup(null)}
              >
                <Icon name="x" size={16} />
              </button>
            </div>
            <p className="modal-card__lead">
              This will permanently remove all{" "}
              <b>
                {confirmDeleteGroup.fundCount} vow fund{confirmDeleteGroup.fundCount === 1 ? "" : "s"}
              </b>{" "}
              under <b>{confirmDeleteGroup.name}</b> along with every recorded pledge and payment from your records and synced devices.
            </p>
            {confirmDeleteGroup.heldBalanceMinor > 0 && (
              <div className="delete-warning-box" role="note">
                <Icon name="alert" size={16} />
                <span>
                  This group still shows a combined held balance of {mf(confirmDeleteGroup.heldBalanceMinor)}. Confirm only if all collected funds have been cleared.
                </span>
              </div>
            )}
            <div className="modal-card__foot">
              <button
                type="button"
                className="btn btn--ghost"
                disabled={deleteBusy}
                onClick={() => setConfirmDeleteGroup(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn--danger-solid"
                disabled={deleteBusy}
                onClick={handleConfirmDeleteGroup}
              >
                <Icon name="trash" size={14} />
                {deleteBusy ? "Deleting..." : "Delete group & funds"}
              </button>
            </div>
          </div>
        </div>
      )}
      {confirmDeleteEntry && (() => {
        const linkedPaymentsCount =
          confirmDeleteEntry.entry.entryKind === "vow_pledged"
            ? (confirmDeleteEntry.project.entries || []).filter(
                (x) =>
                  x.entryKind === "vow_payment" &&
                  parseVowNote(x.notes).pledgeId === confirmDeleteEntry.entry.id
              ).length
            : 0;
        return (
          <div
            className="modal-backdrop modal-backdrop--sheet-mobile"
            role="dialog"
            aria-modal="true"
            aria-label="Delete project entry"
            onClick={() => !deleteBusy && setConfirmDeleteEntry(null)}
          >
            <div className="modal-card modal-card--compact" onClick={(e) => e.stopPropagation()}>
              <div className="modal-card__head">
                <div>
                  <p className="eyebrow">{confirmDeleteEntry.project.name}</p>
                  <h2 style={{ margin: 0 }}>Delete this entry?</h2>
                </div>
                <button
                  type="button"
                  className="btn btn--ghost btn--small"
                  aria-label="Close entry delete confirmation"
                  disabled={deleteBusy}
                  onClick={() => setConfirmDeleteEntry(null)}
                >
                  <Icon name="x" size={16} />
                </button>
              </div>
              <p className="modal-card__lead">
                <b>{ENTRY_KIND_LABEL[confirmDeleteEntry.entry.entryKind] || confirmDeleteEntry.entry.entryKind}</b>{" "}
                · {confirmDeleteEntry.entry.description} ({mf(confirmDeleteEntry.entry.amountMinor)}).
                Removing it recalculates the fund balance across all synced devices.
              </p>
              {linkedPaymentsCount > 0 && (
                <div className="delete-warning-box" role="note">
                  <Icon name="alert" size={16} />
                  <span>
                    Deleting this vow will also remove {linkedPaymentsCount} linked payment{linkedPaymentsCount === 1 ? "" : "s"} recorded against it.
                  </span>
                </div>
              )}
              <div className="modal-card__foot">
                <button
                  type="button"
                  className="btn btn--ghost"
                  disabled={deleteBusy}
                  onClick={() => setConfirmDeleteEntry(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn--danger-solid"
                  disabled={deleteBusy}
                  onClick={handleConfirmDeleteEntry}
                >
                  <Icon name="trash" size={14} />
                  {deleteBusy ? "Deleting..." : "Delete entry"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      <HeldFundImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        projects={externalProjects}
        defaultProjectId={importTargetId}
        existingEntries={projectEntries}
        currency={cur}
        onImportBatch={importHeldFundBatch}
      />
    </div>
  );
}
