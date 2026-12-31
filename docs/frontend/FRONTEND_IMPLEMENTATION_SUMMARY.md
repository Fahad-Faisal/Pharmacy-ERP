# CareGrid Pharmacy ERP — Frontend Implementation Summary

**Date:** 2026-12-13  
**Frontend Root:** `frontend/`  
**Stack:** Next.js 16.5.1 (App Router + `src/proxy.ts`), React 19.3.1, TypeScript 5.8.3 (strict), Tailwind CSS v4, TanStack Query v5, React Hook Form + Zod, `@supabase/ssr`, Lucide Icons, Vitest + React Testing Library.

---

## 1. Completed Modules & Architecture

### Module A — State Management, Exact Money & Idempotency
- **Server State (`src/lib/query/query-client.ts`)**: Centralized feature query keys scoped by `{ orgId, locId }`, `SENSITIVE_QUERY_OPTIONS` (`staleTime: 0, gcTime: 0, retry: false`) for clinical/PHI, financial, HR, and tracking data.
- **Auth & Scope Isolation (`src/providers/auth-provider.tsx`)**: Hydrates verified principal exclusively from server-side `GET /api/auth/session` (never `localStorage`). Switching active organization/location immediately removes all non-identity cached queries. Global `401` and `logout()` invoke `queryClient.clear()`.
- **Exact BDT Money (`src/lib/formatting/money.ts`)**: Zero-float string formatting (`formatBdtAmount` with integer half-up rounding) and `BigInt` minor-unit (`poisha`) helpers (`parseBdtToPoisha`, `addPoisha`, `multiplyPoishaByQuantity`, `formatPoishaAsBdt`) used by `CartProvider` previews and double-entry journal balance pre-checks.
- **Per-Intent Idempotency (`src/lib/api/idempotency.ts`)**: `IdempotencyIntentController` reuses the identical UUID key on retries of unchanged payloads, preserves the key on uncertain timeouts/5xx, mints a fresh key only on payload edit / `2xx` success / `400`/`422` terminal rejection, and strictly blocks automatic HTTP retries on financial/payment/settlement mutations.

### Module B — BFF Security Perimeter, Supabase SSR Auth & `src/proxy.ts`
- **Same-Origin BFF (`src/app/api/bff/[...path]/route.ts`, `src/lib/api/bff-allowlist.ts`)**: Fixed server-only `API_INTERNAL_BASE_URL`, 118-route OpenAPI allowlist + HTTP method validation, path traversal / encoded separator blocking, CSRF guard (`X-CareGrid-Request: 1` + `Origin`/`Host`), 1 MB / 14 MB body limits, 15s upstream timeout, header scrubbing (never forwards raw browser `Cookie` headers), 5xx sanitization, and `Cache-Control: private, no-store` on authenticated/sensitive routes.
- **Auth Route Handlers (`src/app/api/auth/*`)**: `login`, `register` (customer-only `CUSTOMER`/`SELF`), `logout`, `session`, `forgot-password`, `reset-password`, `verify` backed by `@supabase/ssr` `HttpOnly`, `Secure` (prod), `SameSite=Lax` cookies.
- **Next.js 16 Proxy (`src/proxy.ts`)**: Cookie session refresh + coarse UX redirects for `/account/*` and `/erp/*` using open-redirect-safe `sanitizeRedirectPath`.
- **Auth UI (`src/app/(auth)/*`)**: Complete React Hook Form + Zod pages for `/login`, `/register`, `/verify`, `/forgot-password`, `/reset-password`.

### Module C — Public Storefront (`src/app/(public)/*`)
- `/` (live catalog preview & active regions), `/medicines` (search, classification filter, pagination, add-to-cart), `/medicines/[id]` (product details + server-authoritative `POST /pricing/calculate` quote), `/categories` (honest planned state for missing GET), `/pharmacies` (PostGIS delivery zone matcher + nearby pickup points + Dhaka/Gazipur manual area preset fallback), `/about`, `/contact`.

### Module D — Customer Workspace (`src/app/(customer)/account/*`)
- `/account` (profile, family patient profiles, notifications), `/account/addresses`, `/account/settings` (privacy consents & notification preferences), `/account/prescriptions` (private file upload with MIME/size check + ID lookup + planned notice for customer list), `/account/prescriptions/[id]` (short-lived signed URL viewer), `/account/orders` (idempotent cart checkout + order history), `/account/orders/[id]` (order timeline, confirm FEFO availability, explicit partial-order decisions, cancellation with reason, delivery tracking).

### Module E — ERP Core (`src/app/erp/*`)
- `/erp/dashboard` (capability-filtered live metrics + `ScopeMismatchBanner`), `/erp/organizations`, `/erp/catalog`, `/erp/pricing`, `/erp/customers` (honest planned state for staff directory), `/erp/prescriptions` (licensed pharmacist queue + short-lived document viewer + clinical decision, no global-admin bypass), `/erp/orders`, `/erp/inventory` (company vs. partner legal ownership + idempotent stock receipts + batch quarantine), `/erp/notifications`.

### Module F — Operations & Logistics (`src/app/erp/*`)
- `/erp/procurement`, `/erp/warehouses`, `/erp/fulfillment`, `/erp/partners`, `/erp/logistics` (dispatcher + mobile-optimized rider console with opt-in active-delivery GPS pings), `/erp/pickup-points`.

### Module G & H — Finance, Accounting, HR, Reports, Admin & Shared UI
- `/erp/payments`, `/erp/refunds`, `/erp/finance` (Chart of Accounts + Trial Balance / P&L / Balance Sheet), `/erp/accounting` (immutable double-entry journals with `BigInt` balance check + reversal workflow), `/erp/hr` (self payslips + payroll runs/approvals), `/erp/reports`, `/erp/administration` (users, roles, append-only audit logs, expiring licenses, settings, planned outbox replay).
- Consolidated shared UI primitives (`Input`, `Button`, `Toast`, `Tabs`, `ConfirmationDialog`, `ErrorState`, `RouteGuard`, `ContractUnavailableCard`, `ScopeMismatchBanner`).

---

## 2. Verification Summary
- `npm run lint`: **PASS** (0 errors, 0 warnings)
- `npm run typecheck`: **PASS** (`tsc --noEmit` clean)
- `npm test`: **PASS** (4 test files, 29/29 Vitest tests passed)
- `npm run build`: **PASS** (Next.js 16.5.1 compiled 51 routes + `Proxy` cleanly)
- `NODE_ENV=production NEXT_PUBLIC_API_MODE=mock npm run build`: **PASS** (expected exit code 1 abort)
- `npm audit`: **1 High vulnerability** (`zod < 4.6.6`, `GHSA-mrhx-c7xc-m3w5`, mitigated via BFF body caps; upgrade tracked as major version bump).
