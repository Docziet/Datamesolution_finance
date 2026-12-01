import { useEffect, useRef } from "react";
import { subscribeSync } from "../lib/sync.js";
import { useToast } from "./Toast.jsx";

/** Turns sync state changes into notifications (renders nothing). */
export default function SyncToasts() {
  const toast = useToast();
  const prev = useRef(null);
  useEffect(() => subscribeSync((s) => {
    const p = prev.current;
    prev.current = s;
    if (!p || p.status === s.status) return;
    if (s.status === "synced" && p.pending > 0) toast.success(`Back in sync — ${p.pending} change${p.pending === 1 ? "" : "s"} saved to your account`);
    else if (s.status === "auth") toast.error("Your session expired. Sign in again to keep syncing.", { duration: 8000 });
    else if (s.status === "error" && p.status !== "offline") toast.error("Couldn't sync right now. We'll retry automatically.");
  }), [toast]);
  return null;
}
