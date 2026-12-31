import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { validateCsrfRequest } from '@/lib/api/bff-allowlist';
import { createSupabaseServerClient } from '@/lib/auth/supabase-server';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'Password is required'),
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

  let parsedBody: z.infer<typeof loginSchema>;
  try {
    parsedBody = loginSchema.parse(await request.json());
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Please provide a valid email and password.', details: null },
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
          message:
            'Supabase Auth environment variables (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY) are not configured.',
          details: null,
        },
        correlationId,
      },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: parsedBody.email.trim().toLowerCase(),
    password: parsedBody.password,
  });

  if (error || !data.session) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'AUTH_INVALID_CREDENTIALS',
          message: 'Invalid email or password, or your account has not been verified yet.',
          details: null,
        },
        correlationId,
      },
      { status: 401, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }

  return NextResponse.json(
    {
      success: true,
      data: {
        authenticated: true,
        userId: data.user.id,
        email: data.user.email,
      },
      meta: null,
      correlationId,
    },
    { status: 200, headers: { 'Cache-Control': 'private, no-store' } },
  );
}
