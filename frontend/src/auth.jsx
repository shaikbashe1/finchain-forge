import { createContext, useContext, useState, useCallback } from "react";
import { getSession, setSession } from "./api.js";

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [session, setS] = useState(getSession());
  const login = useCallback((s) => { setSession(s); setS(s); }, []);
  const logout = useCallback(() => { setSession(null); setS(null); }, []);
  return <Ctx.Provider value={{ session, user: session?.user, login, logout }}>{children}</Ctx.Provider>;
}
