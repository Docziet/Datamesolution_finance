export default function SegmentedTabs({ value, onChange, options, label }) {
  return (
    <div className="segmented no-print" role="tablist" aria-label={label}>
      {options.map(([id, text]) => <button key={id} role="tab" aria-selected={value === id} className={`segmented__btn ${value === id ? "segmented__btn--active" : ""}`} onClick={() => onChange(id)}>{text}</button>)}
    </div>
  );
}
