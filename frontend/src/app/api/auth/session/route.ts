import { NextResponse, type NextRequest } from 'next/server';
import { getVerifiedServerAccessToken } from '@/lib/auth/supabase-server';
import { getServerEnv } from '@/lib/config/server-env';

/**
 * Returns the authenticated CareGrid principal hydrated strictly from backend GET /api/v1/identity/me.
 * Never exposes access tokens or refresh tokens to browser JavaScript.
 */
export async function GET(request: NextRequest) {
  const correlationId = request.headers.get('x-correlation-id') || crypto.randomUUID();
  const accessToken = await getVerifiedServerAccessToken();

  if (!accessToken) {
    return NextResponse.json(
      {
        success: true,
        data: { authenticated: false, principal: null },
        meta: null,
        correlationId,
      },
      { status: 200, headers: { 'Cache-Control': 'private, no-store, max-age=0' } },
    );
  }

  const serverEnv = getServerEnv();
  try {
    const res = await fetch(`${serverEnv.apiInternalBaseUrl}/identity/me`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
        'X-Correlation-Id': correlationId,
      },
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    });

    if (res.status === 401) {
      return NextResponse.json(
        {
          success: true,
          data: { authenticated: false, principal: null },
          meta: null,
          correlationId,
        },
        { status: 200, headers: { 'Cache-Control': 'private, no-store, max-age=0' } },
      );
    }

    if (res.status === 403) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'AUTH_ACCOUNT_INACTIVE',
            message: 'Your CareGrid account is inactive or suspended. Contact an administrator.',
            details: null,
          },
          correlationId,
        },
        { status: 403, headers: { 'Cache-Control': 'private, no-store, max-age=0' } },
      );
    }

    if (!res.ok) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'SESSION_HYDRATION_FAILED',
            message: 'Unable to load your CareGrid authorization profile.',
            details: null,
          },
          correlationId,
        },
        { status: 502, headers: { 'Cache-Control': 'private, no-store, max-age=0' } },
      );
    }

    const envelope = (await res.json()) as { success?: boolean; data?: unknown };
    return NextResponse.json(
      {
        success: true,
        data: {
          authenticated: true,
          principal: envelope.data ?? null,
        },
        meta: null,
        correlationId,
      },
      { status: 200, headers: { 'Cache-Control': 'private, no-store, max-age=0' } },
    );
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'UPSTREAM_UNREACHABLE',
          message: 'CareGrid backend is currently unreachable.',
          details: null,
        },
        correlationId,
      },
      { status: 502, headers: { 'Cache-Control': 'private, no-store, max-age=0' } },
    );
  }
}
