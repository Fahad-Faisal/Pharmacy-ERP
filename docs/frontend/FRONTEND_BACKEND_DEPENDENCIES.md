# CareGrid Pharmacy ERP — Frontend-to-Backend Dependencies Register

**Audit Baseline:** [openapi.generated.json](file:///i:/ERP-pharmacy-antigravity-repo/openapi.generated.json) (118 verified paths)

Every feature below is currently **blocked or partially implemented** because the required backend endpoint or OpenAPI schema does not yet exist. In every case, the frontend displays an explicit `<ContractUnavailableCard />` unavailable state and **never fabricates fake data or fake success**.

---

## 1. Missing Backend Endpoints (19 Endpoints Across 11 Areas)

| # | Feature / Route | Required Endpoint | Method | Missing Contract / Impl | Required Authorization & Scope | Expected Response Shape | Backend Priority | Safe Unavailable State in UI? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Customer Prescription History (`/account/prescriptions`) | `/api/v1/prescriptions` | `GET` | Endpoint absent (only pharmacist `/queue` & `/{id}` exist) | `prescriptions:read` (`SELF` scope) | Paginated `PrescriptionRecord[]` (`meta`) | **P0 — Critical** | Yes (`ContractUnavailableCard` + ID lookup) |
| 2 | Public Categories (`/categories`) & Catalog Dropdowns | `/api/v1/catalog/categories` | `GET` | Only `POST` exists | `@Public` | `CategoryRecord[]` | **P1 — High** | Yes (`ContractUnavailableCard`) |
| 3 | Catalog Generics & Manufacturers Lookup (`/erp/catalog`) | `/api/v1/catalog/generics`, `/api/v1/catalog/manufacturers` | `GET` | Only `POST` exists | `catalog:read` (`ORGANIZATION`) | `GenericRecord[]`, `ManufacturerRecord[]` | **P2 — Medium** | Yes (manual input supported) |
| 4 | ERP Customer Support Directory (`/erp/customers`) | `/api/v1/customers` | `GET` | Only `/customers/me/*` exists | `customers:read` / `orders:read:all` (`ORGANIZATION`, zero clinical docs) | Paginated non-clinical `CustomerSummary[]` | **P1 — High** | Yes (`ContractUnavailableCard`) |
| 5 | Procurement PO Register (`/erp/procurement`) | `/api/v1/procurement/purchase-orders` | `GET` | Only `POST` & `/{id}/approve` exist | `procurement:read` (`ORGANIZATION \| LOCATION`) | Paginated `PurchaseOrderSummary[]` | **P1 — High** | Yes (`ContractUnavailableCard`) |
| 6 | Procurement GRN & Invoice Registers (`/erp/procurement`) | `/api/v1/procurement/grns`, `/api/v1/procurement/invoices` | `GET` | Only `POST` exists | `procurement:read` (`ORGANIZATION \| LOCATION`) | Paginated `GrnSummary[]`, `SupplierInvoiceSummary[]` | **P2 — Medium** | Yes (`ContractUnavailableCard`) |
| 7 | Warehouse Task & Pick Queue (`/erp/warehouses`, `/erp/fulfillment`) | `/api/v1/warehouse-ops/tasks` | `GET` | Only `POST` exists | `warehouse:manage \| warehouse:pick` (`LOCATION`) | Paginated `WarehouseTask[]` | **P1 — High** | Yes (`ContractUnavailableCard`) |
| 8 | Partner Directory (`/erp/partners`) | `/api/v1/partners` | `GET` | Only `POST` & `/{id}/approve` exist | `partners:manage \| partners:approve` (`PARTNER` own / `ORGANIZATION`) | Paginated `PartnerProfile[]` | **P1 — High** | Yes (`ContractUnavailableCard`) |
| 9 | Partner Settlement History (`/erp/partners`) | `/api/v1/partners/settlements` | `GET` | Only `POST /generate` & `/{id}/approve` exist | `partners:settle` (`PARTNER` own / `ORGANIZATION`) | Paginated `PartnerSettlement[]` | **P1 — High** | Yes (`ContractUnavailableCard`) |
| 10 | Logistics Riders & Delivery Queue (`/erp/logistics`) | `/api/v1/logistics/riders`, `/api/v1/logistics/assignments` | `GET` | Only `POST` & `/{id}/tracking` exist | `logistics:dispatch \| logistics:deliver` (`LOCATION \| RIDER_ASSIGNED`) | Paginated `RiderProfile[]`, `DeliveryAssignment[]` | **P1 — High** | Yes (`ContractUnavailableCard`) |
| 11 | Payment Intent & Refund Registers (`/erp/payments`, `/erp/refunds`) | `/api/v1/payments/intents`, `/api/v1/payments/refunds` | `GET` | Only `POST` mutations exist | `payments:manage \| payments:capture \| payments:refund` (`ORGANIZATION \| PARTNER`) | Paginated `PaymentIntent[]`, `RefundRecord[]` | **P1 — High** | Yes (`ContractUnavailableCard`) |
| 12 | Accounting Journal & Fiscal Period Lists (`/erp/accounting`, `/erp/finance`) | `/api/v1/finance/journals`, `/api/v1/finance/fiscal-periods` | `GET` | Only `POST` & `/{id}/reverse` / `close` exist | `finance:read` (`ORGANIZATION`) | Paginated `JournalEntry[]`, `FiscalPeriod[]` | **P1 — High** | Yes (`ContractUnavailableCard`) |
| 13 | HR Employees, Leave Requests & Payroll Runs (`/erp/hr`) | `/api/v1/hr/employees`, `/api/v1/hr/leave-requests`, `/api/v1/hr/payroll/runs` | `GET` | Only `POST` & `GET /hr/me/payslips` exist | `hr:manage \| hr:payroll:manage` (`ORGANIZATION`) | Paginated `Employee[]`, `LeaveRequest[]`, `PayrollRun[]` | **P2 — Medium** | Yes (`ContractUnavailableCard`) |
| 14 | Outbox Dead-Letter Viewer & Replay (`/erp/administration`) | `/api/v1/administration/outbox/deliveries`, `.../replay` | `GET`, `POST` | Scheduled in Backend Architecture v2.2 Milestone M3 | `outbox:replay` (`GLOBAL_ADMIN`) | Paginated `OutboxDelivery[]` + replay result | **P1 — High** | Yes (`ContractUnavailableCard`) |
| 15 | Security Events Viewer (`/erp/administration`) | `/api/v1/identity/security-events` | `GET` | Not yet implemented | `audit:read` (`GLOBAL_ADMIN`) | Paginated `SecurityEvent[]` | **P2 — Medium** | Deferred until backend exists |

---

## 2. Incomplete OpenAPI Contract Schemas (`IMPLEMENTED BUT CONTRACT INCOMPLETE`)

| Contract Item | Backend Runtime Status | Missing in `openapi.generated.json` | Impact |
| --- | --- | --- | --- |
| Standard Response & Error Envelopes | Implemented in `ResponseEnvelopeInterceptor` & `GlobalExceptionFilter` | Missing `@ApiResponse` envelope DTO schemas | Blocks automated `openapi-typescript` response type generation |
| `Idempotency-Key` Header Declaration | Implemented via `@Idempotent()` on 10 routes | Missing `@ApiHeader({ name: 'Idempotency-Key' })` | Requires manual allowlist in `src/lib/api/idempotency.ts` |
| Spatial Query Params (`delivery-zones/match`, `pickup-points/nearby`) | Implemented in controllers | Missing `@ApiQuery` annotations for `latitude`, `longitude`, `radiusKm` | Verified against backend code; needs Swagger decorators |
| Signed URL Response Schema (`300s` TTL) | Implemented in `StorageService` | Missing explicit response DTO schema in OpenAPI | Frontend currently types `{ signedUrl, expiresInSeconds? }` defensively |
| Backend `PermissionsGuard` Global-Admin Bypass | `src/common/guards/permissions.guard.ts:31` allows `isGlobalAdmin` bypass | Backend M2 hardening needed to align clinical/customer-self strictness | Frontend already blocks blanket admin bypass in UI |
