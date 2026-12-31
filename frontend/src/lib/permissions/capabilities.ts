export const CAPABILITIES = {
  // Identity & Admin
  IDENTITY_USERS_READ: 'identity:users:read',
  IDENTITY_USERS_MANAGE: 'identity:users:manage',
  IDENTITY_ROLES_READ: 'identity:roles:read',
  IDENTITY_ROLES_MANAGE: 'identity:roles:manage',
  IDENTITY_ROLES_ASSIGN: 'identity:roles:assign',
  AUDIT_READ: 'audit:read',
  COMPLIANCE_READ: 'compliance:read',
  COMPLIANCE_MANAGE: 'compliance:manage',
  COMPLIANCE_RECALL: 'compliance:recall',
  ADMIN_SETTINGS_READ: 'admin:settings:read',
  ADMIN_SETTINGS_MANAGE: 'admin:settings:manage',
  OUTBOX_REPLAY: 'outbox:replay',

  // Organizations & Locations
  ORGANIZATIONS_READ: 'organizations:read',
  ORGANIZATIONS_MANAGE: 'organizations:manage',
  LOCATIONS_READ: 'locations:read',
  LOCATIONS_MANAGE: 'locations:manage',

  // Catalog & Pricing
  CATALOG_READ: 'catalog:read',
  CATALOG_MANAGE: 'catalog:manage',
  CATALOG_SUBSTITUTIONS_APPROVE: 'catalog:substitutions:approve',
  PRICING_READ: 'pricing:read',
  PRICING_MANAGE: 'pricing:manage',
  PRICING_APPROVE: 'pricing:approve',

  // Inventory & Procurement
  INVENTORY_READ: 'inventory:read',
  INVENTORY_MANAGE: 'inventory:manage',
  INVENTORY_RECEIVE: 'inventory:receive',
  INVENTORY_RESERVE: 'inventory:reserve',
  INVENTORY_ADJUST_REQUEST: 'inventory:adjust:request',
  INVENTORY_ADJUST_APPROVE: 'inventory:adjust:approve',
  INVENTORY_RECALL: 'inventory:recall',
  INVENTORY_TRANSFER: 'inventory:transfer',
  PROCUREMENT_READ: 'procurement:read',
  PROCUREMENT_MANAGE: 'procurement:manage',
  PROCUREMENT_PO_CREATE: 'procurement:po:create',
  PROCUREMENT_PO_APPROVE: 'procurement:po:approve',
  PROCUREMENT_RECEIVE: 'procurement:receive',

  // Customers, Prescriptions & Orders
  CUSTOMERS_SELF: 'customers:self',
  PRESCRIPTIONS_UPLOAD: 'prescriptions:upload',
  PRESCRIPTIONS_READ: 'prescriptions:read',
  PRESCRIPTIONS_REVIEW: 'prescriptions:review',
  ORDERS_READ: 'orders:read',
  ORDERS_READ_ALL: 'orders:read:all',
  ORDERS_CREATE: 'orders:create',
  ORDERS_MANAGE: 'orders:manage',
  ORDERS_ALLOCATE: 'orders:allocate',
  ORDERS_DECIDE: 'orders:decide',
  ORDERS_CANCEL: 'orders:cancel',
  ORDERS_RETURN: 'orders:return',

  // Partners, Warehouse, Logistics, Pickup
  PARTNERS_MANAGE: 'partners:manage',
  PARTNERS_APPROVE: 'partners:approve',
  PARTNERS_SETTLE: 'partners:settle',
  WAREHOUSE_MANAGE: 'warehouse:manage',
  WAREHOUSE_PICK: 'warehouse:pick',
  WAREHOUSE_COUNT: 'warehouse:count',
  LOGISTICS_DISPATCH: 'logistics:dispatch',
  LOGISTICS_DELIVER: 'logistics:deliver',
  LOGISTICS_TRACK: 'logistics:track',
  PICKUP_MANAGE: 'pickup:manage',

  // Payments, Finance, HR, Reporting, Notifications
  PAYMENTS_CREATE: 'payments:create',
  PAYMENTS_MANAGE: 'payments:manage',
  PAYMENTS_CAPTURE: 'payments:capture',
  PAYMENTS_REFUND: 'payments:refund',
  FINANCE_READ: 'finance:read',
  FINANCE_COA_MANAGE: 'finance:coa:manage',
  FINANCE_PERIODS_MANAGE: 'finance:periods:manage',
  FINANCE_JOURNAL_POST: 'finance:journal:post',
  HR_MANAGE: 'hr:manage',
  HR_LEAVE_REQUEST: 'hr:leave:request',
  HR_PAYROLL_MANAGE: 'hr:payroll:manage',
  HR_PAYROLL_APPROVE: 'hr:payroll:approve',
  HR_PAYSLIPS_SELF: 'hr:payslips:self',
  REPORTING_READ: 'reporting:read',
  REPORTING_FINANCE_READ: 'reporting:finance:read',
  NOTIFICATIONS_SEND: 'notifications:send',
} as const;

