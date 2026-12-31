# CareGrid Pharmacy ERP — Final Security Audit

**Date:** 2026-12-13  
**Scope:** Full-stack authorization, BFF perimeter, session custody, CSRF, SSRF/traversal, CSP/headers, sensitive-data isolation, bundle hygiene, and dependency CVEs.

---

## 1. Security Verification Matrix

| Control Area | Verification Method | Result | Evidence |
| --- | --- | :---: | --- |
| **Backend Strict Authorization (No Blanket Admin Bypass)** | Jest unit tests (`test/unit/permissions-guard.spec.ts`) + code audit | **PASS** | `PermissionsGuard` & `PrescriptionsService` now enforce explicit permission checks for `prescriptions:*`, `customers:self`, `finance:*`, `payments:*`, `hr:*` even for `SYSTEM_ADMIN`. |
| **Frontend UX Permission Alignment** | Vitest (`foundation.test.ts`, `auth-and-scope.test.tsx`) | **PASS** | `NO_GLOBAL_ADMIN_BYPASS_PREFIXES` mirrors backend; `RouteGuard` blocks `isGlobalAdmin` lacking `prescriptions:review` from `/erp/prescriptions`. |
| **BFF Origin Pinning & Open-Proxy / SSRF Prevention** | Unit tests + Live `next start` probe | **PASS** | Fixed server-only `API_INTERNAL_BASE_URL`; unlisted routes return `404`; disallowed methods return `405`; split public-GET vs. auth-POST rules reject unauthenticated `POST /api/bff/catalog/products` with `401` at BFF. |
| **Path Traversal & Encoded Separator Blocking** | Unit tests (`security-and-bff.test.ts`) | **PASS** | Rejects `..`, `%2e%2e`, `%2f`, `%5c`, `\`, URL schemes (`https://...`), and null bytes. |
| **Cookie Scrubbing & Token Custody** | Unit tests + static bundle scan | **PASS** | Browser `Cookie` headers are never forwarded to backend; access/refresh tokens stay strictly in `@supabase/ssr` `HttpOnly` cookies; `0` `localStorage`/`sessionStorage` references in `frontend/src`. |
| **CSRF Protection** | Unit tests + Live `next start` probe | **PASS** | Live `POST /api/bff/orders` without `X-CareGrid-Request: 1` returns `403 CSRF_VALIDATION_FAILED`; cross-origin `Origin`/`Referer` rejected. |
| **Open-Redirect Protection** | Unit tests (`security-and-bff.test.ts`) | **PASS** | `sanitizeRedirectPath` blocks `https://evil.com`, `//evil.com`, `/\evil.com`, `/login` loops, and `/api/*`. |
| **Sensitive/PHI Cache Isolation** | Unit tests + Live `next start` probe | **PASS** | `SENSITIVE_QUERY_OPTIONS` (`staleTime: 0, gcTime: 0, retry: false`); live `/api/auth/session` and `/api/bff/inventory` return `Cache-Control: private, no-store, max-age=0`; scope switch & logout clear cached queries. |
| **Production Mock-Mode Enforcement** | Negative `next build` execution + ESLint + Zod | **PASS** | `NODE_ENV=production NEXT_PUBLIC_API_MODE=mock npm run build` aborts with exit code `1`; ESLint `no-restricted-imports` blocks `lib/api/mocks*`. |
| **Client Bundle Secret Scan** | Automated scan of `frontend/.next/static/**` | **PASS** | **64 compiled files scanned, 0 secret strings found.** |
| **Live Production Security Headers & CSP** | Live `next start` HTTP inspection | **PASS (CSP Nonce Remaining)** | `CSP` (`frame-ancestors 'none'`, `object-src 'none'`, `connect-src 'self'`, `img-src 'self' data: blob:`, `upgrade-insecure-requests`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `HSTS`, `X-Powered-By` stripped. Remaining gap: `script-src 'unsafe-inline'` pending dynamic nonce architecture. |
| **Frontend Dependency Audit (`npm audit`)** | Executed `npm audit` in `frontend/` | **PASS (0 CVEs)** | `zod` upgraded to `^4.6.7`, remediating `GHSA-mrhx-c7xc-m3w5` (`found 0 vulnerabilities`). |
| **Backend Dependency Audit (`npm audit`)** | Executed `npm audit` at repo root | **OPEN (26 findings)** | 22 moderate, 4 high (`prisma` dev CLI `deepmerge-ts`/`effect`, `@nestjs/cli`/`jest` `glob`/`minimatch`, runtime `uuid < 11.1.1` moderate). |

---

## 2. Explicit Security Verification Limitations (Not Run)
- **PostgreSQL `FORCE ROW LEVEL SECURITY` Runtime Isolation**: Requires live PostgreSQL/PostGIS database (`test:security` / `test:integration` / `test:concurrency` not executed locally).
- **Live Supabase Auth OIDC & Cookie Rotation**: Requires configured Supabase project credentials in staging.
- **Dynamic Penetration / DAST Scan**: Not executed against a deployed staging URL.
