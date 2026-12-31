import { describe, expect, it } from 'vitest';
import {
  buildForwardedHeaders,
  validateBffRoute,
  validateCsrfRequest,
} from '../api/bff-allowlist';
import {
  canAutoRetryMutation,
  IdempotencyIntentController,
  isConfirmedIdempotentEndpoint,
  isFinancialNoAutoRetryEndpoint,
} from '../api/idempotency';
import { sanitizeRedirectPath } from '../auth/redirect';
import { camelizeKeys } from '../api/normalize';
import { SENSITIVE_QUERY_OPTIONS } from '../query/query-client';

describe('BFF Allowlist, SSRF & Path Traversal Prevention', () => {
  it('allows verified OpenAPI routes and splits public GET from authenticated POST rules', () => {
    const pubProducts = validateBffRoute(['catalog', 'products'], 'GET');
    expect(pubProducts.ok).toBe(true);
    expect(pubProducts.rule?.isPublic).toBe(true);

    const postProducts = validateBffRoute(['catalog', 'products'], 'POST');
    expect(postProducts.ok).toBe(true);
    expect(postProducts.rule?.isPublic).toBeFalsy();

    const pubCategories = validateBffRoute(['catalog', 'categories'], 'GET');
    expect(pubCategories.ok).toBe(true);
    expect(pubCategories.rule?.isPublic).toBe(true);

    const postCategories = validateBffRoute(['catalog', 'categories'], 'POST');
    expect(postCategories.ok).toBe(true);
    expect(postCategories.rule?.isPublic).toBeFalsy();

    const myRxList = validateBffRoute(['prescriptions'], 'GET');
    expect(myRxList.ok).toBe(true);
    expect(myRxList.rule?.isPublic).toBeFalsy();
    expect(myRxList.rule?.sensitiveCacheNoStore).toBe(true);

    expect(validateBffRoute(['orders'], 'POST').ok).toBe(true);
    expect(validateBffRoute(['prescriptions', 'rx-123', 'review'], 'POST').ok).toBe(true);
    expect(validateBffRoute(['identity', 'users', 'u-1', 'status'], 'PATCH').ok).toBe(true);
  });

  it('normalizes PostgreSQL snake_case response rows to camelCase while preserving exact decimal strings', () => {
    const rawPgRow = {
      id: 'p-1',
      brand_name: 'Napa Extra',
      prescription_classification: 'OTC',
      address_line1: 'House 12, Road 4',
      total_amount: '1250.50',
      documents: [{ id: 'd-1', mime_type: 'application/pdf', file_size_bytes: 2048 }],
    };
    const normalized = camelizeKeys(rawPgRow) as Record<string, unknown>;
    expect(normalized.brandName).toBe('Napa Extra');
    expect(normalized.prescriptionClassification).toBe('OTC');
    expect(normalized.addressLine1).toBe('House 12, Road 4');
    expect(normalized.totalAmount).toBe('1250.50');
    expect((normalized.documents as Array<Record<string, unknown>>)[0]?.mimeType).toBe('application/pdf');
    expect((normalized.documents as Array<Record<string, unknown>>)[0]?.fileSizeBytes).toBe(2048);
  });

  it('blocks path traversal, encoded separators, and SSRF destination smuggling', () => {
    expect(validateBffRoute(['..', 'etc', 'passwd'], 'GET').ok).toBe(false);
    expect(validateBffRoute(['catalog', '%2e%2e', 'admin'], 'GET').ok).toBe(false);
    expect(validateBffRoute(['catalog', 'products%2f..%2fsecret'], 'GET').ok).toBe(false);
    expect(validateBffRoute(['https://evil.example.com', 'steal'], 'GET').ok).toBe(false);
    expect(validateBffRoute(['catalog', 'products\\..\\secret'], 'GET').ok).toBe(false);
  });

  it('rejects unlisted routes and disallowed HTTP methods', () => {
    const unknown = validateBffRoute(['internal', 'debug'], 'GET');
    expect(unknown.ok).toBe(false);
    expect(unknown.status).toBe(404);

    const badMethod = validateBffRoute(['orders'], 'DELETE');
    expect(badMethod.ok).toBe(false);
    expect(badMethod.status).toBe(405);
  });

  it('never forwards raw browser Cookie headers to the backend', () => {
    const incoming = new Headers({
      cookie: 'sb-access-token=secret; session=abc',
      'content-type': 'application/json',
      'x-correlation-id': 'corr-123',
      'idempotency-key': 'idem-456',
      'x-organization-id': 'org-1',
      'x-injected-header': 'should-not-forward',
    });

    const forwarded = buildForwardedHeaders(incoming, 'verified-jwt-token', 'fallback-corr');
    expect(forwarded.cookie).toBeUndefined();
    expect(forwarded['x-injected-header']).toBeUndefined();
    expect(forwarded.authorization).toBe('Bearer verified-jwt-token');
    expect(forwarded['x-correlation-id']).toBe('corr-123');
    expect(forwarded['idempotency-key']).toBe('idem-456');
  });
});

