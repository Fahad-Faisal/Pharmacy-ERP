import {
  CAPABILITIES,
  canAccessPage,
  isVerifiedSuperAdmin,
  type CapabilityExpression,
  type PageAccessPredicate,
  type ScopeClass,
  type VerifiedPrincipal,
} from './capabilities';

export type NavSectionId = 'core' | 'clinical' | 'supply' | 'fulfillment' | 'finance' | 'admin';

export type NavIconName =
  | 'layout-dashboard'
  | 'building-2'
  | 'pill'
  | 'tags'
  | 'users'
  | 'file-heart'
  | 'shopping-bag'
  | 'boxes'
  | 'truck'
  | 'warehouse'
  | 'handshake'
  | 'package-check'
  | 'map-pin'
  | 'credit-card'
  | 'rotate-ccw'
  | 'landmark'
  | 'book-open'
  | 'user-cog'
  | 'bell'
  | 'bar-chart-3'
  | 'shield-check'
  | 'clipboard-list';

export interface ErpNavItem {
  id: string;
  label: string;
  href: string;
  section: NavSectionId;
  icon: NavIconName;
  /** Page-level access predicate (explicit AND/OR capability + scope classes). */
  access: PageAccessPredicate;
}

export interface CustomerNavItem {
  id: string;
  label: string;
  href: string;
  access: PageAccessPredicate;
}

export const ERP_NAV_SECTIONS: Record<NavSectionId, string> = {
  core: 'Overview & Master Data',
  clinical: 'Clinical & Orders',
  supply: 'Inventory & Procurement',
  fulfillment: 'Fulfillment & Logistics',
  finance: 'Finance & HR',
  admin: 'Reporting & Governance',
};

const anyOf = (...caps: CapabilityExpression[]): CapabilityExpression => ({ anyOf: caps });
const allOf = (...caps: CapabilityExpression[]): CapabilityExpression => ({ allOf: caps });

const ERP_NON_CUSTOMER_SCOPES: readonly ScopeClass[] = [
  'ORGANIZATION',
  'LOCATION',
  'PARTNER',
  'RIDER_ASSIGNED',
  'GLOBAL_ADMIN',
];

