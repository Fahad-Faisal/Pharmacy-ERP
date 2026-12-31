import { getPublicEnv } from '../config/env';
import {
  ApiClientError,
  type ApiErrorEnvelope,
  type ApiSuccessEnvelope,
} from './errors';
import { canAutoRetryMutation } from './idempotency';
import { camelizeKeys } from './normalize';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface ActiveScopeHeaders {
  organizationId?: string | null;
  locationId?: string | null;
}

export interface ApiRequestOptions<TBody = unknown> {
  method?: HttpMethod;
  body?: TBody;
  query?: Record<string, string | number | boolean | undefined | null>;
  headers?: Record<string, string>;
  idempotencyKey?: string;
  scope?: ActiveScopeHeaders;
  signal?: AbortSignal;
  /** Safe retries apply to GET requests or confirmed non-financial idempotent mutations only. */
  maxRetries?: number;
}

type UnauthorizedListener = (error: ApiClientError) => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

export function subscribeUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function notifyUnauthorized(error: ApiClientError): void {
  for (const listener of unauthorizedListeners) {
    try {
      listener(error);
    } catch {
      // Never break API error propagation on listener errors
    }
  }
}

function generateCorrelationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `cg-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function buildApiUrl(
  baseUrl: string,
  path: string,
  query?: ApiRequestOptions['query'],
): string {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const isRelative = normalizedBase.startsWith('/');
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:3001';

  const url = new URL(
    `${normalizedBase}${normalizedPath}`,
    isRelative ? origin : undefined,
  );

  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '') {
        url.searchParams.set(k, String(v));
      }
    }
  }

  return isRelative ? `${url.pathname}${url.search}` : url.toString();
}

export async function apiRequest<TData, TMeta = null, TBody = unknown>(
  path: string,
  options: ApiRequestOptions<TBody> = {},
): Promise<ApiSuccessEnvelope<TData, TMeta>> {
  const env = getPublicEnv();
  const method = options.method ?? 'GET';
  const correlationId = generateCorrelationId();
  const url = buildApiUrl(env.apiBaseUrl, path, options.query);

  // Automatic retries are strictly gated:
  // - GET: allowed up to maxRetries (default 1)
  // - Non-GET: allowed ONLY if idempotencyKey is set AND endpoint is confirmed non-financial idempotent
  const retriesAllowed =
    method === 'GET'
      ? (options.maxRetries ?? 1)
      : canAutoRetryMutation(path, options.idempotencyKey)
        ? Math.min(options.maxRetries ?? 0, 1)
        : 0;

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Correlation-Id': correlationId,
    'X-CareGrid-Request': '1',
    ...options.headers,
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }
  if (options.scope?.organizationId) {
    headers['X-Organization-Id'] = options.scope.organizationId;
  }
  if (options.scope?.locationId) {
    headers['X-Location-Id'] = options.scope.locationId;
  }

  let attempt = 0;
  while (true) {
    try {
      const response = await fetch(url, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: options.signal,
        credentials: 'same-origin',
        cache: 'no-store',
      });

      const contentType = response.headers.get('content-type') || '';
      const isJson = contentType.includes('application/json');
      const parsed = isJson ? ((await response.json()) as unknown) : null;

      if (!response.ok) {
        const errEnv = parsed as ApiErrorEnvelope | null;
        const apiError = new ApiClientError({
          status: response.status,
          code: errEnv?.error?.code || `HTTP_${response.status}`,
          message:
            errEnv?.error?.message ||
            'The server could not complete your request. Please try again.',
          correlationId: errEnv?.correlationId || correlationId,
          details: errEnv?.error?.details ?? null,
        });

        if (apiError.isUnauthorized) {
          notifyUnauthorized(apiError);
        }

        if (attempt < retriesAllowed && apiError.isRetryable) {
          attempt += 1;
          continue;
        }
        throw apiError;
      }

      const successEnv = parsed as ApiSuccessEnvelope<TData, TMeta> | null;
      if (!successEnv || successEnv.success !== true) {
        throw new ApiClientError({
          status: response.status,
          code: 'INVALID_RESPONSE_ENVELOPE',
          message: 'Received an unexpected response format from the CareGrid API.',
          correlationId,
        });
      }
      return {
        ...successEnv,
        data: camelizeKeys(successEnv.data),
      };
    } catch (err) {
      if (err instanceof ApiClientError) {
        throw err;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
      if (attempt < retriesAllowed) {
        attempt += 1;
        continue;
      }
      throw new ApiClientError({
        status: 0,
        code: 'NETWORK_ERROR',
        message: 'Unable to reach CareGrid servers. Check your connection and try again.',
        correlationId,
      });
    }
  }
}
