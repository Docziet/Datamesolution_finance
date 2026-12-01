import { useOnline } from "../lib/useOnline.js";

export default function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div className="offline-banner" role="status">
      You're offline — everything still works. Changes are saved on this device and will sync automatically when you reconnect.
    </div>
  );
}
