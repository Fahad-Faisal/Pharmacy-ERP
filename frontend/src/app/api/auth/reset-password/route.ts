import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { validateCsrfRequest } from '@/lib/api/bff-allowlist';
import { createSupabaseServerClient } from '@/lib/auth/supabase-server';

const resetSchema = z.object({
  password: z.string().min(8, 'New password must be at least 8 characters').max(128),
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

  let body: z.infer<typeof resetSchema>;
  try {
    body = resetSchema.parse(await request.json());
  } catch (err) {
    const msg = err instanceof z.ZodError ? err.issues[0]?.message : 'Invalid password.';
    return NextResponse.json(
      { success: false, error: { code: 'VALIDATION_ERROR', message: msg || 'Invalid password.', details: null }, correlationId },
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

  const { error } = await supabase.auth.updateUser({ password: body.password });
  if (error) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'PASSWORD_RESET_FAILED',
          message: 'Your reset link may have expired. Request a new password reset email.',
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
      data: { passwordUpdated: true },
      meta: null,
      correlationId,
    },
    { status: 200, headers: { 'Cache-Control': 'private, no-store' } },
  );
}
