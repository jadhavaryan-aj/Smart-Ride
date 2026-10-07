import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { TooltipProvider } from '@/components/ui/menus';
import { ToastProvider } from '@/components/ui/toast';
import { isApiError } from '@/lib/errors';
import { can, isAdmin, isVerified, type Actor } from '@/lib/permissions';
import type { SmartRideApi } from '@/types/api';
import type { Profile } from '@/types/domain';

/* --------------------------------------------------------------------- api */

const ApiContext = createContext<SmartRideApi | null>(null);

export function useApi(): SmartRideApi {
  const api = useContext(ApiContext);
  if (!api) throw new Error('useApi must be used inside <AppProviders>');
  return api;
}

/* -------------------------------------------------------------------- auth */

export type AuthStatus = 'loading' | 'authenticated' | 'anonymous' | 'error';

interface AuthValue {
  status: AuthStatus;
  profile: Profile | null;
  actor: Actor | null;
  isVerified: boolean;
  isAdmin: boolean;
  refresh: () => Promise<void>;
  retry: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AppProviders>');
  return value;
}

/** For screens that sit behind the auth guard — the profile is guaranteed to exist. */
export function useProfile(): Profile {
  const { profile } = useAuth();
  if (!profile) throw new Error('useProfile called without an authenticated profile');
  return profile;
}

export function useCan() {
  const { actor } = useAuth();
  return (permission: Parameters<typeof can>[1], context?: Parameters<typeof can>[2]) => can(actor, permission, context);
}

function AuthProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Resolve the session once, then follow auth changes (sign-in / sign-out in this or another tab).
  useEffect(() => {
    let alive = true;
    api.auth
      .getSession()
      .then((session) => alive && setUserId(session?.userId ?? null))
      .catch(() => {
        if (alive) {
          setFailed(true);
          setUserId(null);
        }
      });
    const off = api.auth.onAuthStateChange((session) => {
      if (!alive) return;
      queryClient.clear();
      setFailed(false);
      setUserId(session?.userId ?? null);
    });
    return () => {
      alive = false;
      off();
    };
  }, [api, queryClient, attempt]);

  // Load the profile for the active session. Kept in state (not just the query cache) so that
  // guards can decide synchronously.
  useEffect(() => {
    let alive = true;
    if (!userId) {
      setProfile(null);
      return;
    }
    api.profiles
      .getMe()
      .then((me) => {
        if (alive) {
          setProfile(me);
          setFailed(false);
        }
      })
      .catch((error: unknown) => {
        if (!alive) return;
        if (isApiError(error, 'unauthenticated')) setUserId(null);
        else setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [api, userId, attempt]);

  const refresh = useMemo(
    () => async () => {
      if (!userId) return;
      try {
        setProfile(await api.profiles.getMe());
      } catch {
        // keep the last known profile; the next navigation retries
      }
    },
    [api, userId],
  );

  const value = useMemo<AuthValue>(() => {
    const actor: Actor | null = profile
      ? { id: profile.id, role: profile.role, verificationStatus: profile.verificationStatus, accountStatus: profile.accountStatus }
      : null;
    let status: AuthStatus;
    if (userId === undefined) status = 'loading';
    else if (userId === null) status = failed ? 'error' : 'anonymous';
    else if (profile) status = 'authenticated';
    else status = failed ? 'error' : 'loading';
    return {
      status,
      profile,
      actor,
      isVerified: isVerified(actor),
      isAdmin: isAdmin(actor),
      refresh,
      retry: () => {
        setFailed(false);
        setUserId(undefined);
        setAttempt((n) => n + 1);
      },
    };
  }, [userId, profile, failed, refresh]);

  // Anything that changes verification, role or ratings should refresh the cached profile.
  useEffect(() => {
    if (!profile) return;
    return api.realtime.subscribe({ type: 'notifications', userId: profile.id }, () => {
      void refresh();
    });
  }, [api, profile, refresh]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/* ---------------------------------------------------------------- composer */

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: true,
        retry: (failureCount, error) => failureCount < 2 && isApiError(error, 'network'),
      },
      mutations: { retry: false },
    },
  });
}

export function AppProviders({ api, queryClient, children }: { api: SmartRideApi; queryClient?: QueryClient; children: ReactNode }) {
  const [client] = useState(() => queryClient ?? createQueryClient());
  return (
    <ApiContext.Provider value={api}>
      <QueryClientProvider client={client}>
        <MotionConfig reducedMotion="user">
          <TooltipProvider delayDuration={200}>
            <ToastProvider>
              <AuthProvider>{children}</AuthProvider>
            </ToastProvider>
          </TooltipProvider>
        </MotionConfig>
      </QueryClientProvider>
    </ApiContext.Provider>
  );
}
