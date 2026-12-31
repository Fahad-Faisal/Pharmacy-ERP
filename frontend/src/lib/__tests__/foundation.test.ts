import { describe, expect, it } from 'vitest';
import {
  addPoisha,
  formatBdtAmount,
  formatPoishaAsBdt,
  formatPoishaToDecimal,
  multiplyPoishaByQuantity,
  parseBdtToPoisha,
} from '../formatting/money';
import { parsePublicEnv } from '../config/env';
import {
  CAPABILITIES,
  canAccessPage,
  evaluateCapabilityExpression,
  hasAllCapabilities,
  hasAnyScopeClass,
  hasCapability,
  hasRole,
  isErpStaffPrincipal,
  isVerifiedSuperAdmin,
  type VerifiedPrincipal,
} from '../permissions/capabilities';
import {
  CUSTOMER_NAVIGATION_ITEMS,
  ERP_NAV_SECTIONS,
  ERP_NAVIGATION_ITEMS,
  filterNavigationForPrincipal,
} from '../permissions/navigation';

const PHARMACIST_PRINCIPAL: VerifiedPrincipal = {
  userId: 'u-pharm',
  email: 'pharmacist@caregrid.bd',
  fullName: 'Dr. Nusrat Jahan',
  userType: 'STAFF',
  roles: ['PHARMACIST'],
  permissions: [CAPABILITIES.PRESCRIPTIONS_REVIEW, CAPABILITIES.PRESCRIPTIONS_READ, CAPABILITIES.CATALOG_READ],
  scopes: [{ roleCode: 'PHARMACIST', scopeType: 'ORGANIZATION', organizationId: 'org-1', locationId: null }],
  isGlobalAdmin: false,
};

const GLOBAL_ADMIN_WITHOUT_CLINICAL: VerifiedPrincipal = {
  userId: 'u-admin',
  email: 'admin@caregrid.bd',
  fullName: 'System Admin',
  userType: 'STAFF',
  roles: ['SYSTEM_ADMIN'],
  permissions: [CAPABILITIES.IDENTITY_USERS_READ, CAPABILITIES.AUDIT_READ],
  scopes: [{ roleCode: 'SYSTEM_ADMIN', scopeType: 'GLOBAL', organizationId: null, locationId: null }],
  isGlobalAdmin: true,
};

const SUPERADMIN_PRINCIPAL: VerifiedPrincipal = {
  userId: 'u-superadmin',
  email: 'superadmin@caregrid.bd',
  fullName: 'CareGrid Super Administrator',
  userType: 'STAFF',
  roles: ['SUPERADMIN'],
  permissions: [],
  scopes: [{ roleCode: 'SUPERADMIN', scopeType: 'GLOBAL', organizationId: null, locationId: null }],
  isGlobalAdmin: true,
  isSuperAdmin: true,
};

const UNSCOPED_SUPERADMIN_PRINCIPAL: VerifiedPrincipal = {
  userId: 'u-fake-super',
  email: 'fake-super@caregrid.bd',
  fullName: 'Non-Global Superadmin',
  userType: 'STAFF',
  roles: ['SUPERADMIN'],
  permissions: [],
  scopes: [{ roleCode: 'SUPERADMIN', scopeType: 'ORGANIZATION', organizationId: 'org-1', locationId: null }],
  isGlobalAdmin: false,
};

const CUSTOMER_PRINCIPAL: VerifiedPrincipal = {
  userId: 'u-cust',
  email: 'patient@example.com',
  fullName: 'Ayesha Rahman',
  userType: 'CUSTOMER',
  roles: ['CUSTOMER'],
  permissions: [
    CAPABILITIES.CUSTOMERS_SELF,
    CAPABILITIES.ORDERS_READ,
    CAPABILITIES.ORDERS_CREATE,
    CAPABILITIES.PRESCRIPTIONS_READ,
    CAPABILITIES.PRESCRIPTIONS_UPLOAD,
  ],
  scopes: [{ roleCode: 'CUSTOMER', scopeType: 'SELF', organizationId: null, locationId: null }],
  isGlobalAdmin: false,
};

