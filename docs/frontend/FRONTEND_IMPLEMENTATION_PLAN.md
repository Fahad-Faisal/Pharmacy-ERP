# CareGrid Pharmacy ERP — Frontend Implementation Plan (M0–M7)

**Architecture Reference:** [FRONTEND_ARCHITECTURE.md](file:///i:/ERP-pharmacy-antigravity-repo/FRONTEND_ARCHITECTURE.md) (v1.1)  
**Backend Reference:** [ARCHITECTURE.md](file:///i:/ERP-pharmacy-antigravity-repo/ARCHITECTURE.md) (v2.2) & [openapi.generated.json](file:///i:/ERP-pharmacy-antigravity-repo/openapi.generated.json) (`118` paths)

---

## Milestone Status Overview

| Milestone | Scope | Dependencies | Status |
| --- | --- | --- | --- |
| **M0** | Repository Audit, Frontend Architecture Docs & Next.js Foundation | None | **Done** |
| **M1** | Design System Tokens, Shared UI Primitives & Collision-Free Public/ERP Shells (`/`, `/erp/dashboard`, `/forbidden`) | M0 | **Done** |
| **M2** | Next.js 16 `src/proxy.ts`, Same-Origin BFF (`/api/bff/*`), Supabase Auth SSR (`HttpOnly` Cookies), Principal Hydration & Scope Switcher | M1 | **Implemented (Unit/Security Verified; Live Supabase E2E Pending)** |
| **M3** | Public Pharmacy (`/medicines`, `/pharmacies`) & Customer Portal (`/account/*`, `/account/prescriptions`, `/account/orders`) | M2 | **Implemented (2 Backend List Endpoints Planned)** |
| **M4** | ERP Core (`/erp/dashboard`, `/erp/organizations`, `/erp/catalog`, `/erp/pricing`, `/erp/customers`, `/erp/prescriptions`, `/erp/orders`, `/erp/inventory`) | M2 | **Implemented (1 Backend List Endpoint Planned)** |
| **M5** | Operations (`/erp/procurement`, `/erp/warehouses`, `/erp/partners`, `/erp/fulfillment`, `/erp/logistics`, `/erp/pickup-points`) & Mobile Rider UX | M4 | **Mutations Implemented (List GET Endpoints Planned)** |
| **M6** | Back Office (`/erp/payments`, `/erp/refunds`, `/erp/finance`, `/erp/accounting`, `/erp/hr`, `/erp/notifications`, `/erp/reports`, `/erp/administration`) | M4, M5 | **Implemented (List GETs & Backend M3 Outbox Replay Planned)** |
| **M7** | OpenAPI Typegen Alignment, Playwright E2E, Accessibility, Security (CSP Nonce + Mock-Build CI Gate) & Failure-Mode QA | M3–M6 | **In Progress (Static/Unit/Security/Build Passed; Playwright E2E, Live Backend & CSP Nonce Pending)** |

---

## Detailed Milestone Breakdown

### M0 — Repository Audit and Foundation *(Done)*
- **Deliverables**: Root frontend architecture docs (`FRONTEND_ARCHITECTURE.md`, `FRONTEND_IMPLEMENTATION_PLAN.md`, `FRONTEND_ROUTE_PERMISSION_MATRIX.md`, `FRONTEND_API_INTEGRATION.md`, `FRONTEND_ARCHITECTURE_REVIEW.md`); `frontend/` Next.js 16 App Router scaffold, Zod env validation (`env.ts`), exact BDT string formatter (`money.ts`), centralized `fetch` API client (`client.ts`, `errors.ts`), capability & `/erp/*` navigation config (`capabilities.ts`, `navigation.ts`), TanStack Query setup, build-time mock-mode guard + CSP in `next.config.ts`.
- **Acceptance Criteria**: Clean `eslint`, `tsc --noEmit`, `vitest run`, `next build`; zero secrets; build fails if `NEXT_PUBLIC_API_MODE=mock` in production.

### M1 — Design System and Application Shell *(Done)*
- **Deliverables**: `tokens.css`, 15 accessible UI primitives, `DataTable` (sort, paginate, search, column toggle, skeletons, empty/error states, responsive mobile cards), `MoneyDisplay`, `MetricCard`, `OrderTimeline`, `FileUpload`, `ConfirmationDialog`, `PermissionDenied`, `PublicShell`, `ErpShell`, and collision-free baseline routes (`/`, `/erp/dashboard`, `/forbidden`).
- **Acceptance Criteria**: Zero route collisions (`/erp/*` uses real `src/app/erp/` segment); responsive shell verified in unit/component tests; zero module business logic inside shared shells; zero fabricated metrics or stock data.

### M2 — Authentication, BFF Proxy & Permissions *(Next Milestone)*
- **Files / Modules**: `frontend/src/proxy.ts` (Next.js 16 session refresh + UX redirect only), `frontend/src/app/api/bff/[...path]/route.ts`, `frontend/src/app/api/auth/logout/route.ts`, `frontend/src/lib/auth/*`, `frontend/src/app/(auth)/*` (`/login`, `/register`, `/verify`, `/forgot-password`, `/reset-password`), `frontend/src/features/auth/*`, capability + org/location scope context provider hydrated from `GET /api/v1/identity/me`, CSP nonce injection.
- **Tests**: BFF `HttpOnly` cookie forwarding & refresh, `401` cache clearing + safe relative `next` redirect allowlist, `403` missing capability vs `FORBIDDEN_SCOPE` handling, logout cookie clearing, CSRF origin/header verification, MSW auth contract tests.
- **Acceptance Criteria**: Refresh/access tokens never exposed to browser JS/localStorage; `proxy.ts` is documented & tested as non-authoritative UX layer while backend enforces real auth.

### M3 — Public Pharmacy and Customer Experience
- **Files / Modules**: `frontend/src/app/(public)/medicines/*`, `categories/*`, `pharmacies/*`, `about/*`, `contact/*`; `frontend/src/app/(customer)/account/*` (`page.tsx`, `prescriptions/*`, `orders/*`, `addresses/*`, `settings/*`); `frontend/src/features/catalog/*`, `customers/*`, `orders/*`, `prescriptions/*`.
- **Tests**: Medicine search & Rx badges, server-authoritative checkout totals, per-intent `Idempotency-Key` reuse on retries & regeneration on payload edit, partial availability proposal decision (`PROCEED_WITH_AVAILABLE | WAIT | CANCEL`), prescription file upload validation & private signed-URL viewer.
- **Risks**: `GET /api/v1/prescriptions` (customer list) and `GET /api/v1/catalog/categories` are not yet in `openapi.generated.json` (tracked in `FRONTEND_API_INTEGRATION.md §6`); screens must gracefully reflect planned backend read contracts without fabricating live data.

### M4 — ERP Core (`/erp/*`)
- **Files / Modules**: `frontend/src/app/erp/dashboard/*`, `organizations/*`, `catalog/*`, `pricing/*`, `customers/*`, `prescriptions/*`, `orders/*`, `inventory/*`.
- **Tests**: Server pagination/filters, org-scoped pharmacist review queue isolation, FEFO batch & legal/custodian ownership display, dual-step stock adjustment approval UI.

### M5 — Operations (`/erp/*`)
- **Files / Modules**: `frontend/src/app/erp/procurement/*`, `warehouses/*`, `partners/*`, `fulfillment/*`, `logistics/*`, `pickup-points/*`; mobile-first rider view (`360px`/`390px`) & map adapter (`src/lib/maps/*`).
- **Tests**: PO/GRN workflow transitions, partner isolation, pick/pack split fulfillment, mobile rider touch-target & explicit GPS consent indicator tests.

### M6 — Finance and Back Office (`/erp/*`)
- **Files / Modules**: `frontend/src/app/erp/payments/*`, `refunds/*`, `finance/*`, `accounting/*`, `hr/*`, `notifications/*`, `reports/*`, `administration/*`.
- **Tests**: Immutable posted journal presentation (reversal-only UI), exact BDT decimal display, employee self-only payslip view, audited admin outbox replay confirmation modal with mandatory reason.

### M7 — Integration and Quality
- **Files / Modules**: OpenAPI typegen pipeline (`openapi-typescript`), `frontend/e2e/*` Playwright specs, axe accessibility suite, CI production mock-mode rejection test, API/auth/network failure simulation.
- **Acceptance Criteria**: All E2E, responsive (`360px`/`390px`/`768px`/`1024px`/`1440px`), accessibility, and security tests pass; honest readiness report produced without unverified production guarantees.
