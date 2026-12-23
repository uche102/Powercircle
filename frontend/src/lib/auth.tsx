import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, json, TOKEN_KEY, USER_KEY, type ApiError } from './api';
import type { Role, User } from './types';

interface AuthValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (input: Record<string, unknown>) => Promise<User>;
  setupProviderOwner: (input: { name: string; password: string; setupToken: string }) => Promise<User>;
  demoLogin: (role: Role) => Promise<User>;
  logout: () => void;
  setUser: (user: User) => void;
}
const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(() => {
    if (!localStorage.getItem(TOKEN_KEY)) return null;
    try { const saved = localStorage.getItem(USER_KEY); return saved ? JSON.parse(saved) as User : null; } catch { return null; }
  });
  const [loading, setLoading] = useState(Boolean(localStorage.getItem(TOKEN_KEY)));
  const save = (nextUser: User, token: string) => {
    localStorage.setItem(TOKEN_KEY, token); localStorage.setItem(USER_KEY, JSON.stringify(nextUser)); setUserState(nextUser);
  };
  const logout = () => { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); setUserState(null); };
  useEffect(() => {
    if (!localStorage.getItem(TOKEN_KEY)) { setLoading(false); return; }
    api<{ user: User }>('/auth/me').then((result) => save(result.user, localStorage.getItem(TOKEN_KEY)!)).catch(() => logout()).finally(() => setLoading(false));
  }, []);
  const value = useMemo<AuthValue>(() => ({
    user, loading,
    login: async (email, password) => {
      const result = await api<{ user: User; token: string }>('/auth/login', json({ email, password }));
      save(result.user, result.token); return result.user;
    },
    register: async (input) => {
      const result = await api<{ user: User; token: string }>('/auth/register', json(input));
      save(result.user, result.token); return result.user;
    },
    setupProviderOwner: async (input) => {
      const result = await api<{ user: User; token: string }>('/auth/provider-owner/setup', json(input));
      save(result.user, result.token); return result.user;
    },
    demoLogin: async (role) => {
      const result = await api<{ user: User; token: string }>(`/auth/demo/${role}`, { method: 'POST' });
      save(result.user, result.token); return result.user;
    },
    logout,
    setUser: (nextUser) => { localStorage.setItem(USER_KEY, JSON.stringify(nextUser)); setUserState(nextUser); },
  }), [user, loading]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

export function authError(error: unknown): string {
  return error instanceof Error ? error.message : 'Please try again.';
}
export type { ApiError };
