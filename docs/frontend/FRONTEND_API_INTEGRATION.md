# CareGrid Pharmacy ERP — Frontend API Integration Guide (v1.1 — OpenAPI Verified)

**Primary Contract Artifact:** [openapi.generated.json](file:///i:/ERP-pharmacy-antigravity-repo/openapi.generated.json) (**118 paths / 122 operations** verified on 2026-12-13)  
**Companion Runtime Contract:** [API_GUIDE.md](file:///i:/ERP-pharmacy-antigravity-repo/API_GUIDE.md)

---

## 1. Contract Verification Classification

Every contract assumption in this document is explicitly classified so frontend engineers never treat proposed conventions as verified OpenAPI schemas:

- **[Verified in OpenAPI]**: Explicitly present in `openapi.generated.json` (path, HTTP method, path/query parameters).
- **[Verified in Backend Code / API_GUIDE.md]**: Implemented in the NestJS backend runtime (`ResponseEnvelopeInterceptor`, `GlobalExceptionFilter`, `IdempotencyInterceptor`, `StorageService`), but not yet emitted as full JSON response schemas inside `openapi.generated.json` (OpenAPI response/header schema enrichment is recommended before `openapi-typescript` codegen in M7).
- **[Proposed / Pending Backend Contract]**: Endpoint, parameter, or behavior planned in Backend Architecture v2.2 (M1–M9) or required for list views, NOT currently present in `openapi.generated.json`.

---

## 2. Base URL, BFF Transport & Environment Configuration

Validated via Zod in `frontend/src/lib/config/env.ts`:
- **Browser API Calls (M2 BFF Model)**: Browser calls same-origin `/api/bff/<path>` (`NEXT_PUBLIC_API_BASE_URL=/api/bff` in M2+; `http://localhost:3000/api/v1` for local direct dev/testing). The Next.js BFF Route Handler forwards server-to-server to `API_INTERNAL_BASE_URL` (server-only env var, e.g., `https://api.caregrid.bd/api/v1`) attaching `Authorization: Bearer <access_token>` extracted from `HttpOnly`, `Secure`, `SameSite=Lax` Supabase SSR session cookies.
- **Public Env Vars**: `NEXT_PUBLIC_APP_ENV`, `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_API_MODE` (`live | mock` — rejected at build time by `next.config.ts` and at runtime by Zod in `production`), `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_MAPS_PROVIDER`.
- **Prohibited in Frontend**: `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `DIRECT_DATABASE_URL`, `SUPABASE_JWT_SECRET`, payment gateway secrets.

---

## 3. Envelope, Correlation IDs & Error Handling

- **Response & Error Envelopes** **[Verified in Backend Code / API_GUIDE.md; Proposed for OpenAPI Schema Enrichment]**:
  - Success: `{ success: true, data: T, meta: PaginationMeta | null, correlationId: string }`
  - Error: `{ success: false, error: { code: string, message: string, details: Record<string, unknown> | null }, correlationId: string }`
- **Correlation Header**: Frontend generates `X-Correlation-Id: <uuid>` per request; backend echoes it in response headers and body.
- **Exact Money**: Monetary fields are serialized as decimal strings (e.g., `"1250.50"`) with `currency: "BDT"`. Frontend formats directly from strings (`formatBdtAmount`) without converting through floating-point `Number` arithmetic.

---

## 4. Idempotency & Retry Contract

### 4.1 Per-Intent `Idempotency-Key` Lifecycle

1. **Key Creation**: Generate **one** `Idempotency-Key` (`crypto.randomUUID()`) per distinct user submission intent (held in the form/mutation state for that attempt).
2. **Reuse on Retry**: If that **exact same submission attempt** fails due to a network timeout or `502`/`503`/`504` and is retried, **reuse the identical `Idempotency-Key`** so the backend replays the original committed result rather than double-charging or double-creating an order.
3. **When to Generate a New Key**: Generate a fresh `Idempotency-Key` **only** when:
   - The user edits any field in the request payload (reusing an old key with a changed payload triggers `409 IDEMPOTENCY_CONFLICT` because the backend validates the SHA-256 request hash);
   - The previous attempt succeeded (`2xx`) and the user initiates a new separate operation; or
   - The server returned a terminal business/validation rejection (`400`/`422`) and the user submits a corrected request.
4. **Mutation Retry Policy**:
   - Safe `GET` queries may auto-retry up to 2 times on transport errors or `502`/`503`/`504` **[Proposed Frontend Policy]**.
   - Mutating `POST`/`PATCH`/`DELETE` requests **NEVER auto-retry by default**. Bounded automatic retry on `502`/`503`/`504` is permitted **only** when: (a) an `Idempotency-Key` is attached, AND (b) the specific endpoint is contractually confirmed idempotent on the backend (`@Idempotent()` backed by PostgreSQL `idempotency_keys`).

### 4.2 Contractually Confirmed Idempotent Endpoints **[Verified in Backend Code; Proposed for OpenAPI Header Schema]**

- `POST /api/v1/inventory/receipts`
- `POST /api/v1/procurement/purchase-orders`
- `POST /api/v1/procurement/grns`
- `POST /api/v1/orders`
- `POST /api/v1/orders/{id}/confirm-availability`
- `POST /api/v1/payments/intents`
- `POST /api/v1/payments/intents/{id}/capture`
- `POST /api/v1/payments/refunds`
- `POST /api/v1/partners/settlements/generate`
- `POST /api/v1/finance/journals`

---

## 5. Verified OpenAPI Pagination, Spatial & Upload Contracts

### 5.1 Paginated Endpoints **[Verified in OpenAPI]**

The following **9 endpoints** explicitly declare `[page, limit, sortBy, sortOrder]` query parameters in `openapi.generated.json`:
1. `GET /api/v1/audit/logs` (`+ resourceType, resourceId, action, organizationId`)
2. `GET /api/v1/identity/users` (`+ userType, status`)
3. `GET /api/v1/organizations`
4. `GET /api/v1/organizations/locations` (`+ organizationId, locationType, city`)
5. `GET /api/v1/catalog/products` (`+ search, genericId, categoryId, prescriptionClassification`)
6. `GET /api/v1/inventory` (`+ locationId, productId, ownerOrganizationId, expiringWithinDays`)
7. `GET /api/v1/prescriptions/queue`
8. `GET /api/v1/orders`
9. `GET /api/v1/reporting/inventory-valuation`

*(Other existing GET list endpoints—e.g., `GET /procurement/suppliers`, `GET /finance/accounts`, `GET /notifications/me`, `GET /hr/me/payslips`, `GET /reporting/expiring-stock?days=90`, `GET /administration/compliance/licenses/expiring?days=60`—do not currently declare `page`/`limit` in OpenAPI; pagination on those endpoints is **[Proposed]** if datasets grow.)*

### 5.2 Spatial Query Endpoints **[Verified in OpenAPI]**

- `GET /api/v1/organizations/delivery-zones/match` (`latitude`, `longitude`) and `GET /api/v1/pickup-points/nearby` (`latitude`, `longitude`, `radiusKm`) are verified with explicit `@ApiProperty` query parameter schemas in `openapi.generated.json`.

### 5.3 Prescription Upload & Signed Document Viewing

- `POST /api/v1/prescriptions` **[Verified in OpenAPI]**: Currently accepts JSON DTO with `mimeType` (`image/jpeg | image/png | image/webp | application/pdf`) and `fileContentBase64`; client pre-validates MIME and size (`<= 10 MB` **[Verified in Backend Config]**). Direct multipart upload is **[Proposed]** for large files.
- `GET /api/v1/prescriptions/{id}/documents/{docId}/signed-url` **[Verified in OpenAPI]**: Issues a short-lived signed URL (`300s` TTL **[Verified in Backend Code; Proposed for OpenAPI Response Schema]**); frontend renders with `no-store` caching and never exposes it in public routes or analytics.

---

## 6. Mock Mode & Unimplemented / Planned Backend Endpoints **[Proposed / Pending Backend]**

- **Mock Mode**: Controlled strictly by `NEXT_PUBLIC_API_MODE=mock` in dev/test only (hard-blocked in production builds via `next.config.ts`, Zod, and CI). Mock adapters are isolated under `src/lib/api/mocks/` and never imported directly by pages or features.
- **Verified Missing from Current `openapi.generated.json` (Must Be Marked Planned in UI Until Backend Adds Them)**:
  1. `GET /api/v1/customers` (ERP staff customer directory; currently only `/customers/me/*` exists)
  2. `GET /api/v1/procurement/purchase-orders`, `GET /api/v1/procurement/grns`, `GET /api/v1/procurement/invoices`
  3. `GET /api/v1/partners`, `GET /api/v1/partners/settlements`
  4. `GET /api/v1/payments/intents`, `GET /api/v1/payments/refunds`
  5. `GET /api/v1/finance/journals`, `GET /api/v1/finance/fiscal-periods`
  6. `GET /api/v1/hr/employees`, `GET /api/v1/hr/leave-requests`, `GET /api/v1/hr/payroll/runs`
  7. `GET /api/v1/warehouse-ops/tasks`, `GET /api/v1/logistics/riders`, `GET /api/v1/logistics/assignments`
  8. `GET /api/v1/administration/outbox/deliveries` & `POST /api/v1/administration/outbox/deliveries/{id}/replay` (scheduled in Backend Architecture v2.2 Milestone M3)
  9. `GET /api/v1/identity/security-events`

  *(Note: `GET /api/v1/prescriptions`, `GET /api/v1/catalog/categories`, `GET /api/v1/catalog/generics`, and `GET /api/v1/catalog/manufacturers` were implemented and verified in `openapi.generated.json` on 2026-12-13.)*
