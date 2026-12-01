import { useMemo, useRef, useState } from "react";
import {
  CUSTOMER_IMPORT_FIELDS,
  SAMPLE_CUSTOMER_CSV,
  analyzeCustomerImport,
  buildCustomerImportBatch,
  buildImportErrorCsv,
  parseCsv,
  suggestColumnMapping,
} from "../../../shared/customerImport.js";
import Select from "./Select.jsx";
import Icon from "./Icon.jsx";
import { useToast } from "./Toast.jsx";

function triggerDownload(filename, content) {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function CustomerImportModal({
  open,
  onClose,
  business,
  existingCustomers,
  onImportBatch,
}) {
  const toast = useToast();
  const fileInputRef = useRef(null);

  const [fileName, setFileName] = useState("");
  const [parseError, setParseError] = useState("");
  const [parsed, setParsed] = useState(null); // { headers, rows, delimiter }
  const [columnMapping, setColumnMapping] = useState([]);
  const [resolutions, setResolutions] = useState({}); // { [rowNumber]: "skip" | "update" | "import_new" }
  const [rowFilter, setRowFilter] = useState("all");
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resultBatch, setResultBatch] = useState(null);

  const analysis = useMemo(() => {
    if (!parsed) return null;
    return analyzeCustomerImport({
      headers: parsed.headers,
      rows: parsed.rows,
      columnMapping,
      existingCustomers,
    });
  }, [parsed, columnMapping, existingCustomers]);

  const visibleRows = useMemo(() => {
    if (!analysis) return [];
    if (rowFilter === "all") return analysis.analyzedRows;
    return analysis.analyzedRows.filter((r) => r.status === rowFilter);
  }, [analysis, rowFilter]);

  const readyCount = useMemo(() => {
    if (!analysis) return 0;
    let count = analysis.summary.validCount;
    for (const r of analysis.analyzedRows) {
      if (r.status === "duplicate") {
        const act = resolutions[r.rowNumber] || "skip";
        if (act === "update" || act === "import_new") count++;
      }
    }
    return count;
  }, [analysis, resolutions]);

  if (!open) return null;

  function resetAll() {
    setFileName("");
    setParseError("");
    setParsed(null);
    setColumnMapping([]);
    setResolutions({});
    setRowFilter("all");
    setResultBatch(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function handleClose() {
    if (busy) return;
    resetAll();
    onClose();
  }

  async function processFile(file) {
    if (!file) return;
    setParseError("");
    setResultBatch(null);
    setFileName(file.name);
    if (file.size > 5 * 1024 * 1024) {
      setParsed(null);
      setParseError("CSV file exceeds the 5 MB limit. Split it into smaller batches and try again.");
      return;
    }
    try {
      const text = await file.text();
      const res = parseCsv(text);
      if (!res.ok) {
        setParsed(null);
        setParseError(res.error);
        return;
      }
      setParsed({ headers: res.headers, rows: res.rows, delimiter: res.delimiter });
      setColumnMapping(suggestColumnMapping(res.headers));
      setResolutions({});
      setRowFilter("all");
    } catch {
      setParsed(null);
      setParseError("Could not read that file. Make sure it is a UTF-8 CSV file.");
    }
  }

  function updateColumnTarget(colIdx, nextTarget) {
    setColumnMapping((prev) =>
      prev.map((curr, idx) => {
        if (idx === colIdx) return nextTarget;
        // Keep each target field assigned to at most one CSV column
        if (nextTarget && curr === nextTarget) return "";
        return curr;
      })
    );
    setResolutions({});
  }

  function applyBulkDuplicateAction(mode) {
    if (!analysis) return;
    const next = {};
    for (const r of analysis.analyzedRows) {
      if (r.status !== "duplicate") continue;
      if (mode === "update" && r.existingCustomer) {
        next[r.rowNumber] = "update";
      } else {
        next[r.rowNumber] = "skip";
      }
    }
    setResolutions(next);
  }

  async function handleRunImport() {
    if (!analysis || busy) return;
    if (!analysis.summary.nameMapped) {
      toast.error("Map at least one column to Full Name before importing.");
      return;
    }
    setBusy(true);
    try {
      const batch = buildCustomerImportBatch({
        analyzedRows: analysis.analyzedRows,
        resolutions,
        business,
        existingCustomers,
      });
      if (batch.records.length > 0) {
        await onImportBatch(batch);
      }
      setResultBatch(batch);
      const { importedCount, updatedCount } = batch.summary;
      if (importedCount + updatedCount > 0) {
        toast.success(`Imported ${importedCount} new and updated ${updatedCount} existing customer(s)`);
      } else {
        toast.info("No new or updated customer records were imported");
      }
    } catch (err) {
      toast.error(err.message || "Customer import failed");
    } finally {
      setBusy(false);
    }
  }

  const hasExistingDuplicates = Boolean(
    analysis?.analyzedRows.some((r) => r.status === "duplicate" && r.existingCustomer)
  );

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Import customers from CSV"
      onClick={handleClose}
    >
      <div className="modal-card modal-card--wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-card__head">
          <div>
            <p className="eyebrow">{business?.name || "Business"} · Customer CSV Import</p>
            <h2 style={{ margin: 0 }}>Import Customers from CSV</h2>
          </div>
          <button
            type="button"
            className="btn btn--ghost btn--small"
            aria-label="Close CSV import"
            onClick={handleClose}
          >
            <Icon name="x" size={16} />
          </button>
        </div>

        <div className="csv-toolbar">
          <button
            type="button"
            className="btn btn--ghost btn--small"
            onClick={() => triggerDownload("datame-customers-template.csv", SAMPLE_CUSTOMER_CSV)}
          >
            <Icon name="download" size={14} /> Download Sample CSV
          </button>
          <span className="muted-text" style={{ textTransform: "none" }}>
            Columns: Full Name (required), Phone Number, Email, Address, Notes
          </span>
        </div>

        {!resultBatch && (
          <div
            className={`csv-dropzone ${dragOver ? "csv-dropzone--active" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer?.files?.[0];
              if (f) processFile(f);
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              aria-label="Upload customer CSV file"
              className="sr-only"
              onChange={(e) => processFile(e.target.files?.[0])}
            />
            <div>
              <strong>{fileName || "Choose or drop a customer .csv file"}</strong>
              <span className="muted-text" style={{ textTransform: "none" }}>
                {parsed
                  ? `${parsed.rows.length} row(s) parsed (${parsed.delimiter === ";" ? "semicolon" : "comma"} separated)`
                  : "Supports comma or semicolon CSV exports. Preview and duplicate review run before any record is saved."}
              </span>
            </div>
            <button
              type="button"
              className="btn btn--secondary btn--small"
              onClick={() => fileInputRef.current?.click()}
            >
              <Icon name="upload" size={14} /> {parsed ? "Replace CSV" : "Select CSV File"}
            </button>
          </div>
        )}

        {parseError && (
          <p className="form-error" role="alert" style={{ marginTop: 12 }}>
            {parseError}
          </p>
        )}

        {resultBatch ? (
          <div className="csv-result">
            <div className="csv-summary-strip">
              <div>
                <span>Imported (New)</span>
                <b className="text-pos">{resultBatch.summary.importedCount}</b>
              </div>
              <div>
                <span>Updated Existing</span>
                <b>{resultBatch.summary.updatedCount}</b>
              </div>
              <div>
                <span>Skipped</span>
                <b>{resultBatch.summary.skippedCount}</b>
              </div>
              <div>
                <span>Failed / Invalid</span>
                <b className={resultBatch.summary.failedCount > 0 ? "text-neg" : ""}>
                  {resultBatch.summary.failedCount}
                </b>
              </div>
            </div>

            {resultBatch.failedRows.length > 0 && (
              <div className="csv-error-panel">
                <div className="panel__head" style={{ marginBottom: 8 }}>
                  <strong>Records Not Imported ({resultBatch.failedRows.length})</strong>
                  <button
                    type="button"
                    className="btn btn--ghost btn--small"
                    onClick={() =>
                      triggerDownload("customer-import-errors.csv", buildImportErrorCsv(resultBatch.failedRows))
                    }
                  >
                    <Icon name="download" size={14} /> Download Error Report (CSV)
                  </button>
                </div>
                <ul className="ledger-list">
                  {resultBatch.failedRows.slice(0, 10).map((f) => (
                    <li key={f.rowNumber} className="ledger-row">
                      <div>
                        <strong>Row {f.rowNumber}: {f.name || "Unnamed row"}</strong>
                        <span className="text-neg" style={{ fontSize: "0.8rem" }}>
                          {f.errors.join(" ")}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="modal-card__foot" style={{ marginTop: 16 }}>
              <button type="button" className="btn btn--ghost" onClick={resetAll}>
                Import Another File
              </button>
              <button type="button" className="btn btn--primary" onClick={handleClose}>
                Done
              </button>
            </div>
          </div>
        ) : (
          analysis && (
            <>
              <div className="csv-section">
                <div className="panel__head" style={{ marginBottom: 8 }}>
                  <h3 className="subhead" style={{ margin: 0 }}>Column Mapping</h3>
                  {!analysis.summary.nameMapped && (
                    <span className="text-neg" style={{ fontSize: "0.8rem", fontWeight: 600 }}>
                      Map a column to Full Name
                    </span>
                  )}
                </div>
                <div className="csv-map-grid">
                  {parsed.headers.map((header, idx) => (
                    <label key={`${header}-${idx}`} className="csv-map-item">
                      <span>{header || `Column ${idx + 1}`}</span>
                      <Select
                        value={columnMapping[idx] || ""}
                        onChange={(e) => updateColumnTarget(idx, e.target.value)}
                        aria-label={`Map column ${header || idx + 1}`}
                      >
                        <option value="">Skip column</option>
                        {CUSTOMER_IMPORT_FIELDS.map((f) => (
                          <option key={f.key} value={f.key}>
                            {f.label}{f.required ? " *" : ""}
                          </option>
                        ))}
                      </Select>
                    </label>
                  ))}
                </div>
              </div>

              <div className="csv-summary-strip">
                <div>
                  <span>Total Rows</span>
                  <b>{analysis.summary.totalRows}</b>
                </div>
                <div>
                  <span>Ready to Import</span>
                  <b className="text-pos">{analysis.summary.validCount}</b>
                </div>
                <div>
                  <span>Possible Duplicates</span>
                  <b>{analysis.summary.duplicateCount}</b>
                </div>
                <div>
                  <span>Invalid Rows</span>
                  <b className={analysis.summary.invalidCount > 0 ? "text-neg" : ""}>
                    {analysis.summary.invalidCount}
                  </b>
                </div>
              </div>

              <div className="csv-preview-head">
                <div className="tx-form__type" style={{ margin: 0 }}>
                  {[
                    ["all", `All (${analysis.summary.totalRows})`],
                    ["valid", `Valid (${analysis.summary.validCount})`],
                    ["duplicate", `Duplicates (${analysis.summary.duplicateCount})`],
                    ["invalid", `Invalid (${analysis.summary.invalidCount})`],
                  ].map(([id, lbl]) => (
                    <button
                      key={id}
                      type="button"
                      className={`chip ${rowFilter === id ? "chip--active" : ""}`}
                      onClick={() => setRowFilter(id)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                {analysis.summary.duplicateCount > 0 && (
                  <div className="csv-dup-bulk">
                    <button
                      type="button"
                      className="btn btn--ghost btn--small"
                      onClick={() => applyBulkDuplicateAction("skip")}
                    >
                      Skip All Duplicates
                    </button>
                    {hasExistingDuplicates && (
                      <button
                        type="button"
                        className="btn btn--ghost btn--small"
                        onClick={() => applyBulkDuplicateAction("update")}
                      >
                        Update Existing Matches
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="csv-preview-list">
                {visibleRows.map((r) => {
                  const action = r.status === "duplicate" ? resolutions[r.rowNumber] || "skip" : "import_new";
                  return (
                    <article key={r.rowNumber} className={`csv-preview-row csv-preview-row--${r.status}`}>
                      <div className="csv-preview-row__main">
                        <div className="csv-preview-row__title">
                          <strong>
                            Row {r.rowNumber}: {r.cleaned.name || r.raw.name || "Unnamed row"}
                          </strong>
                          <span
                            className={`csv-preview-row__status ${
                              r.status === "invalid"
                                ? "text-neg"
                                : r.status === "valid"
                                  ? "text-pos"
                                  : ""
                            }`}
                          >
                            {r.status === "valid"
                              ? "Ready"
                              : r.status === "duplicate"
                                ? `Duplicate (${r.matchReasons.join(", ")})`
                                : "Invalid"}
                          </span>
                        </div>

                        <div className="ledger-meta-line">
                          <span>{r.cleaned.phone || "No phone"}</span>
                          {r.cleaned.email && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{r.cleaned.email}</span>
                            </>
                          )}
                          {r.cleaned.address && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{r.cleaned.address}</span>
                            </>
                          )}
                        </div>

                        {r.status === "invalid" && (
                          <p className="text-neg" style={{ margin: "6px 0 0", fontSize: "0.8rem" }}>
                            {r.errors.join(" ")}
                          </p>
                        )}

                        {r.status === "duplicate" && (
                          <div className="csv-dup-compare">
                            <div>
                              <span className="csv-dup-compare__lbl">
                                {r.existingCustomer
                                  ? "Matches existing customer:"
                                  : `Matches earlier CSV row #${r.duplicateOfRowNumber}:`}
                              </span>
                              {r.existingCustomer && (
                                <span className="csv-dup-compare__val">
                                  {r.existingCustomer.name}
                                  {r.existingCustomer.phone ? ` · ${r.existingCustomer.phone}` : ""}
                                  {r.existingCustomer.email ? ` · ${r.existingCustomer.email}` : ""}
                                </span>
                              )}
                            </div>

                            <Select
                              value={action}
                              onChange={(e) =>
                                setResolutions((p) => ({ ...p, [r.rowNumber]: e.target.value }))
                              }
                              aria-label={`Resolution for row ${r.rowNumber}`}
                            >
                              <option value="skip">Skip (keep existing)</option>
                              {r.existingCustomer && (
                                <option value="update">Update existing (fill/replace non-empty)</option>
                              )}
                              {r.canImportAsNew && (
                                <option value="import_new">Import as separate customer</option>
                              )}
                            </Select>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>

              <div className="modal-card__foot" style={{ marginTop: 16 }}>
                <button type="button" className="btn btn--ghost" onClick={handleClose}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={busy || !analysis.summary.nameMapped || readyCount === 0}
                  onClick={handleRunImport}
                >
                  {busy
                    ? "Importing…"
                    : `Import ${readyCount} Customer${readyCount === 1 ? "" : "s"}`}
                </button>
              </div>
            </>
          )
        )}
      </div>
    </div>
  );
}
