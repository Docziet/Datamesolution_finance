// Pure Excel/CSV import engine for held funds, vows/pledges, and reimbursable projects.
// Zero browser/DOM dependencies so frontend, server, and Node tests share identical logic.
import { parseCsv } from "./customerImport.js";
import { buildProjectEntry, parseVowNote } from "./ledger.js";

export { parseCsv };

export const VOW_IMPORT_FIELDS = [
  { key: "order", label: "S/N / Order #", required: false },
  { key: "name", label: "Person's Name", required: true },
  { key: "pledgeAmount", label: "Vow / Pledge Amount", required: true },
  { key: "paidAmount", label: "Amount Paid So Far", required: false },
  { key: "date", label: "Pledge Date", required: false },
  { key: "dueDate", label: "Promised Due Date", required: false },
  { key: "phone", label: "Phone Number", required: false },
  { key: "channel", label: "Payment Channel", required: false },
  { key: "notes", label: "Notes", required: false },
];

export const FUND_ENTRY_IMPORT_FIELDS = [
  { key: "order", label: "S/N / Order #", required: false },
  { key: "entryKind", label: "Type (In / Out)", required: false },
  { key: "description", label: "Description / Person", required: true },
  { key: "amount", label: "Amount", required: true },
  { key: "date", label: "Date", required: false },
  { key: "channel", label: "Payment Channel", required: false },
  { key: "reference", label: "Reference", required: false },
  { key: "notes", label: "Notes", required: false },
];

export const SAMPLE_VOW_IMPORT_CSV = [
  "S/N,Full Name,Phone,Pledge Amount,Amount Paid,Date,Due Date,Channel,Notes",
  "1,Elder Chinedu Okafor,08031234567,100000,50000,2026-03-01,2026-06-30,Bank transfer,Part payment received",
  "2,Mrs. Amaka Bello,08099887766,50000,50000,2026-03-01,,Cash,Paid in full during service",
  "3,Deacon Tunde Bakare,08055551234,75000,0,2026-03-01,2026-05-15,Bank transfer,Pledged at harvest",
  "4,Sister Ngozi Eze,08122334455,25000,10000,2026-03-02,2026-07-01,POS,First instalment",
].join("\r\n");

export const SAMPLE_HELD_IMPORT_CSV = [
  "S/N,Type,Description,Amount,Date,Channel,Reference,Notes",
  "1,In,Opening cash received for project,250000,2026-03-01,Bank transfer,REF-001,Deposit from committee",
  "2,Out,Purchased 30 bags of cement,165000,2026-03-03,Bank transfer,REF-002,Receipt archived",
  "3,Out,Delivery and offloading,20000,2026-03-04,Cash,REF-003,Paid driver",
].join("\r\n");

const VOW_ALIASES = {
  order: ["s/n", "sn", "s.n", "no", "no.", "#", "order", "row", "index", "num", "number", "serial", "serial no", "serial number", "seq"],
  name: ["full name", "fullname", "name", "person", "person name", "member", "member name", "pledger", "donor", "contributor", "subscriber", "vow name", "benefactor"],
  pledgeAmount: ["pledge amount", "vow amount", "amount pledged", "pledged", "vow", "pledge", "total pledge", "commitment", "amount vowed", "target", "amount", "sum", "total"],
  paidAmount: ["amount paid", "paid amount", "paid", "paid so far", "received", "collected", "deposit", "initial payment", "payment", "part payment", "amount received", "redeemed"],
  date: ["date", "pledge date", "vow date", "entry date", "recorded date", "transaction date"],
  dueDate: ["due date", "promised date", "deadline", "target date", "maturity", "maturity date", "expiry", "payment date", "expected date"],
  phone: ["phone", "phone number", "mobile", "whatsapp", "tel", "telephone", "gsm", "contact", "contact number"],
  channel: ["channel", "payment channel", "method", "payment method", "mode", "mode of payment", "via"],
  notes: ["notes", "note", "remarks", "remark", "comment", "comments", "description", "details"],
};

