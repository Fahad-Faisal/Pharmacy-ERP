/**
 * Per-intent Idempotency-Key lifecycle manager.
 *
 * Rules (FRONTEND_API_INTEGRATION.md §4.1):
 * 1. One UUID key per distinct user submission intent.
 * 2. Retries of the SAME submission with an UNCHANGED payload MUST reuse the identical key.
 * 3. Uncertain outcomes (network timeout, 502/503/504) MUST NOT mint a new key.
 * 4. Mint a new key ONLY when:
 *    - payload changes (canonical fingerprint differs), OR
 *    - previous attempt succeeded (2xx) and user starts a new operation, OR
 *    - previous attempt failed with terminal 400/422 validation rejection and user edits/resubmits.
 * 5. Automatic mutation retries are ONLY allowed for contractually confirmed idempotent
 *    non-financial endpoints — payment/refund/journal mutations NEVER auto-retry blindly.
 */

export const CONFIRMED_IDEMPOTENT_ENDPOINTS: readonly RegExp[] = [
  /^\/inventory\/receipts$/,
  /^\/procurement\/purchase-orders$/,
  /^\/procurement\/grns$/,
  /^\/orders$/,
  /^\/orders\/[^/]+\/confirm-availability$/,
  /^\/payments\/intents$/,
  /^\/payments\/intents\/[^/]+\/capture$/,
  /^\/payments\/refunds$/,
  /^\/partners\/settlements\/generate$/,
  /^\/finance\/journals$/,
];

/**
 * High-risk financial endpoints that MUST NEVER be automatically retried by HTTP transport
 * (even with an Idempotency-Key, retries must be explicit user-confirmed retries reusing the same key).
 */
export const NO_AUTO_RETRY_FINANCIAL_ENDPOINTS: readonly RegExp[] = [
  /^\/payments\//,
  /^\/finance\/journals/,
  /^\/partners\/settlements\//,
];

export function isConfirmedIdempotentEndpoint(path: string): boolean {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return CONFIRMED_IDEMPOTENT_ENDPOINTS.some((pattern) => pattern.test(normalized));
}

export function isFinancialNoAutoRetryEndpoint(path: string): boolean {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return NO_AUTO_RETRY_FINANCIAL_ENDPOINTS.some((pattern) => pattern.test(normalized));
}

export function canAutoRetryMutation(path: string, idempotencyKey?: string): boolean {
  if (!idempotencyKey) return false;
  if (isFinancialNoAutoRetryEndpoint(path)) return false;
  return isConfirmedIdempotentEndpoint(path);
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

function defaultKeyGenerator(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export class IdempotencyIntentController {
  private currentKey: string | null = null;
  private currentFingerprint: string | null = null;
  private readonly generateKey: () => string;

  constructor(generateKey: () => string = defaultKeyGenerator) {
    this.generateKey = generateKey;
  }

  /**
   * Returns the active Idempotency-Key for the given payload.
   * Reuses the exact same key while payload fingerprint is unchanged.
   * Mints a fresh key only when no key exists or the payload was edited.
   */
  getKeyForPayload(payload: unknown): string {
    const fingerprint = stableStringify(payload);
    if (this.currentKey && this.currentFingerprint === fingerprint) {
      return this.currentKey;
    }
    this.currentKey = this.generateKey();
    this.currentFingerprint = fingerprint;
    return this.currentKey;
  }

  /**
   * Call ONLY after a confirmed 2xx response so the next user action gets a new key.
   */
  markSucceeded(): void {
    this.currentKey = null;
    this.currentFingerprint = null;
  }

  /**
   * Call ONLY after a terminal 400/422 business/validation rejection so a corrected
   * submission gets a fresh key. NEVER call on network errors or 5xx/timeout!
   */
  markTerminalRejection(): void {
    this.currentKey = null;
    this.currentFingerprint = null;
  }

  /**
   * Explicitly records an uncertain transport/5xx failure — preserves the exact key
   * for safe manual retry.
   */
  preserveForUncertainOutcome(): string | null {
    return this.currentKey;
  }

  getActiveKey(): string | null {
    return this.currentKey;
  }
}
