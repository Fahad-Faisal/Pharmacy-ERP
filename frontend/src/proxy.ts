import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { getServerEnv } from './lib/config/server-env';
import { sanitizeRedirectPath } from './lib/auth/redirect';

/**
 * Next.js 16 proxy (formerly middleware).
 *
 * Responsibilities:
 * 1. Refreshes expiring Supabase Auth SSR HttpOnly cookies transparently.
 * 2. Performs coarse UX redirects when unauthenticated users navigate directly
 *    to protected /account/* or /erp/* paths.
 *
 * SECURITY BOUNDARY NOTICE:
 * proxy.ts is strictly UX and cookie refresh — NEVER the sole authorization boundary.
 * Every API call is independently authenticated and authorized by the CareGrid backend
 * (JwtAuthGuard, PermissionsGuard, domain scope checks, and PostgreSQL FORCE RLS).
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const env = getServerEnv();
  const pathname = request.nextUrl.pathname;

  const isProtectedPath =
    pathname === '/account' ||
    pathname.startsWith('/account/') ||
    pathname === '/erp' ||
    pathname.startsWith('/erp/');

  // If Supabase Auth is not configured (e.g. local offline smoke check), pass through
  // and let backend BFF + client session guards handle unauthenticated state cleanly.
  if (!env.supabaseUrl || !env.supabaseAnonKey) {
    return response;
  }

  const isProd = env.nodeEnv === 'production';

  const supabase = createServerClient(env.supabaseUrl, env.supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, {
            ...options,
            httpOnly: true,
            secure: isProd,
            sameSite: 'lax',
            path: '/',
          });
        }
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (isProtectedPath && !user) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    const nextPath = sanitizeRedirectPath(`${pathname}${request.nextUrl.search}`, '/account');
    loginUrl.search = `?next=${encodeURIComponent(nextPath)}`;
    return NextResponse.redirect(loginUrl);
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Run proxy on application pages; skip static assets and image optimization routes.
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