const ENTRY_ALIASES = {
  order: ["s/n", "sn", "s.n", "no", "no.", "#", "order", "row", "index", "num", "number", "serial", "serial no", "seq"],
  entryKind: ["type", "entry type", "kind", "direction", "flow", "in/out", "dr/cr", "debit/credit", "category", "action", "movement"],
  description: ["description", "desc", "details", "particulars", "narration", "item", "name", "person", "purpose", "title", "memo"],
  amount: ["amount", "value", "total", "sum", "cost", "money", "price", "figure"],
  date: ["date", "transaction date", "entry date", "recorded date", "tx date"],
  channel: ["channel", "payment channel", "method", "payment method", "mode", "via"],
  reference: ["reference", "ref", "ref no", "receipt", "receipt no", "voucher", "invoice", "id"],
  notes: ["notes", "note", "remarks", "remark", "comment", "comments"],
};

const normalizeHeader = (h) =>
  String(h || "")
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");

const normalizeName = (s) =>
  String(s || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

const normalizePhone = (s) => String(s || "").replace(/\D+/g, "");

/**
 * Parses currency strings like "₦50,000.00", "N12,500", "$100", "1 250.50", "(500)", or raw numbers
 * into exact integer minor units (e.g., kobo/cents). Returns null when blank or invalid.
 */
export function parseSpreadsheetMoney(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return null;
    return Math.round(raw * 100);
  }
  const str = String(raw).trim();
  if (!str) return null;
  // Treat pure dash / N/A as zero for optional paid columns
  if (/^[-–—]+$/.test(str) || /^n\/?a$/i.test(str) || /^nil$/i.test(str) || /^none$/i.test(str)) {
    return 0;
  }
  const negativeParen = /^\(.*\)$/.test(str);
  const cleaned = str
    .replace(/^\(|\)$/g, "")
    .replace(/[₦$€£₵₹¥,\s]/g, "")
    .replace(/^(NGN|USD|EUR|GBP|GHS|KES|ZAR|N(?=\d))/i, "")
    .trim();
  if (!cleaned) return null;
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const val = Number(cleaned);
  if (!Number.isFinite(val)) return null;
  const signed = negativeParen ? -Math.abs(val) : val;
  return Math.round(signed * 100);
}

/**
 * Parses Excel serial dates (1900 epoch), ISO strings, YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, or text dates
 * into YYYY-MM-DD day strings. Returns null if unparseable or blank.
 */