export type Capability = (typeof CAPABILITIES)[keyof typeof CAPABILITIES];

export type ScopeType = 'GLOBAL' | 'ORGANIZATION' | 'LOCATION' | 'PARTNER' | 'SELF';

export type ScopeClass =
  | 'PUBLIC'
  | 'SELF'
  | 'ORGANIZATION'
  | 'LOCATION'
  | 'PARTNER'
  | 'RIDER_ASSIGNED'
  | 'GLOBAL_ADMIN';

export interface ScopeAssignment {
  roleCode: string;
  scopeType: ScopeType;
  organizationId: string | null;
  locationId: string | null;
}

export interface VerifiedPrincipal {
  userId: string;
  externalAuthId?: string | null;
  email: string;
  fullName: string;
  userType: 'CUSTOMER' | 'STAFF' | 'PARTNER_USER' | 'RIDER' | 'SYSTEM';
  roles: string[];
  permissions: string[];
  scopes: ScopeAssignment[];
  isGlobalAdmin: boolean;
  isSuperAdmin?: boolean;
}

export function hasRole(
  principal: VerifiedPrincipal | null | undefined,
  roleCode: string,
): boolean {
  if (!principal) return false;
  return principal.roles.includes(roleCode);
}

/**
 * Verified GLOBAL SUPERADMIN predicate.
 * Requires BOTH the `SUPERADMIN` role AND an explicit `GLOBAL` scope assignment for `SUPERADMIN`.
 * Distinct from `SYSTEM_ADMIN`, which retains strict clinical/financial/HR/customer-self boundaries.
 */
export function isVerifiedSuperAdmin(
  principal: VerifiedPrincipal | null | undefined,
): boolean {
  if (!principal) return false;
  return (
    hasRole(principal, 'SUPERADMIN') &&
    principal.scopes.some((s) => s.scopeType === 'GLOBAL' && s.roleCode === 'SUPERADMIN')
  );
}

/**
 * Explicit boolean capability expressions (AND / OR / leaf).
 * Supports page-level access predicates distinct from action-level capabilities.
 */
export type CapabilityExpression =
  | Capability
  | { readonly allOf: readonly CapabilityExpression[] }
  | { readonly anyOf: readonly CapabilityExpression[] };

/**
 * Sensitive capability namespaces where a blanket `isGlobalAdmin` bypass is
 * strictly prohibited on the frontend (clinical, financial, HR, customer-self-only).
 * Even global administrators MUST hold the explicit backend-verified permission.
 */
export const NO_GLOBAL_ADMIN_BYPASS_PREFIXES = [
  'prescriptions:',
  'customers:self',
  'finance:',
  'payments:',
  'hr:',
] as const;

export function isRestrictedFromAdminBypass(capability: string): boolean {
  return NO_GLOBAL_ADMIN_BYPASS_PREFIXES.some((prefix) => capability.startsWith(prefix));
}

/**
 * Action-level capability check.
 * NEVER grants a blanket global-admin bypass for clinical, financial, HR, or customer-self capabilities.
 * Frontend checks are strictly UX — backend RBAC + PostgreSQL RLS remain authoritative.
 */
export function hasCapability(
  principal: VerifiedPrincipal | null | undefined,
  capability: Capability | string,
): boolean {
  if (!principal) return false;
  if (isVerifiedSuperAdmin(principal)) {
    return true;
  }
  if (principal.permissions.includes(capability)) {
    return true;
  }
  if (principal.isGlobalAdmin && !isRestrictedFromAdminBypass(capability)) {
    return principal.scopes.some((s) => s.scopeType === 'GLOBAL' && s.roleCode === 'SYSTEM_ADMIN');
  }
  return false;
}

