import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { ApiError, api, tokenStore } from "./api";

export type User = { id: string; name: string; email: string; is_demo?: boolean };
type AuthResp = { token: string; user: User };

type AuthCtx = {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
  /** store a new token for the same user (after a password change) */
  replaceToken: (token: string) => void;
};

const Ctx = createContext<AuthCtx | null>(null);
export const ME_RETRIES = 30;
export const ME_RETRY_MS = 3000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(() => tokenStore.get() !== null);

  useEffect(() => {
    if (!tokenStore.get()) return;
    let cancelled = false;
    // Only a 401 means the saved session is invalid. A 503 (database down), a 502/504 from the
    // proxy or a network error usually means the free server is still waking up: keep the token
    // and try again for up to ~90 s instead of logging the user out.
    const attempt = async (n: number) => {
      try {
        const u = await api<User>("/api/auth/me", { retry: false });
        if (!cancelled) { setUser(u); setLoading(false); }
      } catch (e) {
        if (cancelled) return;
        if ((e instanceof ApiError && e.status === 401) || n >= ME_RETRIES) { setLoading(false); return; }
        setTimeout(() => attempt(n + 1), ME_RETRY_MS);
      }
    };
    attempt(1);
    return () => { cancelled = true; };
  }, []);

  const finish = (r: AuthResp) => { tokenStore.set(r.token); setUser(r.user); };
  const login = useCallback(async (email: string, password: string) => {
    finish(await api<AuthResp>("/api/auth/login", { method: "POST", json: { email, password }, retry: true }));
  }, []);
  const register = useCallback(async (name: string, email: string, password: string) => {
    finish(await api<AuthResp>("/api/auth/register", { method: "POST", json: { name, email, password } }));
  }, []);
  const logout = useCallback(() => { tokenStore.set(null); setUser(null); }, []);
  const replaceToken = useCallback((t: string) => tokenStore.set(t), []);

  return <Ctx.Provider value={{ user, loading, login, register, logout, replaceToken }}>{children}</Ctx.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth outside AuthProvider");
  return c;
}
