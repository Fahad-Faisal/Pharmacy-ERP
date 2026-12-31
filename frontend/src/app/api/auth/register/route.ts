import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { validateCsrfRequest } from '@/lib/api/bff-allowlist';
import { createSupabaseServerClient } from '@/lib/auth/supabase-server';
import { getServerEnv } from '@/lib/config/server-env';

/**
 * Public registration strictly creates a CUSTOMER account (SELF scope only).
 * Role, organizationId, and userType fields are deliberately excluded and ignored.
 */
const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(120),
  email: z.string().trim().email('Valid email is required'),
  phone: z.string().trim().max(24).optional(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export async function POST(request: NextRequest) {
  const correlationId = request.headers.get('x-correlation-id') || crypto.randomUUID();
  const csrf = validateCsrfRequest({
    method: request.method,
    host: request.headers.get('host'),
    origin: request.headers.get('origin'),
    referer: request.headers.get('referer'),
    csrfHeader: request.headers.get('x-caregrid-request'),
  });
  if (!csrf.ok) {
    return NextResponse.json(
      { success: false, error: { code: 'CSRF_VALIDATION_FAILED', message: csrf.message, details: null }, correlationId },
      { status: 403, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }

  let parsedBody: z.infer<typeof registerSchema>;
  try {
    parsedBody = registerSchema.parse(await request.json());
  } catch (err) {
    const firstIssue = err instanceof z.ZodError ? err.issues[0]?.message : 'Invalid registration details.';
    return NextResponse.json(
      {
        success: false,
        error: { code: 'VALIDATION_ERROR', message: firstIssue || 'Invalid registration details.', details: null },
        correlationId,
      },
      { status: 400, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'AUTH_PROVIDER_UNCONFIGURED',
          message: 'Supabase Auth is not configured in this environment.',
          details: null,
        },
        correlationId,
      },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }

  const { data: authData, error: authError } = await supabase.auth.signUp({
    email: parsedBody.email.toLowerCase(),
    password: parsedBody.password,
    options: {
      data: {
        full_name: parsedBody.fullName,
      },
    },
  });

  if (authError || !authData.user) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'AUTH_REGISTRATION_FAILED',
          message: authError?.message || 'Unable to register account with identity provider.',
          details: null,
        },
        correlationId,
      },
      { status: 400, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }

  // Provision CareGrid CUSTOMER record in backend PostgreSQL via @Public endpoint
  const serverEnv = getServerEnv();
  try {
    const backendRes = await fetch(`${serverEnv.apiInternalBaseUrl}/identity/register/customer`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Correlation-Id': correlationId,
      },
      body: JSON.stringify({
        email: parsedBody.email.toLowerCase(),
        fullName: parsedBody.fullName,
        phone: parsedBody.phone || undefined,
        externalAuthId: authData.user.id,
      }),
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    });

    if (!backendRes.ok && backendRes.status !== 409) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'BACKEND_CUSTOMER_PROVISIONING_FAILED',
            message: 'Identity account created, but CareGrid customer provisioning failed. Please contact support.',
            details: null,
          },
          correlationId,
        },
        { status: 502, headers: { 'Cache-Control': 'private, no-store' } },
      );
    }
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'UPSTREAM_UNREACHABLE',
          message: 'Unable to reach CareGrid backend to finish customer registration.',
          details: null,
        },
        correlationId,
      },
      { status: 502, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }

  return NextResponse.json(
    {
      success: true,
      data: {
        userId: authData.user.id,
        email: authData.user.email,
        requiresEmailVerification: !authData.session,
      },
      meta: null,
      correlationId,
    },
    { status: 201, headers: { 'Cache-Control': 'private, no-store' } },
  );
}
