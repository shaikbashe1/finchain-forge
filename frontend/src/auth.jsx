import { createContext, useContext, useState, useCallback, useEffect } from "react";
import { api, getSession, setNotice, setSession } from "./api.js";

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [session, setS] = useState(getSession());
  const login = useCallback((s) => { setSession(s); setS(s); }, []);
  const logout = useCallback(() => { api.post("/auth/logout").catch(() => {}); setSession(null); setS(null); }, []); // revoke the token server-side, then clear it here
  // Sign out automatically when the 8-hour session runs out, with a clear message
  useEffect(() => {
    if (!session?.expires_at) return;
    const ms = session.expires_at - Date.now();
    const end = () => { setNotice("Your session expired. Please log in again."); setSession(null); setS(null); };
    if (ms <= 0) { end(); return; }
    const t = setTimeout(end, Math.min(ms, 2 ** 31 - 1));
    return () => clearTimeout(t);
  }, [session]);
  return <Ctx.Provider value={{ session, user: session?.user, login, logout }}>{children}</Ctx.Provider>;
}
