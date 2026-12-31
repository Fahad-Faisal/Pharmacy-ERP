/**
 * Strict Next.js BFF Route Allowlist, Path Sanitizer, CSRF Guard & Header Policy.
 *
 * Prevents SSRF, open-proxy forwarding, path traversal, double-encoded separator attacks,
 * raw browser Cookie forwarding, and CSRF on unsafe HTTP methods.
 *
 * Every entry corresponds strictly to a verified route in openapi.generated.json.
 */

export type AllowedHttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';

interface AllowlistRule {
  readonly methods: readonly AllowedHttpMethod[];
  readonly pattern: RegExp;
  readonly isPublic?: boolean;
  readonly sensitiveCacheNoStore?: boolean;
  readonly maxBodyBytes?: number;
}

const UUID_OR_ID = '[A-Za-z0-9_-]{1,64}';
const DEFAULT_MAX_BODY_BYTES = 1 * 1024 * 1024; // 1 MB
const PRESCRIPTION_UPLOAD_MAX_BYTES = 14 * 1024 * 1024; // ~10 MB raw file in base64 JSON

export const BFF_ROUTE_ALLOWLIST: readonly AllowlistRule[] = [
  // Health & Signed storage
  { methods: ['GET'], pattern: /^\/health(\/(live|ready))?$/, isPublic: true },
  { methods: ['GET'], pattern: /^\/storage\/signed$/, isPublic: true, sensitiveCacheNoStore: true },

  // Audit
  { methods: ['GET'], pattern: /^\/audit\/logs$/, sensitiveCacheNoStore: true },

  // Identity & RBAC
  { methods: ['POST'], pattern: /^\/identity\/register\/customer$/, isPublic: true, sensitiveCacheNoStore: true },
  { methods: ['GET', 'PATCH'], pattern: /^\/identity\/me$/, sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/identity\/users$/, sensitiveCacheNoStore: true },
  { methods: ['GET', 'PATCH'], pattern: new RegExp(`^/identity/users/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/identity/users/${UUID_OR_ID}/roles$`), sensitiveCacheNoStore: true },
  { methods: ['DELETE'], pattern: new RegExp(`^/identity/users/${UUID_OR_ID}/roles/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['PATCH'], pattern: new RegExp(`^/identity/users/${UUID_OR_ID}/status$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/identity\/roles$/, sensitiveCacheNoStore: true },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/identity/roles/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['GET'], pattern: /^\/identity\/permissions$/, sensitiveCacheNoStore: true },
  { methods: ['GET'], pattern: /^\/identity\/security-events$/, sensitiveCacheNoStore: true },

  // Organizations & Locations
  { methods: ['GET', 'POST'], pattern: /^\/organizations$/ },
  { methods: ['GET'], pattern: /^\/organizations\/regions$/, isPublic: true },
  { methods: ['POST'], pattern: /^\/organizations\/regions$/ },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/organizations/regions/${UUID_OR_ID}$`) },
  { methods: ['GET', 'POST'], pattern: /^\/organizations\/locations$/ },
  { methods: ['GET', 'PATCH', 'DELETE'], pattern: new RegExp(`^/organizations/locations/${UUID_OR_ID}$`) },
  { methods: ['GET', 'POST'], pattern: /^\/organizations\/delivery-zones$/ },
  { methods: ['GET'], pattern: /^\/organizations\/delivery-zones\/match$/, isPublic: true },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/organizations/delivery-zones/${UUID_OR_ID}$`) },
  { methods: ['GET', 'PATCH', 'DELETE'], pattern: new RegExp(`^/organizations/${UUID_OR_ID}$`) },

  // Catalog (strictly separate public GET from authenticated POST)
  { methods: ['GET', 'POST'], pattern: /^\/catalog\/generics$/ },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/catalog/generics/${UUID_OR_ID}$`) },
  { methods: ['GET', 'POST'], pattern: /^\/catalog\/manufacturers$/ },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/catalog/manufacturers/${UUID_OR_ID}$`) },
  { methods: ['GET'], pattern: /^\/catalog\/categories$/, isPublic: true },
  { methods: ['POST'], pattern: /^\/catalog\/categories$/ },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/catalog/categories/${UUID_OR_ID}$`) },
  { methods: ['GET'], pattern: /^\/catalog\/products$/, isPublic: true },
  { methods: ['POST'], pattern: /^\/catalog\/products$/ },
  { methods: ['GET'], pattern: new RegExp(`^/catalog/products/${UUID_OR_ID}$`), isPublic: true },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/catalog/products/${UUID_OR_ID}$`) },
  { methods: ['POST'], pattern: /^\/catalog\/substitutions$/ },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/catalog/substitutions/${UUID_OR_ID}$`) },
  { methods: ['GET'], pattern: new RegExp(`^/catalog/products/${UUID_OR_ID}/substitutions$`) },

  // Pricing
  { methods: ['GET', 'POST'], pattern: /^\/pricing\/price-lists$/ },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/pricing/price-lists/${UUID_OR_ID}$`) },
  { methods: ['GET'], pattern: /^\/pricing\/revisions$/ },
  { methods: ['POST'], pattern: new RegExp(`^/pricing/revisions/${UUID_OR_ID}/reject$`) },
  { methods: ['POST'], pattern: /^\/pricing\/prices$/ },
  { methods: ['POST'], pattern: new RegExp(`^/pricing/prices/${UUID_OR_ID}/approve$`) },
  { methods: ['GET'], pattern: new RegExp(`^/pricing/products/${UUID_OR_ID}/history$`) },
  { methods: ['GET', 'POST'], pattern: /^\/pricing\/partner-rules$/ },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/pricing/partner-rules/${UUID_OR_ID}$`) },
  { methods: ['GET', 'POST'], pattern: /^\/pricing\/promotions$/ },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/pricing/promotions/${UUID_OR_ID}$`) },
  { methods: ['POST'], pattern: /^\/pricing\/calculate$/, isPublic: true },

  // Inventory
  { methods: ['GET'], pattern: /^\/inventory$/, sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/inventory\/bins$/, sensitiveCacheNoStore: true },
  { methods: ['GET'], pattern: /^\/inventory\/batches$/, sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: /^\/inventory\/receipts$/ },
  { methods: ['GET', 'POST'], pattern: /^\/inventory\/reservations$/, sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: /^\/inventory\/reservations\/release-expired$/ },
  { methods: ['POST'], pattern: new RegExp(`^/inventory/reservations/${UUID_OR_ID}/release$`) },
  { methods: ['GET', 'POST'], pattern: /^\/inventory\/adjustments$/, sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/inventory/adjustments/${UUID_OR_ID}/approve$`) },
  { methods: ['POST'], pattern: new RegExp(`^/inventory/adjustments/${UUID_OR_ID}/reject$`) },
  { methods: ['POST'], pattern: new RegExp(`^/inventory/batches/${UUID_OR_ID}/quarantine$`) },
  { methods: ['GET', 'POST'], pattern: /^\/inventory\/transfers$/, sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/inventory/transfers/${UUID_OR_ID}/receive$`) },
  { methods: ['GET'], pattern: /^\/inventory\/ledger$/, sensitiveCacheNoStore: true },
  { methods: ['GET'], pattern: new RegExp(`^/inventory/balances/${UUID_OR_ID}/reconcile$`), sensitiveCacheNoStore: true },

  // Procurement
  { methods: ['GET', 'POST'], pattern: /^\/procurement\/suppliers$/ },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/procurement/suppliers/${UUID_OR_ID}$`) },
  { methods: ['GET', 'POST'], pattern: new RegExp(`^/procurement/suppliers/${UUID_OR_ID}/contacts$`) },
  { methods: ['DELETE'], pattern: new RegExp(`^/procurement/suppliers/${UUID_OR_ID}/contacts/${UUID_OR_ID}$`) },
  { methods: ['GET', 'POST'], pattern: new RegExp(`^/procurement/suppliers/${UUID_OR_ID}/products$`) },
  { methods: ['DELETE'], pattern: new RegExp(`^/procurement/suppliers/${UUID_OR_ID}/products/${UUID_OR_ID}$`) },
  { methods: ['GET', 'POST'], pattern: /^\/procurement\/requisitions$/ },
  { methods: ['POST'], pattern: new RegExp(`^/procurement/requisitions/${UUID_OR_ID}/approve$`) },
  { methods: ['POST'], pattern: new RegExp(`^/procurement/requisitions/${UUID_OR_ID}/reject$`) },
  { methods: ['GET', 'POST'], pattern: /^\/procurement\/purchase-orders$/ },
  { methods: ['GET', 'PATCH', 'DELETE'], pattern: new RegExp(`^/procurement/purchase-orders/${UUID_OR_ID}$`) },
  { methods: ['POST'], pattern: new RegExp(`^/procurement/purchase-orders/${UUID_OR_ID}/approve$`) },
  { methods: ['POST'], pattern: new RegExp(`^/procurement/purchase-orders/${UUID_OR_ID}/reject$`) },
  { methods: ['GET', 'POST'], pattern: /^\/procurement\/grns$/ },
  { methods: ['GET'], pattern: new RegExp(`^/procurement/grns/${UUID_OR_ID}$`) },
  { methods: ['GET', 'POST'], pattern: /^\/procurement\/invoices$/ },
  { methods: ['POST'], pattern: new RegExp(`^/procurement/invoices/${UUID_OR_ID}/payments$`) },
  { methods: ['GET', 'POST'], pattern: /^\/procurement\/supplier-returns$/ },
  { methods: ['POST'], pattern: new RegExp(`^/procurement/supplier-returns/${UUID_OR_ID}/approve$`) },

  // Customers (SELF PII + non-clinical staff directory)
  { methods: ['GET'], pattern: /^\/customers$/, sensitiveCacheNoStore: true },
  { methods: ['GET'], pattern: new RegExp(`^/customers/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['PATCH'], pattern: new RegExp(`^/customers/${UUID_OR_ID}/status$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'PATCH'], pattern: /^\/customers\/me\/profile$/, sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/customers\/me\/patients$/, sensitiveCacheNoStore: true },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/customers/me/patients/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/customers\/me\/addresses$/, sensitiveCacheNoStore: true },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/customers/me/addresses/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/customers\/me\/consents$/, sensitiveCacheNoStore: true },

  // Prescriptions (Clinical / PHI)
  {
    methods: ['GET'],
    pattern: /^\/prescriptions$/,
    sensitiveCacheNoStore: true,
  },
  {
    methods: ['POST'],
    pattern: /^\/prescriptions$/,
    sensitiveCacheNoStore: true,
    maxBodyBytes: PRESCRIPTION_UPLOAD_MAX_BYTES,
  },
  { methods: ['GET'], pattern: /^\/prescriptions\/queue$/, sensitiveCacheNoStore: true },
  { methods: ['GET', 'DELETE'], pattern: new RegExp(`^/prescriptions/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  {
    methods: ['POST'],
    pattern: new RegExp(`^/prescriptions/${UUID_OR_ID}/resubmit$`),
    sensitiveCacheNoStore: true,
    maxBodyBytes: PRESCRIPTION_UPLOAD_MAX_BYTES,
  },
  {
    methods: ['GET'],
    pattern: new RegExp(`^/prescriptions/${UUID_OR_ID}/documents/${UUID_OR_ID}/signed-url$`),
    sensitiveCacheNoStore: true,
  },
  { methods: ['POST'], pattern: new RegExp(`^/prescriptions/${UUID_OR_ID}/review$`), sensitiveCacheNoStore: true },

  // Orders
  { methods: ['GET', 'POST'], pattern: /^\/orders$/, sensitiveCacheNoStore: true },
  { methods: ['GET'], pattern: /^\/orders\/returns$/, sensitiveCacheNoStore: true },
  { methods: ['GET'], pattern: new RegExp(`^/orders/returns/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/orders/returns/${UUID_OR_ID}/approve$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/orders/returns/${UUID_OR_ID}/reject$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/orders/returns/${UUID_OR_ID}/receive-restock$`), sensitiveCacheNoStore: true },
  { methods: ['GET'], pattern: new RegExp(`^/orders/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/orders/${UUID_OR_ID}/attach-prescription$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/orders/${UUID_OR_ID}/confirm-availability$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/orders/${UUID_OR_ID}/availability-decision$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/orders/${UUID_OR_ID}/cancel$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/orders/${UUID_OR_ID}/returns$`), sensitiveCacheNoStore: true },

  // Payments (Financial)
  { methods: ['GET'], pattern: /^\/payments\/gateways\/status$/, sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/payments\/intents$/, sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/payments/intents/${UUID_OR_ID}/capture$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/payments/intents/${UUID_OR_ID}/cancel$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/payments\/refunds$/, sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/payments/refunds/${UUID_OR_ID}/approve$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/payments/refunds/${UUID_OR_ID}/reject$`), sensitiveCacheNoStore: true },

  // Partners
  { methods: ['GET', 'POST'], pattern: /^\/partners$/ },
  { methods: ['GET', 'POST'], pattern: /^\/partners\/agreements$/ },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/partners/agreements/${UUID_OR_ID}$`) },
  { methods: ['GET', 'POST'], pattern: /^\/partners\/commission-rules$/ },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/partners/commission-rules/${UUID_OR_ID}$`) },
  { methods: ['GET'], pattern: /^\/partners\/settlements$/, sensitiveCacheNoStore: true },
  { methods: ['GET'], pattern: new RegExp(`^/partners/settlements/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: /^\/partners\/settlements\/generate$/, sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/partners/settlements/${UUID_OR_ID}/approve$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/partners/settlements/${UUID_OR_ID}/mark-paid$`), sensitiveCacheNoStore: true },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/partners/${UUID_OR_ID}$`) },
  { methods: ['POST'], pattern: new RegExp(`^/partners/${UUID_OR_ID}/approve$`) },
  { methods: ['POST'], pattern: new RegExp(`^/partners/${UUID_OR_ID}/reject$`) },

  // Warehouse Ops
  { methods: ['GET', 'POST'], pattern: /^\/warehouse-ops\/tasks$/ },
  { methods: ['PATCH'], pattern: new RegExp(`^/warehouse-ops/tasks/${UUID_OR_ID}$`) },
  { methods: ['GET'], pattern: /^\/warehouse-ops\/fulfillments$/ },
  { methods: ['POST'], pattern: new RegExp(`^/warehouse-ops/fulfillments/${UUID_OR_ID}/pick-and-pack$`) },
  { methods: ['GET', 'POST'], pattern: /^\/warehouse-ops\/cycle-counts$/ },
  { methods: ['GET'], pattern: new RegExp(`^/warehouse-ops/cycle-counts/${UUID_OR_ID}$`) },
  { methods: ['POST'], pattern: new RegExp(`^/warehouse-ops/cycle-counts/${UUID_OR_ID}/reconcile$`) },

  // Logistics
  { methods: ['GET', 'POST'], pattern: /^\/logistics\/riders$/ },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/logistics/riders/${UUID_OR_ID}$`) },
  { methods: ['GET', 'POST'], pattern: /^\/logistics\/assignments$/ },
  { methods: ['GET'], pattern: new RegExp(`^/logistics/assignments/${UUID_OR_ID}$`) },
  { methods: ['POST'], pattern: new RegExp(`^/logistics/assignments/${UUID_OR_ID}/picked-up$`) },
  { methods: ['POST'], pattern: new RegExp(`^/logistics/assignments/${UUID_OR_ID}/reassign$`) },
  { methods: ['POST'], pattern: new RegExp(`^/logistics/assignments/${UUID_OR_ID}/out-for-delivery$`) },
  { methods: ['POST'], pattern: new RegExp(`^/logistics/assignments/${UUID_OR_ID}/location$`), sensitiveCacheNoStore: true },
  { methods: ['GET'], pattern: new RegExp(`^/logistics/assignments/${UUID_OR_ID}/tracking$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/logistics/assignments/${UUID_OR_ID}/complete$`) },
  { methods: ['POST'], pattern: new RegExp(`^/logistics/assignments/${UUID_OR_ID}/fail$`) },

  // Pickup Points
  { methods: ['GET'], pattern: /^\/pickup-points$/ },
  { methods: ['POST'], pattern: /^\/pickup-points\/configure$/ },
  { methods: ['GET'], pattern: /^\/pickup-points\/nearby$/, isPublic: true },
  { methods: ['GET'], pattern: /^\/pickup-points\/assignments$/ },
  { methods: ['POST'], pattern: new RegExp(`^/pickup-points/assignments/${UUID_OR_ID}/arrive$`) },
  { methods: ['POST'], pattern: new RegExp(`^/pickup-points/assignments/${UUID_OR_ID}/handover$`) },
  { methods: ['POST'], pattern: new RegExp(`^/pickup-points/assignments/${UUID_OR_ID}/return-expired$`) },

  // Finance (Financial)
  { methods: ['GET', 'POST'], pattern: /^\/finance\/accounts$/, sensitiveCacheNoStore: true },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/finance/accounts/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/finance\/fiscal-periods$/, sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/finance/fiscal-periods/${UUID_OR_ID}/close$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/finance\/journals$/, sensitiveCacheNoStore: true },
  { methods: ['GET'], pattern: new RegExp(`^/finance/journals/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/finance/journals/${UUID_OR_ID}/reverse$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/finance\/expenses$/, sensitiveCacheNoStore: true },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/finance/expenses/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['GET'], pattern: /^\/finance\/reports\/(trial-balance|profit-and-loss|balance-sheet)$/, sensitiveCacheNoStore: true },

  // HR (Confidential PII)
  { methods: ['GET', 'POST'], pattern: /^\/hr\/departments$/, sensitiveCacheNoStore: true },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/hr/departments/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/hr\/positions$/, sensitiveCacheNoStore: true },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/hr/positions/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/hr\/shifts$/, sensitiveCacheNoStore: true },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/hr/shifts/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/hr\/rosters$/, sensitiveCacheNoStore: true },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/hr/rosters/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/hr\/employees$/, sensitiveCacheNoStore: true },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/hr/employees/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/hr\/payroll\/components$/, sensitiveCacheNoStore: true },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/hr/payroll/components/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/hr\/leave-types$/, sensitiveCacheNoStore: true },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/hr/leave-types/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/hr\/leave-requests$/, sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/hr/leave-requests/${UUID_OR_ID}/approve$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/hr/leave-requests/${UUID_OR_ID}/reject$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/hr/leave-requests/${UUID_OR_ID}/cancel$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/hr\/attendance$/, sensitiveCacheNoStore: true },
  { methods: ['PATCH'], pattern: new RegExp(`^/hr/attendance/${UUID_OR_ID}/checkout$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/hr\/payroll\/runs$/, sensitiveCacheNoStore: true },
  { methods: ['GET'], pattern: new RegExp(`^/hr/payroll/runs/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/hr/payroll/runs/${UUID_OR_ID}/approve$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/hr/payroll/runs/${UUID_OR_ID}/mark-paid$`), sensitiveCacheNoStore: true },
  { methods: ['GET'], pattern: /^\/hr\/me\/payslips$/, sensitiveCacheNoStore: true },

  // Notifications
  { methods: ['GET'], pattern: /^\/notifications\/providers\/status$/, sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: /^\/notifications\/dispatch$/, sensitiveCacheNoStore: true },
  { methods: ['GET'], pattern: /^\/notifications\/me$/, sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: /^\/notifications\/read-all$/, sensitiveCacheNoStore: true },
  { methods: ['DELETE'], pattern: new RegExp(`^/notifications/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/notifications/${UUID_OR_ID}/read$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/notifications\/preferences$/, sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/notifications\/templates$/, sensitiveCacheNoStore: true },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/notifications/templates/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },

  // Reporting
  {
    methods: ['GET'],
    pattern: /^\/reporting\/(sales|inventory-valuation|expiring-stock|accounts-payable|delivery-performance)$/,
    sensitiveCacheNoStore: true,
  },

  // Administration & Compliance
  { methods: ['GET', 'POST'], pattern: /^\/administration\/compliance\/licenses$/, sensitiveCacheNoStore: true },
  { methods: ['GET'], pattern: /^\/administration\/compliance\/licenses\/expiring$/, sensitiveCacheNoStore: true },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/administration/compliance/licenses/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/administration\/compliance\/recalls$/, sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/administration/compliance/recalls/${UUID_OR_ID}/resolve$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/administration\/approval-policies$/, sensitiveCacheNoStore: true },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/administration/approval-policies/${UUID_OR_ID}$`), sensitiveCacheNoStore: true },
  { methods: ['GET', 'POST'], pattern: /^\/administration\/settings$/, sensitiveCacheNoStore: true },
  { methods: ['PATCH', 'DELETE'], pattern: new RegExp(`^/administration/settings/[A-Za-z0-9._-]{1,120}$`), sensitiveCacheNoStore: true },
  { methods: ['GET'], pattern: /^\/administration\/outbox\/deliveries$/, sensitiveCacheNoStore: true },
  { methods: ['POST'], pattern: new RegExp(`^/administration/outbox/deliveries/${UUID_OR_ID}/replay$`), sensitiveCacheNoStore: true },
];

export const FORWARDED_REQUEST_HEADERS = [
  'accept',
  'content-type',
  'x-correlation-id',
  'idempotency-key',
  'x-organization-id',
  'x-location-id',
] as const;

export const FORWARDED_RESPONSE_HEADERS = [
  'content-type',
  'x-correlation-id',
  'retry-after',
] as const;

export interface PathValidationResult {
  ok: boolean;
  normalizedPath?: string;
  rule?: AllowlistRule;
  status?: number;
  code?: string;
  message?: string;
}

/**
 * Validates raw path segments against traversal, encoded separators, SSRF schemes,
 * and the strict OpenAPI allowlist + HTTP method policy.
 */
export function validateBffRoute(
  rawSegments: readonly string[],
  method: string,
): PathValidationResult {
  if (!rawSegments || rawSegments.length === 0) {
    return {
      ok: false,
      status: 400,
      code: 'BFF_EMPTY_PATH',
      message: 'API path is required.',
    };
  }

  for (const segment of rawSegments) {
    if (!segment || segment === '.' || segment === '..') {
      return {
        ok: false,
        status: 400,
        code: 'BFF_INVALID_PATH_SEGMENT',
        message: 'Path traversal segments are not permitted.',
      };
    }
    // Reject encoded dots, slashes, backslashes, null bytes, or URL schemes
    if (
      /[\\/\0:@?#]/.test(segment) ||
      /%2e|%2f|%5c|%00/i.test(segment) ||
      /^https?/i.test(segment) && segment.includes(':')
    ) {
      return {
        ok: false,
        status: 400,
        code: 'BFF_FORBIDDEN_CHARACTER',
        message: 'Ambiguous or encoded path characters are rejected.',
      };
    }
  }

  const normalizedPath = `/${rawSegments.join('/')}`;
  const upperMethod = method.toUpperCase() as AllowedHttpMethod;

  const matchingRules = BFF_ROUTE_ALLOWLIST.filter((r) => r.pattern.test(normalizedPath));
  if (matchingRules.length === 0) {
    return {
      ok: false,
      status: 404,
      code: 'BFF_ROUTE_NOT_ALLOWED',
      message: 'Requested API route is not available in the verified backend contract.',
    };
  }

  const matchingRule = matchingRules.find((r) => r.methods.includes(upperMethod));
  if (!matchingRule) {
    return {
      ok: false,
      status: 405,
      code: 'BFF_METHOD_NOT_ALLOWED',
      message: `HTTP method ${upperMethod} is not permitted on this endpoint.`,
    };
  }

  return {
    ok: true,
    normalizedPath,
    rule: matchingRule,
  };
}

export function getMaxBodyBytesForRule(rule?: AllowlistRule): number {
  return rule?.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
}

/**
 * Validates CSRF protection on unsafe HTTP methods (POST, PUT, PATCH, DELETE).
 * Requires BOTH:
 * 1. Custom anti-CSRF header `X-CareGrid-Request: 1`
 * 2. Same-origin `Origin` (or `Referer`) matching request `Host` when present
 */
export function validateCsrfRequest(params: {
  method: string;
  host: string | null;
  origin: string | null;
  referer: string | null;
  csrfHeader: string | null;
}): { ok: boolean; message?: string } {
  const upper = params.method.toUpperCase();
  if (upper === 'GET' || upper === 'HEAD' || upper === 'OPTIONS') {
    return { ok: true };
  }

  if (params.csrfHeader !== '1') {
    return {
      ok: false,
      message: 'Missing required anti-CSRF header (X-CareGrid-Request).',
    };
  }

  const expectedHost = params.host?.toLowerCase().trim();
  if (!expectedHost) {
    return { ok: false, message: 'Missing Host header.' };
  }

  if (params.origin) {
    try {
      const originHost = new URL(params.origin).host.toLowerCase();
      if (originHost !== expectedHost) {
        return { ok: false, message: 'Cross-origin mutating request rejected.' };
      }
    } catch {
      return { ok: false, message: 'Malformed Origin header rejected.' };
    }
  } else if (params.referer) {
    try {
      const refHost = new URL(params.referer).host.toLowerCase();
      if (refHost !== expectedHost) {
        return { ok: false, message: 'Cross-origin Referer rejected.' };
      }
    } catch {
      return { ok: false, message: 'Malformed Referer header rejected.' };
    }
  }

  return { ok: true };
}

/**
 * Picks ONLY approved non-cookie headers for server-to-server forwarding.
 * Raw browser Cookie headers are NEVER forwarded to the backend.
 */
export function buildForwardedHeaders(
  incomingHeaders: Headers,
  accessToken: string | null,
  correlationId: string,
): Record<string, string> {
  const forwarded: Record<string, string> = {
    accept: 'application/json',
    'x-correlation-id': incomingHeaders.get('x-correlation-id') || correlationId,
  };

  for (const key of FORWARDED_REQUEST_HEADERS) {
    const val = incomingHeaders.get(key);
    if (val) {
      forwarded[key] = val;
    }
  }

  if (accessToken) {
    forwarded.authorization = `Bearer ${accessToken}`;
  }

  return forwarded;
}
