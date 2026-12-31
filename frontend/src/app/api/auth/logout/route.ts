import { NextResponse, type NextRequest } from 'next/server';
import { validateCsrfRequest } from '@/lib/api/bff-allowlist';
import { createSupabaseServerClient } from '@/lib/auth/supabase-server';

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

  const supabase = await createSupabaseServerClient();
  if (supabase) {
    await supabase.auth.signOut();
  }

  return NextResponse.json(
    {
      success: true,
      data: { signedOut: true },
      meta: null,
      correlationId,
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'private, no-store, max-age=0',
      },
    },
  );
}
