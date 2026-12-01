// Pure CSV customer import parser, column mapper, validator, duplicate detector, and batch builder.
// Zero browser/DOM dependencies so frontend, server, and Node tests share identical logic.
import { buildCustomer } from "./ops.js";

export const CUSTOMER_IMPORT_FIELDS = [
  { key: "name", label: "Full Name", required: true },
  { key: "phone", label: "Phone Number", required: false },
  { key: "email", label: "Email", required: false },
  { key: "address", label: "Address", required: false },
  { key: "notes", label: "Notes", required: false },
];

export const SAMPLE_CUSTOMER_CSV = [
  "Full Name,Phone Number,Email,Address,Notes",
  'Chinedu Okafor,+2348012345678,chinedu@example.com,"14 Broad Street, Lagos Island",Prefers WhatsApp invoices',
  'Amaka Bello,08099887766,amaka@example.com,"22 Ring Road, Ibadan",Wholesale buyer',
  'Tunde Bakare,+2348035551234,,"Shop 4, Wuse Market, Abuja",Pay on delivery',
].join("\r\n");

const FIELD_ALIASES = {
  name: [
    "full name",
    "fullname",
    "name",
    "customer name",
    "customer",
    "client name",
    "client",
    "contact name",
    "business name",
  ],
  phone: [
    "phone number",
    "phonenumber",
    "phone",
    "mobile",
    "mobile number",
    "whatsapp",
    "whatsapp number",
    "tel",
    "telephone",
    "gsm",
    "contact number",
  ],
  email: ["email", "email address", "e-mail", "mail"],
  address: ["address", "street", "location", "home address", "business address", "shop address", "city"],
  notes: ["notes", "note", "remarks", "remark", "comment", "comments", "description", "terms"],
};

const normalizeHeader = (h) =>
  String(h || "")
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");

export function detectDelimiter(text) {
  const clean = String(text || "").replace(/^\uFEFF/, "");
  const firstLine = clean.split(/\r\n|\n|\r/, 1)[0] || "";
  let inQuotes = false;
  let commas = 0;
  let semis = 0;
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') {
      if (inQuotes && firstLine[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes) {
      if (ch === ",") commas++;
      else if (ch === ";") semis++;
    }
  }
  return semis > 0 && commas === 0 ? ";" : ",";
}

/**
 * RFC-4180 CSV parser preserving 1-based physical starting row numbers for error reporting.
 * Returns { ok, headers, rows, delimiter, error } where rows = [{ rowNumber, cells }].
 */
export function parseCsv(text, { maxRows = 5000 } = {}) {
  if (typeof text !== "string") return { ok: false, error: "CSV content must be text.", headers: [], rows: [] };
  const input = text.replace(/^\uFEFF/, "");
  if (!input.trim()) return { ok: false, error: "The CSV file is empty.", headers: [], rows: [] };

  const delimiter = detectDelimiter(input);
  const parsedRows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  let rowStartLine = 1;
  let line = 1;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\r") {
          if (input[i + 1] === "\n") i++;
          line++;
          field += "\n";
        } else if (ch === "\n") {
          line++;
          field += "\n";
        } else {
          field += ch;
        }
      }
      continue;
    }

    if (ch === '"') {
      if (field.length === 0) {
        inQuotes = true;
      } else {
        field += ch;
      }
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(field);
      parsedRows.push({ rowNumber: rowStartLine, cells: row });
      row = [];
      field = "";
      line++;
      rowStartLine = line;
      if (parsedRows.length > maxRows + 1) {
        return {
          ok: false,
          error: `This CSV has more than ${maxRows} rows. Split it into smaller batches and try again.`,
          headers: [],
          rows: [],
        };
      }
    } else {
      field += ch;
    }
  }

  if (inQuotes) {
    return {
      ok: false,
      error: `Unclosed quote detected near row ${rowStartLine}. Please check your CSV formatting.`,
      headers: [],
      rows: [],
    };
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    parsedRows.push({ rowNumber: rowStartLine, cells: row });
  }

  const nonBlank = parsedRows.filter((r) => r.cells.some((c) => String(c || "").trim() !== ""));
  if (nonBlank.length === 0) {
    return { ok: false, error: "No header or data rows were found in the CSV file.", headers: [], rows: [] };
  }

  const headerRow = nonBlank[0];
  const headers = headerRow.cells.map((h) => String(h || "").trim());
  if (headers.length === 0 || headers.every((h) => !h)) {
    return { ok: false, error: "CSV header row is empty.", headers: [], rows: [] };
  }

  const dataRows = nonBlank.slice(1);
  if (dataRows.length === 0) {
    return {
      ok: false,
      error: "The CSV contains a header row but no customer rows to import.",
      headers,
      rows: [],
    };
  }

  return { ok: true, delimiter, headers, rows: dataRows };
}

