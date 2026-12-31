import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { validateCsrfRequest } from '@/lib/api/bff-allowlist';
import { createSupabaseServerClient } from '@/lib/auth/supabase-server';

const forgotSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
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

  let body: z.infer<typeof forgotSchema>;
  try {
    body = forgotSchema.parse(await request.json());
  } catch {
    return NextResponse.json(
      { success: false, error: { code: 'VALIDATION_ERROR', message: 'Valid email is required.', details: null }, correlationId },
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

  const origin = request.nextUrl.origin;
  await supabase.auth.resetPasswordForEmail(body.email.toLowerCase(), {
    redirectTo: `${origin}/reset-password`,
  });

  // Always return a generic message to prevent email enumeration
  return NextResponse.json(
    {
      success: true,
      data: {
        message:
          'If an account exists for that email address, password reset instructions have been sent.',
      },
      meta: null,
      correlationId,
    },
    { status: 200, headers: { 'Cache-Control': 'private, no-store' } },
  );
}