export function hasAnyCapability(
  principal: VerifiedPrincipal | null | undefined,
  capabilities: readonly (Capability | string)[],
): boolean {
  if (!principal) return false;
  if (capabilities.length === 0) return true;
  return capabilities.some((c) => hasCapability(principal, c));
}

export function hasAllCapabilities(
  principal: VerifiedPrincipal | null | undefined,
  capabilities: readonly (Capability | string)[],
): boolean {
  if (!principal) return false;
  return capabilities.every((c) => hasCapability(principal, c));
}

/**
 * Evaluates a structured AND / OR capability expression against a verified principal.
 */
export function evaluateCapabilityExpression(
  principal: VerifiedPrincipal | null | undefined,
  expression: CapabilityExpression | null | undefined,
): boolean {
  if (!expression) return Boolean(principal);
  if (!principal) return false;

  if (typeof expression === 'string') {
    return hasCapability(principal, expression);
  }
  if ('allOf' in expression) {
    return expression.allOf.every((child) => evaluateCapabilityExpression(principal, child));
  }
  if ('anyOf' in expression) {
    return expression.anyOf.some((child) => evaluateCapabilityExpression(principal, child));
  }
  return false;
}

/**
 * Verifies whether a principal holds at least one of the allowed scope classes
 * required by a route predicate.
 */
export function hasAnyScopeClass(
  principal: VerifiedPrincipal | null | undefined,
  allowedScopes: readonly ScopeClass[],
): boolean {
  if (allowedScopes.includes('PUBLIC')) return true;
  if (!principal) return false;
  if (isVerifiedSuperAdmin(principal)) return true;

  for (const scopeClass of allowedScopes) {
    switch (scopeClass) {
      case 'SELF':
        if (
          principal.userType === 'CUSTOMER' ||
          principal.scopes.some((s) => s.scopeType === 'SELF') ||
          principal.userType === 'STAFF'
        ) {
          return true;
        }
        break;
      case 'ORGANIZATION':
        if (principal.scopes.some((s) => s.scopeType === 'ORGANIZATION')) {
          return true;
        }
        break;
      case 'LOCATION':
        if (
          principal.scopes.some(
            (s) => s.scopeType === 'LOCATION' || s.scopeType === 'ORGANIZATION',
          )
        ) {
          return true;
        }
        break;
      case 'PARTNER':
        if (
          principal.userType === 'PARTNER_USER' ||
          principal.scopes.some((s) => s.scopeType === 'PARTNER')
        ) {
          return true;
        }
        break;
      case 'RIDER_ASSIGNED':
        if (principal.userType === 'RIDER') {
          return true;
        }
        break;
      case 'GLOBAL_ADMIN':
        if (
          principal.isGlobalAdmin &&
          principal.scopes.some((s) => s.scopeType === 'GLOBAL' && s.roleCode === 'SYSTEM_ADMIN')
        ) {
          return true;
        }
        break;
    }
  }
  return false;
}

export interface PageAccessPredicate {
  readonly capability?: CapabilityExpression | null;
  readonly allowedScopes: readonly ScopeClass[];
  /** Rejects pure CUSTOMER principals from ERP workspaces unless explicitly allowed. */
  readonly denyCustomerOnly?: boolean;
}

/**
 * Page-level route access predicate (distinct from action-level capabilities).
 */
export function canAccessPage(
  principal: VerifiedPrincipal | null | undefined,
  predicate: PageAccessPredicate,
): boolean {
  if (predicate.allowedScopes.includes('PUBLIC')) return true;
  if (!principal) return false;
  if (isVerifiedSuperAdmin(principal)) return true;

  if (
    predicate.denyCustomerOnly &&
    principal.userType === 'CUSTOMER' &&
    !principal.scopes.some((s) => s.scopeType !== 'SELF')
  ) {
    return false;
  }

  if (!hasAnyScopeClass(principal, predicate.allowedScopes)) {
    return false;
  }

  if (predicate.capability) {
    return evaluateCapabilityExpression(principal, predicate.capability);
  }

  return true;
}

export function isErpStaffPrincipal(principal: VerifiedPrincipal | null | undefined): boolean {
  if (!principal) return false;
  if (isVerifiedSuperAdmin(principal)) return true;
  return (
    principal.userType === 'STAFF' ||
    principal.userType === 'PARTNER_USER' ||
    principal.userType === 'RIDER' ||
    principal.userType === 'SYSTEM'
  );
}