describe('Exact BDT Monetary Formatting & BigInt Poisha Arithmetic', () => {
  it('formats authoritative BDT decimal strings without floating-point drift', () => {
    expect(formatBdtAmount('1250.5')).toBe('৳ 1,250.50');
    expect(formatBdtAmount('0')).toBe('৳ 0.00');
    expect(formatBdtAmount('-85.75')).toBe('-৳ 85.75');
    expect(formatBdtAmount('9999999999999.99')).toBe('৳ 9,999,999,999,999.99');
    expect(formatBdtAmount('12.3456', { fractionDigits: 2 })).toBe('৳ 12.35');
    expect(formatBdtAmount('12.3456', { fractionDigits: 4 })).toBe('৳ 12.3456');
    expect(formatBdtAmount('invalid')).toBe('৳ 0.00');
  });

  it('performs exact BigInt poisha math avoiding 0.1 + 0.2 floating-point errors', () => {
    const sum = addPoisha(parseBdtToPoisha('0.10'), parseBdtToPoisha('0.20'));
    expect(sum).toBe(30n);
    expect(formatPoishaToDecimal(sum)).toBe('0.30');
    expect(formatPoishaAsBdt(multiplyPoishaByQuantity(parseBdtToPoisha('19.99'), 3))).toBe('৳ 59.97');
  });
});

describe('Environment & Mock Mode Guards', () => {
  it('rejects mock API mode in production environment', () => {
    expect(() =>
      parsePublicEnv({
        NEXT_PUBLIC_APP_ENV: 'production',
        NEXT_PUBLIC_API_BASE_URL: '/api/bff',
        NEXT_PUBLIC_API_MODE: 'mock',
      }),
    ).toThrow(/prohibited in production/i);
  });

  it('defaults browser API base URL to same-origin /api/bff', () => {
    const parsed = parsePublicEnv({});
    expect(parsed.apiBaseUrl).toBe('/api/bff');
    expect(parsed.apiMode).toBe('live');
  });
});

