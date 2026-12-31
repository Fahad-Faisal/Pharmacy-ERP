# CareGrid Pharmacy ERP — Consolidated Final CTO Technical Audit

**Audit Date:** 2026-12-13  
**Scope:** Full-stack audit & consolidated engineering finalization across CareGrid NestJS/Fastify backend (`src/`, `test/`, `migrations/`, `openapi.generated.json`) and Next.js 16 App Router frontend (`frontend/`).  
**Final Verdict:** **`READY FOR STAGING, NOT PRODUCTION`**  
**Consolidated Weighted Completion:** **82%** *(Implementation: 54/60%; Verification & Live Integration: 28/40%)*

---

## 1. Executive Summary

An independent full-stack preflight audit was performed across both the NestJS backend and Next.js 16 frontend without relying on prior status claims. The preflight uncovered **five real defects** missed or left open by earlier audits—including a **Critical full-stack `snake_case` vs. `camelCase` JSON contract mismatch** between PostgreSQL queries and frontend DTOs, a **High-severity backend blanket global-admin bypass** in `PermissionsGuard` and `PrescriptionsService`, a **High-severity mixed public/private BFF allowlist flaw** on `/catalog/products` and `/organizations/regions`, the **High-severity Zod advisory (`GHSA-mrhx-c7xc-m3w5`)**, and **four clearly-specified missing backend read endpoints** (`GET /prescriptions`, `GET /catalog/categories`, `GET /catalog/generics`, `GET /catalog/manufacturers`) plus missing spatial OpenAPI query annotations.

All five defects were resolved at their root causes, verified through consolidated backend Jest tests (`16/16`), frontend Vitest tests (`30/30`), strict TypeScript + ESLint (0 errors, 0 warnings across both apps), `npm audit` (**0 vulnerabilities in `frontend/`**), production builds for both apps, compiled bundle secret scanning (`64/64` files clean), and **real headless Google Chrome Playwright verification** against a live `next start` production server covering HTTP security headers (`6/6`), live BFF security probes (`5/5`), responsive overflow (`35/35` across `360px`–`1440px`), and automated `axe-core` WCAG 2.2 AA checks (`7/7` routes with `0` violations).

The platform is **READY FOR STAGING**, where live PostgreSQL/PostGIS migrations, RLS runtime role tests, and Supabase Auth OIDC end-to-end flows can be executed, and is **NOT PRODUCTION-READY** until those live integration gates, the remaining 15 backend GET list/replay endpoints, backend dependency patches, and per-request CSP nonces are completed.

---

## 2. Transparent Weighted Completion Methodology

To distinguish implemented code from live-integrated, end-to-end verified behavior (and award **0%** for documentation alone):

| Dimension | Max Weight | Earned | Honest Basis |
| --- | :---: | :---: | --- |
| **A. Foundation, BFF, Auth, State, Money & Idempotency** | 15% | **15%** | Hardened BFF (split public/auth rules, CSRF, SSRF, cookie scrub), Supabase SSR, `proxy.ts`, `BigInt` poisha, per-intent idempotency, `snake_case` normalizer, backend `PermissionsGuard` hardened |
| **B. Public Storefront & Customer Portal (13 routes)** | 15% | **15%** | 100% of public & customer routes now wired to live backend endpoints including newly added `GET /catalog/categories` & `SELF`-scoped `GET /prescriptions` |
| **C. ERP Core Modules (9 routes)** | 15% | **14%** | All 9 routes wired; `-1%` for unimplemented staff `GET /api/v1/customers` |
| **D. Operations, Finance, HR, Reports & Admin (13 routes)** | 15% | **10%** | All verified mutations, reports, CoA, payslips, audit & compliance wired; `-5%` for 14 remaining backend GET list/replay endpoints safely represented as `<ContractUnavailableCard />` |
| **E. Static Checks, Builds, Bundle Scan & Frontend CVEs** | 10% | **10%** | Backend & frontend `tsc`, `eslint` (0 warnings), builds, mock-mode guard, 64-file bundle scan, and frontend `npm audit` (`0` vulnerabilities after Zod v4 upgrade) all PASS |
| **F. Automated Unit, Integration & Security Suites** | 10% | **10%** | 16/16 backend Jest unit tests + 30/30 frontend Vitest unit/integration/security tests PASS |
| **G. Live Production Server Browser, Responsive & A11y** | 10% | **8%** | 6/6 live headers, 5/5 live BFF probes, 35/35 zero-overflow viewports (`360px`–`1440px`), 7/7 axe-core `0` violations, 8 screenshots PASS; `-2%` for authenticated multi-role Playwright flows pending live staging credentials |
| **H. Live PostgreSQL/PostGIS + Supabase Auth E2E & RLS** | 10% | **0%** | **NOT RUN** — no live PostgreSQL/PostGIS database or Supabase Auth project provisioned in local environment |
| **Total Consolidated Score** | **100%** | **82%** | **Implemented: 54/60% (90%) • Verified/Integrated: 28/40% (70%)** |

---

## 3. Master Defect Register & Resolution Evidence

