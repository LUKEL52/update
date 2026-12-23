import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { PermissionKey } from '../shared/permissions.ts';
import type { AuthSessionDto, BootstrapStatusDto, UserIdentityDto } from '../shared/types.ts';
import type { BootstrapAdminInput, LoginInput } from '../shared/validation.ts';
import { apiClient, ApiClientError } from '../services/apiClient.ts';

export type AuthModalMode = 'login' | 'bootstrap';

export interface AuthContextValue {
  /** Bearer token kept strictly in JS memory — never persisted to Web Storage. */
  token: string | null;
  session: AuthSessionDto | null;
  bootstrapStatus: BootstrapStatusDto | null;
  loadingStatus: boolean;
  authModalOpen: boolean;
  authModalMode: AuthModalMode;
  avatarVersion: number;
  logoVersion: number;
  openAuthModal: (mode?: AuthModalMode) => void;
  closeAuthModal: () => void;
  refreshBootstrapStatus: () => Promise<void>;
  refreshSession: () => Promise<void>;
  updateSessionUser: (user: UserIdentityDto) => void;
  bumpLogoVersion: () => void;
  login: (input: LoginInput) => Promise<AuthSessionDto>;
  bootstrapAdmin: (input: BootstrapAdminInput) => Promise<AuthSessionDto>;
  switchMembership: (membershipId: string) => Promise<AuthSessionDto>;
  logout: () => Promise<void>;
  hasPermission: (permission: PermissionKey) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [session, setSession] = useState<AuthSessionDto | null>(null);
  const [bootstrapStatus, setBootstrapStatus] = useState<BootstrapStatusDto | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('login');
  const [avatarVersion, setAvatarVersion] = useState(0);
  const [logoVersion, setLogoVersion] = useState(0);

  const refreshBootstrapStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const status = await apiClient.getBootstrapStatus();
      setBootstrapStatus(status);
    } catch {
      setBootstrapStatus({
        databaseConfigured: false,
        bootstrapAvailable: false,
        message: 'Could not reach the backend API to check database readiness.',
      });
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    void refreshBootstrapStatus();
  }, [refreshBootstrapStatus]);

  const openAuthModal = useCallback(
    (mode?: AuthModalMode) => {
      if (mode) {
        setAuthModalMode(mode);
      } else if (bootstrapStatus?.bootstrapAvailable) {
        setAuthModalMode('bootstrap');
      } else {
        setAuthModalMode('login');
      }
      setAuthModalOpen(true);
    },
    [bootstrapStatus],
  );

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  const refreshSession = useCallback(async () => {
    if (!token) {
      return;
    }
    try {
      const next = await apiClient.getMe(token);
      setSession(next);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        setToken(null);
        setSession(null);
      }
    }
  }, [token]);

  const updateSessionUser = useCallback((user: UserIdentityDto) => {
    setSession((prev) => (prev ? { ...prev, user } : prev));
    setAvatarVersion((v) => v + 1);
  }, []);

  const bumpLogoVersion = useCallback(() => {
    setLogoVersion((v) => v + 1);
  }, []);

  const login = useCallback(async (input: LoginInput): Promise<AuthSessionDto> => {
    const res = await apiClient.login(input);
    setToken(res.token);
    setSession(res.session);
    setAuthModalOpen(false);
    return res.session;
  }, []);

  const bootstrapAdmin = useCallback(
    async (input: BootstrapAdminInput): Promise<AuthSessionDto> => {
      const res = await apiClient.bootstrapAdmin(input);
      setToken(res.token);
      setSession(res.session);
      setBootstrapStatus((prev) =>
        prev
          ? {
              ...prev,
              bootstrapAvailable: false,
              message: 'Platform Super Admin account is already initialized.',
            }
          : prev,
      );
      setAuthModalOpen(false);
      return res.session;
    },
    [],
  );

  const switchMembership = useCallback(
    async (membershipId: string): Promise<AuthSessionDto> => {
      if (!token) {
        throw new ApiClientError(401, 'AUTHENTICATION_REQUIRED', 'Sign in first.');
      }
      const next = await apiClient.switchMembership(token, membershipId);
      setSession(next);
      return next;
    },
    [token],
  );

  const logout = useCallback(async () => {
    const currentToken = token;
    setToken(null);
    setSession(null);
    if (currentToken) {
      try {
        await apiClient.logout(currentToken);
      } catch {
        // Token cleared from memory even if the session was already expired or server unreachable.
      }
    }
  }, [token]);

  const hasPermission = useCallback(
    (permission: PermissionKey): boolean => {
      if (!session) {
        return false;
      }
      return session.permissions.includes(permission);
    },
    [session],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      token,
      session,
      bootstrapStatus,
      loadingStatus,
      authModalOpen,
      authModalMode,
      avatarVersion,
      logoVersion,
      openAuthModal,
      closeAuthModal,
      refreshBootstrapStatus,
      refreshSession,
      updateSessionUser,
      bumpLogoVersion,
      login,
      bootstrapAdmin,
      switchMembership,
      logout,
      hasPermission,
    }),
    [
      token,
      session,
      bootstrapStatus,
      loadingStatus,
      authModalOpen,
      authModalMode,
      avatarVersion,
      logoVersion,
      openAuthModal,
      closeAuthModal,
      refreshBootstrapStatus,
      refreshSession,
      updateSessionUser,
      bumpLogoVersion,
      login,
      bootstrapAdmin,
      switchMembership,
      logout,
      hasPermission,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return ctx;
}