describe('Capability Expressions, Scope Classes & Zero Blanket Admin Bypass', () => {
  it('forbids blanket global admin bypass for clinical, financial, HR, and customer-self capabilities', () => {
    expect(hasCapability(GLOBAL_ADMIN_WITHOUT_CLINICAL, CAPABILITIES.PRESCRIPTIONS_REVIEW)).toBe(false);
    expect(hasCapability(GLOBAL_ADMIN_WITHOUT_CLINICAL, CAPABILITIES.FINANCE_JOURNAL_POST)).toBe(false);
    expect(hasCapability(GLOBAL_ADMIN_WITHOUT_CLINICAL, CAPABILITIES.PAYMENTS_REFUND)).toBe(false);
    expect(hasCapability(GLOBAL_ADMIN_WITHOUT_CLINICAL, CAPABILITIES.HR_PAYSLIPS_SELF)).toBe(false);
    expect(hasCapability(GLOBAL_ADMIN_WITHOUT_CLINICAL, CAPABILITIES.CUSTOMERS_SELF)).toBe(false);
    // Explicitly granted admin permission succeeds
    expect(hasCapability(GLOBAL_ADMIN_WITHOUT_CLINICAL, CAPABILITIES.AUDIT_READ)).toBe(true);
  });

  it('evaluates nested AND / OR capability expressions accurately', () => {
    const rxExpr = {
      allOf: [CAPABILITIES.PRESCRIPTIONS_REVIEW, CAPABILITIES.PRESCRIPTIONS_READ],
    } as const;
    expect(evaluateCapabilityExpression(PHARMACIST_PRINCIPAL, rxExpr)).toBe(true);
    expect(evaluateCapabilityExpression(GLOBAL_ADMIN_WITHOUT_CLINICAL, rxExpr)).toBe(false);
    expect(evaluateCapabilityExpression(CUSTOMER_PRINCIPAL, rxExpr)).toBe(false);
  });

  it('blocks customer-only principals from all ERP pages and navigation items', () => {
    expect(filterNavigationForPrincipal(CUSTOMER_PRINCIPAL)).toEqual([]);
    expect(
      canAccessPage(CUSTOMER_PRINCIPAL, {
        capability: null,
        allowedScopes: ['ORGANIZATION', 'LOCATION', 'PARTNER', 'RIDER_ASSIGNED', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }),
    ).toBe(false);
  });

  it('enforces collision-free /erp/* and /account/* URL prefixes across all nav configs', () => {
    expect(ERP_NAVIGATION_ITEMS.length).toBeGreaterThanOrEqual(20);
    for (const item of ERP_NAVIGATION_ITEMS) {
      expect(item.href.startsWith('/erp/')).toBe(true);
    }
    for (const item of CUSTOMER_NAVIGATION_ITEMS) {
      expect(item.href === '/account' || item.href.startsWith('/account/')).toBe(true);
    }
    const allPaths = [
      ...ERP_NAVIGATION_ITEMS.map((i) => i.href),
      ...CUSTOMER_NAVIGATION_ITEMS.map((i) => i.href),
    ];
    expect(new Set(allPaths).size).toBe(allPaths.length);
  });

  it('filters ERP sidebar strictly to pharmacist-authorized sections', () => {
    const items = filterNavigationForPrincipal(PHARMACIST_PRINCIPAL);
    const ids = items.map((i) => i.id);
    expect(ids).toContain('dashboard');
    expect(ids).toContain('prescriptions');
    expect(ids).toContain('catalog');
    expect(ids).not.toContain('finance');
    expect(ids).not.toContain('administration');
  });

  it('grants verified GLOBAL SUPERADMIN full capability, scope, and navigation access across every ERP module', () => {
    expect(hasRole(SUPERADMIN_PRINCIPAL, 'SUPERADMIN')).toBe(true);
    expect(isVerifiedSuperAdmin(SUPERADMIN_PRINCIPAL)).toBe(true);
    expect(isErpStaffPrincipal(SUPERADMIN_PRINCIPAL)).toBe(true);

    // Full CRUD capability access including clinical, finance, payments, HR, customer-self, and admin
    const allCaps = Object.values(CAPABILITIES);
    expect(hasAllCapabilities(SUPERADMIN_PRINCIPAL, allCaps)).toBe(true);
    expect(hasCapability(SUPERADMIN_PRINCIPAL, CAPABILITIES.PRESCRIPTIONS_REVIEW)).toBe(true);
    expect(hasCapability(SUPERADMIN_PRINCIPAL, CAPABILITIES.FINANCE_JOURNAL_POST)).toBe(true);
    expect(hasCapability(SUPERADMIN_PRINCIPAL, CAPABILITIES.PAYMENTS_REFUND)).toBe(true);
    expect(hasCapability(SUPERADMIN_PRINCIPAL, CAPABILITIES.HR_PAYROLL_APPROVE)).toBe(true);
    expect(hasCapability(SUPERADMIN_PRINCIPAL, CAPABILITIES.HR_PAYSLIPS_SELF)).toBe(true);
    expect(hasCapability(SUPERADMIN_PRINCIPAL, CAPABILITIES.CUSTOMERS_SELF)).toBe(true);
    expect(hasCapability(SUPERADMIN_PRINCIPAL, CAPABILITIES.OUTBOX_REPLAY)).toBe(true);

    // Satisfies every scope class
    expect(hasAnyScopeClass(SUPERADMIN_PRINCIPAL, ['SELF'])).toBe(true);
    expect(hasAnyScopeClass(SUPERADMIN_PRINCIPAL, ['PARTNER'])).toBe(true);
    expect(hasAnyScopeClass(SUPERADMIN_PRINCIPAL, ['RIDER_ASSIGNED'])).toBe(true);
    expect(hasAnyScopeClass(SUPERADMIN_PRINCIPAL, ['GLOBAL_ADMIN'])).toBe(true);

    // Sees EVERY ERP navigation item across all 6 navigation sections
    const navItems = filterNavigationForPrincipal(SUPERADMIN_PRINCIPAL);
    expect(navItems).toHaveLength(ERP_NAVIGATION_ITEMS.length);
    const visibleSections = new Set(navItems.map((item) => item.section));
    for (const sectionId of Object.keys(ERP_NAV_SECTIONS)) {
      expect(visibleSections.has(sectionId as keyof typeof ERP_NAV_SECTIONS)).toBe(true);
    }

    // Can also access every customer portal predicate
    for (const custItem of CUSTOMER_NAVIGATION_ITEMS) {
      expect(canAccessPage(SUPERADMIN_PRINCIPAL, custItem.access)).toBe(true);
    }
  });

  it('rejects non-GLOBAL SUPERADMIN assignments from blanket superadmin bypass', () => {
    expect(isVerifiedSuperAdmin(UNSCOPED_SUPERADMIN_PRINCIPAL)).toBe(false);
    expect(hasCapability(UNSCOPED_SUPERADMIN_PRINCIPAL, CAPABILITIES.PRESCRIPTIONS_REVIEW)).toBe(
      false,
    );
    expect(hasCapability(UNSCOPED_SUPERADMIN_PRINCIPAL, CAPABILITIES.FINANCE_JOURNAL_POST)).toBe(
      false,
    );
    expect(hasCapability(UNSCOPED_SUPERADMIN_PRINCIPAL, CAPABILITIES.AUDIT_READ)).toBe(false);
  });
});
