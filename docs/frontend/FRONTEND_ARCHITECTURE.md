# CareGrid Pharmacy ERP — Frontend Architecture (v1.1 — Review Hardened)

**Version:** 1.1 (Aligned with Backend Architecture v2.2 & Review Corrections)  
**Location:** `frontend/` (Independently deployable Next.js 16 App Router application for Vercel)  
**Market & Currency:** Bangladesh (`BDT`, exact decimal string display, zero floating-point arithmetic)

---

## 1. Objectives & Architectural Principles

CareGrid's frontend delivers **one unified healthcare + enterprise ERP web application** serving both patients/customers (public storefront & `/account/*` customer portal) and multi-organization pharmacy operations staff (`/erp/*` ERP workspaces).

### Core Principles

1. **Backend Is Sole Authority**: Prices, order totals, stock availability, FEFO allocations, prescription approvals, commissions, payments, refunds, and accounting balances are authoritative on the backend (`/api/v1/*`). The browser never computes authoritative payable totals or decrements stock optimistically.
2. **Zero Privileged Secrets or Raw Auth Tokens in Browser JS**: Only `NEXT_PUBLIC_*` public config is exposed to client bundles. `SUPABASE_SERVICE_ROLE_KEY`, database connection strings, and refresh tokens are never accessible to browser JavaScript.
3. **Capability-Based UI, Not Scattered Role Checks**: Navigation visibility and UI controls evaluate explicit `AND`/`OR` capability expressions hydrated from `GET /api/v1/identity/me`. Hidden navigation and `proxy.ts` redirects are strictly UX—never an authorization boundary; the backend independently enforces RBAC + scope checks + PostgreSQL `FORCE ROW LEVEL SECURITY`.
4. **Spring Boot Portability**: All backend requests flow through server/client API adapters bound strictly to `/api/v1/*` REST contracts—zero coupling to NestJS internals or direct Supabase PostgreSQL tables.
5. **Exact Monetary Handling**: All BDT values are handled as exact decimal strings from the API; `formatBdtAmount` parses string digits directly without floating-point `Number` arithmetic. Any client-side preview total (always labeled estimated pending server calculation) must use integer minor units (`BigInt` poisha = `BDT × 100`) or an arbitrary-precision decimal library—never IEEE-754 floating-point math.
6. **Explicit UI States & Accessibility**: Every view defines `loading`, `empty`, `error`, `unauthorized`, and `success` states with keyboard navigation, visible focus rings, and ARIA semantics.

---

## 2. Technology Stack

| Layer | Choice | Notes |
| --- | --- | --- |
| **Framework** | Next.js 16 App Router (`16.5.x`), React 19, Strict TypeScript | Hosted independently on Vercel (`frontend/` root directory); uses Next.js 16 `src/proxy.ts` convention |
| **Styling & Design System** | Tailwind CSS v4 + CSS custom property tokens + shadcn/ui-style accessible primitives (`class-variance-authority`, `clsx`, `tailwind-merge`) + `lucide-react` | Restrained shadows, deep emerald/mint healthcare palette, zero overlapping UI kits |
| **Server State** | TanStack Query v5 | Centralized feature query keys, explicit invalidation, server pagination |
| **Forms & Validation** | React Hook Form + Zod + `@hookform/resolvers` | Client validation for UX only; backend DTO validation remains authoritative |
| **API Client** | Centralized `fetch` client (`src/lib/api/client.ts`) calling same-origin BFF (`/api/bff/*`) in browser | Correlation IDs, `AbortSignal`, per-intent `Idempotency-Key` reuse |
| **Testing** | Vitest + React Testing Library + jsdom (M0–M1+) + MSW (M2+) + Playwright (M7) | Deterministic unit, component, contract, and E2E verification |

---

## 3. Canonical URL Scheme & Collision-Free Folder Structure (`frontend/`)

Next.js route groups (`(public)`, `(auth)`, `(customer)`) **do not create URL segments**. To prevent pathname collisions (such as `/prescriptions` or `/orders` colliding between customer and ERP routes), CareGrid enforces **strict non-overlapping real URL prefixes**:

- **Public Storefront**: `/`, `/medicines`, `/medicines/[id]`, `/categories`, `/pharmacies`, `/about`, `/contact` → `src/app/(public)/...`
- **Authentication**: `/login`, `/register`, `/verify`, `/forgot-password`, `/reset-password` → `src/app/(auth)/...`
- **Customer Portal** (real `account/` URL segment): `/account`, `/account/prescriptions`, `/account/prescriptions/[id]`, `/account/orders`, `/account/orders/[id]`, `/account/addresses`, `/account/settings` → `src/app/(customer)/account/...`
- **ERP Operations** (real `erp/` URL segment): `/erp/dashboard`, `/erp/organizations`, `/erp/catalog`, `/erp/pricing`, `/erp/customers`, `/erp/prescriptions`, `/erp/orders`, `/erp/inventory`, `/erp/procurement`, `/erp/warehouses`, `/erp/partners`, `/erp/fulfillment`, `/erp/logistics`, `/erp/pickup-points`, `/erp/payments`, `/erp/refunds`, `/erp/finance`, `/erp/accounting`, `/erp/hr`, `/erp/notifications`, `/erp/reports`, `/erp/administration` → `src/app/erp/...`
- **System Routes**: `/forbidden`, `/api/bff/[...path]` (M2), `/api/auth/logout` (M2)

