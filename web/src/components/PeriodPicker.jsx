import { PRESETS } from "../../../shared/periods.js";
import Select from "./Select.jsx";

/** Choose how to view insights: a preset (today … this year) or a custom range, and how to group the chart. value = { preset, from, to, gran } */
export default function PeriodPicker({ value, onChange, presets = PRESETS, showGroup = true }) {
  const set = (patch) => onChange({ ...value, ...patch });
  return (
    <div className="period-picker no-print">
      <label>Period<Select value={value.preset} onChange={(e) => set({ preset: e.target.value })} aria-label="Period">{presets.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</Select></label>
      {value.preset === "custom" && (<>
        <label>From<input type="date" value={value.from || ""} max={value.to || undefined} onChange={(e) => set({ from: e.target.value })} /></label>
        <label>To<input type="date" value={value.to || ""} min={value.from || undefined} onChange={(e) => set({ to: e.target.value })} /></label>
      </>)}
      {showGroup && (<label>Group chart by<Select value={value.gran || "auto"} onChange={(e) => set({ gran: e.target.value })} aria-label="Group chart by"><option value="auto">Automatic</option><option value="day">Day</option><option value="week">Week</option><option value="month">Month</option></Select></label>)}
    </div>
  );
}
