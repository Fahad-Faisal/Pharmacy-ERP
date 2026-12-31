import { QueryClient } from '@tanstack/react-query';
import { ApiClientError } from '../api/errors';

/**
 * Sensitive-data query policies (clinical/PHI, signed URLs, payroll, financial ledgers, rider GPS).
 * Short-lived / zero-persistence cache prevents cross-user or stale PHI exposure in memory.
 */
export const SENSITIVE_QUERY_OPTIONS = {
  staleTime: 0,
  gcTime: 0,
  refetchOnWindowFocus: false,
  retry: false,
} as const;

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          if (error instanceof ApiClientError && !error.isRetryable) {
            return false;
          }
          return failureCount < 2;
        },
      },
      mutations: {
        retry: false,
      },
    },
  });
}

export interface ScopeKeyPart {
  orgId?: string | null;
  locId?: string | null;
}

export const queryKeys = {
  identity: {
    me: () => ['identity', 'me'] as const,
    users: (scope: ScopeKeyPart, filters?: Record<string, unknown>) =>
      ['identity', 'users', scope, filters ?? {}] as const,
    roles: () => ['identity', 'roles'] as const,
    permissions: () => ['identity', 'permissions'] as const,
  },
  organizations: {
    list: (scope: ScopeKeyPart, filters?: Record<string, unknown>) =>
      ['organizations', 'list', scope, filters ?? {}] as const,
    detail: (id: string) => ['organizations', 'detail', id] as const,
    regions: () => ['organizations', 'regions'] as const,
    locations: (scope: ScopeKeyPart, filters?: Record<string, unknown>) =>
      ['organizations', 'locations', scope, filters ?? {}] as const,
    deliveryZoneMatch: (lat?: number, lng?: number) =>
      ['organizations', 'delivery-zone-match', { lat, lng }] as const,
  },
  catalog: {
    products: (filters?: Record<string, unknown>) => ['catalog', 'products', filters ?? {}] as const,
    productDetail: (id: string) => ['catalog', 'products', id] as const,
    substitutions: (id: string) => ['catalog', 'substitutions', id] as const,
  },
  pricing: {
    history: (productId: string) => ['pricing', 'history', productId] as const,
  },
  inventory: {
    balances: (scope: ScopeKeyPart, filters?: Record<string, unknown>) =>
      ['inventory', 'balances', scope, filters ?? {}] as const,
    reconcile: (balanceId: string) => ['inventory', 'reconcile', balanceId] as const,
  },
  procurement: {
    suppliers: (scope: ScopeKeyPart) => ['procurement', 'suppliers', scope] as const,
  },
  customers: {
    profile: () => ['customers', 'me', 'profile'] as const,
    patients: () => ['customers', 'me', 'patients'] as const,
    addresses: () => ['customers', 'me', 'addresses'] as const,
  },
  prescriptions: {
    queue: (scope: ScopeKeyPart, filters?: Record<string, unknown>) =>
      ['prescriptions', 'queue', scope, filters ?? {}] as const,
    detail: (id: string) => ['prescriptions', 'detail', id] as const,
    signedUrl: (id: string, docId: string) => ['prescriptions', 'signed-url', id, docId] as const,
  },
  orders: {
    list: (scope: ScopeKeyPart, filters?: Record<string, unknown>) =>
      ['orders', 'list', scope, filters ?? {}] as const,
    detail: (id: string) => ['orders', 'detail', id] as const,
  },
  logistics: {
    tracking: (assignmentId: string) => ['logistics', 'tracking', assignmentId] as const,
  },
  pickupPoints: {
    nearby: (lat?: number, lng?: number, radiusKm?: number) =>
      ['pickup-points', 'nearby', { lat, lng, radiusKm }] as const,
  },
  finance: {
    accounts: (scope: ScopeKeyPart) => ['finance', 'accounts', scope] as const,
    trialBalance: (scope: ScopeKeyPart) => ['finance', 'reports', 'trial-balance', scope] as const,
    profitAndLoss: (scope: ScopeKeyPart) => ['finance', 'reports', 'pnl', scope] as const,
    balanceSheet: (scope: ScopeKeyPart) => ['finance', 'reports', 'balance-sheet', scope] as const,
  },
  hr: {
    myPayslips: () => ['hr', 'me', 'payslips'] as const,
  },
  notifications: {
    me: () => ['notifications', 'me'] as const,
  },
  reporting: {
    sales: (scope: ScopeKeyPart) => ['reporting', 'sales', scope] as const,
    inventoryValuation: (scope: ScopeKeyPart, filters?: Record<string, unknown>) =>
      ['reporting', 'inventory-valuation', scope, filters ?? {}] as const,
    expiringStock: (scope: ScopeKeyPart, days: number) =>
      ['reporting', 'expiring-stock', scope, days] as const,
    accountsPayable: (scope: ScopeKeyPart) => ['reporting', 'accounts-payable', scope] as const,
    deliveryPerformance: (scope: ScopeKeyPart) =>
      ['reporting', 'delivery-performance', scope] as const,
  },
  administration: {
    auditLogs: (scope: ScopeKeyPart, filters?: Record<string, unknown>) =>
      ['administration', 'audit-logs', scope, filters ?? {}] as const,
    expiringLicenses: (scope: ScopeKeyPart, days: number) =>
      ['administration', 'expiring-licenses', scope, days] as const,
    settings: (scope: ScopeKeyPart) => ['administration', 'settings', scope] as const,
  },
} as const;
