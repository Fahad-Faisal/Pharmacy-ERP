# CareGrid Pharmacy ERP — Frontend Architecture Review Record (v1.1)

**Date:** 2026-12-13  
**Scope:** Focused review corrections across `FRONTEND_ARCHITECTURE.md`, `FRONTEND_IMPLEMENTATION_PLAN.md`, `FRONTEND_ROUTE_PERMISSION_MATRIX.md`, `FRONTEND_API_INTEGRATION.md`, and alignment of existing M1 baseline routes/config in `frontend/`.  
**Implementation Boundary:** M1 alignment only. **M2 and later were NOT implemented.**

---

## 1. Findings

1. **Next.js App Router Route Collisions (High)**
   - In v1.0, both `(customer)` and `(erp)` were route groups (which do not create URL segments). As a result, customer routes (`/prescriptions`, `/orders`) and ERP pharmacist/operations routes (`/prescriptions`, `/orders`) resolved to the exact same pathnames, and ERP routes lacked an actual `/erp/*` URL segment.
2. **Ambiguous Auth / Token Transport & Outdated Middleware Naming (High)**
   - v1.0 left browser-to-backend Bearer transport vs. a Next.js BFF undecided, lacked an explicit token custody/refresh/logout/CSRF/cache-clearing contract, and referenced legacy `middleware.ts` instead of Next.js 16's `src/proxy.ts` convention.
3. **Exact Monetary Handling Ambiguity (Medium)**
   - v1.0 forbade floating-point totals in principle, but needed explicit rules guaranteeing arbitrary decimal strings are never coerced through IEEE-754 `Number` for formatting or estimated client previews.
4. **Idempotency Retry Lifecycle Underspecified (High)**
   - v1.0 did not specify that retries of a single submission intent must reuse the **exact same `Idempotency-Key`**, when a new key must be minted, or that automatic mutation retries are only permitted when backend idempotency is contractually confirmed.
5. **Unverified OpenAPI Contract Claims (High)**
   - Direct inspection of `openapi.generated.json` (118 paths) revealed discrepancies against v1.0 assumptions:
     - Only **9** endpoints currently declare `[page, limit, sortBy, sortOrder]` in OpenAPI (`audit/logs`, `identity/users`, `organizations`, `organizations/locations`, `catalog/products`, `inventory`, `prescriptions/queue`, `orders`, `reporting/inventory-valuation`).
     - Customer own-prescription list (`GET /api/v1/prescriptions`) does **not** exist in OpenAPI (only `POST /api/v1/prescriptions`, `GET /api/v1/prescriptions/queue`, `GET /api/v1/prescriptions/{id}`, `GET /api/v1/prescriptions/{id}/documents/{docId}/signed-url`, and `POST /api/v1/prescriptions/{id}/review`).
     - `GET /api/v1/organizations/delivery-zones/match` and `GET /api/v1/pickup-points/nearby` exist in OpenAPI, but omit query parameter schemas (`latitude`, `longitude`, `radiusKm`).
     - Response envelopes (`{ success, data, meta, correlationId }`), `300s` signed-URL TTL, and per-route `Idempotency-Key` headers are documented in `API_GUIDE.md`/backend code, but are not yet emitted in `openapi.generated.json`.
6. **Security Headers (CSP), Auth Failure Matrix & Enforceable Mock-Mode Block (High)**
   - v1.0 omitted a `Content-Security-Policy` (CSP) specification, did not differentiate `401` vs. `403` vs. `FORBIDDEN_SCOPE` vs. `AUTH_ACCOUNT_INACTIVE` UI handling, and relied only on runtime Zod validation rather than an enforceable build/CI hard stop against `NEXT_PUBLIC_API_MODE=mock` in production.
7. **Capability Expressions & Scope Granularity in Route Matrix (Medium)**
   - v1.0 route permission entries needed explicit `AND`/`OR` boolean capability expressions and an unambiguous scope taxonomy separating `PUBLIC`, `SELF`, `ORGANIZATION`, `LOCATION`, `PARTNER`, `RIDER_ASSIGNED`, and `GLOBAL_ADMIN`.

---

## 2. Corrections Made

### Documentation Updates (All Four Core Docs Updated to v1.1)

