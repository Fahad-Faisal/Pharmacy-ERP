import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { validateCsrfRequest } from '@/lib/api/bff-allowlist';
import { createSupabaseServerClient } from '@/lib/auth/supabase-server';

const verifySchema = z.object({
  email: z.string().trim().email(),
  token: z.string().trim().min(4).max(16),
  type: z.enum(['signup', 'email', 'recovery']).default('signup'),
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

  let body: z.infer<typeof verifySchema>;
  try {
    body = verifySchema.parse(await request.json());
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Provide a valid email and verification code.', details: null },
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
        error: { code: 'AUTH_PROVIDER_UNCONFIGURED', message: 'Supabase Auth is not configured.', details: null },
        correlationId,
      },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }

  const { error } = await supabase.auth.verifyOtp({
    email: body.email.toLowerCase(),
    token: body.token,
    type: body.type,
  });

  if (error) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'OTP_VERIFICATION_FAILED',
          message: 'Invalid or expired verification code. Please try again.',
          details: null,
        },
        correlationId,
      },
      { status: 400, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }

  return NextResponse.json(
    {
      success: true,
      data: { verified: true },
      meta: null,
      correlationId,
    },
    { status: 200, headers: { 'Cache-Control': 'private, no-store' } },
  );
}
