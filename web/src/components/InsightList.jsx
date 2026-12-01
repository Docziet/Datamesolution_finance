import EmptyState from "./EmptyState.jsx";

const ICON = { warn: "!", good: "✓", info: "i" };

export default function InsightList({ items, limit = 6 }) {
  if (!items.length) return <EmptyState icon="coach" title="No insights yet">Log some activity and personalised insights will appear here.</EmptyState>;
  return (
    <ul className="insights">
      {items.slice(0, limit).map((i) => (
        <li key={i.id} className={`insight insight--${i.tone}`}>
          <span className="insight__icon">{ICON[i.tone]}</span>
          <div><strong>{i.title}</strong><p>{i.body}</p></div>
        </li>
      ))}
    </ul>
  );
}
