import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AuthUser, PermissionCode, WorkspaceInfo } from '../types/collector';

export type DemoPersona = 'platform_admin' | 'user_admin' | 'user';

interface AuthContextValue {
  ready: boolean;
  needsBootstrap: boolean;
  demoLoginEnabled: boolean;
  token: string | null;
  user: AuthUser | null;
  workspace: WorkspaceInfo | null;
  hasPermission: (perm: PermissionCode) => boolean;
  bootstrapAdmin: (input: { username: string; email: string; fullName: string; password: string }) => Promise<void>;
  login: (usernameOrEmail: string, password: string) => Promise<void>;
  demoLogin: (persona: DemoPersona) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: (overrideToken?: string) => Promise<void>;
  authFetch: (input: string, init?: RequestInit) => Promise<Response>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const CSRF_HEADER = { 'X-Requested-With': 'UDC-Console' };

export function AuthProvider({ children }: { children: ReactNode }) {
  // Security rule: keep bearer token strictly in React memory while backend also sets HttpOnly cookie for F5 reload persistence.
  const [ready, setReady] = useState<boolean>(false);
  const [needsBootstrap, setNeedsBootstrap] = useState<boolean>(false);
  const [demoLoginEnabled, setDemoLoginEnabled] = useState<boolean>(false);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceInfo | null>(null);

  const checkBootstrapAndSession = useCallback(async () => {
    try {
      const [statusRes, meRes] = await Promise.all([
        fetch('/api/auth/bootstrap-status', { credentials: 'include' }),
        fetch('/api/auth/me', { credentials: 'include' }),
      ]);

      if (statusRes.ok) {
        const data = (await statusRes.json()) as {
          needsBootstrap: boolean;
          demoLoginEnabled?: boolean;
          workspace?: WorkspaceInfo;
        };
        setNeedsBootstrap(Boolean(data.needsBootstrap));
        setDemoLoginEnabled(Boolean(data.demoLoginEnabled));
        if (data.workspace) setWorkspace(data.workspace);
      }

      if (meRes.ok) {
        const me = (await meRes.json()) as { user: AuthUser; workspace?: WorkspaceInfo };
        setUser(me.user);
        if (me.workspace) setWorkspace(me.workspace);
      }
    } catch {
      setNeedsBootstrap(false);
      setDemoLoginEnabled(false);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    void checkBootstrapAndSession();
  }, [checkBootstrapAndSession]);

  const bootstrapAdmin = useCallback(
    async (input: { username: string; email: string; fullName: string; password: string }) => {
      const res = await fetch('/api/auth/bootstrap', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...CSRF_HEADER },
        body: JSON.stringify(input),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      setToken(body.token ?? null);
      setUser(body.user);
      if (body.workspace) setWorkspace(body.workspace);
      setNeedsBootstrap(false);
    },
    [],
  );

  const login = useCallback(async (usernameOrEmail: string, password: string) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...CSRF_HEADER },
      body: JSON.stringify({ username: usernameOrEmail, password }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(body.error ?? `HTTP ${res.status}`);
    }
    setToken(body.token ?? null);
    setUser(body.user);
    if (body.workspace) setWorkspace(body.workspace);
    setNeedsBootstrap(false);
  }, []);

  const demoLogin = useCallback(async (persona: DemoPersona) => {
    const res = await fetch('/api/auth/demo-login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...CSRF_HEADER },
      body: JSON.stringify({ persona }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(body.error ?? `HTTP ${res.status}`);
    }
    setToken(body.token ?? null);
    setUser(body.user);
    if (body.workspace) setWorkspace(body.workspace);
    setNeedsBootstrap(false);
  }, []);

  const logout = useCallback(async () => {
    try {
      const headers: Record<string, string> = { ...CSRF_HEADER };
      if (token) headers.Authorization = `Bearer ${token}`;
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers,
      });
    } catch {
      // Ignore network errors during logout
    }
    setToken(null);
    setUser(null);
    await checkBootstrapAndSession();
  }, [token, checkBootstrapAndSession]);

  const refreshSession = useCallback(
    async (overrideToken?: string) => {
      const activeToken = overrideToken ?? token;
      const headers: Record<string, string> = {};
      if (activeToken) headers.Authorization = `Bearer ${activeToken}`;
      const res = await fetch('/api/auth/me', {
        credentials: 'include',
        headers,
      });
      if (!res.ok) {
        setToken(null);
        setUser(null);
        return;
      }
      if (overrideToken) setToken(overrideToken);
      const body = (await res.json()) as { user: AuthUser; workspace?: WorkspaceInfo };
      setUser(body.user);
      if (body.workspace) setWorkspace(body.workspace);
    },
    [token],
  );

  const authFetch = useCallback(
    async (input: string, init: RequestInit = {}): Promise<Response> => {
      const headers = new Headers(init.headers ?? {});
      headers.set('X-Requested-With', 'UDC-Console');
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      const res = await fetch(input, { ...init, credentials: 'include', headers });
      if (res.status === 401) {
        setToken(null);
        setUser(null);
      }
      return res;
    },
    [token],
  );

  const hasPermission = useCallback((perm: PermissionCode) => Boolean(user?.permissions?.includes(perm)), [user]);

  const value = useMemo<AuthContextValue>(
    () => ({
      ready,
      needsBootstrap,
      demoLoginEnabled,
      token,
      user,
      workspace,
      hasPermission,
      bootstrapAdmin,
      login,
      demoLogin,
      logout,
      refreshSession,
      authFetch,
    }),
    [
      ready,
      needsBootstrap,
      demoLoginEnabled,
      token,
      user,
      workspace,
      hasPermission,
      bootstrapAdmin,
      login,
      demoLogin,
      logout,
      refreshSession,
      authFetch,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