export function parseSpreadsheetDate(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, "0");
    const d = String(raw.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 20000 && raw < 80000) {
    // Excel serial date (UTC epoch offset from 1899-12-30)
    const utcMs = Math.round((raw - 25569) * 86400 * 1000);
    const dt = new Date(utcMs);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toISOString().slice(0, 10);
    }
  }
  const str = String(raw).trim();
  if (!str) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/.exec(str);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (isValidYmd(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
    return null;
  }

  // DD/MM/YYYY or MM/DD/YYYY (prefer DD/MM/YYYY unless second segment > 12)
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(str);
  if (m) {
    let a = Number(m[1]);
    let b = Number(m[2]);
    let y = Number(m[3]);
    if (y < 100) y += 2000;
    let d = a;
    let mo = b;
    if (b > 12 && a <= 12) {
      mo = a;
      d = b;
    }
    if (isValidYmd(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
    return null;
  }

  const parsed = Date.parse(str);
  if (!Number.isNaN(parsed)) {
    const dt = new Date(parsed);
    const y = dt.getFullYear();
    const mo = dt.getMonth() + 1;
    const d = dt.getDate();
    if (y >= 1990 && y <= 2100 && isValidYmd(y, mo, d)) {
      return `${y}-${pad2(mo)}-${pad2(d)}`;
    }
  }
  return null;
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function isValidYmd(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function normalizeEntryKindAlias(raw, projectKind) {
  const s = normalizeHeader(raw);
  const isReimb = projectKind === "reimbursable_project";
  if (!s) return isReimb ? "expense_paid" : "fund_held";

  if (isReimb) {
    if (/(reimb|refund|return|credit|in|inflow|received|payback|repay|cr)/.test(s)) {
      return "reimbursement_received";
    }
    if (/(exp|expense|paid|spend|spent|out|outflow|debit|cost|dr|disburs)/.test(s)) {
      return "expense_paid";
    }
    return "expense_paid";
  }

  if (/(disburs|out|outflow|withdraw|payout|paid out|debit|spend|spent|dr|expense|sent|transfer out|released)/.test(s)) {
    return "fund_disbursed";
  }
  if (/(hold|held|in|inflow|deposit|receive|received|credit|cr|collection|contribution|income|fund in)/.test(s)) {
    return "fund_held";
  }
  return "fund_held";
}

function normalizeChannel(raw, fallback = "Bank transfer") {
  const s = normalizeHeader(raw);
  if (!s) return fallback;
  if (s.includes("cash")) return "Cash";
  if (s.includes("transfer") || s.includes("bank") || s.includes("wire") || s.includes("neft") || s.includes("nip")) {
    return "Bank transfer";
  }
  if (s.includes("pos") || s.includes("card")) return "POS";
  if (s.includes("mobile") || s.includes("wallet") || s.includes("momo") || s.includes("opay") || s.includes("palmpay")) {
    return "Mobile wallet";
  }
  return String(raw).trim().slice(0, 40) || fallback;
}

export function getFieldsForMode(mode) {
  return mode === "vow_roster" ? VOW_IMPORT_FIELDS : FUND_ENTRY_IMPORT_FIELDS;
}

export function suggestHeldFundMapping(headers = [], mode = "vow_roster") {
  const aliases = mode === "vow_roster" ? VOW_ALIASES : ENTRY_ALIASES;
  const mapping = {};
  const usedCols = new Set();
  const normalizedHeaders = headers.map(normalizeHeader);

  // Pass 1: exact alias matches
  for (const field of Object.keys(aliases)) {
    const idx = normalizedHeaders.findIndex(
      (h, i) => !usedCols.has(i) && h && aliases[field].includes(h)
    );
    if (idx >= 0) {
      mapping[field] = idx;
      usedCols.add(idx);
    } else {
      mapping[field] = -1;
    }
  }

  // Pass 2: fuzzy substring matches for unmapped fields
  for (const field of Object.keys(aliases)) {
    if (mapping[field] >= 0) continue;
    const idx = normalizedHeaders.findIndex(
      (h, i) =>
        !usedCols.has(i) &&
        h &&
        aliases[field].some((alias) => alias.length >= 3 && (h.includes(alias) || alias.includes(h)))
    );
    if (idx >= 0) {
      mapping[field] = idx;
      usedCols.add(idx);
    }
  }

  return mapping;
}

function cellAt(cells, idx) {
  if (idx === undefined || idx === null || idx < 0) return "";
  return cells[idx] ?? "";
}

function parseOrderNumber(raw, fallbackIndex) {
  if (raw === null || raw === undefined || raw === "") return fallbackIndex;
  const str = String(raw).trim().replace(/^#/, "");
  if (!/^\d+$/.test(str)) return fallbackIndex;
  const n = Number.parseInt(str, 10);
  return Number.isInteger(n) && n >= 0 ? n : fallbackIndex;
}

/**
 * Validates and classifies every row while preserving exact spreadsheet order.
 */
export function analyzeHeldFundImport({
  rows = [],
  mapping = {},
  mode = "vow_roster",
  project = null,
  existingEntries = [],
  defaultDate = new Date().toISOString().slice(0, 10),
  defaultChannel = "Bank transfer",
}) {
  const projectEntries = (existingEntries || []).filter(
    (e) => e && !e.deleted && (!project || e.projectId === project.id)
  );
  const existingPledges = projectEntries.filter((e) => e.entryKind === "vow_pledged" && e.status !== "cancelled");
  const existingRefs = new Set(projectEntries.map((e) => String(e.reference || "").trim().toUpperCase()).filter(Boolean));
  const existingPledgeKeys = new Set(
    existingPledges.map((e) => {
      const meta = parseVowNote(e.notes);
      return `${normalizeName(e.description)}|${e.amountMinor}|${normalizePhone(meta.phone)}`;
    })
  );
  const existingPledgeNames = new Map();
  for (const e of existingPledges) {
    const key = normalizeName(e.description);
    if (!existingPledgeNames.has(key)) existingPledgeNames.set(key, []);
    existingPledgeNames.get(key).push(e);
  }
  const existingEntryKeys = new Set(
    projectEntries.map((e) => `${e.entryKind}|${normalizeName(e.description)}|${e.amountMinor}|${String(e.date || "").slice(0, 10)}`)
  );

  // Track max existing orderIndex so appending new imports preserves sequence cleanly
  let maxExistingOrder = 0;
  for (const e of existingPledges) {
    const ord = parseVowNote(e.notes).orderIndex;
    if (Number.isInteger(ord) && ord > maxExistingOrder) maxExistingOrder = ord;
  }

  const seenFileKeys = new Set();
  const analyzed = [];
  let totalPledgedMinor = 0;
  let totalPaidMinor = 0;
  let totalInMinor = 0;
  let totalOutMinor = 0;

  for (let i = 0; i < rows.length; i++) {
    const rowObj = rows[i];
    const rowNumber = rowObj.rowNumber ?? i + 2;
    const cells = rowObj.cells || [];
    const errors = [];
    const rawOrder = cellAt(cells, mapping.order);
    const hasExplicitOrder = rawOrder !== "" && rawOrder !== null && rawOrder !== undefined && /^\s*#?\d+\s*$/.test(String(rawOrder));
    const displayOrder = parseOrderNumber(rawOrder, i + 1);

    if (mode === "vow_roster") {
      const name = String(cellAt(cells, mapping.name) ?? "").trim();
      const rawPledge = cellAt(cells, mapping.pledgeAmount);
      const rawPaid = cellAt(cells, mapping.paidAmount);
      const rawDate = cellAt(cells, mapping.date);
      const rawDue = cellAt(cells, mapping.dueDate);
      const phone = String(cellAt(cells, mapping.phone) ?? "").trim();
      const channel = normalizeChannel(cellAt(cells, mapping.channel), defaultChannel);
      const notes = String(cellAt(cells, mapping.notes) ?? "").trim();

      const pledgeMinor = parseSpreadsheetMoney(rawPledge);
      const paidMinor = rawPaid === "" || rawPaid === null || rawPaid === undefined ? 0 : parseSpreadsheetMoney(rawPaid);
      const dateDay = rawDate === "" || rawDate === null || rawDate === undefined ? defaultDate : parseSpreadsheetDate(rawDate);
      const dueDay = rawDue === "" || rawDue === null || rawDue === undefined ? null : parseSpreadsheetDate(rawDue);

      if (!name) errors.push("Missing person's name.");
      if (pledgeMinor === null || pledgeMinor <= 0) errors.push("Vow / pledge amount must be greater than 0.");
      if (paidMinor === null || paidMinor < 0) errors.push("Paid amount isn't a valid number.");
      if (pledgeMinor !== null && paidMinor !== null && paidMinor > pledgeMinor) {
        errors.push("Amount paid cannot exceed the vow amount.");
      }
      if (!dateDay) errors.push("Pledge date isn't valid.");
      if (rawDue !== "" && rawDue !== null && rawDue !== undefined && !dueDay) {
        errors.push("Due date isn't valid.");
      }

      const normName = normalizeName(name);
      const fullKey = `${normName}|${pledgeMinor}|${normalizePhone(phone)}`;
      const duplicateReason = existingPledgeKeys.has(fullKey)
        ? "Exact match already exists in this fund"
        : existingPledgeNames.has(normName) && pledgeMinor > 0
          ? "Same person name already exists in this fund"
          : seenFileKeys.has(fullKey)
            ? "Duplicate row inside this spreadsheet"
            : null;
      if (normName && pledgeMinor > 0) seenFileKeys.add(fullKey);

      const status = errors.length > 0 ? "error" : duplicateReason ? "duplicate" : "valid";
      if (status !== "error") {
        totalPledgedMinor += pledgeMinor;
        totalPaidMinor += paidMinor || 0;
      }

      analyzed.push({
        rowIndex: i,
        rowNumber,
        displayOrder,
        hasExplicitOrder,
        status,
        duplicateReason,
        errors,
        data: {
          name,
          phone,
          pledgeMinor: pledgeMinor || 0,
          paidMinor: paidMinor || 0,
          date: dateDay || defaultDate,
          dueDate: dueDay && dateDay && dueDay < dateDay ? dateDay : dueDay,
          channel,
          notes,
        },
      });
    } else {
      const description = String(cellAt(cells, mapping.description) ?? "").trim();
      const rawAmt = cellAt(cells, mapping.amount);
      const rawKind = cellAt(cells, mapping.entryKind);
      const rawDate = cellAt(cells, mapping.date);
      const reference = String(cellAt(cells, mapping.reference) ?? "").trim();
      const channel = normalizeChannel(cellAt(cells, mapping.channel), defaultChannel);
      const notes = String(cellAt(cells, mapping.notes) ?? "").trim();

      let amountMinor = parseSpreadsheetMoney(rawAmt);
      let entryKind = normalizeEntryKindAlias(rawKind, project?.kind);
      // If no explicit type column and amount is negative, treat as outflow
      if ((rawKind === "" || rawKind === null || rawKind === undefined) && amountMinor !== null && amountMinor < 0) {
        entryKind = project?.kind === "reimbursable_project" ? "expense_paid" : "fund_disbursed";
        amountMinor = Math.abs(amountMinor);
      } else if (amountMinor !== null && amountMinor < 0) {
        amountMinor = Math.abs(amountMinor);
      }

      const dateDay = rawDate === "" || rawDate === null || rawDate === undefined ? defaultDate : parseSpreadsheetDate(rawDate);

      if (!description) errors.push("Missing description.");
      if (amountMinor === null || amountMinor <= 0) errors.push("Amount must be greater than 0.");
      if (!dateDay) errors.push("Date isn't valid.");
      if (reference && existingRefs.has(reference.toUpperCase())) {
        errors.push(`Reference "${reference}" is already used.`);
      }

      const entryKey = `${entryKind}|${normalizeName(description)}|${amountMinor}|${dateDay}`;
      const duplicateReason = existingEntryKeys.has(entryKey)
        ? "Matching entry already exists in this fund"
        : seenFileKeys.has(entryKey)
          ? "Duplicate row inside this spreadsheet"
          : null;
      if (description && amountMinor > 0) seenFileKeys.add(entryKey);

      const status = errors.length > 0 ? "error" : duplicateReason ? "duplicate" : "valid";
      if (status !== "error") {
        if (entryKind === "fund_held" || entryKind === "reimbursement_received") totalInMinor += amountMinor;
        else totalOutMinor += amountMinor;
      }

      analyzed.push({
        rowIndex: i,
        rowNumber,
        displayOrder,
        hasExplicitOrder,
        status,
        duplicateReason,
        errors,
        data: {
          entryKind,
          description,
          amountMinor: amountMinor || 0,
          date: dateDay || defaultDate,
          channel,
          reference,
          notes,
        },
      });
    }
  }

  return {
    rows: analyzed,
    counts: {
      total: analyzed.length,
      valid: analyzed.filter((r) => r.status === "valid").length,
      duplicate: analyzed.filter((r) => r.status === "duplicate").length,
      error: analyzed.filter((r) => r.status === "error").length,
    },
    totals: {
      totalPledgedMinor,
      totalPaidMinor,
      totalInMinor,
      totalOutMinor,
    },
    baseOrderOffset: maxExistingOrder,
  };
}

function makeUniqueImportRef(prefix, dateDay, seq, usedRefs) {
  const stamp = String(dateDay || "").replace(/-/g, "").slice(2) || "000000";
  let n = seq;
  while (true) {
    const candidate = `${prefix}-${stamp}-${String(n).padStart(3, "0")}`;
    if (!usedRefs.has(candidate.toUpperCase())) {
      usedRefs.add(candidate.toUpperCase());
      return candidate;
    }
    n += 1;
  }
}

function makeOrderedIso(dateDay, seqIndex) {
  const safeDay = /^\d{4}-\d{2}-\d{2}$/.test(dateDay) ? dateDay : new Date().toISOString().slice(0, 10);
  // Step forward by 1 second per row so identical dates remain strictly ordered in every view
  const baseMs = Date.parse(`${safeDay}T08:00:00.000Z`);
  return new Date(baseMs + seqIndex * 1000).toISOString();
}

/**
 * Converts analyzed rows into ready-to-commit project_entries records, preserving exact row order.
 * Supports `sortByExplicitOrder`: when rows contain a valid S/N column, sorts by it first before stamping orderIndex.
 */
export function buildHeldFundImportBatch({
  analysis,
  mode = "vow_roster",
  project,
  existingEntries = [],
  duplicateAction = "skip", // "skip" | "import_new"
  sortByExplicitOrder = true,
  now = new Date(),
}) {
  if (!project) {
    return { ok: false, error: "Choose a held fund or vow fund first.", records: [], importedCount: 0, skippedCount: 0, errorRows: [] };
  }

  const allExisting = [...(existingEntries || [])];
  const usedRefs = new Set(
    allExisting
      .filter((e) => e && !e.deleted && e.reference)
      .map((e) => String(e.reference).trim().toUpperCase())
  );

  const errorRows = analysis.rows.filter((r) => r.status === "error");
  let candidateRows = analysis.rows.filter((r) => {
    if (r.status === "error") return false;
    if (r.status === "duplicate" && duplicateAction === "skip") return false;
    return true;
  });

  if (sortByExplicitOrder && candidateRows.length > 0 && candidateRows.every((r) => r.hasExplicitOrder)) {
    candidateRows = [...candidateRows].sort((a, b) => a.displayOrder - b.displayOrder || a.rowIndex - b.rowIndex);
  } else {
    candidateRows = [...candidateRows].sort((a, b) => a.rowIndex - b.rowIndex);
  }

  const workingEntries = [...allExisting];
  const records = [];
  let seq = 1;
  let importedCount = 0;
  let paymentCount = 0;
  const skippedCount = analysis.rows.filter((r) => r.status === "duplicate" && duplicateAction === "skip").length;
  const startOrder = (analysis.baseOrderOffset || 0) + 1;

  for (let i = 0; i < candidateRows.length; i++) {
    const row = candidateRows[i];
    const orderIndex = startOrder + i;
    const orderedIso = makeOrderedIso(row.data.date, i);

    if (mode === "vow_roster") {
      const ref = makeUniqueImportRef("VOW", row.data.date, seq++, usedRefs);
      const dueIso = row.data.dueDate ? `${row.data.dueDate}T12:00:00.000Z` : null;
      const pledgeRes = buildProjectEntry(
        {
          projectId: project.id,
          entryKind: "vow_pledged",
          description: row.data.name,
          amountMinor: row.data.pledgeMinor,
          date: orderedIso,
          dueDate: dueIso,
          phone: row.data.phone,
          channel: row.data.channel,
          reference: ref,
          notes: row.data.notes,
          orderIndex,
        },
        { projects: [project], entries: workingEntries, now }
      );
      if (!pledgeRes.ok) {
        errorRows.push({ ...row, status: "error", errors: [pledgeRes.error] });
        continue;
      }
      const pledgeRec = pledgeRes.records[0].record;
      records.push(...pledgeRes.records);
      workingEntries.push(pledgeRec);
      importedCount += 1;

      if (row.data.paidMinor > 0) {
        const payRef = makeUniqueImportRef("VPY", row.data.date, seq++, usedRefs);
        const payIso = makeOrderedIso(row.data.date, i + 0.5);
        const payRes = buildProjectEntry(
          {
            projectId: project.id,
            entryKind: "vow_payment",
            pledgeId: pledgeRec.id,
            description: row.data.name,
            amountMinor: row.data.paidMinor,
            date: payIso,
            channel: row.data.channel,
            reference: payRef,
            notes:
              row.data.paidMinor === row.data.pledgeMinor
                ? "Paid in full (imported)"
                : "Part payment (imported)",
          },
          { projects: [project], entries: workingEntries, now }
        );
        if (payRes.ok) {
          records.push(...payRes.records);
          workingEntries.push(payRes.records[0].record);
          paymentCount += 1;
        }
      }
    } else {
      const ref = row.data.reference || makeUniqueImportRef("PRJ", row.data.date, seq++, usedRefs);
      if (row.data.reference) usedRefs.add(row.data.reference.toUpperCase());
      const res = buildProjectEntry(
        {
          projectId: project.id,
          entryKind: row.data.entryKind,
          description: row.data.description,
          amountMinor: row.data.amountMinor,
          date: orderedIso,
          channel: row.data.channel,
          reference: ref,
          notes: row.data.notes,
        },
        { projects: [project], entries: workingEntries, now }
      );
      if (!res.ok) {
        errorRows.push({ ...row, status: "error", errors: [res.error] });
        continue;
      }
      records.push(...res.records);
      workingEntries.push(res.records[0].record);
      importedCount += 1;
    }
  }

  return {
    ok: true,
    records,
    importedCount,
    paymentCount,
    skippedCount,
    errorRows,
  };
}

export function buildHeldFundImportErrorCsv(errorRows = []) {
  const esc = (v) => {
    const s = String(v ?? "");
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = "Row,Order,Errors";
  const lines = errorRows.map((r) =>
    [r.rowNumber, r.displayOrder, (r.errors || []).join("; ")].map(esc).join(",")
  );
  return [header, ...lines].join("\r\n");
}
