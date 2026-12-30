"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import type { Role } from "./roles";
import { tokenStore, type Tokens } from "./api";

export type User = {
  id: number;
  name: string;
  phone: string;
  role: Role;
  society: string | null;
  flat: string | null;
  flat_id: number | null;
  status: string;
  designation: string;
  email: string;
  permissions: string[];
};

type AuthCtx = {
  user: User | null;
  ready: boolean;
  login: (tokens: Tokens, u: User) => void;
  logout: () => void;
};

const Ctx = createContext<AuthCtx>({
  user: null,
  ready: false,
  login: () => {},
  logout: () => {},
});

const KEY = "dwaraiq.user";
const EVT = "dwaraiq:auth";

const subscribe = (cb: () => void) => {
  window.addEventListener(EVT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVT, cb);
    window.removeEventListener("storage", cb);
  };
};
const getSnapshot = () => localStorage.getItem(KEY);
const getServerSnapshot = () => undefined; // undefined = not hydrated yet

// Tokens live in localStorage for this local build. Move to httpOnly cookies before production.
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const raw = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const ready = raw !== undefined;

  const user = useMemo<User | null>(() => {
    if (!raw) return null;
    try {
      return JSON.parse(raw) as User;
    } catch {
      return null;
    }
  }, [raw]);

  const login = useCallback((tokens: Tokens, u: User) => {
    tokenStore.set(tokens);
    localStorage.setItem(KEY, JSON.stringify(u));
    window.dispatchEvent(new Event(EVT));
  }, []);

  const logout = useCallback(() => {
    tokenStore.clear();
    localStorage.removeItem(KEY);
    window.dispatchEvent(new Event(EVT));
  }, []);

  // Refresh token expired / rejected by API -> sign out.
  useEffect(() => {
    window.addEventListener("dwaraiq:expired", logout);
    return () => window.removeEventListener("dwaraiq:expired", logout);
  }, [logout]);

  return <Ctx.Provider value={{ user, ready, login, logout }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