/**
 * Maps CSV column indexes -> customer fields ("name" | "phone" | "email" | "address" | "notes" | "").
 * Also supports lookup by target field key -> columnIndex via invertMapping().
 */
export function suggestColumnMapping(headers) {
  const usedTargets = new Set();
  const byColumn = headers.map((raw) => {
    const norm = normalizeHeader(raw);
    if (!norm) return "";
    // Exact alias pass first
    for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
      if (usedTargets.has(field)) continue;
      if (aliases.includes(norm)) {
        usedTargets.add(field);
        return field;
      }
    }
    // Partial contains pass second
    for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
      if (usedTargets.has(field)) continue;
      if (aliases.some((a) => norm.includes(a))) {
        usedTargets.add(field);
        return field;
      }
    }
    return "";
  });
  return byColumn;
}

export function fieldIndexMap(columnMapping) {
  const map = { name: -1, phone: -1, email: -1, address: -1, notes: -1 };
  (columnMapping || []).forEach((target, idx) => {
    if (target && Object.prototype.hasOwnProperty.call(map, target) && map[target] === -1) {
      map[target] = idx;
    }
  });
  return map;
}

/**
 * Produces a comparable key for duplicate phone detection.
 * Handles Nigerian local vs E.164 format ("08012345678" == "+234 801 234 5678") and strips separators.
 */
export function phoneMatchKey(phone) {
  const raw = String(phone || "").trim();
  if (!raw) return "";
  const digits = raw.replace(/\D+/g, "");
  if (!digits) return "";
  if (digits.startsWith("234") && digits.length === 13) return `0${digits.slice(3)}`;
  if (digits.startsWith("00234") && digits.length === 15) return `0${digits.slice(5)}`;
  return digits;
}

export function normalizePhoneValue(phone) {
  return String(phone || "").trim().replace(/\s+/g, " ");
}

export function validateCustomerFields(raw) {
  const name = String(raw.name || "").trim();
  const phone = normalizePhoneValue(raw.phone);
  const email = String(raw.email || "").trim();
  const address = String(raw.address || "").trim();
  const notes = String(raw.notes || "").trim();
  const errors = [];

  if (!name) {
    errors.push("Missing full name.");
  } else if (name.length > 120) {
    errors.push("Full name exceeds 120 characters.");
  }

  if (phone) {
    const digits = phone.replace(/\D+/g, "");
    if (!/^[+\d][\d\s().-]{6,}$/.test(phone) || digits.length < 7 || digits.length > 18) {
      errors.push(`Invalid phone number (“${phone}”).`);
    } else if (phone.length > 200) {
      errors.push("Phone number exceeds 200 characters.");
    }
  }

  if (email) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      errors.push(`Invalid email address (“${email}”).`);
    } else if (email.length > 200) {
      errors.push("Email exceeds 200 characters.");
    }
  }

  if (address.length > 200) {
    errors.push("Address exceeds 200 characters.");
  }
  if (notes.length > 4000) {
    errors.push("Notes exceed 4000 characters.");
  }

  return {
    valid: errors.length === 0,
    errors,
    cleaned: {
      name,
      phone,
      email,
      address,
      notes,
    },
  };
}

/**
 * Inspects parsed CSV rows against mapped columns, existing customers, and prior rows in the CSV.
 * Never mutates input arrays.
 */
