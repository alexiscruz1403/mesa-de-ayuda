'use client';

import type {
  AuthSession,
  LoginInput,
  Permission,
  RegisterInput,
  SessionUser,
} from '@helpdesk/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { apiFetch, onSessionChange, refreshSession, setSession } from '@/lib/api-client';

/** `signed-out` is an explicit logout, so the guards send to /login without the "session ended" note. */
type Status = 'loading' | 'authenticated' | 'anonymous' | 'signed-out';

interface AuthContextValue {
  status: Status;
  user: SessionUser | null;
  can: (permission: Permission) => boolean;
  login: (input: LoginInput) => Promise<AuthSession>;
  register: (input: RegisterInput) => Promise<AuthSession>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Restores the session from the refresh cookie on load and keeps it in sync. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<Status>('loading');
  const [session, setCurrent] = useState<AuthSession | null>(null);

  useEffect(() => {
    const off = onSessionChange((next) => {
      setCurrent(next);
      setStatus(next ? 'authenticated' : 'anonymous');
    });
    refreshSession().catch(() => {
      // Network down: treat as signed out; the pages show their own error states.
      setStatus('anonymous');
    });
    return off;
  }, []);

  const login = useCallback(async (input: LoginInput) => {
    const next = await apiFetch<AuthSession>('/auth/login', { method: 'POST', json: input });
    setSession(next);
    return next;
  }, []);

  const register = useCallback(async (input: RegisterInput) => {
    const next = await apiFetch<AuthSession>('/auth/register', { method: 'POST', json: input });
    setSession(next);
    return next;
  }, []);

  const logout = useCallback(async () => {
    await apiFetch('/auth/logout', { method: 'POST' }).catch(() => undefined);
    setSession(null);
    setStatus('signed-out');
    queryClient.clear();
  }, [queryClient]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user: session?.user ?? null,
      can: (permission) => session?.permissions.includes(permission) ?? false,
      login,
      register,
      logout,
    }),
    [status, session, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useSession(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useSession must be used inside <AuthProvider>');
  return value;
}
