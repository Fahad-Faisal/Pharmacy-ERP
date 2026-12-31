# CareGrid Pharmacy ERP — Consolidated Engineering Finalization Changelog

**Date:** 2026-12-13  
**Git Operations:** None performed (no commits, pushes, merges, or deployments).

---

## Backend Changes (`src/`, `test/`, `openapi.generated.json`)
- **`src/common/guards/permissions.guard.ts`**: Removed unsafe blanket `isGlobalAdmin` / `*` bypass for sensitive clinical (`prescriptions:*`), customer-self (`customers:self`), financial (`finance:*`, `payments:*`), and HR (`hr:*`) permissions; added verified `GLOBAL` + `SYSTEM_ADMIN` scope check for non-sensitive admin fallbacks.
- **`src/modules/prescriptions/prescriptions.service.ts` & `prescriptions.controller.ts`**:
  - Removed `actor.isGlobalAdmin` bypass from `reviewPrescription` and `loadAndAuthorizePrescription` (strictly requires explicit `prescriptions:review` or customer ownership).
  - Added `GET /api/v1/prescriptions` (`listMyPrescriptions`, strictly `SELF`-scoped, paginated, `@RequirePermissions('prescriptions:read')`).
- **`src/modules/catalog/catalog.service.ts` & `catalog.controller.ts`**:
  - Added `@Public() GET /api/v1/catalog/categories`, `@RequirePermissions('catalog:read') GET /api/v1/catalog/generics`, and `GET /api/v1/catalog/manufacturers`.
- **`src/modules/organizations/organizations.controller.ts` & `src/modules/pickup-points/pickup-points.module.ts`**:
  - Added `@ApiProperty` / `@ApiPropertyOptional` decorators to `NearbyZonesQueryDto` and `DiscoverPickupPointsQueryDto` so spatial query parameters appear in OpenAPI.
- **`test/unit/permissions-guard.spec.ts`**: Added 10 Jest unit tests verifying strict authorization and zero blanket global-admin bypass on sensitive capabilities.
- **`openapi.generated.json`**: Regenerated cleanly (`118` paths / `122` operations).

## Frontend Changes (`frontend/`)
- **`frontend/package.json` & `frontend/package-lock.json`**:
  - Upgraded `zod` to `^4.6.7`, resolving High-severity advisory `GHSA-mrhx-c7xc-m3w5` (`npm audit` now reports **0 vulnerabilities**).
  - Added `playwright-core` and `axe-core` devDependencies for real browser/responsive/accessibility verification.
- **`frontend/next.config.ts`**: Removed wildcard `connect-src 'self' https:` and `img-src ... https:` in favor of `'self'` + exact configured Supabase origin; added production `Strict-Transport-Security`.
- **`frontend/src/lib/config/env.ts`**: Updated custom Zod issue syntax to Zod v4 compatible `code: 'custom'`.
- **`frontend/src/lib/api/normalize.ts` & `frontend/src/lib/api/client.ts`**: Added recursive `camelizeKeys()` response normalizer so backend PostgreSQL `snake_case` columns map cleanly to frontend `camelCase` DTOs without altering monetary strings.
- **`frontend/src/lib/api/bff-allowlist.ts`**: Split mixed public-GET / authenticated-POST allowlist entries so unauthenticated writes fail closed (`401`) at the BFF; added `GET /prescriptions`, `GET /catalog/categories`, `GET /catalog/generics`, and `GET /catalog/manufacturers`.
- **`frontend/src/app/(public)/categories/page.tsx` & `medicines/page.tsx`**: Replaced planned unavailable notice with live `GET /api/v1/catalog/categories` browsing + `categoryId` filtering.
- **`frontend/src/app/(customer)/account/prescriptions/page.tsx`**: Replaced planned unavailable notice with live `SELF`-scoped `GET /api/v1/prescriptions` history table.
- **`frontend/src/lib/__tests__/security-and-bff.test.ts`**: Added tests for split public-GET vs. auth-POST BFF rules and `camelizeKeys()` PostgreSQL row normalization.
- **`frontend/scripts/verify-browser.mjs`**: Added reusable live production-server Playwright, header, BFF, responsive (`360px`–`1440px`), screenshot, and `axe-core` WCAG 2.2 AA verification harness.

## Documentation Created / Updated
- Created `docs/final-cto-audit/` containing all 8 final CTO audit deliverables + `browser-verification-report.json` + 8 responsive PNG screenshots (`screenshots/`).
- Updated `FRONTEND_API_INTEGRATION.md` to reflect the 4 newly verified backend read endpoints and OpenAPI spatial parameter annotations.