| ID | Severity | Module / Files | Root Cause | Fixed? | Verification | Residual Risk |
| --- | :---: | --- | --- | :---: | --- | --- |
| **DEF-01** | **Critical** | `frontend/src/lib/api/client.ts`, `normalize.ts` | Backend SQL services return `snake_case` DB columns (`brand_name`, `total_amount`, `address_line1`), while frontend DTOs read `camelCase` (`brandName`, `totalAmount`, `addressLine1`), causing blank UI fields on live backend integration. | **Fixed** | Added deterministic recursive `camelizeKeys()` normalizer in `client.ts`; verified in `security-and-bff.test.ts`. | Low |
| **DEF-02** | **High** | `src/common/guards/permissions.guard.ts`, `src/modules/prescriptions/prescriptions.service.ts` | Backend granted blanket `isGlobalAdmin` bypass for clinical (`prescriptions:*`), customer-self (`customers:self`), financial (`finance:*`, `payments:*`), and HR (`hr:*`) endpoints, diverging from frontend Gate #3 rules. | **Fixed** | Removed blanket bypass on sensitive prefixes in `PermissionsGuard` and `PrescriptionsService`; verified via 10 new Jest tests in `test/unit/permissions-guard.spec.ts`. | Low (verify against live DB RLS in staging) |
| **DEF-03** | **High** | `frontend/src/lib/api/bff-allowlist.ts` | Mixed `['GET', 'POST']` rules with `isPublic: true` on `/catalog/products` and `/organizations/regions` allowed unauthenticated `POST` requests past the BFF auth gate before reaching backend `JwtAuthGuard`. | **Fixed** | Split all mixed public-GET / auth-POST routes into separate allowlist rules; verified via unit test & live `POST /api/bff/catalog/products` -> `401` probe. | None |
| **DEF-04** | **High** | `frontend/package.json` (`zod@3.25.76`) | Upstream advisory `GHSA-mrhx-c7xc-m3w5` (Zod memory exhaustion on oversized constrained collections). | **Fixed** | Verified `@hookform/resolvers@5.9.2` supports Zod v4; upgraded `zod` to `^4.6.7`, updated `env.ts`, verified `npm audit` = **0 vulnerabilities**, `tsc`, `eslint`, `vitest`, `next build`, and live browser Zod form validation. | None |
| **DEF-05** | **High** | `src/modules/prescriptions/`, `src/modules/catalog/`, `organizations.controller.ts`, `pickup-points.module.ts` | Missing clearly-specified customer `GET /prescriptions`, public `GET /catalog/categories`, `GET /catalog/generics`, `GET /catalog/manufacturers`, and missing `@ApiProperty` query params on spatial routes. | **Fixed** | Added 4 read endpoints + `@ApiProperty` annotations, regenerated `openapi.generated.json` (118 paths / 122 operations), wired `/categories` and `/account/prescriptions` live. | None |
| **DEF-06** | **Medium** | `frontend/next.config.ts` | CSP allowed wildcard `connect-src 'self' https:` and `img-src ... https:`; production lacked `Strict-Transport-Security`. | **Fixed (Partial)** | Restricted `connect-src` and `img-src` to `'self'` (+ exact configured Supabase origin only) and added HSTS in production; verified via live `next start` header probe. `script-src 'unsafe-inline'` remains pending dynamic nonce architecture. | Medium |
| **DEF-07** | **High** | Backend `package.json` (`npm audit`) | 26 backend npm advisories (22 moderate, 4 high: `deepmerge-ts`/`effect` via `prisma` dev CLI, `glob`/`minimatch` via `@nestjs/cli`/`jest`, and runtime `uuid < 11.1.1` moderate). | **Open (Documented)** | Ran root `npm audit`; major upgrades (`prisma@7`, `@nestjs/cli@12`, `uuid@14`) require dedicated breaking-change testing. | Medium |
| **DEF-08** | **High** | Backend missing GET list & M3 outbox replay APIs | 15 operational list/replay endpoints not yet specified/implemented in backend services. | **Safely Bounded** | Frontend displays `<ContractUnavailableCard />` with zero fake data; tracked in [FINAL_BACKEND_DEPENDENCIES.md](file:///i:/ERP-pharmacy-antigravity-repo/docs/final-cto-audit/FINAL_BACKEND_DEPENDENCIES.md). | High for full ERP rollout |

---

## 4. Architecture, Browser, Responsive & Accessibility Verification Highlights

- **Route Integrity:** 51 compiled App Router routes + Next.js 16 `ƒ Proxy (Middleware)` with zero route collisions (`/account/*` vs. `/erp/*`).
- **Live Browser & Responsive (`docs/final-cto-audit/screenshots/`):** 35/35 viewport tests (`360px`, `390px`, `768px`, `1024px`, `1440px` across `/`, `/medicines`, `/pharmacies`, `/login`, `/register`, `/erp/dashboard`, `/forbidden`) measured **exact 0px horizontal overflow** (`scrollWidth === innerWidth`) and **0 uncaught console/page errors**.
- **Automated Accessibility (`axe-core` WCAG 2.0/2.1/2.2 AA):** **0 violations** across all 7 audited live routes.
- **Exact Money & Idempotency:** Verified zero floating-point monetary arithmetic (`BigInt` poisha minor units + decimal string formatting) and per-intent `Idempotency-Key` lifecycle with automatic retry strictly disabled on all payment, refund, settlement, and journal mutations.

---

## 5. Recommended Next Actions (Prioritized)

1. **Staging Provisioning (P0):** Provision a staging Supabase PostgreSQL/PostGIS + Supabase Auth environment, run `migrations/001..010` + `scripts/seed.ts`, and execute backend `test:integration`, `test:security`, `test:concurrency` plus authenticated Playwright E2E flows.
2. **Backend Contract Completion (P1):** Implement the remaining 15 read/list and M3 outbox replay endpoints in [FINAL_BACKEND_DEPENDENCIES.md](file:///i:/ERP-pharmacy-antigravity-repo/docs/final-cto-audit/FINAL_BACKEND_DEPENDENCIES.md) and enrich OpenAPI response envelope schemas for automated TypeScript client codegen.
3. **Production Hardening (P1):** Wire per-request CSP nonces in `src/proxy.ts` to remove `script-src 'unsafe-inline'`, and upgrade backend `uuid` / dev tooling in a dedicated dependency PR.
