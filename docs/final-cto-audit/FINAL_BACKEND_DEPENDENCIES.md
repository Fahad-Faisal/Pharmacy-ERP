# CareGrid Pharmacy ERP — Final Backend Dependencies & Contract Reconciliation

**Authoritative Contract:** [openapi.generated.json](file:///i:/ERP-pharmacy-antigravity-repo/openapi.generated.json) (`118` paths / `122` HTTP operations regenerated on 2026-12-13)

---

## 1. Resolved During This Engineering Cycle (Now Live & Verified)

| Endpoint | Method | Auth / Scope | Frontend Screen Wired |
| --- | :---: | --- | --- |
| `/api/v1/prescriptions` | `GET` | `prescriptions:read` (`SELF` scope — strictly `WHERE customer_id = $1`, paginated) | `/account/prescriptions` (live table replacing planned notice) |
| `/api/v1/catalog/categories` | `GET` | `@Public()` | `/categories` (live cards linking to `/medicines?categoryId=...`) |
| `/api/v1/catalog/generics` | `GET` | `catalog:read` (`ORGANIZATION`) | Verified in BFF allowlist & OpenAPI |
| `/api/v1/catalog/manufacturers` | `GET` | `catalog:read` (`ORGANIZATION`) | Verified in BFF allowlist & OpenAPI |
| `/api/v1/organizations/delivery-zones/match` & `/api/v1/pickup-points/nearby` | `GET` | `@Public()` | `@ApiProperty` query params (`latitude`, `longitude`, `radiusKm`) now formally emitted in `openapi.generated.json` |

---

## 2. Remaining Unimplemented Backend Endpoints (15 Endpoints)

The following endpoints remain absent from `openapi.generated.json` because their filtering, multi-table join projections, pagination, or M3 outbox worker schemas are not yet specified/implemented on the backend. In every case, the frontend displays an explicit `<ContractUnavailableCard />` and never fabricates data.

| # | Responsible Backend Module | Required Endpoint | Method | Required Capability & Scope | Priority | Frontend Safe State |
| --- | --- | --- | :---: | --- | :---: | --- |
| 1 | `customers` | `/api/v1/customers` | `GET` | `orders:read:all` / `customers:read` (`ORGANIZATION`, zero clinical PHI) | **P1** | `/erp/customers` (`ContractUnavailableCard`) |
| 2 | `procurement` | `/api/v1/procurement/purchase-orders` | `GET` | `procurement:read` (`ORGANIZATION \| LOCATION`) | **P1** | `/erp/procurement` (`ContractUnavailableCard`) |
| 3 | `procurement` | `/api/v1/procurement/grns` | `GET` | `procurement:read` (`ORGANIZATION \| LOCATION`) | **P2** | `/erp/procurement` (`ContractUnavailableCard`) |
| 4 | `procurement` | `/api/v1/procurement/invoices` | `GET` | `procurement:read` (`ORGANIZATION \| LOCATION`) | **P2** | `/erp/procurement` (`ContractUnavailableCard`) |
| 5 | `warehouse-ops` | `/api/v1/warehouse-ops/tasks` | `GET` | `warehouse:manage \| warehouse:pick` (`LOCATION`) | **P1** | `/erp/warehouses`, `/erp/fulfillment` (`ContractUnavailableCard`) |
| 6 | `partners` | `/api/v1/partners` | `GET` | `partners:manage \| partners:approve` (`PARTNER` own / `ORGANIZATION`) | **P1** | `/erp/partners` (`ContractUnavailableCard`) |
| 7 | `partners` | `/api/v1/partners/settlements` | `GET` | `partners:settle` (`PARTNER` own / `ORGANIZATION`) | **P1** | `/erp/partners` (`ContractUnavailableCard`) |
| 8 | `logistics` | `/api/v1/logistics/riders` | `GET` | `logistics:dispatch` (`LOCATION \| ORGANIZATION`) | **P1** | `/erp/logistics` (`ContractUnavailableCard`) |
| 9 | `logistics` | `/api/v1/logistics/assignments` | `GET` | `logistics:dispatch \| logistics:deliver` (`LOCATION \| RIDER_ASSIGNED`) | **P1** | `/erp/logistics` (`ContractUnavailableCard`) |
| 10 | `payments` | `/api/v1/payments/intents` | `GET` | `payments:manage \| payments:capture` (`ORGANIZATION \| PARTNER`) | **P1** | `/erp/payments` (`ContractUnavailableCard`) |
| 11 | `payments` | `/api/v1/payments/refunds` | `GET` | `payments:refund \| payments:manage` (`ORGANIZATION`) | **P1** | `/erp/refunds` (`ContractUnavailableCard`) |
| 12 | `finance` | `/api/v1/finance/journals` | `GET` | `finance:read` (`ORGANIZATION`) | **P1** | `/erp/accounting` (`ContractUnavailableCard`) |
| 13 | `finance` | `/api/v1/finance/fiscal-periods` | `GET` | `finance:read` (`ORGANIZATION`) | **P2** | `/erp/accounting` (`ContractUnavailableCard`) |
| 14 | `hr` | `/api/v1/hr/employees`, `/leave-requests`, `/payroll/runs` | `GET` | `hr:manage \| hr:payroll:manage` (`ORGANIZATION`) | **P2** | `/erp/hr` (`ContractUnavailableCard`) |
| 15 | `administration` / `outbox` | `/api/v1/administration/outbox/deliveries` & `.../replay`, `/api/v1/identity/security-events` | `GET`, `POST` | `outbox:replay` / `audit:read` (`GLOBAL_ADMIN`) | **P1** | `/erp/administration` (`ContractUnavailableCard`) |

---

## 3. Remaining OpenAPI Schema Enrichment Items
- Standardize Swagger `@ApiResponse` envelope DTOs (`ApiSuccessEnvelope`, `ApiErrorEnvelope`, `PaginationMeta`) and `@ApiHeader({ name: 'Idempotency-Key' })` across backend controllers to enable automated `openapi-typescript` codegen.
- Backend PostgreSQL row projections currently return `snake_case` columns; frontend transparently normalizes them via `camelizeKeys()` in `frontend/src/lib/api/client.ts` while retaining exact decimal monetary strings. Standardizing backend serializers to `camelCase` DTOs is recommended prior to a future Spring Boot migration.