describe('BFF CSRF Validation', () => {
  it('allows safe GET requests without CSRF header', () => {
    expect(
      validateCsrfRequest({
        method: 'GET',
        host: 'caregrid.bd',
        origin: null,
        referer: null,
        csrfHeader: null,
      }).ok,
    ).toBe(true);
  });

  it('rejects unsafe POST requests missing X-CareGrid-Request header or from cross-origin', () => {
    expect(
      validateCsrfRequest({
        method: 'POST',
        host: 'caregrid.bd',
        origin: 'https://caregrid.bd',
        referer: null,
        csrfHeader: null,
      }).ok,
    ).toBe(false);

    expect(
      validateCsrfRequest({
        method: 'POST',
        host: 'caregrid.bd',
        origin: 'https://attacker.example',
        referer: null,
        csrfHeader: '1',
      }).ok,
    ).toBe(false);

    expect(
      validateCsrfRequest({
        method: 'POST',
        host: 'caregrid.bd',
        origin: 'https://caregrid.bd',
        referer: null,
        csrfHeader: '1',
      }).ok,
    ).toBe(true);
  });
});

describe('Open-Redirect Protection', () => {
  it('blocks external, protocol-relative, backslash, and auth-loop redirect targets', () => {
    expect(sanitizeRedirectPath('https://evil.com/phish')).toBe('/account');
    expect(sanitizeRedirectPath('//evil.com/phish')).toBe('/account');
    expect(sanitizeRedirectPath('/\\evil.com')).toBe('/account');
    expect(sanitizeRedirectPath('/login?next=/erp/dashboard')).toBe('/account');
    expect(sanitizeRedirectPath('/api/bff/orders')).toBe('/account');
  });

  it('allows valid internal application routes', () => {
    expect(sanitizeRedirectPath('/erp/inventory?expiringWithinDays=30')).toBe(
      '/erp/inventory?expiringWithinDays=30',
    );
    expect(sanitizeRedirectPath('/account/orders/ord-1')).toBe('/account/orders/ord-1');
  });
});

describe('Per-Intent Idempotency Lifecycle & Retry Safety', () => {
  it('reuses identical key on retries of unchanged payload and mints fresh key on edit/success/rejection', () => {
    let seq = 0;
    const ctrl = new IdempotencyIntentController(() => `key-${++seq}`);
    const payloadA = { orderId: 'ord-1', lines: [{ productId: 'p1', quantity: '2' }] };

    const k1 = ctrl.getKeyForPayload(payloadA);
    expect(k1).toBe('key-1');

    // Uncertain timeout/5xx retry MUST reuse identical key
    ctrl.preserveForUncertainOutcome();
    expect(ctrl.getKeyForPayload(payloadA)).toBe('key-1');

    // Editing payload MUST mint a new key
    const k2 = ctrl.getKeyForPayload({ orderId: 'ord-1', lines: [{ productId: 'p1', quantity: '3' }] });
    expect(k2).toBe('key-2');

    // Confirmed 2xx success resets so next separate operation gets a fresh key
    ctrl.markSucceeded();
    expect(ctrl.getKeyForPayload(payloadA)).toBe('key-3');

    // Terminal 400/422 rejection resets so corrected submission gets a fresh key
    ctrl.markTerminalRejection();
    expect(ctrl.getKeyForPayload(payloadA)).toBe('key-4');
  });

  it('never permits automatic HTTP retries on financial/payment mutations', () => {
    expect(isConfirmedIdempotentEndpoint('/payments/intents')).toBe(true);
    expect(isFinancialNoAutoRetryEndpoint('/payments/intents')).toBe(true);
    expect(canAutoRetryMutation('/payments/intents', 'idem-1')).toBe(false);
    expect(canAutoRetryMutation('/payments/refunds', 'idem-2')).toBe(false);
    expect(canAutoRetryMutation('/finance/journals', 'idem-3')).toBe(false);
    // Confirmed non-financial idempotent route with key is allowed
    expect(canAutoRetryMutation('/orders', 'idem-4')).toBe(true);
    // Without key, even confirmed route cannot auto-retry
    expect(canAutoRetryMutation('/orders', undefined)).toBe(false);
  });
});

describe('Sensitive-Data Query Cache Policy', () => {
  it('enforces zero staleTime, zero gcTime, and zero auto-retry for sensitive/PHI queries', () => {
    expect(SENSITIVE_QUERY_OPTIONS.staleTime).toBe(0);
    expect(SENSITIVE_QUERY_OPTIONS.gcTime).toBe(0);
    expect(SENSITIVE_QUERY_OPTIONS.retry).toBe(false);
  });
});