```text
frontend/
├── next.config.ts              # CSP + security headers + build-time mock guard + turbopack.root
├── tsconfig.json               # strict: true, noImplicitAny, noUncheckedIndexedAccess
├── vitest.config.ts
├── .env.example                # Public NEXT_PUBLIC_* vars only
└── src/
    ├── proxy.ts                # Next.js 16 proxy (M2): cookie session refresh & UX redirect only
    ├── app/
    │   ├── layout.tsx          # Root HTML shell, Inter font, AppProviders
    │   ├── globals.css         # Tailwind v4 + design token imports
    │   ├── loading.tsx / error.tsx / not-found.tsx
    │   ├── forbidden/page.tsx  # 403 access-denied screen
    │   ├── api/                # M2 BFF proxy (/api/bff/[...path]) & /api/auth/logout
    │   ├── (public)/           # Storefront: /, /medicines, /categories, /pharmacies, /about, /contact
    │   ├── (auth)/             # /login, /register, /verify, /forgot-password, /reset-password (M2)
    │   ├── (customer)/
    │   │   └── account/        # Real /account/* segment: prescriptions, orders, addresses, settings (M3)
    │   └── erp/                # Real /erp/* segment (zero route-group collision)
    │       ├── layout.tsx      # Shared ErpShell
    │       ├── dashboard/      # /erp/dashboard (M1 baseline; M4 live KPIs)
    │       └── ...             # /erp/prescriptions, /erp/orders, /erp/inventory, etc. (M4–M6)
    ├── components/
    │   ├── ui/                 # Accessible primitives
    │   ├── layout/             # PublicShell, ErpShell
    │   ├── data-display/       # DataTable, MetricCard, MoneyDisplay, OrderTimeline
    │   ├── feedback/           # EmptyState, ErrorState, PermissionDenied
    │   └── shared/             # FileUpload, MapPicker adapter (M3/M5)
    ├── features/               # Feature hooks, forms, view models (M2–M6)
    ├── lib/
    │   ├── api/                # client.ts, errors.ts, contracts/
    │   ├── auth/               # Server-side Supabase SSR session helpers (M2)
    │   ├── config/             # Zod-validated env.ts
    │   ├── formatting/         # Exact BDT string formatter (money.ts)
    │   ├── permissions/        # capabilities.ts & navigation.ts (/erp/* paths)
    │   └── query/              # TanStack Query client & queryKeys
    ├── providers/              # AppProviders (QueryClientProvider, ToastProvider)
    └── styles/                 # tokens.css
```

---

## 4. Authentication & Token Transport Model (Selected: Next.js Same-Origin BFF)

CareGrid explicitly selects the **Next.js Same-Origin BFF (Backend-for-Frontend) Proxy Model** over browser-to-backend Bearer storage:

1. **Token Custody (`HttpOnly` Cookies Only)**:
   - Supabase Auth sessions (`@supabase/ssr`, wired in M2) are stored strictly in **`HttpOnly`, `Secure`, `SameSite=Lax`** cookies managed by Next.js server routes and `src/proxy.ts`.
   - Browser JavaScript **never** reads or stores access tokens or refresh tokens in `localStorage` or `sessionStorage`, neutralizing XSS token exfiltration.
2. **Access-Token Acquisition & Forwarding**:
   - Browser components call same-origin `/api/bff/<backend-path>` via `src/lib/api/client.ts`.
   - The Next.js BFF Route Handler (`/api/bff/[...path]`) reads the `HttpOnly` session cookie server-side, extracts the short-lived Supabase access token, attaches `Authorization: Bearer <access_token>` and `X-Correlation-Id` server-to-server to the CareGrid NestJS/Spring Boot API (`API_INTERNAL_BASE_URL`), and forwards the response with `Cache-Control: private, no-store` on authenticated/clinical routes.
3. **Refresh Handling**:
   - `src/proxy.ts` (Next.js 16 convention) and the BFF route handler refresh expiring access tokens server-side via Supabase Auth and emit updated `Set-Cookie` headers transparently.
   - If refresh fails or the backend returns `401`, the BFF clears auth cookies and returns `401`; the browser client clears TanStack Query (`queryClient.clear()`) and redirects to `/login?next=<allowlisted-relative-path>`.
