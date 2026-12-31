/**
 * Safe relative redirect validator preventing open-redirect attacks.
 * Only permits same-origin relative application paths starting with a single '/'.
 */

const ALLOWED_REDIRECT_PREFIXES = [
  '/',
  '/medicines',
  '/categories',
  '/pharmacies',
  '/about',
  '/contact',
  '/account',
  '/erp',
] as const;

export function sanitizeRedirectPath(
  candidate: string | null | undefined,
  fallback = '/account',
): string {
  if (!candidate || typeof candidate !== 'string') {
    return fallback;
  }

  const trimmed = candidate.trim();

  // Reject protocol-relative URLs, external URLs, backslashes, control chars, or auth loops
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    /[\r\n\0]/.test(trimmed) ||
    /^\/(login|register|verify|forgot-password|reset-password|api)(\/|$|\?)/i.test(trimmed)
  ) {
    return fallback;
  }

  try {
    const parsed = new URL(trimmed, 'https://caregrid.local');
    if (parsed.origin !== 'https://caregrid.local') {
      return fallback;
    }
    const cleanPath = `${parsed.pathname}${parsed.search}`;
    const isAllowed = ALLOWED_REDIRECT_PREFIXES.some(
      (prefix) =>
        prefix === '/'
          ? parsed.pathname === '/'
          : parsed.pathname === prefix || parsed.pathname.startsWith(`${prefix}/`),
    );
    return isAllowed ? cleanPath : fallback;
  } catch {
    return fallback;
  }
}
