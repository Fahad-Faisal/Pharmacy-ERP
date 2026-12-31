'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { subscribeUnauthorized, type ActiveScopeHeaders } from '@/lib/api/client';
import { ApiClientError } from '@/lib/api/errors';
import {
  canAccessPage,
  hasCapability,
  type Capability,
  type PageAccessPredicate,
  type ScopeAssignment,
  type VerifiedPrincipal,
} from '@/lib/permissions/capabilities';
import { queryKeys, SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';

interface SessionResponse {
  success: boolean;
  data?: {
    authenticated: boolean;
    principal: VerifiedPrincipal | null;
  };
  error?: {
    code: string;
    message: string;
  };
  correlationId?: string;
}

export interface ScopeOption {
  key: string;
  label: string;
  scopeType: ScopeAssignment['scopeType'];
  organizationId: string | null;
  locationId: string | null;
}

export interface AuthContextValue {
  principal: VerifiedPrincipal | null;
  authenticated: boolean;
  isLoading: boolean;
  accountInactiveError: string | null;
  sessionError: string | null;
  scopeOptions: readonly ScopeOption[];
  selectedScopeKey: string;
  activeScope: ActiveScopeHeaders;
  setSelectedScopeKey: (key: string) => void;
  refreshSession: () => Promise<void>;
  logout: () => Promise<void>;
  hasPermission: (capability: Capability | string) => boolean;
  canAccess: (predicate: PageAccessPredicate) => boolean;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

function buildScopeOptions(principal: VerifiedPrincipal | null): ScopeOption[] {
  if (!principal) return [];
  const seen = new Set<string>();
  const options: ScopeOption[] = [];

  for (const s of principal.scopes) {
    const key = `${s.scopeType}:${s.organizationId ?? 'none'}:${s.locationId ?? 'none'}`;
    if (seen.has(key)) continue;
    seen.add(key);

    let label = `${s.roleCode} (${s.scopeType})`;
    if (s.scopeType === 'GLOBAL') {
      label = `${s.roleCode} — Global Scope`;
    } else if (s.scopeType === 'LOCATION' && s.locationId) {
      label = `${s.roleCode} — Location ${s.locationId.slice(0, 8)}`;
    } else if (s.organizationId) {
      label = `${s.roleCode} — Org ${s.organizationId.slice(0, 8)}`;
    }

    options.push({
      key,
      label,
      scopeType: s.scopeType,
      organizationId: s.organizationId,
      locationId: s.locationId,
    });
  }
  return options;
}

async function fetchServerSession(): Promise<{
  authenticated: boolean;
  principal: VerifiedPrincipal | null;
  accountInactiveError: string | null;
}> {
  const res = await fetch('/api/auth/session', {
    method: 'GET',
    headers: { Accept: 'application/json', 'X-CareGrid-Request': '1' },
    credentials: 'same-origin',
    cache: 'no-store',
  });

  const payload = (await res.json().catch(() => null)) as SessionResponse | null;
  if (res.status === 403 && payload?.error?.code === 'AUTH_ACCOUNT_INACTIVE') {
    return {
      authenticated: false,
      principal: null,
      accountInactiveError: payload.error.message,
    };
  }
  if (!res.ok || !payload?.success) {
    throw new ApiClientError({
      status: res.status,
      code: payload?.error?.code || 'SESSION_FETCH_FAILED',
      message: payload?.error?.message || 'Unable to verify your current session.',
      correlationId: payload?.correlationId || 'session',
    });
  }

  return {
    authenticated: Boolean(payload.data?.authenticated && payload.data?.principal),
    principal: payload.data?.principal ?? null,
    accountInactiveError: null,
  };
}

export function AuthProvider({
  children,
  initialPrincipal = null,
}: {
  children: React.ReactNode;
  /** Optional test/SSR principal seed; never read from localStorage. */
  initialPrincipal?: VerifiedPrincipal | null;
}) {
  const queryClient = useQueryClient();
  const [selectedScopeKey, setSelectedScopeKeyState] = React.useState<string>('');

  const sessionQuery = useQuery({
    queryKey: queryKeys.identity.me(),
    queryFn: fetchServerSession,
    ...SENSITIVE_QUERY_OPTIONS,
    initialData: initialPrincipal
      ? { authenticated: true, principal: initialPrincipal, accountInactiveError: null }
      : undefined,
    enabled: initialPrincipal === null,
  });

  const principal = sessionQuery.data?.principal ?? null;
  const authenticated = Boolean(sessionQuery.data?.authenticated && principal);
  const accountInactiveError = sessionQuery.data?.accountInactiveError ?? null;
  const sessionError = sessionQuery.error instanceof Error ? sessionQuery.error.message : null;

  const scopeOptions = React.useMemo(() => buildScopeOptions(principal), [principal]);

  // Keep selectedScopeKey valid within the verified principal's scopes
  const effectiveScopeKey = React.useMemo(() => {
    if (scopeOptions.length === 0) return '';
    if (scopeOptions.some((o) => o.key === selectedScopeKey)) {
      return selectedScopeKey;
    }
    return scopeOptions[0]?.key ?? '';
  }, [scopeOptions, selectedScopeKey]);

  const activeScope = React.useMemo<ActiveScopeHeaders>(() => {
    const matched = scopeOptions.find((o) => o.key === effectiveScopeKey);
    return {
      organizationId: matched?.organizationId ?? null,
      locationId: matched?.locationId ?? null,
    };
  }, [scopeOptions, effectiveScopeKey]);

  // Isolate and clear cached tenant/org/location queries whenever active scope changes
  const setSelectedScopeKey = React.useCallback(
    (nextKey: string) => {
      if (!scopeOptions.some((o) => o.key === nextKey)) return;
      setSelectedScopeKeyState(nextKey);
      // Remove all non-identity cached queries to prevent cross-org/location data leakage
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'identity',
      });
    },
    [scopeOptions, queryClient],
  );

  // Subscribe to global 401 unauthorized events from apiRequest.
  // Clear protected/authenticated caches without wiping unrelated public storefront queries.
  React.useEffect(() => {
    return subscribeUnauthorized(() => {
      queryClient.removeQueries({
        predicate: (query) => {
          const root = query.queryKey[0];
          return root !== 'catalog' && root !== 'pickup-points';
        },
      });
      setSelectedScopeKeyState('');
      void queryClient.invalidateQueries({ queryKey: queryKeys.identity.me() });
    });
  }, [queryClient]);

  const refreshSession = React.useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.identity.me() });
  }, [queryClient]);

  const logout = React.useCallback(async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'X-CareGrid-Request': '1',
        },
        credentials: 'same-origin',
      });
    } finally {
      // Separately clear client query cache and local React scope state
      queryClient.clear();
      setSelectedScopeKeyState('');
    }
  }, [queryClient]);

  const hasPermission = React.useCallback(
    (capability: Capability | string) => hasCapability(principal, capability),
    [principal],
  );

  const canAccess = React.useCallback(
    (predicate: PageAccessPredicate) => canAccessPage(principal, predicate),
    [principal],
  );

  const value = React.useMemo<AuthContextValue>(
    () => ({
      principal,
      authenticated,
      isLoading: sessionQuery.isLoading,
      accountInactiveError,
      sessionError,
      scopeOptions,
      selectedScopeKey: effectiveScopeKey,
      activeScope,
      setSelectedScopeKey,
      refreshSession,
      logout,
      hasPermission,
      canAccess,
    }),
    [
      principal,
      authenticated,
      sessionQuery.isLoading,
      accountInactiveError,
      sessionError,
      scopeOptions,
      effectiveScopeKey,
      activeScope,
      setSelectedScopeKey,
      refreshSession,
      logout,
      hasPermission,
      canAccess,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useOptionalAuth(): AuthContextValue | null {
  return React.useContext(AuthContext);
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