export function analyzeCustomerImport({ headers, rows, columnMapping, existingCustomers = [] }) {
  const idx = fieldIndexMap(columnMapping);
  const liveExisting = (existingCustomers || []).filter((c) => !c.deleted);
  const expectedCols = (headers || []).length;

  const existingByPhone = new Map();
  const existingByEmail = new Map();
  const existingByName = new Map();
  for (const c of liveExisting) {
    const pk = phoneMatchKey(c.phone);
    if (pk && !existingByPhone.has(pk)) existingByPhone.set(pk, c);
    const em = (c.email || "").trim().toLowerCase();
    if (em && !existingByEmail.has(em)) existingByEmail.set(em, c);
    const nm = (c.name || "").trim().toLowerCase();
    if (nm && !existingByName.has(nm)) existingByName.set(nm, c);
  }

  const seenPhone = new Map();
  const seenEmail = new Map();
  const seenName = new Map();

  const analyzedRows = (rows || []).map((r) => {
    const cells = r.cells || [];
    const colMismatch = expectedCols > 0 && cells.length > expectedCols;
    const raw = {
      name: idx.name >= 0 ? cells[idx.name] ?? "" : "",
      phone: idx.phone >= 0 ? cells[idx.phone] ?? "" : "",
      email: idx.email >= 0 ? cells[idx.email] ?? "" : "",
      address: idx.address >= 0 ? cells[idx.address] ?? "" : "",
      notes: idx.notes >= 0 ? cells[idx.notes] ?? "" : "",
    };

    const validation = validateCustomerFields(raw);
    const errors = [...validation.errors];
    if (colMismatch) {
      errors.push(`Row has ${cells.length} columns (expected ${expectedCols}); extra trailing columns were ignored.`);
    }

    if (errors.length > 0) {
      return {
        rowNumber: r.rowNumber,
        raw,
        cleaned: validation.cleaned,
        status: "invalid",
        errors,
        matchReasons: [],
        existingCustomer: null,
        duplicateOfRowNumber: null,
        canImportAsNew: false,
      };
    }

    const { cleaned } = validation;
    const pk = phoneMatchKey(cleaned.phone);
    const em = cleaned.email.toLowerCase();
    const nm = cleaned.name.toLowerCase();

    const reasons = [];
    let existingMatch = null;
    if (pk && existingByPhone.has(pk)) {
      existingMatch = existingByPhone.get(pk);
      reasons.push("Same phone number");
    }
    if (em && existingByEmail.has(em)) {
      const m = existingByEmail.get(em);
      if (!existingMatch) existingMatch = m;
      if (m.id === existingMatch.id) reasons.push("Same email address");
    }
    if (nm && existingByName.has(nm)) {
      const m = existingByName.get(nm);
      if (!existingMatch) existingMatch = m;
      if (m.id === existingMatch.id) reasons.push("Same customer name");
    }

    if (existingMatch) {
      const exactSameNameAndPhone =
        (existingMatch.name || "").trim().toLowerCase() === nm &&
        (existingMatch.phone || "").trim() === cleaned.phone;
      return {
        rowNumber: r.rowNumber,
        raw,
        cleaned,
        status: "duplicate",
        duplicateSource: "existing",
        errors: [],
        matchReasons: reasons,
        existingCustomer: existingMatch,
        duplicateOfRowNumber: null,
        canImportAsNew: !exactSameNameAndPhone,
      };
    }

    // Check duplicates within earlier valid rows in the same CSV file
    let fileDupRow = null;
    const fileReasons = [];
    if (pk && seenPhone.has(pk)) {
      fileDupRow = seenPhone.get(pk);
      fileReasons.push("Same phone number in CSV");
    }
    if (em && seenEmail.has(em)) {
      const prev = seenEmail.get(em);
      if (!fileDupRow) fileDupRow = prev;
      if (prev.rowNumber === fileDupRow.rowNumber) fileReasons.push("Same email in CSV");
    }
    if (nm && seenName.has(nm)) {
      const prev = seenName.get(nm);
      if (!fileDupRow) fileDupRow = prev;
      if (prev.rowNumber === fileDupRow.rowNumber) fileReasons.push("Same name in CSV");
    }

    if (fileDupRow) {
      const exactSameNameAndPhone =
        fileDupRow.cleaned.name.toLowerCase() === nm && fileDupRow.cleaned.phone === cleaned.phone;
      return {
        rowNumber: r.rowNumber,
        raw,
        cleaned,
        status: "duplicate",
        duplicateSource: "in_file",
        errors: [],
        matchReasons: fileReasons,
        existingCustomer: null,
        duplicateOfRowNumber: fileDupRow.rowNumber,
        canImportAsNew: !exactSameNameAndPhone,
      };
    }

    const rowEntry = {
      rowNumber: r.rowNumber,
      raw,
      cleaned,
      status: "valid",
      duplicateSource: null,
      errors: [],
      matchReasons: [],
      existingCustomer: null,
      duplicateOfRowNumber: null,
      canImportAsNew: true,
    };

    if (pk) seenPhone.set(pk, rowEntry);
    if (em) seenEmail.set(em, rowEntry);
    if (nm) seenName.set(nm, rowEntry);

    return rowEntry;
  });

  const summary = {
    totalRows: analyzedRows.length,
    validCount: analyzedRows.filter((r) => r.status === "valid").length,
    duplicateCount: analyzedRows.filter((r) => r.status === "duplicate").length,
    invalidCount: analyzedRows.filter((r) => r.status === "invalid").length,
    nameMapped: idx.name >= 0,
  };

  return { analyzedRows, summary };
}

