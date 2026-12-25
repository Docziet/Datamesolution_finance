import { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import {
  SAMPLE_HELD_IMPORT_CSV,
  SAMPLE_VOW_IMPORT_CSV,
  analyzeHeldFundImport,
  buildHeldFundImportBatch,
  buildHeldFundImportErrorCsv,
  getFieldsForMode,
  parseCsv,
  suggestHeldFundMapping,
} from "../../../shared/heldFundImport.js";
import { fmtMinor } from "../../../shared/money.js";
import Select from "./Select.jsx";
import Icon from "./Icon.jsx";
import { useToast } from "./Toast.jsx";

function downloadText(filename, content, mime = "text/csv;charset=utf-8;") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function downloadExcelTemplate(mode) {
  const isVow = mode === "vow_roster";
  const rows = isVow
    ? [
        ["S/N", "Full Name", "Phone", "Pledge Amount", "Amount Paid", "Date", "Due Date", "Channel", "Notes"],
        [1, "Elder Chinedu Okafor", "08031234567", 100000, 50000, "2026-03-01", "2026-06-30", "Bank transfer", "Part payment received"],
        [2, "Mrs. Amaka Bello", "08099887766", 50000, 50000, "2026-03-01", "", "Cash", "Paid in full during service"],
        [3, "Deacon Tunde Bakare", "08055551234", 75000, 0, "2026-03-01", "2026-05-15", "Bank transfer", "Pledged at harvest"],
      ]
    : [
        ["S/N", "Type", "Description", "Amount", "Date", "Channel", "Reference", "Notes"],
        [1, "In", "Opening cash received for project", 250000, "2026-03-01", "Bank transfer", "REF-001", "Deposit from committee"],
        [2, "Out", "Purchased 30 bags of cement", 165000, "2026-03-03", "Bank transfer", "REF-002", "Receipt archived"],
        [3, "Out", "Delivery and offloading", 20000, "2026-03-04", "Cash", "REF-003", "Paid driver"],
      ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, isVow ? "Vows" : "Held Fund");
  XLSX.writeFile(wb, isVow ? "datamesolution-vows-template.xlsx" : "datamesolution-held-fund-template.xlsx");
}

function sheetToTable(sheet) {
  // raw: true keeps Excel serial dates and exact numbers intact for our parser
  const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: "" });
  const nonEmpty = matrix
    .map((cells, idx) => ({ cells: Array.isArray(cells) ? cells : [], rowNumber: idx + 1 }))
    .filter((r) => r.cells.some((c) => String(c ?? "").trim() !== ""));
  if (nonEmpty.length === 0) {
    return { ok: false, error: "This sheet appears to be empty.", headers: [], rows: [] };
  }
  const headerEntry = nonEmpty[0];
  const maxCols = nonEmpty.reduce((m, r) => Math.max(m, r.cells.length), headerEntry.cells.length);
  const headers = Array.from({ length: maxCols }, (_, i) => {
    const raw = String(headerEntry.cells[i] ?? "").trim();
    return raw || `Column ${i + 1}`;
  });
  const rows = nonEmpty.slice(1).map((r) => ({
    rowNumber: r.rowNumber,
    cells: Array.from({ length: maxCols }, (_, i) => r.cells[i] ?? ""),
  }));
  return { ok: true, headers, rows };
}

