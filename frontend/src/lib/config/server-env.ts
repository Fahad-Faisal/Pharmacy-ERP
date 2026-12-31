import { z } from 'zod';

/**
 * Server-only environment configuration for Next.js BFF Route Handlers and src/proxy.ts.
 * NEVER import this module from 'use client' components.
 */
const serverEnvSchema = z.object({
  apiInternalBaseUrl: z
    .string()
    .url('API_INTERNAL_BASE_URL must be a valid absolute http(s) URL')
    .refine(
      (u) => u.startsWith('http://') || u.startsWith('https://'),
      'API_INTERNAL_BASE_URL must use http or https protocol',
    )
    .default('http://localhost:3000/api/v1'),
  supabaseUrl: z.string().url().optional(),
  supabaseAnonKey: z.string().min(1).optional(),
  nodeEnv: z.enum(['development', 'test', 'production']).default('development'),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function parseServerEnv(raw: Record<string, string | undefined>): ServerEnv {
  const internalRaw = raw.API_INTERNAL_BASE_URL || 'http://localhost:3000/api/v1';
  const supaUrl = raw.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supaKey = raw.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  return serverEnvSchema.parse({
    apiInternalBaseUrl: internalRaw.replace(/\/+$/, ''),
    supabaseUrl:
      supaUrl && !supaUrl.includes('your-project.supabase.co') ? supaUrl : undefined,
    supabaseAnonKey:
      supaKey && !supaKey.includes('replace-with-public-anon-key') ? supaKey : undefined,
    nodeEnv: raw.NODE_ENV || 'development',
  });
}

export function getServerEnv(): ServerEnv {
  return parseServerEnv({
    API_INTERNAL_BASE_URL: process.env.API_INTERNAL_BASE_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NODE_ENV: process.env.NODE_ENV,
  });
}
