import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { onIdTokenChanged, signInWithPopup, signOut } from "firebase/auth";
import { api, setAuthToken, setAuthenticatedSession, setDynamicTokenGetter } from "../api.js";
import { auth, googleAuthProvider } from "../lib/firebase.js";
import { clearAll, getMeta, setMeta } from "../lib/idb.js";
import { syncNow } from "../lib/sync.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);

  const adopt = useCallback(async (data) => {
    const prev = await getMeta("userId");
    if (prev && prev !== data.user.id) await clearAll();
    await setMeta("userId", data.user.id);
    setAuthenticatedSession(true);
    if (data.token) setAuthToken(data.token);
    setUser(data.user);
    syncNow();
    return data;
  }, []);

  useEffect(() => {
    setDynamicTokenGetter(async () => {
      if (auth.currentUser) return auth.currentUser.getIdToken();
      return null;
    });

    let settled = false;
    const unsub = onIdTokenChanged(auth, async (fbUser) => {
      if (fbUser) {
        try {
          const token = await fbUser.getIdToken();
          const data = await api.firebaseAuth(token);
          await adopt(data);
        } catch (err) {
          console.warn("[auth] Firebase session sync error:", err);
        } finally {
          settled = true;
          setAuthReady(true);
        }
        return;
      }

      if (!settled) {
        try {
          const me = await api.me();
          if (me?.user) {
            await adopt({ user: me.user });
          }
        } catch {
          // Not signed in via session cookie
        } finally {
          settled = true;
          setAuthReady(true);
        }
      }
    });

    return () => {
      unsub();
      setDynamicTokenGetter(null);
    };
  }, [adopt]);

  const login = useCallback(
    async (email, password) => adopt(await api.login({ email, password })),
    [adopt]
  );

  const register = useCallback(
    async (name, email, password, extras = {}) =>
      adopt(await api.register({ name, email, password, ...extras })),
    [adopt]
  );

  const loginWithGoogle = useCallback(async () => {
    const cred = await signInWithPopup(auth, googleAuthProvider);
    const idToken = await cred.user.getIdToken();
    const data = await api.firebaseAuth(idToken);
    return adopt(data);
  }, [adopt]);

  const updateProfile = useCallback(async (patch) => {
    const data = await api.updateProfile(patch);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    setAuthToken(null);
    setAuthenticatedSession(false);
    await api.logout();
    try {
      await signOut(auth);
    } catch {
      // Ignore if not signed into Firebase
    }
    await clearAll();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, authReady, login, register, loginWithGoogle, updateProfile, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
};
