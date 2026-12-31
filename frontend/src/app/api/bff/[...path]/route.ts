import { NextResponse, type NextRequest } from 'next/server';
import {
  buildForwardedHeaders,
  FORWARDED_RESPONSE_HEADERS,
  getMaxBodyBytesForRule,
  validateBffRoute,
  validateCsrfRequest,
} from '@/lib/api/bff-allowlist';
import { getVerifiedServerAccessToken } from '@/lib/auth/supabase-server';
import { getServerEnv } from '@/lib/config/server-env';

const UPSTREAM_TIMEOUT_MS = 15_000;

function jsonError(
  status: number,
  code: string,
  message: string,
  correlationId: string,
): NextResponse {
  return NextResponse.json(
    {
      success: false,
      error: {
        code,
        message,
        details: null,
      },
      correlationId,
    },
    {
      status,
      headers: {
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Correlation-Id': correlationId,
      },
    },
  );
}

async function handleBffProxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<NextResponse> {
  const correlationId = request.headers.get('x-correlation-id') || crypto.randomUUID();
  const { path: rawSegments } = await context.params;

  // 1. Validate path against traversal, SSRF, and strict OpenAPI allowlist
  const routeCheck = validateBffRoute(rawSegments, request.method);
  if (!routeCheck.ok || !routeCheck.normalizedPath) {
    return jsonError(
      routeCheck.status ?? 400,
      routeCheck.code ?? 'BFF_INVALID_REQUEST',
      routeCheck.message ?? 'Invalid API route.',
      correlationId,
    );
  }

  // 2. Enforce CSRF protection on all unsafe methods
  const csrfCheck = validateCsrfRequest({
    method: request.method,
    host: request.headers.get('host'),
    origin: request.headers.get('origin'),
    referer: request.headers.get('referer'),
    csrfHeader: request.headers.get('x-caregrid-request'),
  });
  if (!csrfCheck.ok) {
    return jsonError(
      403,
      'CSRF_VALIDATION_FAILED',
      csrfCheck.message || 'Cross-site request rejected.',
      correlationId,
    );
  }

  // 3. Enforce request size limit before forwarding
  const maxBodyBytes = getMaxBodyBytesForRule(routeCheck.rule);
  let bodyBuffer: ArrayBuffer | undefined;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const contentLengthHeader = request.headers.get('content-length');
    if (contentLengthHeader && Number(contentLengthHeader) > maxBodyBytes) {
      return jsonError(
        413,
        'PAYLOAD_TOO_LARGE',
        'Request payload exceeds maximum allowed size.',
        correlationId,
      );
    }
    bodyBuffer = await request.arrayBuffer();
    if (bodyBuffer.byteLength > maxBodyBytes) {
      return jsonError(
        413,
        'PAYLOAD_TOO_LARGE',
        'Request payload exceeds maximum allowed size.',
        correlationId,
      );
    }
  }

  // 4. Resolve verified Supabase access token from server-only HttpOnly cookies
  const accessToken = await getVerifiedServerAccessToken();
  if (!routeCheck.rule?.isPublic && !accessToken) {
    return jsonError(
      401,
      'AUTH_SESSION_REQUIRED',
      'Authentication is required to access this resource.',
      correlationId,
    );
  }

  // 5. Build fixed server-side upstream URL (never accepts arbitrary destination URLs)
  const serverEnv = getServerEnv();
  const upstreamUrl = new URL(`${serverEnv.apiInternalBaseUrl}${routeCheck.normalizedPath}`);
  request.nextUrl.searchParams.forEach((value, key) => {
    upstreamUrl.searchParams.append(key, value);
  });

  // 6. Forward ONLY approved non-cookie headers + verified Bearer token
  const forwardedHeaders = buildForwardedHeaders(request.headers, accessToken, correlationId);

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetch(upstreamUrl.toString(), {
      method: request.method,
      headers: forwardedHeaders,
      body: bodyBuffer && bodyBuffer.byteLength > 0 ? bodyBuffer : undefined,
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return jsonError(
      isTimeout ? 504 : 502,
      isTimeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNREACHABLE',
      isTimeout
        ? 'The CareGrid backend timed out while processing your request.'
        : 'Unable to reach the CareGrid backend service.',
      correlationId,
    );
  }

  // 7. Sanitize upstream response headers & never leak internal backend stack traces
  const responseHeaders = new Headers();
  for (const headerName of FORWARDED_RESPONSE_HEADERS) {
    const val = upstreamResponse.headers.get(headerName);
    if (val) {
      responseHeaders.set(headerName, val);
    }
  }
  if (!responseHeaders.has('x-correlation-id')) {
    responseHeaders.set('x-correlation-id', correlationId);
  }

  const mustPreventCaching =
    !routeCheck.rule?.isPublic ||
    routeCheck.rule?.sensitiveCacheNoStore ||
    request.method !== 'GET';

  responseHeaders.set(
    'Cache-Control',
    mustPreventCaching ? 'private, no-store, max-age=0' : 'public, max-age=30, stale-while-revalidate=60',
  );

  // Sanitize 5xx upstream errors to prevent leaking internal stack traces or database details
  if (upstreamResponse.status >= 500) {
    return jsonError(
      upstreamResponse.status,
      'UPSTREAM_SERVER_ERROR',
      'The CareGrid backend encountered an unexpected error. Please retry with the correlation ID.',
      responseHeaders.get('x-correlation-id') || correlationId,
    );
  }

  const responseText = await upstreamResponse.text();
  return new NextResponse(responseText, {
    status: upstreamResponse.status,
    headers: responseHeaders,
  });
}

export const GET = handleBffProxy;
export const POST = handleBffProxy;
export const PATCH = handleBffProxy;
export const DELETE = handleBffProxy;
export const PUT = handleBffProxy;