export default function HeldFundImportModal({
  open,
  onClose,
  projects = [],
  defaultProjectId = "",
  existingEntries = [],
  currency = "NGN",
  onImportBatch,
}) {
  const toast = useToast();
  const fileInputRef = useRef(null);

  const activeProjects = useMemo(
    () => projects.filter((p) => p.status !== "cancelled"),
    [projects]
  );

  const [targetProjectId, setTargetProjectId] = useState(defaultProjectId || activeProjects[0]?.id || "");
  const [fileName, setFileName] = useState("");
  const [workbook, setWorkbook] = useState(null);
  const [sheetNames, setSheetNames] = useState([]);
  const [selectedSheet, setSelectedSheet] = useState("");
  const [parsed, setParsed] = useState(null);
  const [mapping, setMapping] = useState({});
  const [parseError, setParseError] = useState("");
  const [duplicateAction, setDuplicateAction] = useState("skip");
  const [sortByExplicitOrder, setSortByExplicitOrder] = useState(true);
  const [rowFilter, setRowFilter] = useState("all");
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!open) return;
    const preferred =
      defaultProjectId && activeProjects.some((p) => p.id === defaultProjectId)
        ? defaultProjectId
        : activeProjects[0]?.id || "";
    setTargetProjectId(preferred);
  }, [open, defaultProjectId, activeProjects]);

  const targetProject = useMemo(
    () => activeProjects.find((p) => p.id === targetProjectId) || null,
    [activeProjects, targetProjectId]
  );

  const mode = targetProject?.kind === "vow_fund" ? "vow_roster" : "fund_entries";
  const fields = useMemo(() => getFieldsForMode(mode), [mode]);

  useEffect(() => {
    if (!parsed) return;
    setMapping(suggestHeldFundMapping(parsed.headers, mode));
  }, [parsed, mode]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape" && !busy) handleClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, busy]); // eslint-disable-line react-hooks/exhaustive-deps

  const analysis = useMemo(() => {
    if (!parsed || !targetProject) return null;
    return analyzeHeldFundImport({
      rows: parsed.rows,
      mapping,
      mode,
      project: targetProject,
      existingEntries,
    });
  }, [parsed, mapping, mode, targetProject, existingEntries]);

  const visibleRows = useMemo(() => {
    if (!analysis) return [];
    const base =
      rowFilter === "all"
        ? analysis.rows
        : analysis.rows.filter((r) => r.status === rowFilter);
    return base.slice(0, 100);
  }, [analysis, rowFilter]);

  const readyCount = useMemo(() => {
    if (!analysis) return 0;
    return analysis.counts.valid + (duplicateAction === "import_new" ? analysis.counts.duplicate : 0);
  }, [analysis, duplicateAction]);

  const hasExplicitOrderCol = useMemo(() => {
    if (!analysis || analysis.rows.length === 0) return false;
    return mapping.order >= 0 && analysis.rows.some((r) => r.hasExplicitOrder);
  }, [analysis, mapping.order]);

  if (!open) return null;

  const mf = (m) => fmtMinor(m, currency);

  function resetFileState() {
    setFileName("");
    setWorkbook(null);
    setSheetNames([]);
    setSelectedSheet("");
    setParsed(null);
    setMapping({});
    setParseError("");
    setRowFilter("all");
    setResult(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleClose() {
    if (busy) return;
    resetFileState();
    onClose();
  }

  function loadSheetFromWorkbook(wb, sheetName) {
    const sheet = wb.Sheets[sheetName];
    if (!sheet) return;
    const res = sheetToTable(sheet);
    if (!res.ok) {
      setParsed(null);
      setParseError(res.error);
      return;
    }
    setParseError("");
    setParsed({ headers: res.headers, rows: res.rows });
    setMapping(suggestHeldFundMapping(res.headers, mode));
    setRowFilter("all");
  }

  async function processFile(file) {
    if (!file) return;
    setParseError("");
    setResult(null);
    setFileName(file.name);
    if (file.size > 8 * 1024 * 1024) {
      setParsed(null);
      setParseError("File exceeds the 8 MB limit. Split the sheet into smaller files and try again.");
      return;
    }
    const lower = file.name.toLowerCase();
    try {
      if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: "array", cellDates: false });
        if (!wb.SheetNames || wb.SheetNames.length === 0) {
          setParseError("No worksheets were found inside this Excel file.");
          return;
        }
        setWorkbook(wb);
        setSheetNames(wb.SheetNames);
        setSelectedSheet(wb.SheetNames[0]);
        loadSheetFromWorkbook(wb, wb.SheetNames[0]);
      } else {
        setWorkbook(null);
        setSheetNames([]);
        setSelectedSheet("");
        const text = await file.text();
        const res = parseCsv(text);
        if (!res.ok) {
          setParsed(null);
          setParseError(res.error);
          return;
        }
        setParsed({ headers: res.headers, rows: res.rows });
        setMapping(suggestHeldFundMapping(res.headers, mode));
        setRowFilter("all");
      }
    } catch {
      setParsed(null);
      setParseError("Could not read that file. Export from Google Sheets as Excel (.xlsx) or CSV (.csv) and retry.");
    }
  }

  async function handleConfirmImport() {
    if (!analysis || !targetProject || readyCount === 0 || busy) return;
    const requiredMissing = fields.filter((f) => f.required && (mapping[f.key] === undefined || mapping[f.key] < 0));
    if (requiredMissing.length > 0) {
      setParseError(`Please map required column(s): ${requiredMissing.map((f) => f.label).join(", ")}.`);
      return;
    }
    setBusy(true);
    setParseError("");
    try {
      const batch = buildHeldFundImportBatch({
        analysis,
        mode,
        project: targetProject,
        existingEntries,
        duplicateAction,
        sortByExplicitOrder,
      });
      if (!batch.ok) {
        setParseError(batch.error);
        setBusy(false);
        return;
      }
      await onImportBatch({
        projectId: targetProject.id,
        projectName: targetProject.name,
        mode,
        records: batch.records,
        importedCount: batch.importedCount,
      });
      setResult(batch);
      toast.success(
        mode === "vow_roster"
          ? `Imported ${batch.importedCount} vow${batch.importedCount === 1 ? "" : "s"}${batch.paymentCount ? ` and ${batch.paymentCount} payment${batch.paymentCount === 1 ? "" : "s"}` : ""} in exact order`
          : `Imported ${batch.importedCount} entr${batch.importedCount === 1 ? "y" : "ies"} in exact order`
      );
    } catch (err) {
      setParseError(err?.message || "Import failed. Please review your columns and try again.");
    } finally {
      setBusy(false);
    }
  }

  const requiredOk = fields.every((f) => !f.required || (mapping[f.key] !== undefined && mapping[f.key] >= 0));

  return (
    <div
      className="modal-backdrop modal-backdrop--sheet-mobile"
      role="dialog"
      aria-modal="true"
      aria-label="Import held funds or vows from Excel or CSV"
      onClick={handleClose}
    >
      <div className="modal-card modal-card--wide hf-import-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-card__head">
          <div>
            <p className="eyebrow">Google Sheets · Excel · CSV</p>
            <h2 style={{ margin: 0 }}>Import Held Funds or Vows</h2>
            <p className="muted" style={{ margin: "4px 0 0", fontSize: 13 }}>
              Upload an Excel (<code>.xlsx</code> / <code>.xls</code>) or CSV file exported from Google Sheets. Your exact row order is preserved.
            </p>
          </div>
          <button type="button" className="btn btn--ghost btn--small" onClick={handleClose} aria-label="Close import modal" disabled={busy}>
            <Icon name="x" size={16} />
          </button>
        </div>

        {activeProjects.length === 0 ? (
          <div className="hf-import-empty">
            <Icon name="info" size={20} />
            <div>
              <strong>Create a vow fund or held fund first</strong>
              <p className="muted" style={{ margin: "4px 0 0" }}>
                Close this dialog, create your target fund (e.g. Church Building Vows or Community Escrow), then click <b>Import Excel / CSV</b> to load your sheet into it.
              </p>
            </div>
          </div>
        ) : result ? (
          <div className="hf-import-done">
            <div className="hf-import-done__icon" aria-hidden="true">
              <Icon name="check" size={26} stroke={2.6} />
            </div>
            <h3>Import complete — exact order preserved</h3>
            <p className="muted" style={{ margin: "4px 0 16px" }}>
              Loaded into <b>{targetProject?.name}</b> ({targetProject?.sponsor}).
            </p>
            <div className="hf-import-stats">
              <div className="hf-import-stat">
                <span>{mode === "vow_roster" ? "Vows imported" : "Entries imported"}</span>
                <strong className="text-pos tabular-nums">{result.importedCount}</strong>
              </div>
              {mode === "vow_roster" && (
                <div className="hf-import-stat">
                  <span>Payments linked</span>
                  <strong className="tabular-nums">{result.paymentCount || 0}</strong>
                </div>
              )}
              <div className="hf-import-stat">
                <span>Duplicates skipped</span>
                <strong className="tabular-nums">{result.skippedCount}</strong>
              </div>
              <div className="hf-import-stat">
                <span>Errors skipped</span>
                <strong className={result.errorRows.length > 0 ? "text-neg tabular-nums" : "tabular-nums"}>
                  {result.errorRows.length}
                </strong>
              </div>
            </div>
            {result.errorRows.length > 0 && (
              <button
                type="button"
                className="btn btn--secondary btn--small"
                onClick={() =>
                  downloadText(
                    "held-fund-import-errors.csv",
                    buildHeldFundImportErrorCsv(result.errorRows)
                  )
                }
              >
                <Icon name="download" size={14} /> Download skipped error rows
              </button>
            )}
            <div className="modal-card__foot">
              <button type="button" className="btn btn--ghost" onClick={resetFileState}>
                Import another file
              </button>
              <button type="button" className="btn btn--primary" onClick={handleClose}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <div className="hf-import-body">
            <div className="hf-import-target">
              <label>
                Target fund to import into
                <Select
                  value={targetProjectId}
                  onChange={(e) => {
                    setTargetProjectId(e.target.value);
                    setParseError("");
                  }}
                  aria-label="Target held fund or vow fund"
                >
                  {activeProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.kind === "vow_fund" ? "Vow Fund" : p.kind === "third_party_fund" ? "Held Fund" : "Project"} · {p.sponsor})
                    </option>
                  ))}
                </Select>
              </label>
              <div className="hf-import-templates">
                <span className="muted-text">Need a starter sheet?</span>
                <button
                  type="button"
                  className="btn btn--ghost btn--small"
                  onClick={() => downloadExcelTemplate(mode)}
                >
                  <Icon name="download" size={13} /> Excel (.xlsx)
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--small"
                  onClick={() =>
                    downloadText(
                      mode === "vow_roster"
                        ? "datamesolution-vows-template.csv"
                        : "datamesolution-held-fund-template.csv",
                      mode === "vow_roster" ? SAMPLE_VOW_IMPORT_CSV : SAMPLE_HELD_IMPORT_CSV
                    )
                  }
                >
                  <Icon name="download" size={13} /> CSV
                </button>
              </div>
            </div>

            {!parsed ? (
              <div
                className={`hf-dropzone${dragOver ? " is-over" : ""}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) processFile(f);
                }}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                  hidden
                  onChange={(e) => processFile(e.target.files?.[0])}
                />
                <span className="hf-dropzone__icon" aria-hidden="true">
                  <Icon name="upload" size={24} />
                </span>
                <strong>Click or drag your Excel / CSV file here</strong>
                <span className="muted-text">
                  Works with Google Sheets downloads (File → Download → Microsoft Excel or CSV)
                </span>
              </div>
            ) : (
              <>
                <div className="hf-file-bar">
                  <div className="hf-file-bar__info">
                    <Icon name="reports" size={16} />
                    <strong>{fileName}</strong>
                    <span className="muted-text tabular-nums">{parsed.rows.length} rows detected</span>
                  </div>
                  <div className="hf-file-bar__actions">
                    {sheetNames.length > 1 && (
                      <Select
                        value={selectedSheet}
                        onChange={(e) => {
                          setSelectedSheet(e.target.value);
                          if (workbook) loadSheetFromWorkbook(workbook, e.target.value);
                        }}
                        aria-label="Choose Excel worksheet"
                      >
                        {sheetNames.map((sn) => (
                          <option key={sn} value={sn}>Sheet: {sn}</option>
                        ))}
                      </Select>
                    )}
                    <button type="button" className="btn btn--ghost btn--small" onClick={resetFileState}>
                      Change file
                    </button>
                  </div>
                </div>

                <div className="hf-map-grid">
                  {fields.map((f) => (
                    <label key={f.key} className="hf-map-item">
                      <span>
                        {f.label}
                        {f.required && <b className="text-neg"> *</b>}
                      </span>
                      <Select
                        value={String(mapping[f.key] ?? -1)}
                        onChange={(e) =>
                          setMapping((prev) => ({
                            ...prev,
                            [f.key]: Number.parseInt(e.target.value, 10),
                          }))
                        }
                        aria-label={`Map ${f.label}`}
                      >
                        <option value="-1">— Skip / Not in file —</option>
                        {parsed.headers.map((h, idx) => (
                          <option key={`${h}-${idx}`} value={String(idx)}>
                            {h}
                          </option>
                        ))}
                      </Select>
                    </label>
                  ))}
                </div>

                {analysis && (
                  <>
                    <div className="hf-import-stats">
                      <div className="hf-import-stat">
                        <span>Ready</span>
                        <strong className="text-pos tabular-nums">{analysis.counts.valid}</strong>
                      </div>
                      <div className="hf-import-stat">
                        <span>Duplicates</span>
                        <strong className="tabular-nums">{analysis.counts.duplicate}</strong>
                      </div>
                      <div className="hf-import-stat">
                        <span>Errors</span>
                        <strong className={analysis.counts.error > 0 ? "text-neg tabular-nums" : "tabular-nums"}>
                          {analysis.counts.error}
                        </strong>
                      </div>
                      <div className="hf-import-stat">
                        <span>{mode === "vow_roster" ? "Total pledged" : "Total inflow / out"}</span>
                        <strong className="tabular-nums">
                          {mode === "vow_roster"
                            ? mf(analysis.totals.totalPledgedMinor)
                            : `+${mf(analysis.totals.totalInMinor)}`}
                        </strong>
                      </div>
                    </div>

                    <div className="hf-import-controls">
                      <div className="hf-import-controls__group">
                        <label className="checkbox-inline" style={{ flexDirection: "row" }}>
                          <input
                            type="checkbox"
                            checked={sortByExplicitOrder}
                            disabled={!hasExplicitOrderCol}
                            onChange={(e) => setSortByExplicitOrder(e.target.checked)}
                          />
                          <span>
                            {hasExplicitOrderCol
                              ? "Order by S/N column (keeps sheet order even if rows shifted)"
                              : "Keeping exact top-to-bottom spreadsheet row order"}
                          </span>
                        </label>
                      </div>
                      <div className="hf-import-controls__group">
                        {analysis.counts.duplicate > 0 && (
                          <Select
                            value={duplicateAction}
                            onChange={(e) => setDuplicateAction(e.target.value)}
                            aria-label="How to handle duplicates"
                          >
                            <option value="skip">Skip duplicate rows ({analysis.counts.duplicate})</option>
                            <option value="import_new">Import duplicates anyway</option>
                          </Select>
                        )}
                        <Select
                          value={rowFilter}
                          onChange={(e) => setRowFilter(e.target.value)}
                          aria-label="Filter preview rows"
                        >
                          <option value="all">All rows ({analysis.counts.total})</option>
                          <option value="valid">Valid ({analysis.counts.valid})</option>
                          <option value="duplicate">Duplicates ({analysis.counts.duplicate})</option>
                          <option value="error">Errors ({analysis.counts.error})</option>
                        </Select>
                      </div>
                    </div>

                    <div className="hf-preview-wrap">
                      <table className="hf-preview-table">
                        <thead>
                          <tr>
                            <th>Order</th>
                            <th>Status</th>
                            <th>{mode === "vow_roster" ? "Person" : "Type & Description"}</th>
                            <th style={{ textAlign: "right" }}>
                              {mode === "vow_roster" ? "Vowed / Paid" : "Amount"}
                            </th>
                            <th>Date</th>
                          </tr>
                        </thead>
                        <tbody>
                          {visibleRows.map((r) => (
                            <tr key={`${r.rowNumber}-${r.rowIndex}`} className={`hf-row--${r.status}`}>
                              <td className="tabular-nums">#{r.displayOrder}</td>
                              <td>
                                <span className={`hf-status hf-status--${r.status}`}>
                                  {r.status === "valid" ? "Ready" : r.status === "duplicate" ? "Duplicate" : "Error"}
                                </span>
                              </td>
                              <td>
                                <strong>{mode === "vow_roster" ? r.data.name || "—" : r.data.description || "—"}</strong>
                                {mode === "fund_entries" && (
                                  <small className="muted-text" style={{ display: "block" }}>
                                    {r.data.entryKind === "fund_held"
                                      ? "Received to hold"
                                      : r.data.entryKind === "fund_disbursed"
                                        ? "Disbursed out"
                                        : r.data.entryKind === "reimbursement_received"
                                          ? "Reimbursement in"
                                          : "Expense paid"}
                                  </small>
                                )}
                                {r.errors.length > 0 && (
                                  <small className="text-neg" style={{ display: "block" }}>{r.errors.join(" ")}</small>
                                )}
                                {r.duplicateReason && (
                                  <small className="muted-text" style={{ display: "block" }}>{r.duplicateReason}</small>
                                )}
                              </td>
                              <td style={{ textAlign: "right" }} className="tabular-nums">
                                {mode === "vow_roster" ? (
                                  <>
                                    <strong>{mf(r.data.pledgeMinor)}</strong>
                                    {r.data.paidMinor > 0 && (
                                      <small className="text-pos" style={{ display: "block" }}>
                                        Paid {mf(r.data.paidMinor)}
                                      </small>
                                    )}
                                  </>
                                ) : (
                                  <strong>{mf(r.data.amountMinor)}</strong>
                                )}
                              </td>
                              <td className="tabular-nums muted-text">{r.data.date}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {analysis.rows.length > 100 && rowFilter === "all" && (
                        <p className="muted-text" style={{ padding: "8px 12px", margin: 0 }}>
                          Showing first 100 of {analysis.rows.length} rows. All {readyCount} ready rows will be imported in exact order.
                        </p>
                      )}
                    </div>
                  </>
                )}
              </>
            )}

            {parseError && <p className="form-error" role="alert">{parseError}</p>}

            <div className="modal-card__foot">
              <button type="button" className="btn btn--ghost" onClick={handleClose} disabled={busy}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn--primary"
                disabled={busy || !parsed || !requiredOk || readyCount === 0}
                onClick={handleConfirmImport}
              >
                <Icon name="upload" size={14} />
                {busy
                  ? "Importing…"
                  : `Import ${readyCount} ${mode === "vow_roster" ? (readyCount === 1 ? "vow" : "vows") : readyCount === 1 ? "entry" : "entries"}`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
