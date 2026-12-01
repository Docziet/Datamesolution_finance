import { useEffect } from "react";
import { useInstall } from "../context/InstallContext.jsx";
import { BrandMark } from "./Brand.jsx";
import Icon from "./Icon.jsx";

export default function InstallAppModal() {
  const { modalOpen, closeModal, canPromptNative, installed, triggerInstall } = useInstall();

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e) => {
      if (e.key === "Escape") closeModal();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalOpen, closeModal]);

  if (!modalOpen) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="install-modal-title" onClick={closeModal}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-card__head">
          <div className="modal-card__brand">
            <BrandMark size={40} />
            <div>
              <p className="eyebrow">Progressive Web App</p>
              <h2 id="install-modal-title" style={{ margin: 0 }}>Install Datamesolution Finance</h2>
            </div>
          </div>
          <button type="button" className="btn btn--ghost btn--small" onClick={closeModal} aria-label="Close install guide">
            <Icon name="x" size={16} />
          </button>
        </div>

        <p className="modal-card__lead">
          Use Datamesolution Finance like a native app on your phone, tablet, or desktop — with instant launch and offline sync.
        </p>

        {installed ? (
          <div className="install-done">
            <Icon name="check" size={18} />
            <span>You are already running the installed Datamesolution Finance app.</span>
          </div>
        ) : canPromptNative ? (
          <div className="install-cta-box">
            <button type="button" className="btn btn--primary btn--lg btn--block" onClick={triggerInstall}>
              <Icon name="download" size={18} /> Install App Now
            </button>
          </div>
        ) : (
          <div className="install-steps">
            <div className="install-step">
              <strong>Android (Chrome / Edge)</strong>
              <p>Tap the browser menu (⋮) in the top right, then choose <b>Install app</b> or <b>Add to Home screen</b>.</p>
            </div>
            <div className="install-step">
              <strong>iPhone / iPad (Safari)</strong>
              <p>Tap the <b>Share</b> button at the bottom of Safari, scroll down, and tap <b>Add to Home Screen</b>.</p>
            </div>
            <div className="install-step">
              <strong>Desktop (Chrome / Edge)</strong>
              <p>Click the <b>Install</b> icon in the right side of the address bar or open Browser Menu → <b>Save and share → Install Datamesolution Finance</b>.</p>
            </div>
          </div>
        )}

        <div className="modal-card__foot">
          <button type="button" className="btn btn--ghost" onClick={closeModal}>Done</button>
        </div>
      </div>
    </div>
  );
}
