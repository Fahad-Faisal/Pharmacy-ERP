import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { getServerEnv } from '../config/server-env';

/**
 * Creates a server-side Supabase SSR client backed strictly by Next.js HttpOnly cookies.
 * Returns null if Supabase public URL / anon key are not configured in the environment.
 * NEVER uses SUPABASE_SERVICE_ROLE_KEY.
 */
export async function createSupabaseServerClient() {
  const env = getServerEnv();
  if (!env.supabaseUrl || !env.supabaseAnonKey) {
    return null;
  }

  const cookieStore = await cookies();
  const isProd = env.nodeEnv === 'production';

  return createServerClient(env.supabaseUrl, env.supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, {
              ...options,
              httpOnly: true,
              secure: isProd,
              sameSite: 'lax',
              path: '/',
            });
          }
        } catch {
          // Called from a Server Component where cookie mutation is handled by src/proxy.ts
        }
      },
    },
  });
}

/**
 * Extracts a verified Supabase access token from server-side HttpOnly cookies.
 * Uses getUser() first to validate authenticity with Supabase Auth, then reads the active session token.
 */
export async function getVerifiedServerAccessToken(): Promise<string | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData?.user) {
    return null;
  }

  const { data: sessionData } = await supabase.auth.getSession();
  return sessionData?.session?.access_token ?? null;
}