/**
 * Builds deterministic batch of `customers` records only (never creates sales, loans, payments, or debts).
 * resolutions: { [rowNumber]: "skip" | "update" | "import_new" }
 */
export function buildCustomerImportBatch({
  analyzedRows,
  resolutions = {},
  business,
  existingCustomers = [],
}) {
  const workingCustomers = [...(existingCustomers || []).filter((c) => !c.deleted)];
  const records = [];
  const createdRows = [];
  const updatedRows = [];
  const skippedRows = [];
  const failedRows = [];

  for (const row of analyzedRows || []) {
    if (row.status === "invalid") {
      failedRows.push({
        rowNumber: row.rowNumber,
        name: row.cleaned?.name || row.raw?.name || "",
        phone: row.cleaned?.phone || row.raw?.phone || "",
        email: row.cleaned?.email || row.raw?.email || "",
        errors: row.errors,
      });
      continue;
    }

    let action = "import_new";
    if (row.status === "duplicate") {
      action = resolutions[row.rowNumber] || "skip";
    }

    if (action === "skip") {
      skippedRows.push({
        rowNumber: row.rowNumber,
        name: row.cleaned.name,
        reason: row.matchReasons.join(", ") || "Skipped by user",
      });
      continue;
    }

    const baseData = { customers: workingCustomers };
    let input;

    if (action === "update" && row.existingCustomer) {
      const ex = row.existingCustomer;
      // Never wipe out existing non-empty details with blank CSV cells
      input = {
        id: ex.id,
        name: row.cleaned.name || ex.name,
        phone: row.cleaned.phone || ex.phone || "",
        email: row.cleaned.email || ex.email || "",
        address: row.cleaned.address || ex.address || "",
        notes: row.cleaned.notes || ex.notes || "",
        reference: ex.reference || "",
        optOut: ex.optOut || 0,
      };
    } else {
      input = {
        name: row.cleaned.name,
        phone: row.cleaned.phone,
        email: row.cleaned.email,
        address: row.cleaned.address,
        notes: row.cleaned.notes,
      };
    }

    const built = buildCustomer(input, { business, data: baseData });
    if (!built.ok) {
      failedRows.push({
        rowNumber: row.rowNumber,
        name: row.cleaned.name,
        phone: row.cleaned.phone,
        email: row.cleaned.email,
        errors: [built.error],
      });
      continue;
    }

    const rec = built.records[0].record;
    records.push({ table: "customers", record: rec });

    const existingIdx = workingCustomers.findIndex((c) => c.id === rec.id);
    if (existingIdx >= 0) {
      workingCustomers[existingIdx] = rec;
      updatedRows.push({ rowNumber: row.rowNumber, customer: rec });
    } else {
      workingCustomers.push(rec);
      createdRows.push({ rowNumber: row.rowNumber, customer: rec });
    }
  }

  return {
    records,
    summary: {
      importedCount: createdRows.length,
      updatedCount: updatedRows.length,
      skippedCount: skippedRows.length,
      failedCount: failedRows.length,
      totalProcessed: (analyzedRows || []).length,
    },
    createdRows,
    updatedRows,
    skippedRows,
    failedRows,
  };
}

const csvEscape = (v) => {
  const s = String(v ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function buildImportErrorCsv(failedRows) {
  const lines = ["Row Number,Full Name,Phone Number,Email,Errors"];
  for (const r of failedRows || []) {
    lines.push(
      [
        r.rowNumber,
        csvEscape(r.name),
        csvEscape(r.phone),
        csvEscape(r.email),
        csvEscape((r.errors || []).join("; ")),
      ].join(",")
    );
  }
  return lines.join("\r\n");
}
