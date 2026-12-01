import { useTheme } from "../context/ThemeContext.jsx";

export function useChartPalette() {
  const { theme } = useTheme() || { theme: "light" };
  const dark = theme === "dark";
  return {
    dark,
    grid: dark ? "#23304c" : "#e6e9f2",
    axis: dark ? "#94a3b8" : "#5b6478",
    cursor: dark ? "rgba(129, 140, 248, 0.1)" : "rgba(57, 49, 133, 0.06)",
    track: dark ? "rgba(148, 163, 184, 0.08)" : "rgba(57, 49, 133, 0.05)",
    donutStroke: dark ? "#131c31" : "#ffffff",
    income: dark ? "#4ade80" : "#16a34a",
    expense: dark ? "#f87171" : "#dc2626",
    projected: dark ? "#60a5fa" : "#2563eb",
    brand: dark ? "#818cf8" : "#393185",
  };
}

export function compactAxisFmt(v) {
  const abs = Math.abs(Number(v) || 0);
  if (abs >= 1_000_000) return `${+(v / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${Math.round(v / 1_000)}k`;
  return String(Math.round(v));
}

export function ChartTooltip({ active, payload, label, formatter, labelFormatter, showPct = false }) {
  if (!active || !payload?.length) return null;
  const heading = labelFormatter ? labelFormatter(label) : label;

  return (
    <div className="chart-tooltip">
      {heading != null && heading !== "" && <div className="chart-tooltip__label">{heading}</div>}
      <div className="chart-tooltip__rows">
        {payload.map((entry, idx) => {
          const swatch = entry.payload?.color || entry.color || "var(--brand)";
          const val = formatter ? formatter(entry.value) : entry.value;
          const pct = showPct && entry.payload?.pct != null ? ` (${entry.payload.pct}%)` : "";
          return (
            <div key={`${entry.dataKey || entry.name}-${idx}`} className="chart-tooltip__row">
              <span className="chart-tooltip__key">
                <i className="chart-tooltip__dot" style={{ background: swatch }} />
                <span>{entry.name}</span>
              </span>
              <b className="chart-tooltip__val">
                {val}
                {pct && <small>{pct}</small>}
              </b>
            </div>
          );
        })}
      </div>
    </div>
  );
}
