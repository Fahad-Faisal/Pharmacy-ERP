import path from 'path';
import type { NextConfig } from 'next';

if (
  (process.env.NODE_ENV === 'production' || process.env.NEXT_PUBLIC_APP_ENV === 'production') &&
  process.env.NEXT_PUBLIC_API_MODE === 'mock'
) {
  throw new Error(
    'Build aborted: NEXT_PUBLIC_API_MODE=mock is strictly prohibited in production builds.',
  );
}

function extractSafeOrigin(rawUrl: string | undefined): string | null {
  if (!rawUrl || rawUrl.includes('your-project.supabase.co')) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

const supabaseOrigin = extractSafeOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL);
const isProduction = process.env.NODE_ENV === 'production';

// Same-origin BFF keeps all browser API traffic strictly 'self'.
// Only add the explicitly configured Supabase origin (never wildcard https:) when present.
const connectSources = ["'self'", ...(supabaseOrigin ? [supabaseOrigin] : [])].join(' ');
const imgSources = ["'self'", 'data:', 'blob:', ...(supabaseOrigin ? [supabaseOrigin] : [])].join(
  ' ',
);

/**
 * Baseline Content-Security-Policy.
 * NOTE: Next.js static prerendering currently relies on inline hydration scripts;
 * replacing `script-src 'unsafe-inline'` with per-request nonces in `src/proxy.ts`
 * forces dynamic rendering and is tracked as a pre-production security gate.
 */
const cspDirectives = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  `img-src ${imgSources}`,
  "font-src 'self' https://fonts.gstatic.com",
  "style-src 'self' 'unsafe-inline'",
  isProduction
    ? "script-src 'self' 'unsafe-inline'"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  `connect-src ${connectSources}`,
  ...(isProduction ? ['upgrade-insecure-requests'] : []),
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: cspDirectives },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(self)',
  },
  ...(isProduction
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]
    : []),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  turbopack: {
    root: path.resolve(__dirname),
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
