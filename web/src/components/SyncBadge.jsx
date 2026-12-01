import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { subscribeSync, syncNow } from "../lib/sync.js";

export default function SyncBadge() {
  const [s, setS] = useState({ status: "idle", pending: 0, lastSync: null });
  useEffect(() => subscribeSync(setS), []);

  const waiting = s.pending > 0 ? ` · ${s.pending} waiting` : "";
  let tone = "ok", label = "Synced";
  if (s.status === "offline") { tone = "off"; label = `Offline${waiting}`; }
  else if (s.status === "syncing") { tone = "busy"; label = "Syncing…"; }
  else if (s.status === "error") { tone = "warn"; label = `Sync failed${waiting}`; }
  else if (s.status === "auth") { tone = "warn"; label = "Sign in to sync"; }
  else if (s.pending > 0) { tone = "busy"; label = `${s.pending} to sync`; }
  else if (s.status === "idle" && !s.lastSync) { label = "Ready"; }

  const title = s.error || (s.lastSync ? `Last synced ${new Date(s.lastSync).toLocaleTimeString()}` : "Not synced yet");
  const inner = (<><span className={`sync-dot sync-dot--${tone}`} />{label}</>);

  return s.status === "auth"
    ? <Link className="sync-badge" to="/login" title={title}>{inner}</Link>
    : <button className="sync-badge" onClick={syncNow} title={`${title} — click to sync now`}>{inner}</button>;
}