export const ERP_NAVIGATION_ITEMS: readonly ErpNavItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    href: '/erp/dashboard',
    section: 'core',
    icon: 'layout-dashboard',
    access: {
      capability: null,
      allowedScopes: ERP_NON_CUSTOMER_SCOPES,
      denyCustomerOnly: true,
    },
  },
  {
    id: 'organizations',
    label: 'Organizations',
    href: '/erp/organizations',
    section: 'core',
    icon: 'building-2',
    access: {
      capability: anyOf(CAPABILITIES.ORGANIZATIONS_READ, CAPABILITIES.LOCATIONS_READ),
      allowedScopes: ['ORGANIZATION', 'LOCATION', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'catalog',
    label: 'Medicine Catalog',
    href: '/erp/catalog',
    section: 'core',
    icon: 'pill',
    access: {
      capability: anyOf(CAPABILITIES.CATALOG_READ, CAPABILITIES.CATALOG_MANAGE),
      allowedScopes: ['ORGANIZATION', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'pricing',
    label: 'Central Pricing',
    href: '/erp/pricing',
    section: 'core',
    icon: 'tags',
    access: {
      capability: anyOf(
        CAPABILITIES.PRICING_READ,
        CAPABILITIES.PRICING_MANAGE,
        CAPABILITIES.PRICING_APPROVE,
      ),
      allowedScopes: ['ORGANIZATION', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'prescriptions',
    label: 'Rx Review Queue',
    href: '/erp/prescriptions',
    section: 'clinical',
    icon: 'file-heart',
    access: {
      capability: allOf(CAPABILITIES.PRESCRIPTIONS_REVIEW, CAPABILITIES.PRESCRIPTIONS_READ),
      allowedScopes: ['ORGANIZATION', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'orders',
    label: 'Orders',
    href: '/erp/orders',
    section: 'clinical',
    icon: 'shopping-bag',
    access: {
      capability: anyOf(CAPABILITIES.ORDERS_READ_ALL, CAPABILITIES.ORDERS_MANAGE),
      allowedScopes: ['ORGANIZATION', 'LOCATION', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'customers',
    label: 'Customers',
    href: '/erp/customers',
    section: 'clinical',
    icon: 'users',
    access: {
      capability: CAPABILITIES.ORDERS_READ_ALL,
      allowedScopes: ['ORGANIZATION', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'inventory',
    label: 'Inventory & FEFO',
    href: '/erp/inventory',
    section: 'supply',
    icon: 'boxes',
    access: {
      capability: anyOf(
        CAPABILITIES.INVENTORY_READ,
        CAPABILITIES.INVENTORY_RECEIVE,
        CAPABILITIES.INVENTORY_MANAGE,
      ),
      allowedScopes: ['ORGANIZATION', 'LOCATION', 'PARTNER', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'procurement',
    label: 'Procurement',
    href: '/erp/procurement',
    section: 'supply',
    icon: 'package-check',
    access: {
      capability: anyOf(
        CAPABILITIES.PROCUREMENT_READ,
        CAPABILITIES.PROCUREMENT_PO_CREATE,
        CAPABILITIES.PROCUREMENT_RECEIVE,
      ),
      allowedScopes: ['ORGANIZATION', 'LOCATION', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'warehouses',
    label: 'Warehouse Ops',
    href: '/erp/warehouses',
    section: 'fulfillment',
    icon: 'warehouse',
    access: {
      capability: anyOf(
        CAPABILITIES.WAREHOUSE_MANAGE,
        CAPABILITIES.WAREHOUSE_PICK,
        CAPABILITIES.WAREHOUSE_COUNT,
      ),
      allowedScopes: ['LOCATION', 'ORGANIZATION', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'fulfillment',
    label: 'Fulfillment',
    href: '/erp/fulfillment',
    section: 'fulfillment',
    icon: 'clipboard-list',
    access: {
      capability: anyOf(CAPABILITIES.WAREHOUSE_MANAGE, CAPABILITIES.WAREHOUSE_PICK),
      allowedScopes: ['LOCATION', 'ORGANIZATION', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'partners',
    label: 'Partner Pharmacies',
    href: '/erp/partners',
    section: 'fulfillment',
    icon: 'handshake',
    access: {
      capability: anyOf(
        CAPABILITIES.PARTNERS_MANAGE,
        CAPABILITIES.PARTNERS_APPROVE,
        CAPABILITIES.PARTNERS_SETTLE,
      ),
      allowedScopes: ['PARTNER', 'ORGANIZATION', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'logistics',
    label: 'Logistics & Riders',
    href: '/erp/logistics',
    section: 'fulfillment',
    icon: 'truck',
    access: {
      capability: anyOf(
        CAPABILITIES.LOGISTICS_DISPATCH,
        CAPABILITIES.LOGISTICS_DELIVER,
        CAPABILITIES.LOGISTICS_TRACK,
      ),
      allowedScopes: ['LOCATION', 'ORGANIZATION', 'RIDER_ASSIGNED', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'pickup-points',
    label: 'Pickup Points',
    href: '/erp/pickup-points',
    section: 'fulfillment',
    icon: 'map-pin',
    access: {
      capability: anyOf(CAPABILITIES.PICKUP_MANAGE, CAPABILITIES.LOCATIONS_MANAGE),
      allowedScopes: ['LOCATION', 'ORGANIZATION', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'payments',
    label: 'Payments',
    href: '/erp/payments',
    section: 'finance',
    icon: 'credit-card',
    access: {
      capability: anyOf(
        CAPABILITIES.PAYMENTS_MANAGE,
        CAPABILITIES.PAYMENTS_CAPTURE,
        CAPABILITIES.PAYMENTS_REFUND,
      ),
      allowedScopes: ['ORGANIZATION', 'PARTNER', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'refunds',
    label: 'Refunds',
    href: '/erp/refunds',
    section: 'finance',
    icon: 'rotate-ccw',
    access: {
      capability: anyOf(CAPABILITIES.PAYMENTS_REFUND, CAPABILITIES.PAYMENTS_MANAGE),
      allowedScopes: ['ORGANIZATION', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'finance',
    label: 'Finance',
    href: '/erp/finance',
    section: 'finance',
    icon: 'landmark',
    access: {
      capability: anyOf(
        CAPABILITIES.FINANCE_READ,
        CAPABILITIES.FINANCE_JOURNAL_POST,
        CAPABILITIES.FINANCE_COA_MANAGE,
        CAPABILITIES.FINANCE_PERIODS_MANAGE,
      ),
      allowedScopes: ['ORGANIZATION', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'accounting',
    label: 'Accounting Ledger',
    href: '/erp/accounting',
    section: 'finance',
    icon: 'book-open',
    access: {
      capability: anyOf(
        CAPABILITIES.FINANCE_READ,
        CAPABILITIES.FINANCE_JOURNAL_POST,
        CAPABILITIES.FINANCE_COA_MANAGE,
      ),
      allowedScopes: ['ORGANIZATION', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'hr',
    label: 'HR & Payroll',
    href: '/erp/hr',
    section: 'finance',
    icon: 'user-cog',
    access: {
      capability: anyOf(
        CAPABILITIES.HR_MANAGE,
        CAPABILITIES.HR_PAYROLL_MANAGE,
        CAPABILITIES.HR_PAYROLL_APPROVE,
        CAPABILITIES.HR_PAYSLIPS_SELF,
      ),
      allowedScopes: ['SELF', 'ORGANIZATION', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'notifications',
    label: 'Notifications',
    href: '/erp/notifications',
    section: 'admin',
    icon: 'bell',
    access: {
      capability: null,
      allowedScopes: ['SELF', 'ORGANIZATION', 'LOCATION', 'PARTNER', 'RIDER_ASSIGNED', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'reports',
    label: 'Reports',
    href: '/erp/reports',
    section: 'admin',
    icon: 'bar-chart-3',
    access: {
      capability: anyOf(CAPABILITIES.REPORTING_READ, CAPABILITIES.REPORTING_FINANCE_READ),
      allowedScopes: ['ORGANIZATION', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
  {
    id: 'administration',
    label: 'Administration',
    href: '/erp/administration',
    section: 'admin',
    icon: 'shield-check',
    access: {
      capability: anyOf(
        CAPABILITIES.IDENTITY_USERS_READ,
        CAPABILITIES.AUDIT_READ,
        CAPABILITIES.COMPLIANCE_READ,
        CAPABILITIES.ADMIN_SETTINGS_READ,
        CAPABILITIES.OUTBOX_REPLAY,
      ),
      allowedScopes: ['ORGANIZATION', 'GLOBAL_ADMIN'],
      denyCustomerOnly: true,
    },
  },
];

export const CUSTOMER_NAVIGATION_ITEMS: readonly CustomerNavItem[] = [
  {
    id: 'account-overview',
    label: 'Account Overview',
    href: '/account',
    access: {
      capability: CAPABILITIES.CUSTOMERS_SELF,
      allowedScopes: ['SELF'],
    },
  },
  {
    id: 'account-orders',
    label: 'My Orders',
    href: '/account/orders',
    access: {
      capability: allOf(CAPABILITIES.ORDERS_READ, CAPABILITIES.ORDERS_CREATE),
      allowedScopes: ['SELF'],
    },
  },
  {
    id: 'account-prescriptions',
    label: 'My Prescriptions',
    href: '/account/prescriptions',
    access: {
      capability: allOf(CAPABILITIES.PRESCRIPTIONS_READ, CAPABILITIES.PRESCRIPTIONS_UPLOAD),
      allowedScopes: ['SELF'],
    },
  },
  {
    id: 'account-addresses',
    label: 'Saved Addresses',
    href: '/account/addresses',
    access: {
      capability: CAPABILITIES.CUSTOMERS_SELF,
      allowedScopes: ['SELF'],
    },
  },
  {
    id: 'account-settings',
    label: 'Consents & Settings',
    href: '/account/settings',
    access: {
      capability: CAPABILITIES.CUSTOMERS_SELF,
      allowedScopes: ['SELF'],
    },
  },
];

export function filterNavigationForPrincipal(
  principal: VerifiedPrincipal | null | undefined,
): ErpNavItem[] {
  if (!principal) return [];
  if (isVerifiedSuperAdmin(principal)) {
    return [...ERP_NAVIGATION_ITEMS];
  }
  return ERP_NAVIGATION_ITEMS.filter((item) => canAccessPage(principal, item.access));
}

export function getErpNavItemByPath(pathname: string): ErpNavItem | undefined {
  return ERP_NAVIGATION_ITEMS.find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
  );
}
