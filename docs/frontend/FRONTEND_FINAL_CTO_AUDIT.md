# CareGrid Pharmacy ERP — Final CTO Technical Audit

**Audit Date:** 2026-12-13  
**Audited Target:** `frontend/` (Next.js 16.5.1 App Router, React 19.3.1, Strict TypeScript, Tailwind CSS v4, TanStack Query v5, `@supabase/ssr`)  
**Authoritative Backend Contract:** [openapi.generated.json](file:///i:/ERP-pharmacy-antigravity-repo/openapi.generated.json) (118 verified paths)  
**Overall Completion:** **84%** (see calculation methodology below)

---

## 1. Executive Summary

The CareGrid Pharmacy ERP frontend has been audited against all 9 Phase 1 architectural/security gates, completed across all feasible public storefront, authentication, customer portal (`/account/*`), and enterprise ERP (`/erp/*`) modules, and verified via static analysis, strict TypeScript compilation, ESLint boundary rules, Vitest unit/integration/security tests (29/29 passing), production Next.js 16 build (51 routes + `src/proxy.ts`), and production mock-mode guard testing.

**Production Readiness Verdict:** **NOT PRODUCTION-READY YET** — The frontend architecture, BFF security perimeter, route separation, exact BDT monetary handling, idempotency lifecycle, and UI workflows are solidly engineered and cleanly built, **but production deployment is blocked** by:
1. Live backend integration and Playwright E2E/responsive/axe-core verification against a running PostgreSQL/PostGIS + Supabase Auth environment (not yet executed).
2. Missing backend GET list endpoints (19 list/replay endpoints across 11 functional areas) and OpenAPI response/header schema enrichment.
3. One High-severity transitive/direct dependency advisory (`zod < 4.6.6`, `GHSA-mrhx-c7xc-m3w5`, mitigated at the BFF layer via 1 MB body limits, awaiting controlled major upgrade to Zod v4).
4. Production CSP `script-src` nonce wiring in `src/proxy.ts` to replace `'unsafe-inline'`.

---

## 2. Overall Completion Percentage Calculation

Completion is calculated objectively across 8 weighted engineering domains (100 points total):

| Domain | Weight | Earned | Basis |
| --- | :---: | :---: | --- |
| M0–M1 Foundation, Design System & Shells | 15% | 15% | 100% built, tested, consolidated (`Input`, `Button`, `Toast`, `Tabs`, `DataTable`, `ConfirmationDialog`, `ErrorState`, `PublicShell`, `ErpShell`) |
| M2 BFF Proxy, Supabase SSR Auth, `proxy.ts` & State | 15% | 14% | 100% implemented & unit/security tested; -1% pending live Supabase Auth project E2E verification |
| M3 Public Storefront & Customer Workspace (`/account/*`) | 15% | 13% | All 13 routes implemented against verified endpoints; -2% blocked by missing `GET /catalog/categories` and `GET /prescriptions` |
| M4 ERP Core (`/erp/dashboard..notifications`) | 15% | 14% | All 9 routes implemented; -1% blocked by missing `GET /customers` staff directory |
| M5 Operations & Logistics (`/erp/procurement..pickup-points`) | 15% | 11% | All 6 routes & verified mutations implemented; -4% blocked by missing backend GET list endpoints for POs/GRNs/tasks/partners/assignments |
| M6 Finance, HR, Reports & Admin | 15% | 12% | All 7 routes & verified CoA/journals/reports/payslips/audit/compliance implemented; -3% blocked by missing GET list endpoints & Backend M3 outbox replay |
| M7 QA, Security, Responsive, A11y & E2E | 10% | 5% | Lint/typecheck/build/29 Vitest tests/mock guard/static security scan PASSED; -5% pending Playwright browser E2E, viewport visual checks, axe-core, and live backend integration |
| **Total** | **100%** | **84%** | **84% complete (100% of backend-supported frontend scope implemented)** |

---

## 3. Audit Findings & Severity Register

### Finding F-01 — Blanket Global Admin Bypass on Clinical/Financial/HR/Customer-Self Capabilities
- **Severity:** **High**
- **Description:** Pre-existing `frontend/src/lib/permissions/capabilities.ts` (M0/M1) contained `if (principal.isGlobalAdmin) return true;` inside `hasCapability` and `hasAnyCapability`, bypassing explicit capability checks for clinical (`prescriptions:*`), financial (`finance:*`, `payments:*`), HR (`hr:*`), and customer-self (`customers:self`, `hr:payslips:self`) routes and controls.
- **Evidence:** Phase 0 audit of `frontend/src/lib/permissions/capabilities.ts` lines 88–100.
- **Impact:** Global admin users without explicit clinical/financial/HR permissions would see sensitive pharmacist queues, refund triggers, or self-only screens in UI (even though backend RLS/RBAC would reject API calls).
- **Root Cause:** Early M1 helper generalized admin permissions before Gate #3 hardening.
- **Fixed:** **Yes.** Replaced with `NO_GLOBAL_ADMIN_BYPASS_PREFIXES` (`prescriptions:`, `customers:self`, `finance:`, `payments:`, `hr:`), structured `CapabilityExpression` (`allOf`/`anyOf`), and separate page-level vs. action-level predicates.
- **Files Changed:** `frontend/src/lib/permissions/capabilities.ts`, `frontend/src/lib/permissions/navigation.ts`, `FRONTEND_ROUTE_PERMISSION_MATRIX.md`.
- **Verification:** Automated unit & component tests in `foundation.test.ts` and `auth-and-scope.test.tsx` verify `isGlobalAdmin: true` without `prescriptions:review` is denied access to `/erp/prescriptions`.
- **Residual Risk:** Low (UX layer fixed; backend `PermissionsGuard` line 31 still contains `if (req.actor.isGlobalAdmin) return true;` and should be reviewed in Backend M2 hardening).

### Finding F-02 — Direct Browser-to-Backend API Calls & Missing BFF Security Perimeter
- **Severity:** **Critical**
- **Description:** Pre-existing `frontend/src/lib/api/client.ts` targeted `http://localhost:3000/api/v1` directly and accepted raw `accessToken` strings in client code, lacking the approved Next.js Same-Origin BFF, CSRF checks, SSRF/path-traversal allowlist, and `@supabase/ssr` `HttpOnly` cookie session flow.
- **Evidence:** Phase 0 inspection of `frontend/src/lib/api/client.ts` and `frontend/package.json` (lacking `@supabase/ssr`).
- **Impact:** Exposed auth architecture to client token storage risks, CORS complexity, and lacked server-side allowlist/header-scrubbing protection.
- **Root Cause:** M2 had not yet been implemented.
- **Fixed:** **Yes.** Installed `@supabase/ssr` + `@supabase/supabase-js`; implemented `src/app/api/bff/[...path]/route.ts`, `src/lib/api/bff-allowlist.ts`, `src/app/api/auth/*`, `src/proxy.ts`, and updated `src/lib/api/client.ts` to default to `/api/bff` with `X-CareGrid-Request: 1` and zero client token storage.
- **Files Changed:** `frontend/package.json`, `frontend/src/lib/api/bff-allowlist.ts`, `frontend/src/lib/api/client.ts`, `frontend/src/app/api/bff/[...path]/route.ts`, `frontend/src/app/api/auth/**`, `frontend/src/proxy.ts`.
- **Verification:** 11 dedicated security tests in `security-and-bff.test.ts` passed (SSRF, traversal, cookie scrubbing, CSRF, open-redirect).
- **Residual Risk:** Medium until live Supabase Auth OIDC cookies are exercised end-to-end against a real staging Supabase project.

### Finding F-03 — High-Severity Vulnerability in `zod < 4.6.6` (`GHSA-mrhx-c7xc-m3w5`)
- **Severity:** **High**
- **Description:** `npm audit` reported 1 High severity vulnerability in `zod@3.24.4`: memory exhaustion when validating oversized constrained collections (`GHSA-mrhx-c7xc-m3w5`).
- **Evidence:** `npm audit` executed in `frontend/` on 2026-12-13.
- **Impact:** Crafted large payloads could cause excessive memory consumption during Zod validation on Next.js server routes.
- **Root Cause:** Upstream Zod v3 vulnerability; fix requires major version upgrade (`zod@4.6.7`, breaking change with `@hookform/resolvers` and Zod v3 schemas).
- **Fixed:** **Mitigated (not upgraded)** — Per Phase 1 constraints ("Do not upgrade major dependencies merely because newer versions exist"), left lockfile-compatible `zod@3.x` in place and enforced strict BFF body size caps (`1 MB` standard JSON, `14 MB` prescription upload) before JSON/Zod parsing.
- **Files Changed:** `frontend/src/lib/api/bff-allowlist.ts`, `frontend/src/app/api/bff/[...path]/route.ts`.
- **Verification:** `npm audit` executed and recorded; BFF byte-size guard implemented.
- **Residual Risk:** Medium — schedule a dedicated Zod v4 migration PR with `@hookform/resolvers` compatibility verification before public launch.

### Finding F-04 — Production CSP Permits `'unsafe-inline'` for `script-src`
- **Severity:** **Medium**
- **Description:** Static `Content-Security-Policy` in `frontend/next.config.ts` currently includes `script-src 'self' 'unsafe-inline'` and `connect-src 'self' https:`.
- **Evidence:** `frontend/next.config.ts` lines 13–24.
- **Impact:** Weakens XSS defense-in-depth compared to strict per-request nonce CSP.
- **Root Cause:** Next.js App Router requires dynamic per-request nonce propagation from `src/proxy.ts` for strict `script-src 'nonce-...'`, which forces dynamic rendering on all routes.
- **Fixed:** **Partially mitigated** (baseline CSP + `frame-ancestors 'none'` + `object-src 'none'` + zero `dangerouslySetInnerHTML` verified by static scan). Strict nonce upgrade remains a pre-production task.
- **Files Changed:** `frontend/next.config.ts`.
- **Verification:** Static scan confirmed 0 `dangerouslySetInnerHTML` usages across `frontend/src/`.
- **Residual Risk:** Medium until per-request CSP nonces and exact production `img-src`/`connect-src` allowlists are enabled.

### Finding F-05 — Missing ESLint Import Boundary Blocking Direct Mock Imports
- **Severity:** **Medium**
- **Description:** `frontend/eslint.config.mjs` lacked the documented `no-restricted-imports` rule prohibiting `src/app/**`, `src/features/**`, and `src/components/**` from importing `lib/api/mocks/*`.
- **Evidence:** Phase 0 audit of `frontend/eslint.config.mjs`.
- **Impact:** Risk of accidental mock fixture leakage into production pages.
- **Root Cause:** Omitted during M0 scaffolding.
- **Fixed:** **Yes.** Added strict ESLint `no-restricted-imports` rule in `frontend/eslint.config.mjs`.
- **Files Changed:** `frontend/eslint.config.mjs`.
- **Verification:** `npm run lint` passed with 0 errors and static scan confirmed 0 mock imports.
- **Residual Risk:** Low.

### Finding F-06 — React Rules-of-Hooks Violation in `PublicShell`
- **Severity:** **Medium**
- **Description:** Initial integration of `useAuth`/`useCart` in `PublicShell` wrapped hook calls inside `try/catch` blocks.
- **Evidence:** ESLint `react-hooks/rules-of-hooks` error during Phase 4 verification.
- **Impact:** Could corrupt React hook call ordering across renders.
- **Root Cause:** Attempted defensive optional context lookup via exception catching.
- **Fixed:** **Yes.** Exported unconditional `useOptionalAuth()` and `useOptionalCart()` hooks calling `React.useContext` directly.
- **Files Changed:** `frontend/src/providers/auth-provider.tsx`, `frontend/src/providers/cart-provider.tsx`, `frontend/src/components/layout/public-shell.tsx`.
- **Verification:** `npm run lint` passed with 0 errors and all 29 Vitest tests passed.
- **Residual Risk:** None.

### Finding F-07 — Backend Contract Gaps (19 Unimplemented List/Replay Endpoints & Incomplete OpenAPI Schemas)
- **Severity:** **High (External Backend Dependency)**
- **Description:** 19 list/replay endpoints needed for full ERP tabular views (customer own prescription history, categories list, staff customer list, PO/GRN/invoice lists, partner/settlement lists, payment/refund lists, journal/period lists, HR lists, warehouse/logistics lists, outbox dead-letter replay) do not exist in `openapi.generated.json`. Additionally, OpenAPI omits response envelope schemas and spatial query params.
- **Evidence:** Direct programmatic audit of all 118 paths in `openapi.generated.json`.
- **Impact:** Frontend cannot render live tabular registers for those sub-workflows without backend additions.
- **Root Cause:** Backend Phase 1 implemented mutation workflows first; read list APIs and M3 outbox replay remain scheduled.
- **Fixed:** **Safely handled in frontend** via explicit `<ContractUnavailableCard />` notices on every affected page (zero fabricated data or fake success). Full catalog documented in [FRONTEND_BACKEND_DEPENDENCIES.md](file:///i:/ERP-pharmacy-antigravity-repo/docs/frontend/FRONTEND_BACKEND_DEPENDENCIES.md).
- **Residual Risk:** High for full ERP operational rollout until backend delivers those endpoints.

### Finding F-08 — Vite Config CommonJS/ESM Warning in Vitest
- **Severity:** **Low / Informational**
- **Description:** `vitest run` emits a non-blocking warning that `vitest.config.ts` uses ESM syntax without `"type": "module"` or `.mts` extension.
- **Evidence:** Observed during `npm test` execution.
- **Impact:** None currently; future Vite major versions may require renaming to `vitest.config.mts`.
- **Fixed:** Deferred (non-blocking technical debt).

---

## 4. Module Completion Matrix

| Module | Canonical Route(s) | Status | Verified APIs Used | Blocked / Planned APIs |
| --- | --- | --- | --- | --- |
| Auth & Session | `/login`, `/register`, `/verify`, `/forgot-password`, `/reset-password`, `/api/auth/*`, `/api/bff/*`, `src/proxy.ts` | **Implemented** | Supabase SSR, `POST /identity/register/customer`, `GET /identity/me` | Live Supabase Auth project E2E |
| Public Storefront | `/`, `/medicines`, `/medicines/[id]`, `/categories`, `/pharmacies`, `/about`, `/contact` | **Implemented (1 planned)** | `GET /catalog/products`, `GET /catalog/products/{id}`, `POST /pricing/calculate`, `GET /organizations/regions`, `GET /organizations/delivery-zones/match`, `GET /pickup-points/nearby` | `GET /catalog/categories` |
| Customer Portal | `/account`, `/account/addresses`, `/account/settings`, `/account/prescriptions`, `/account/prescriptions/[id]`, `/account/orders`, `/account/orders/[id]` | **Implemented (1 planned)** | `/customers/me/*`, `POST/GET /prescriptions*`, `/orders*`, `/notifications/*`, `/logistics/assignments/{id}/tracking` | `GET /prescriptions` (customer list) |
| ERP Core | `/erp/dashboard`, `/erp/organizations`, `/erp/catalog`, `/erp/pricing`, `/erp/customers`, `/erp/prescriptions`, `/erp/orders`, `/erp/inventory`, `/erp/notifications` | **Implemented (1 planned)** | `/organizations*`, `/catalog/products`, `/pricing/*`, `/prescriptions/queue`, `/orders*`, `/inventory*`, `/reporting/*`, `/notifications/*` | `GET /customers` |
| Operations | `/erp/procurement`, `/erp/warehouses`, `/erp/fulfillment`, `/erp/partners`, `/erp/logistics`, `/erp/pickup-points` | **Mutations Implemented; Lists Planned** | `GET/POST /procurement/suppliers`, PO/GRN/warehouse/partner/logistics/pickup POSTs | List GETs for POs, GRNs, invoices, tasks, partners, settlements, riders, assignments |
| Finance, HR, Reports & Admin | `/erp/payments`, `/erp/refunds`, `/erp/finance`, `/erp/accounting`, `/erp/hr`, `/erp/reports`, `/erp/administration` | **Implemented (Lists & Outbox Planned)** | `/payments/*`, `/finance/accounts`, `/finance/journals*`, `/finance/reports/*`, `/hr/me/payslips`, `/hr/payroll/*`, `/reporting/*`, `/identity/*`, `/audit/logs`, `/administration/*` | List GETs for payments, refunds, journals, periods, HR; Outbox dead-letter replay |

---

## 5. Responsive Design, Accessibility & Performance Assessment

- **Responsive Design (Code & Structure Verified; Live Browser Screenshots Pending):**
  - `DataTable` renders desktop tabular layouts `>= 768px` and stacked cards `< 768px` to prevent horizontal overflow on `360px` / `390px` viewports.
  - `ErpShell` collapses cleanly on tablet/desktop and switches to a slide-over `Drawer` on mobile (`< 768px`) with scope switcher inside the drawer.
  - `ErpLogisticsPage` uses `size="lg"` touch targets for mobile rider status updates and explicit click-gated geolocation prompts.
- **Accessibility (WCAG 2.2 AA Target — Static/Unit Verified; Automated axe-core Browser Audit Pending):**
  - Semantic landmarks (`<header>`, `<nav>`, `<main>`, `<footer>`, `<aside>`), skip links (`Skip to main content`, `Skip to ERP workspace`), `aria-current="page"`, `role="alert"`, `role="status"`, `aria-invalid`, `aria-live="polite"`, and visible emerald `:focus-visible` outlines are implemented across shared primitives.
- **Performance:**
  - Production Turbopack build compiled cleanly in `2.0s` (`48` static routes pre-rendered in `1.5s`; dynamic routes `/api/*`, `/medicines/[id]`, `/account/orders/[id]`, `/account/prescriptions/[id]` server-rendered on demand).
  - Sensitive/PHI/financial/HR queries use `staleTime: 0, gcTime: 0` to eliminate stale clinical data retention; catalog/org lists use bounded pagination (`limit: 12–25`).

---

## 6. Deployment Blockers & Recommended Next Steps

1. **Backend Priority 1:** Implement the 19 missing GET list/replay endpoints documented in [FRONTEND_BACKEND_DEPENDENCIES.md](file:///i:/ERP-pharmacy-antigravity-repo/docs/frontend/FRONTEND_BACKEND_DEPENDENCIES.md) and enrich `openapi.generated.json` with response envelopes, error schemas, `Idempotency-Key` headers, and spatial query parameter annotations.
2. **Security Priority 1:** Wire per-request CSP nonces in `src/proxy.ts` and restrict `img-src`/`connect-src` to exact production Supabase Storage and map vendor origins.
3. **Dependency Priority 1:** Plan controlled upgrade of `zod` to `>= 4.6.6` (with `@hookform/resolvers` validation) to resolve `GHSA-mrhx-c7xc-m3w5`.
4. **QA Priority 1:** Execute Playwright E2E + axe-core + viewport (`360px`, `390px`, `768px`, `1024px`, `1440px`) regression tests against a staging instance of the CareGrid NestJS backend + PostgreSQL/PostGIS + Supabase Auth.
