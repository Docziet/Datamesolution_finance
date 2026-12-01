import { createContext, useCallback, useContext, useMemo, useState } from "react";
import Icon from "./Icon.jsx";

const ToastContext = createContext(null);
let nextId = 1;
const ICON = { success: "check", error: "alert", info: "info" };

/** App-wide notifications: success / error / info, with an optional action button (e.g. "Undo"). */
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const dismiss = useCallback((id) => setItems((a) => a.filter((t) => t.id !== id)), []);
  const push = useCallback((message, opts = {}) => {
    const id = nextId++;
    setItems((a) => [...a.slice(-3), { id, message, type: opts.type || "info", action: opts.action }]);
    setTimeout(() => dismiss(id), opts.duration ?? (opts.action ? 7000 : 4500));
    return id;
  }, [dismiss]);

  const api = useMemo(() => ({
    push,
    success: (m, o) => push(m, { ...o, type: "success" }),
    error: (m, o) => push(m, { ...o, type: "error" }),
    info: (m, o) => push(m, { ...o, type: "info" }),
    dismiss,
  }), [push, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toasts" role="region" aria-label="Notifications" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast toast--${t.type}`}>
            <span className="toast__icon"><Icon name={ICON[t.type]} size={16} stroke={2.4} /></span>
            <span className="toast__msg">{t.message}</span>
            {t.action && <button className="toast__action" onClick={() => { t.action.onClick(); dismiss(t.id); }}>{t.action.label}</button>}
            <button className="toast__close" aria-label="Dismiss notification" onClick={() => dismiss(t.id)}><Icon name="x" size={14} /></button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
};