4. **Logout & Cache Clearing**:
   - `POST /api/auth/logout` revokes the Supabase session server-side, clears all auth cookies (`Max-Age=0`), executes `queryClient.clear()` and local React state reset on the client, and navigates cleanly to `/login`.
5. **CORS & CSRF**:
   - Browser-to-BFF requests are **same-origin**, eliminating cross-origin credential exposure; backend CORS allowlist remains enforced as defense in depth.
   - BFF mutating requests enforce `SameSite=Lax` cookies plus explicit `Origin`/`Host` header verification and custom `X-CareGrid-Request: 1` header check to protect against CSRF.
6. **Authorization Boundary Rule**:
   - `src/proxy.ts` ONLY refreshes cookies and performs coarse UX redirects (e.g., redirecting unauthenticated users away from `/account/*` or `/erp/*`). **`proxy.ts` is NEVER the sole authorization boundary.** Every data load and mutation is authorized independently by the CareGrid backend (`JwtAuthGuard`, `PermissionsGuard`, domain scope checks, and PostgreSQL `FORCE ROW LEVEL SECURITY`).

---

## 5. Design System, Responsive Strategy & Maps Abstraction

- **Design Tokens (`src/styles/tokens.css`)**: Deep emerald (`#047857`), soft mint (`#ecfdf5`), clean white/slate neutrals, semantic green/amber/red, tabular numerals, restrained shadows, visible emerald `:focus-visible` rings.
- **Responsive Breakpoints**: Verified for `360px`, `390px` (mobile & rider), `768px` (tablet), `1024px`, and `1440px` with zero horizontal overflow (`DataTable` renders stacked mobile cards `< 768px`; `ErpShell` collapses on tablet/desktop and switches to a slide-over `Drawer` on mobile).
- **Maps Abstraction (`src/lib/maps/`)**: Pluggable adapter supporting manual Dhaka/Gazipur area selection fallback and configurable tile/geocoding provider (Barikoi or commercial OSM tile provider—never assuming unlimited free public OSM tiles).

---

## 6. Security Headers, CSP, Auth Error Handling & Mock-Mode Enforcement

### 6.1 Security Headers & Content-Security-Policy (CSP)

Configured in `frontend/next.config.ts` (and nonce-upgraded via `src/proxy.ts` in M2):
- `Content-Security-Policy`:
  - `default-src 'self'`
  - `base-uri 'self'`
  - `form-action 'self'`
  - `frame-ancestors 'none'`
  - `object-src 'none'`
  - `img-src 'self' data: blob: https:` *(tightened to exact Supabase Storage + selected map tile origin in production)*
  - `connect-src 'self'` *(plus explicit Supabase Auth origin only if direct client auth calls are used; BFF keeps API traffic `'self'`)*
  - `style-src 'self' 'unsafe-inline'` *(for Tailwind runtime styles)*
  - `script-src 'self' 'unsafe-inline'` *(upgraded to strict per-request CSP nonce via `src/proxy.ts` in M2 before production)*
  - `upgrade-insecure-requests` *(production)*
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(self)`

### 6.2 Handling `401`, `403`, Missing Capabilities, Scope Mismatch & Expired Sessions

| Condition | Backend Signal | Frontend Behavior |
| --- | --- | --- |
| **Expired / Invalid Session** | HTTP `401` (`AUTH_TOKEN_EXPIRED` / `AUTH_TOKEN_INVALID`) | BFF attempts 1 server-side refresh; on failure clears cookies, executes `queryClient.clear()`, redirects to `/login?next=<safe_relative_path>` |
| **Account Suspended / Deactivated** | HTTP `401`/`403` (`AUTH_ACCOUNT_INACTIVE`) | Terminates session immediately, clears query cache, displays non-leaking account status notice |
| **Missing Capability** | HTTP `403` (`FORBIDDEN`) or client capability check fails | Keeps active session intact; renders `<PermissionDenied />` or redirects to `/forbidden`; never clears session |
| **Organization / Location Scope Mismatch** | HTTP `403` (`FORBIDDEN_SCOPE`) | Keeps active session intact; displays explicit scope-mismatch alert prompting the user to select an authorized organization/location from their verified `scopes[]` |

### 6.3 CI & Build-Time Enforcement Against Production Mock Mode

- **Build-Time Hard Stop (`next.config.ts`)**: `next.config.ts` throws a fatal error during `next build` if `(process.env.NODE_ENV === 'production' || process.env.NEXT_PUBLIC_APP_ENV === 'production') && process.env.NEXT_PUBLIC_API_MODE === 'mock'`.
- **Runtime Validation (`src/lib/config/env.ts`)**: Zod schema also rejects `appEnv === 'production' && apiMode === 'mock'`.
- **ESLint Boundary**: `no-restricted-imports` blocks `src/app/**` and `src/features/**` from importing `src/lib/api/mocks/*` directly.
- **CI Gate**: Automated CI step verifies that `NEXT_PUBLIC_API_MODE=mock next build` fails non-zero.
