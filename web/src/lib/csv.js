const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
export function toCSV(headers, rows) { return [headers.join(","), ...rows.map((r) => r.map(esc).join(","))].join("\n"); }
export function transactionsCSV(rows, categories) {
  return toCSV(["Date", "Type", "Category", "Amount", "Note"], rows.map((t) => [new Date(t.date).toISOString().slice(0, 10), t.type, categories.find((c) => c.id === t.categoryId)?.name || "", t.amount, t.note || ""]));
}
export function downloadText(filename, text, type = "text/csv") {
  const blob = new Blob([text], { type }); const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = filename; a.click(); URL.revokeObjectURL(a.href);
}