| Document | Key Corrections Applied |
| --- | --- |
| [FRONTEND_ARCHITECTURE.md](file:///i:/ERP-pharmacy-antigravity-repo/FRONTEND_ARCHITECTURE.md) | Established collision-free URL scheme (`/account/*` under `src/app/(customer)/account/` and `/erp/*` under `src/app/erp/`); explicitly selected the **Next.js Same-Origin BFF (`/api/bff/[...path]`)** with `HttpOnly`, `Secure`, `SameSite=Lax` cookies (`@supabase/ssr`), server-side refresh/logout, CSRF checks (`SameSite=Lax` + `Origin`/`Host` + `X-CareGrid-Request: 1`), `queryClient.clear()`, and Next.js 16 `src/proxy.ts` (strictly UX, never sole auth boundary); codified zero-float BDT formatting + `BigInt` poisha/decimal library rule for previews; added full CSP + security headers, `401`/`403`/`FORBIDDEN_SCOPE`/`AUTH_ACCOUNT_INACTIVE` behavior table, and build/CI mock-mode guard. |
| [FRONTEND_IMPLEMENTATION_PLAN.md](file:///i:/ERP-pharmacy-antigravity-repo/FRONTEND_IMPLEMENTATION_PLAN.md) | Updated M0–M7 folder/route references to `/account/*` and `/erp/*`, scoped M2 to `src/proxy.ts` + `/api/bff/[...path]` + `/api/auth/logout`, added per-intent `Idempotency-Key` reuse to M3, and added CSP nonce upgrade + CI mock-build failure gate to M7. |
| [FRONTEND_ROUTE_PERMISSION_MATRIX.md](file:///i:/ERP-pharmacy-antigravity-repo/FRONTEND_ROUTE_PERMISSION_MATRIX.md) | Rebuilt complete route table using canonical collision-free URLs & folder paths, explicit `AND`/`OR` capability expressions, and the 7-class scope taxonomy (`PUBLIC`, `SELF`, `ORGANIZATION`, `LOCATION`, `PARTNER`, `RIDER_ASSIGNED`, `GLOBAL_ADMIN`) with backend RBAC + PostgreSQL `FORCE ROW LEVEL SECURITY` marked authoritative. |
| [FRONTEND_API_INTEGRATION.md](file:///i:/ERP-pharmacy-antigravity-repo/FRONTEND_API_INTEGRATION.md) | Audited all 118 paths in `openapi.generated.json` and tagged every contract assertion as `[Verified in OpenAPI]`, `[Verified in Backend Code / API_GUIDE.md — Pending OpenAPI Schema]`, or `[Proposed / Pending Backend Contract]`; listed the exact 9 OpenAPI-verified paginated endpoints; specified exact `Idempotency-Key` generation/reuse/reset rules and gated mutation retries strictly on confirmed backend idempotency; cataloged 11 missing/planned backend endpoints (including customer `GET /api/v1/prescriptions`). |

### Existing M1 Code Alignment (`frontend/`)

To prevent drift between v1.1 docs and the already-created M1 baseline (without starting M2):
- Moved `frontend/src/app/(erp)/` → `frontend/src/app/erp/` so ERP routes live under the real `/erp/*` segment ([layout.tsx](file:///i:/ERP-pharmacy-antigravity-repo/frontend/src/app/erp/layout.tsx), [page.tsx](file:///i:/ERP-pharmacy-antigravity-repo/frontend/src/app/erp/dashboard/page.tsx)).
- Updated all 18 ERP navigation links in [navigation.ts](file:///i:/ERP-pharmacy-antigravity-repo/frontend/src/lib/permissions/navigation.ts) to `/erp/*` and updated `/dashboard` references in [public-shell.tsx](file:///i:/ERP-pharmacy-antigravity-repo/frontend/src/components/layout/public-shell.tsx), [erp-shell.tsx](file:///i:/ERP-pharmacy-antigravity-repo/frontend/src/components/layout/erp-shell.tsx), and [page.tsx](file:///i:/ERP-pharmacy-antigravity-repo/frontend/src/app/(public)/page.tsx).
- Added baseline `Content-Security-Policy` header and a build-time fatal throw for `(NODE_ENV === 'production' || NEXT_PUBLIC_APP_ENV === 'production') && NEXT_PUBLIC_API_MODE === 'mock'` in [next.config.ts](file:///i:/ERP-pharmacy-antigravity-repo/frontend/next.config.ts).
- Updated M1 unit/component tests ([foundation.test.ts](file:///i:/ERP-pharmacy-antigravity-repo/frontend/src/lib/__tests__/foundation.test.ts) and [design-system-and-shells.test.tsx](file:///i:/ERP-pharmacy-antigravity-repo/frontend/src/components/__tests__/design-system-and-shells.test.tsx)) to assert every ERP navigation item starts with `/erp/`.

---

## 3. Unresolved Decisions

1. **Backend OpenAPI Schema Enrichment**: `openapi.generated.json` does not yet declare standard response envelopes, error DTO schemas, `Idempotency-Key` headers, signed-URL `300s` TTL fields, or query parameters for `delivery-zones/match` and `pickup-points/nearby`. Backend decorators need updating before automated TypeScript client codegen in M3/M7.
2. **11 Planned / Missing Backend Endpoints**: Customer own-prescription listing (`GET /api/v1/prescriptions`), self-service address/profile endpoints, cart endpoints, accounting journal detail/list, outbox dead-letter replay API, and payment gateway initiate endpoints are not yet in `openapi.generated.json` and remain explicitly marked `[Proposed / Pending Backend Contract]`.
3. **Production CSP Nonce Wiring (M2)**: Baseline CSP in `next.config.ts` currently permits `'unsafe-inline'` for scripts/styles; strict per-request nonce generation for `script-src` requires M2 `src/proxy.ts` and dynamic rendering validation on Vercel.
4. **High-Precision Decimal Display (>2dp)**: `formatBdtAmount` in [money.ts](file:///i:/ERP-pharmacy-antigravity-repo/frontend/src/lib/formatting/money.ts) already avoids IEEE-754 `Number` conversion, but truncates fractional input beyond 2 decimal digits. If procurement unit costs require 4 decimal places (`NUMERIC(14,4)`), an optional `fractionDigits` / decimal-safe rounding option should be added in M5.
5. **External Map & Geocoding Vendor**: Selection between Barikoi and a commercial OSM tile/routing provider (and exact production `img-src` / `connect-src` CSP allowlist origins) remains open prior to M3/M5 map integration.
6. **Supabase Auth Cookie Domain & Signing Algorithm Confirmation**: Exact Supabase project JWT algorithm (`ES256`/`RS256` JWKS vs. legacy `HS256`) and deployment domain cookie settings must be confirmed during M2 setup.

---

## 4. Verification Performed

All checks below were executed directly in `i:\ERP-pharmacy-antigravity-repo` and observed cleanly:

| Check | Command / Scope | Observed Result |
| --- | --- | --- |
| **OpenAPI Direct Audit** | Parsed `openapi.generated.json` (118 paths, HTTP methods, and declared query/path parameters) | **PASS** — Identified exact 9 paginated endpoints, confirmed absence of customer `GET /api/v1/prescriptions`, and verified missing query schemas on spatial routes. |
| **Next.js Production Build** | `Set-Location frontend; npm run build` | **PASS** (exit 0) — Compiled Next.js 16.5.1 (Turbopack) cleanly; generated static routes `/`, `/_not-found`, `/erp/dashboard`, `/forbidden` with zero route collisions. |
| **ESLint** | `Set-Location frontend; npm run lint` | **PASS** (exit 0) — 0 errors, 0 warnings. |
| **TypeScript Strict Check** | `Set-Location frontend; npm run typecheck` | **PASS** (exit 0) — `tsc --noEmit` clean after route move. |
| **Vitest Unit & Component Tests** | `Set-Location frontend; npm test` | **PASS** (exit 0) — 2 test files, 12/12 tests passed (including ERP `/erp/*` nav prefix assertion and BDT string formatter tests). |
| **Production Mock-Mode Guard** | `Set-Location frontend; $env:NODE_ENV="production"; $env:NEXT_PUBLIC_API_MODE="mock"; npm run build` | **PASS (Expected Failure, exit 1)** — Aborted with `Error: Build aborted: NEXT_PUBLIC_API_MODE=mock is strictly prohibited in production builds.` |

---

## 5. Verification Not Performed

- **M2 Authentication & BFF Integration**: `src/proxy.ts`, `/api/bff/[...path]`, `/api/auth/logout`, Supabase SSR cookie refresh, CSRF header validation, and `401`/`403`/`FORBIDDEN_SCOPE` runtime flows are **not implemented yet** (scheduled for M2) and therefore not tested.
- **Live Backend & OpenAPI Contract Tests**: No live requests were executed against the NestJS API or PostgreSQL/PostGIS; MSW contract mocks and OpenAPI TypeScript codegen are scheduled for M2–M3/M7.
- **Browser E2E, Responsive & Accessibility Audits**: Playwright end-to-end tests, viewport overflow checks (`360px`–`1440px`), axe-core audits, and live HTTP response header/CSP inspection in a real browser have not been executed yet (scheduled for M7).
- **CI Pipeline Execution**: GitHub Actions workflow execution enforcing the mock-mode build guard and lint/test gates remotely has not been run.
