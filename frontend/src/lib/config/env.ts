import { z } from 'zod';

const apiBaseUrlSchema = z
  .string()
  .min(1)
  .refine(
    (val) => val.startsWith('/') || /^https?:\/\/.+/.test(val),
    'NEXT_PUBLIC_API_BASE_URL must be a same-origin path (e.g. /api/bff) or http(s) URL',
  );

const publicEnvSchema = z
  .object({
    appEnv: z.enum(['development', 'staging', 'production']).default('development'),
    apiBaseUrl: apiBaseUrlSchema.default('/api/bff'),
    apiMode: z.enum(['live', 'mock']).default('live'),
    supabaseUrl: z.string().optional(),
    supabaseAnonKey: z.string().optional(),
    mapsProvider: z.enum(['manual', 'osm', 'barikoi']).default('manual'),
  })
  .superRefine((val, ctx) => {
    if (val.appEnv === 'production' && val.apiMode === 'mock') {
      ctx.addIssue({
        code: 'custom',
        path: ['apiMode'],
        message: 'NEXT_PUBLIC_API_MODE=mock is strictly prohibited in production',
      });
    }
  });

export type PublicEnv = z.infer<typeof publicEnvSchema>;

export function parsePublicEnv(raw: Record<string, string | undefined>): PublicEnv {
  return publicEnvSchema.parse({
    appEnv: raw.NEXT_PUBLIC_APP_ENV || 'development',
    apiBaseUrl: raw.NEXT_PUBLIC_API_BASE_URL || '/api/bff',
    apiMode: raw.NEXT_PUBLIC_API_MODE || 'live',
    supabaseUrl: raw.NEXT_PUBLIC_SUPABASE_URL || undefined,
    supabaseAnonKey: raw.NEXT_PUBLIC_SUPABASE_ANON_KEY || undefined,
    mapsProvider: raw.NEXT_PUBLIC_MAPS_PROVIDER || 'manual',
  });
}

let cachedEnv: PublicEnv | null = null;

export function getPublicEnv(): PublicEnv {
  if (!cachedEnv) {
    cachedEnv = parsePublicEnv({
      NEXT_PUBLIC_APP_ENV: process.env.NEXT_PUBLIC_APP_ENV,
      NEXT_PUBLIC_API_BASE_URL: process.env.NEXT_PUBLIC_API_BASE_URL,
      NEXT_PUBLIC_API_MODE: process.env.NEXT_PUBLIC_API_MODE,
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      NEXT_PUBLIC_MAPS_PROVIDER: process.env.NEXT_PUBLIC_MAPS_PROVIDER,
    });
  }
  return cachedEnv;
}

export function resetPublicEnvCacheForTests(): void {
  cachedEnv = null;
}
