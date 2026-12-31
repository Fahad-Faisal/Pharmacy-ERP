# CareGrid Pharmacy ERP — Frontend Security Test Report

**Date:** 2026-12-13  
**Scope:** Application security verification of `frontend/` (Next.js 16 BFF, Supabase SSR auth layer, RBAC UX guards, sensitive-data caching, CSP/headers, idempotency, and dependencies).

> **Trust Boundary Notice:** Frontend security controls are **defense-in-depth and UX protections**. They cannot independently prove backend JWT verification, RBAC guard enforcement, or PostgreSQL `FORCE ROW LEVEL SECURITY` isolation. Backend security verification remains separately required against PostgreSQL/PostGIS runtime roles.

---

## 1. Executed Security Controls & Verification Matrix

| Security Domain | Threat / Vector | Control Implemented | Automated Evidence / Verification | Status |
| --- | --- | --- | --- | --- |
| **SSRF & Open Proxy** | Browser supplying arbitrary upstream host or internal IP | Fixed server-only `API_INTERNAL_BASE_URL` in `server-env.ts` + strict 118-route `BFF_ROUTE_ALLOWLIST` | `security-and-bff.test.ts` rejects `https://evil.example.com`, unlisted routes (`404`), and disallowed methods (`405`) | **PASS (Unit Verified)** |
| **Path Traversal & Encoded Separators** | `..`, `%2e%2e`, `%2f`, `%5c`, `\`, null bytes | `validateBffRoute` segment sanitizer rejects traversal, encoded dots/slashes, backslashes, and URL schemes | `security-and-bff.test.ts` verified all traversal vectors return `ok: false` (`400`) | **PASS (Unit Verified)** |
| **Cookie Smuggling** | Raw browser `Cookie` forwarded to NestJS backend | `buildForwardedHeaders` forwards only 6 allowlisted headers + server-verified `Authorization: Bearer` | `security-and-bff.test.ts` asserts `forwarded.cookie === undefined` and unknown headers stripped | **PASS (Unit Verified)** |
| **CSRF on Unsafe Methods** | Cross-site `POST`/`PATCH`/`DELETE` via cookies | `SameSite=Lax` + `HttpOnly` cookies + `validateCsrfRequest` requiring `X-CareGrid-Request: 1` AND matching `Origin`/`Referer` host | `security-and-bff.test.ts` verified missing header and cross-origin `Origin` are rejected (`403`) | **PASS (Unit Verified)** |
| **Privilege Escalation (Public Registration)** | Client submitting `role: SYSTEM_ADMIN` or `organizationId` | `/api/auth/register` Zod schema strips all non-customer fields and calls backend `@Public` `/identity/register/customer` | Code review of `src/app/api/auth/register/route.ts` and `(auth)/register/page.tsx` | **PASS (Static Verified)** |
| **Global Admin Over-Privilege (UI)** | Blanket `isGlobalAdmin` bypass on clinical/financial/HR/self views | `NO_GLOBAL_ADMIN_BYPASS_PREFIXES` (`prescriptions:`, `customers:self`, `finance:`, `payments:`, `hr:`) | `foundation.test.ts` & `auth-and-scope.test.tsx` verify `isGlobalAdmin: true` without explicit capability is blocked from `/erp/prescriptions` | **PASS (Unit + Component Verified)** |
| **Cross-Org Cache Leakage & Logout** | Cached org A data visible after switching to org B or logout | `AuthProvider.setSelectedScopeKey` removes all non-identity queries; `logout()` calls `/api/auth/logout` + `queryClient.clear()` | `auth-and-scope.test.tsx` verified cached inventory/orders cleared on scope switch and logout | **PASS (Integration Verified)** |
| **Sensitive/PHI Cache Persistence** | Prescription/PHI/payroll/signed URLs lingering in memory or public caches | `SENSITIVE_QUERY_OPTIONS` (`staleTime: 0, gcTime: 0, retry: false`) + BFF `Cache-Control: private, no-store, max-age=0` | `security-and-bff.test.ts` + BFF code inspection | **PASS (Unit + Static Verified)** |
| **Open Redirect** | `/login?next=//evil.com` or `https://evil.com` | `sanitizeRedirectPath` allowlists only relative internal app prefixes | `security-and-bff.test.ts` verified external, protocol-relative, backslash, and `/api/*` redirects fall back to `/account` | **PASS (Unit Verified)** |
| **XSS / Secret Leakage** | `dangerouslySetInnerHTML`, `localStorage` tokens, `SUPABASE_SERVICE_ROLE_KEY` | Zero browser token storage; zero `dangerouslySetInnerHTML`; server-only env separated | Static AST/regex scan across all `frontend/src/**/*.{ts,tsx}` found **0 runtime violations** | **PASS (Static Scan)** |
| **Mock-Mode Production Block** | Deploying with `NEXT_PUBLIC_API_MODE=mock` | Fatal build throw in `next.config.ts` + Zod check in `env.ts` + ESLint `no-restricted-imports` | Executed `NODE_ENV=production NEXT_PUBLIC_API_MODE=mock npm run build` → aborted with exit code `1`; `foundation.test.ts` passed | **PASS (Executed)** |
| **Financial Retry Safety** | Double-charging or duplicate refunds on timeout | `IdempotencyIntentController` reuses key on unchanged retry; `canAutoRetryMutation` returns `false` for all `/payments/*`, `/finance/journals*`, `/partners/settlements/*` | `security-and-bff.test.ts` passed | **PASS (Unit Verified)** |
| **Security Headers & CSP** | Clickjacking, MIME sniffing, script injection | `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, baseline CSP (`frame-ancestors 'none'`, `object-src 'none'`) | Inspected `next.config.ts`; **remaining gap:** `script-src` still permits `'unsafe-inline'` pending M2/M7 nonce wiring | **PARTIAL** |
| **Dependency Vulnerabilities** | Known CVEs in npm packages | `npm audit` | **1 High vulnerability:** `zod < 4.6.6` (`GHSA-mrhx-c7xc-m3w5`); mitigated via BFF 1 MB payload limit; major upgrade to `zod@4` tracked | **OPEN (Mitigated)** |

---

## 2. Security Tests Not Performed (Limitations)
1. **Live Backend RLS & IDOR Testing**: Cross-organization and cross-patient IDOR enforcement in PostgreSQL (`FORCE ROW LEVEL SECURITY` under `NOBYPASSRLS` runtime roles) was not executed from the frontend.
2. **Live Supabase OIDC Cookie & Session Expiry Testing**: End-to-end cookie issuance (`HttpOnly; Secure; SameSite=Lax`), token refresh via `src/proxy.ts`, and session revocation were not tested against a live Supabase Auth project.
3. **Browser-Level CSP Header Verification**: Actual HTTP response headers were not inspected in a running browser/Playwright test against `next start`.
4. **Penetration / DAST Testing**: No dynamic security scanner (e.g., OWASP ZAP) was run against a deployed staging instance.
