import { createContext, useCallback, useContext, useEffect, useState } from "react";

const InstallContext = createContext(null);

export function InstallProvider({ children }) {
  const [installEvt, setInstallEvt] = useState(null);
  const [installed, setInstalled] = useState(
    () => typeof window !== "undefined" && window.matchMedia?.("(display-mode: standalone)").matches
  );
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    const onPrompt = (e) => {
      e.preventDefault();
      setInstallEvt(e);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallEvt(null);
      setModalOpen(false);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const triggerInstall = useCallback(async () => {
    if (installEvt) {
      installEvt.prompt();
      const choice = await installEvt.userChoice.catch(() => ({ outcome: "dismissed" }));
      if (choice?.outcome === "accepted") setInstallEvt(null);
      return;
    }
    setModalOpen(true);
  }, [installEvt]);

  return (
    <InstallContext.Provider
      value={{
        canPromptNative: Boolean(installEvt),
        installed,
        modalOpen,
        openModal: () => setModalOpen(true),
        closeModal: () => setModalOpen(false),
        triggerInstall,
      }}
    >
      {children}
    </InstallContext.Provider>
  );
}

export const useInstall = () => useContext(InstallContext);
