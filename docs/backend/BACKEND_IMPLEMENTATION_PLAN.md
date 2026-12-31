# CareGrid Pharmacy ERP — Controlled Backend Implementation Plan (M0–M10)

**Architecture Baseline:** [ARCHITECTURE.md](file:///i:/ERP-pharmacy-antigravity-repo/ARCHITECTURE.md) (v2.2)  
**Test Specification:** [ARCHITECTURE_TEST_PLAN.md](file:///i:/ERP-pharmacy-antigravity-repo/ARCHITECTURE_TEST_PLAN.md)  
**Execution Principle:** Incremental, gated milestones. Each milestone MUST compile (`npm run build`), pass `npm run typecheck`, `npm run lint`, `npm run lint:arch`, and all relevant unit/integration/security/concurrency tests, and update `IMPLEMENTATION_STATUS.md` before the next milestone begins. **No giant single-pass rewrites.**

---

## Dependency Order Overview

```mermaid
flowchart LR
    M0["M0: Tooling, Config & Arch CI"] --> M1["M1: DB Bootstrap, Migrations & TransactionManager"]
    M1 --> M2["M2: Auth/JWT, RBAC, Scopes & Hardened RLS"]
    M2 --> M3["M3: Atomic Audit, Lease-Fenced Outbox & Worker"]
    M3 --> M4["M4: Orgs, PostGIS Spatial, Catalog & Pricing"]
    M4 --> M5["M5: Inventory FEFO & Procurement"]
    M5 --> M6["M6: Customers, Prescriptions & Orders"]
    M6 --> M7["M7: Payments, Refunds & Double-Entry Finance"]
    M6 --> M8["M8: Warehouses, Partners, Logistics & Pickup"]
    M7 --> M8
    M7 --> M9["M9: HR, Notifications, Reporting & Admin"]
    M8 --> M9
    M9 --> M10["M10: E2E Security, Load Benchmarks & Deploy Readiness"]
```

---

## Milestone M0: Repository Audit, Tooling, Configuration & Architecture Tests

- **Scope & Dependencies**: Entry milestone (no prerequisites). Align repository tooling, fail-closed environment config validation, Redis cache/rate-limit foundations, and automated architectural guardrails before touching core DB/auth code.
- **Files / Modules Created or Modified**:
  - Create `.dependency-cruiser.cjs` (6-tier DAG, `no-circular`, `no-internal-module-reach`, `domain-purity`).
  - Modify `eslint.config.mjs` (add `import/no-cycle` and `no-restricted-imports` banning `pg` and `@prisma/client` inside `src/modules/**`).
  - Modify `package.json` (add `lint:arch`, remove `prisma:generate` / Prisma dependencies when M1 retires Prisma; keep scripts deterministic).
  - Modify `src/config/app.config.ts` (strict fail-closed startup validation for `NODE_ENV=production|staging`, rejecting `AUTH_JWT_MODE=hybrid|hs256_test`, missing TLS/issuer/JWKS).
  - Modify `src/infrastructure/redis/redis-cache.service.ts` (replace `KEYS *` with namespace version counters / `SCAN` + `UNLINK`, add bounded LRU limits, cache classification tags).
  - Modify `.github/workflows/ci.yml` (enforce `postgis/postgis:16-3.4` + `redis:7-alpine` + `lint:arch` + `PostGIS_Version()` check).
  - Create `test/architecture/module-boundaries.spec.ts`.
- **Database Migration Requirements**: None.
- **API Contracts**: No breaking route changes; `/api/v1/health/ready` reports `postgresql`, `postgis`, and `redis` statuses accurately.
- **Security & Authorization Requirements**: Fail-closed config checks; zero secrets in code/CI logs.
- **Automated Tests**: `npm run lint:arch`, `test/architecture/module-boundaries.spec.ts`, `test/unit/config-validation.spec.ts`, `test/unit/cache-invalidation.spec.ts`.
- **Acceptance Criteria**: `lint`, `lint:arch`, `typecheck`, `build`, and all M0 unit/arch tests pass with 0 errors.
- **Risks & Rollback Strategy**: Strict `dependency-cruiser` rules may flag existing v1 prototype imports (`orders ↔ partners`, `finance` imports); mark known transitional exceptions explicitly with milestone tags (`TODO(M8)`) until those modules migrate, rather than weakening rules globally. Rollback via standard Git revert of tooling config.

---

## Milestone M1: Database Bootstrap, Canonical Migrations & `TransactionManager`

- **Scope & Dependencies**: Depends on **M0**. Establishes the single `pg.Pool` + `TransactionManager` (resolving Blockers B1 & B2), Stage-0 role bootstrap script, canonical SQL migration runner with advisory locks, and retires competing Prisma files.
- **Files / Modules Created or Modified**:
  - Create `scripts/bootstrap-db-roles.sql` (Stage-0 one-time admin bootstrap creating `caregrid_migrator`, `caregrid_api_role`/`caregrid_api_runtime`, `caregrid_worker_role`/`caregrid_worker_runtime`, `caregrid_reporter_role`/`caregrid_readonly_reporter` with `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`).
  - Modify `scripts/migrate.ts` (acquire `pg_advisory_lock(72839104)`, execute `SET LOCAL app.maintenance_mode = 'migration_backfill'` inside each migration transaction, enforce `caregrid_migrator` role check).
  - Remove `prisma/schema.prisma` and `@prisma/client` / `prisma` from `package.json` (single canonical SQL migration history).
  - Create `src/infrastructure/database/transaction-manager.ts`, `db-security-context.ts`, `transaction.errors.ts` (`IncompatibleTransactionContextError`, `ReadOnlyTransactionUpgradeError`, `IncompatibleIsolationLevelError`, `CrossConnectionTransactionError`).
  - Refactor `src/infrastructure/database/database.service.ts` and `database.module.ts` so `pg.Pool` is private to `TransactionManager` and all repositories use `DbSession`.
- **Database Migration Requirements**:
  - Add `migrations/011_roles_grants_and_maintenance_rls.sql` (explicit DML/sequence/function grants to `caregrid_api_role`, `caregrid_worker_role`, `caregrid_reporter_role`; revoke `PUBLIC`/`anon`/`authenticated`; `REVOKE EXECUTE ON ALL FUNCTIONS FROM PUBLIC`).
- **API Contracts**: Internal infrastructure only; `/api/v1/*` unchanged.
- **Security & Authorization Requirements**: `caregrid_api_runtime` has zero DDL, zero table ownership, `NOBYPASSRLS`, and role-level `statement_timeout = '10s'`, `lock_timeout = '3s'`, `idle_in_transaction_session_timeout = '15s'`. Failed `ROLLBACK` destroys physical connection (`client.release(err)`).
- **Automated Tests**: Full transaction propagation matrix (`test/integration/transaction-manager.spec.ts`): root/nested `REQUIRED`, omitted/explicit `readOnly`, `ReadOnlyTransactionUpgradeError`, isolation matrix (`IncompatibleIsolationLevelError`), `IncompatibleTransactionContextError`, `runInSavepoint` commit & rollback, `max: 1` pool GUC non-leakage, and `caregrid_api_runtime` DDL rejection (`42501`).
- **Acceptance Criteria**: All M1 integration tests pass against PostgreSQL (`postgis/postgis:16-3.4`) connecting as `caregrid_api_runtime`; `migrate.ts` passes idempotent re-run under concurrent lock test.
- **Risks & Rollback Strategy**: Refactoring `DatabaseService` touches all modules; temporarily provide a typed `TransactionManager` adapter bridge for M4–M9 modules during migration, removing legacy `db.query()` calls milestone-by-milestone. Rollback by reverting M1 branch before production cutover.

---

## Milestone M2: Authentication, Authorization, Roles, Scopes & Hardened RLS

- **Scope & Dependencies**: Depends on **M1**. Hardens JWT verification (algorithm allowlist, fail-closed boot, `nbf`/`kid`, `external_auth_id` strict match), deploys composite-FK denormalized scope-aware `USING` + `WITH CHECK` RLS + `FORCE ROW LEVEL SECURITY` + `rls_migrator_maintenance` (resolving Blocker B4), and implements Redis-backed rate limiting with Tier A/B/C degraded mode.
- **Files / Modules Created or Modified**:
  - Modify `src/common/guards/jwt-auth.guard.ts` (strict `algorithms`, `clockTolerance: 30`, JWKS 10m cache / 30s cooldown, `external_auth_id = $1` only, structured `AUTH_*` error codes, `security_events` logging on rejection).
  - Create `src/common/rate-limit/tiered-throttler.guard.ts` & Redis throttler storage with circuit breaker, Tier A/B/C degraded policy, and recovery probe.
  - Modify `src/modules/identity/*` (use `TransactionManager`, enforce global-admin-only `SYSTEM_ADMIN`/`GLOBAL` scope assignment, log security events).
- **Database Migration Requirements**:
  - Add `migrations/012_composite_fk_scope_columns_and_hardened_rls.sql`:
    - Add composite `UNIQUE (id, user_id)` on `customer_profiles`, `UNIQUE (id, organization_id)` on `locations`, and denormalized columns (`customer_user_id`, `managing_organization_id`, `custodian_organization_id`, `assigned_pharmacist_id`, `organization_id` on `journal_entries`) with composite FKs and audited backfill inside `app.maintenance_mode = 'migration_backfill'`.
    - Enable `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` on all 20 protected tables.
    - Replace v1 `app.bypass_rls` policies with strict `USING` + `WITH CHECK` scope-aware policies + `rls_migrator_maintenance TO caregrid_migrator`.
- **API Contracts**: `/api/v1/identity/*` contracts preserved; `401`/`403`/`429`/`503` error codes standardized per `ARCHITECTURE.md §6–7`.
- **Security & Authorization Requirements**: Verify `rls_migrator_maintenance` cannot be leveraged by `caregrid_api_runtime`; verify zero RLS recursion (`42P17`); verify `alg: none` and HS256 downgrade rejected.
- **Automated Tests**: `test/security/jwt-hardening.spec.ts`, `test/security/rls-runtime-role.spec.ts` (all 20 protected tables under `caregrid_api_runtime`, `USING` + `WITH CHECK` + `rls_migrator_maintenance` negative test + `max: 1` pool non-leakage), `test/security/rate-limiter-degraded.spec.ts`.
- **Acceptance Criteria**: All 3 SQL verification queries in `ARCHITECTURE.md §3.4` return 100% expected rows; all M2 security tests pass under `caregrid_api_runtime`.
- **Risks & Rollback Strategy**: Adding `NOT NULL` denormalized columns requires careful backfill on existing data; use expand-backfill-contract (`ADD COLUMN` nullable → chunked backfill → `SET NOT NULL` + composite FK). Rollback drops new policies/columns in a forward compensating migration (never editing applied migrations).

---

## Milestone M3: Atomic Audit, Multi-Consumer Lease-Fenced Outbox, Worker & Arch CI

- **Scope & Dependencies**: Depends on **M1 & M2**. Implements Blocker B3 (multi-consumer outbox with `claim_generation` + `lease_token` fencing, standalone worker, bounded internal cron endpoint, consumer deduplication, and audited admin replay) and enforces atomic in-transaction `AuditService`.
- **Files / Modules Created or Modified**:
  - Create `src/infrastructure/outbox/outbox-consumer.registry.ts`, `outbox-dispatcher.service.ts`, `outbox.repository.ts`, `outbox-internal.controller.ts` (`POST /internal/outbox/process` with HMAC/OIDC machine guard).
  - Create `src/worker.ts` (dedicated OCI worker entrypoint with adaptive polling + graceful `SIGTERM` drain).
  - Modify `src/modules/audit/audit.service.ts` (require active `DbSession` for business audits; disallow detached pool writes inside business TX).
  - Add admin replay endpoint `POST /api/v1/administration/outbox/deliveries/:id/replay` (requires `SYSTEM_ADMIN` / `outbox:replay` + `reason`, writes `OUTBOX_DELIVERY_REPLAYED` audit).
  - Create `src/infrastructure/observability/metrics.service.ts` (counters for `outbox_stale_ack_rejected_total`, `outbox_lease_lost_total`, `outbox_dead_letter_total`, `ratelimit_store_healthy`).
- **Database Migration Requirements**:
  - Add `migrations/013_multi_consumer_outbox_fencing.sql`: create `domain_outbox_deliveries` (`claim_generation BIGINT`, `lease_token UUID`, `locked_by`, `locked_until`, `attempts`, `max_attempts`, `next_attempt_at`, `dead_lettered_at`, partial claim index) and `outbox_consumer_dedup`; grant `caregrid_worker_role` narrow permissions.
- **API Contracts**: Add `POST /internal/outbox/process` (internal machine auth) and `POST /api/v1/administration/outbox/deliveries/:id/replay` (OpenAPI documented).
- **Security & Authorization Requirements**: Worker connects strictly as `caregrid_worker_runtime`; internal cron route rejects unauthenticated/invalid HMAC calls (`401`); replay endpoint requires global admin / `outbox:replay` and logs audit record.
- **Automated Tests**: `test/concurrency/outbox-lease-fencing.spec.ts` (Worker A stalls past lease → Worker B reclaims `gen=2` → Worker A stale ack/fail/heartbeat with `gen=1` rejected cleanly), `test/integration/outbox-multi-consumer.spec.ts` (partial consumer failure does not re-run succeeded sibling; dedup blocks double side effect; replay resets single DLQ delivery).
- **Acceptance Criteria**: Zero in-process `setInterval` pollers remain in HTTP API; all M3 concurrency & replay tests pass.
- **Risks & Rollback Strategy**: Consumers must register in `OutboxConsumerRegistry` before events are enqueued; unknown event types fail fast in tests. Rollback disables worker deployment and reverts via forward migration.

---

## Milestone M4: Organizations, PostGIS Spatial Repository, Catalog & Centralized Pricing

- **Scope & Dependencies**: Depends on **M1–M3**. Migrates Tier-1/Tier-2 modules (`organizations`, `catalog`, `pricing`) onto `TransactionManager`, extracts `SpatialRepository` + external mapping ports, and enforces PostGIS validity & GiST indexes.
- **Files / Modules Created or Modified**:
  - Create `src/infrastructure/spatial/spatial.repository.ts` (`makeGeographyPoint(lon, lat)`, `findCoveringDeliveryZone` with `ST_Covers` + deterministic tie-break, `findNearbyPickupPoints` with `ST_DWithin` + `<->` KNN).
  - Create `src/infrastructure/maps/ports/` (`IGeocodingProvider`, `IRoutingProvider`, `IMapTileConfigProvider`) + local/fallback adapters.
  - Refactor `src/modules/organizations/*`, `src/modules/catalog/*`, `src/modules/pricing/*` onto `TransactionManager` + narrow read ports (`contracts/`), ensuring `pricing` keys partner rules on Tier-1 `organization_id` (zero import of `partners`).
- **Database Migration Requirements**:
  - Add `migrations/014_postgis_delivery_zones_and_spatial_constraints.sql`: add `zone_boundary GEOGRAPHY(Polygon, 4326)`, `center_point GEOGRAPHY(Point, 4326)`, `priority INT`, `CHECK (ST_SRID = 4326 AND ST_IsValid)`, and GiST indexes on `delivery_zones` and `rider_location_logs`.
- **API Contracts**: `/api/v1/organizations/*`, `/api/v1/catalog/*`, `/api/v1/pricing/*` with explicit `{ latitude, longitude }` validation + `OUTSIDE_SERVICE_AREA` error code.
- **Security & Authorization Requirements**: Partner users blocked from centralized price creation/approval; pharmacist role required for substitution approvals; org/location RLS verified under `caregrid_api_runtime`.
- **Automated Tests**: `test/integration/spatial-postgis.spec.ts` (axis-order check, polygon boundary `ST_Covers` inclusivity, deterministic tie-breaking, invalid polygon/SRID rejection, Bangladesh bounds validation, `EXPLAIN (FORMAT JSON)` GiST index check, geocoding/routing outage fallback), plus catalog/pricing integration tests.
- **Acceptance Criteria**: PostGIS GiST verification passes on Docker `postgis/postgis:16-3.4`; zero `pricing → partners` imports verified by `lint:arch`.
- **Risks & Rollback Strategy**: Existing circular delivery zones remain supported alongside polygons via `COALESCE`/fallback query; invalid polygon inserts fail cleanly with `400`.

---

## Milestone M5: Inventory (FEFO, Ownership Separation) & Procurement

- **Scope & Dependencies**: Depends on **M4**. Migrates Tier-3 `inventory` and `procurement` modules onto `TransactionManager`, composite-FK `custodian_organization_id` RLS, and multi-consumer `GoodsReceived` / `StockReserved` / `StockReleased` outbox fan-out.
- **Files / Modules Created or Modified**:
  - Refactor `src/modules/inventory/*` (extract pure domain FEFO planner in `domain/`, export `IInventoryReservationPort` & `IInventoryRecallPort`, enforce `custodian_organization_id`, atomic `TransactionManager` locks).
  - Refactor `src/modules/procurement/*` (remove any direct import of `finance`; emit `GoodsReceived` via outbox; validate PO remaining quantities, batch expiry, and quality quarantine routing).
- **Database Migration Requirements**: Included in M2 (`custodian_organization_id` composite FK on `inventory_balances`) + any supplementary index migration if `EXPLAIN ANALYZE` reveals sequential scans on FEFO candidates.
- **API Contracts**: `/api/v1/inventory/*`, `/api/v1/procurement/*` (idempotency enforced via PostgreSQL `idempotency_keys`).
- **Security & Authorization Requirements**: Partner users cannot receive or mutate `COMPANY_OWNED` stock (`WITH CHECK` RLS + domain check); stock adjustments enforce separate requester vs approver permissions (`inventory:adjust:request` vs `inventory:adjust:approve`).
- **Automated Tests**: `test/concurrency/inventory-concurrency.spec.ts` (10–20 simultaneous reservations competing for limited FEFO batches under `caregrid_api_runtime`), `test/integration/procurement-to-stock.spec.ts` (PO → Approve → Partial/Full GRN → Quarantine rejection → Ledger reconciliation), expired & recalled batch exclusion tests.
- **Acceptance Criteria**: Zero overselling under concurrent test, 100% balance-to-ledger reconciliation, partner-consignment vs company-owned valuation separation verified.
- **Risks & Rollback Strategy**: Deterministic lock ordering (`ORDER BY pb.expiry_date ASC, ib.id ASC FOR UPDATE OF ib`) prevents deadlocks; lock timeout `3s` surfaces clean `409` retryable conflict.

---

## Milestone M6: Customers, Prescriptions & Orders (Split Fulfillment + Partial Decisions)

- **Scope & Dependencies**: Depends on **M4 & M5**. Migrates `customers`, `prescriptions`, and `orders` (including Module J partial availability proposals) onto `TransactionManager`, org-scoped clinical RLS, authoritative PostgreSQL price re-read at order creation, and `OrderCreated`/`PrescriptionApproved` outbox events.
- **Files / Modules Created or Modified**:
  - Refactor `src/modules/customers/*` (enforce `customer_user_id` ownership).
  - Refactor `src/modules/prescriptions/*` (populate `managing_organization_id`, `assigned_pharmacist_id`; enforce magic-byte + MIME + size upload checks; Supabase Private Storage adapter + local dev adapter; atomic `prescription_access_audits`).
  - Refactor `src/modules/orders/*` (always bypass display cache to read authoritative approved prices from PostgreSQL; enforce Rx dispensing bounds; split fulfillment across company warehouses & partner pharmacies; versioned partial availability proposals with revalidation on `PROCEED_WITH_AVAILABLE`; export `IFulfillmentReadPort`).
- **Database Migration Requirements**: Align `prescriptions` clinical queue columns (`managing_organization_id`, `assigned_pharmacist_id`) if not completed in M2.
- **API Contracts**: `/api/v1/customers/*`, `/api/v1/prescriptions/*`, `/api/v1/orders/*`.
- **Security & Authorization Requirements**: Under `caregrid_api_runtime`, Customer B cannot read Customer A's patients/prescriptions/orders; Org-B pharmacist cannot access Org-A prescriptions; warehouse staff, riders, and partners see `0` rows on `prescriptions` & `prescription_documents`.
- **Automated Tests**: `test/security/prescription-isolation.spec.ts`, `test/integration/orders-split-and-partial.spec.ts` (Rx gate blocking unapproved orders, partial shortage proposal v1 → customer `PROCEED_WITH_AVAILABLE` → split fulfillment across 2 sources → order cancellation releasing reservations).
- **Acceptance Criteria**: All clinical isolation, IDOR, partial-order revalidation, and split-fulfillment tests pass under `caregrid_api_runtime`.
- **Risks & Rollback Strategy**: Rx quantity over-dispensing guarded by `CHECK (dispensed_qty <= prescribed_qty)` + `FOR UPDATE` on `prescription_items`.

---

## Milestone M7: Payments, Refunds & Double-Entry Finance / Accounting

- **Scope & Dependencies**: Depends on **M3 & M6**. Migrates `payments` (Tier 4) and `finance` (Tier 5) cleanly so `payments` never imports `finance`; registers idempotent multi-consumer outbox handlers (`finance.post_payment_v1`, `finance.post_grn_v1`, `finance.post_refund_v1`, `finance.post_settlement_v1`).
- **Files / Modules Created or Modified**:
  - Refactor `src/modules/payments/*` (strictly `PLATFORM` vs `FULFILLMENT_SOURCE` collection, idempotent capture + unique `(provider_name, provider_reference)`, refund bounds, webhook provider interface with HMAC verifier stub for bKash/Nagad/SSLCommerz).
  - Refactor `src/modules/finance/*` (pure domain double-entry validator in `domain/`, org-scoped `journal_entries`, fiscal period locks, reversal entries, outbox consumers backed by `outbox_consumer_dedup` + `journal_entries.idempotency_key`, Trial Balance / P&L / Balance Sheet / Cash Flow / AP / AR queries).
- **Database Migration Requirements**: Verify `journal_entries.organization_id` and fiscal period constraints + immutability triggers; ensure `caregrid_worker_role` has scoped `INSERT` grants on `journal_entries`/`journal_lines`.
- **API Contracts**: `/api/v1/payments/*`, `/api/v1/finance/*`.
- **Security & Authorization Requirements**: Zero card numbers/CVV stored; duplicate capture webhooks produce exactly 1 capture and 1 journal entry; unbalanced journals rejected (`422`); posted journal updates/deletes blocked by PostgreSQL triggers (`42501`).
- **Automated Tests**: `test/concurrency/payment-idempotency.spec.ts`, `test/integration/finance-double-entry.spec.ts` (outbox fan-out posting, duplicate delivery dedup, reversal balancing, closed fiscal period rejection, company vs partner consignment separation).
- **Acceptance Criteria**: Trial balance balances (`totalDebits === totalCredits`) across all automated workflow postings; zero direct imports from Tier 4 into `finance`.
- **Risks & Rollback Strategy**: Document Bangladesh VAT/AIT and consignment revenue recognition assumptions clearly for CA review prior to live production posting.

---

## Milestone M8: Warehouses, Partner Pharmacies, Settlements, Logistics & Pickup Points

- **Scope & Dependencies**: Depends on **M5, M6, M7**. Breaks the v1 `orders ↔ partners` cycle by separating `partners` (Tier 3: onboarding, agreements, commission rules) from `partner-settlements` (Tier 4: consumes `IFulfillmentReadPort` from `orders` and emits `PartnerSettlementApproved`), migrates `warehouse-ops`, `logistics`, and `pickup-points`, and enforces DB-row OTP/pickup-code lockout.
- **Files / Modules Created or Modified**:
  - Split/refactor `src/modules/partners/*` (Tier 3) & `src/modules/partner-settlements/*` (Tier 4).
  - Refactor `src/modules/warehouse-ops/*`, `src/modules/logistics/*`, `src/modules/pickup-points/*` onto `TransactionManager` and `SpatialRepository`.
  - Add PostgreSQL OTP/pickup verification attempt tracking (`failed_verification_attempts`, `verification_locked_until`) on `delivery_assignments` (Tier-A rate-limit safeguard).
- **Database Migration Requirements**: Add `migrations/015_delivery_otp_lockout_and_settlement_indexes.sql` (`failed_verification_attempts INT DEFAULT 0`, `verification_locked_until TIMESTAMPTZ`, settlement lookup indexes).
- **API Contracts**: `/api/v1/partners/*`, `/api/v1/warehouse-ops/*`, `/api/v1/logistics/*`, `/api/v1/pickup-points/*`.
- **Security & Authorization Requirements**: Authorized rider GPS tracking only during active delivery; tracking lookup restricted to dispatcher or active-order customer; pickup handover locks after 5 failed code attempts regardless of Redis status; partner users cannot view other partners' settlements or approve their own.
- **Automated Tests**: `test/integration/partner-settlement-to-finance.spec.ts`, `test/integration/logistics-gps-and-pickup.spec.ts`, `test/security/rider-gps-and-otp-lockout.spec.ts`.
- **Acceptance Criteria**: `lint:arch` passes with zero transitional exemptions (`orders ↔ partners` cycle completely gone); all M8 tests pass under `caregrid_api_runtime` and `caregrid_worker_runtime`.
- **Risks & Rollback Strategy**: Rider location retention job purges expired `rider_location_logs` (> 24h) via worker scheduled task.

---

## Milestone M9: HR, Notifications, Reporting & Administration / Compliance

- **Scope & Dependencies**: Depends on **M7 & M8**. Migrates Tier-5 back-office modules (`hr`, `notifications`, `reporting`, `administration`) onto `TransactionManager`, multi-consumer outbox deliveries, and `caregrid_readonly_reporter` reporting path.
- **Files / Modules Created or Modified**:
  - Refactor `src/modules/hr/*` (configurable payroll components, payslip isolation, emit `PayrollRunApproved` outbox event for `finance`).
  - Refactor `src/modules/notifications/*` (register named outbox consumers with `outbox_consumer_dedup` + `notifications.idempotency_key`; console/SMTP/Bangladesh SMS adapters).
  - Refactor `src/modules/reporting/*` (bounded pagination `limit <= 100`, date-range bounds, optional read-only `caregrid_readonly_reporter` connection support).
  - Refactor `src/modules/administration/*` (DGDA license expiry register, batch recall via `IInventoryRecallPort`, sensitive system settings filtering, audited outbox DLQ replay).
- **Database Migration Requirements**: Reporting indexes / views if needed (no breaking schema changes).
- **API Contracts**: `/api/v1/hr/*`, `/api/v1/notifications/*`, `/api/v1/reporting/*`, `/api/v1/administration/*`.
- **Security & Authorization Requirements**: Employees read only own payslips (RLS + app guard); sensitive settings hidden from non-global admins; reporting role has zero access to `prescription_documents` or `security_events`.
- **Automated Tests**: `test/integration/hr-payroll-and-reporting.spec.ts`, `test/security/admin-and-reporter-role.spec.ts`.
- **Acceptance Criteria**: All Tier-5 modules pass integration, RLS, and `lint:arch` checks; `npm run openapi:export` succeeds with complete schemas.
- **Risks & Rollback Strategy**: Statutory payroll deductions remain database-configured (never hardcoded) pending Bangladesh legal/CA review.

---

## Milestone M10: End-to-End Integration, Security Regression, Load Benchmarking & Deployment Readiness

- **Scope & Dependencies**: Depends on **M0–M9**. Final verification gate before staging/production sign-off.
- **Files / Modules Created or Modified**:
  - Add k6/Artillery load-test scripts (`loadtests/inventory-contention.js`, `checkout-throughput.js`, `payment-callback-storm.js`, `reporting-under-load.js`).
  - Add full observability dashboards, alert rules (`outbox_dead_letter_total`, `ratelimit_store_healthy`, DB pool wait), and runbooks (`DEPLOYMENT.md`, `KNOWN_LIMITATIONS.md`, `IMPLEMENTATION_STATUS.md` updates).
  - Update `Dockerfile` to verify both `dist/src/main.js` and `dist/src/worker.js` entrypoints under non-root user.
- **Database Migration Requirements**: Dry-run full migration chain (`001` → final) + Stage-0 bootstrap on clean Docker PostGIS AND live staging Supabase PostgreSQL.
- **API Contracts**: Freeze `/api/v1` OpenAPI contract (`openapi.generated.json`) for Phase 2 Next.js frontend code generation.
- **Security & Authorization Requirements**: Full security regression suite under `caregrid_api_runtime`, dependency audit (`npm audit`), SAST SQL-interpolation scan, live Supabase JWKS & private Storage verification, and Redis-outage chaos test.
- **Automated Tests**: Complete `ARCHITECTURE_TEST_PLAN.md` execution + 4 k6 load scenarios + PITR backup/restore drill on staging.
- **Acceptance Criteria**: All CI gates green, all 4 load benchmarks recorded & archived, staging Supabase Stage-0/JWKS/Storage verified, PITR restore drill timed, CA/pharmacist compliance checklist signed off (or explicitly documented as pending launch blockers).
- **Risks & Rollback Strategy**: Blue/green or rolling container deployment with backward-compatible SQL migrations (`expand-contract`) ensures instant application rollback without destructive DB rollback.

---

## Governance & Review Checkpoints

- **After M3 (Kernel Gate)**: Principal Architect + Security review of `TransactionManager`, `caregrid_api_runtime` RLS suite, JWT hardening, and outbox lease fencing before migrating business modules M4–M9.
- **After M7 (Financial & Clinical Gate)**: Verification of FEFO concurrency, prescription isolation, split fulfillment, payment idempotency, and double-entry ledger balancing.
- **After M10 (Pre-Production Gate)**: Benchmark report, security regression sign-off, PITR restore drill evidence, and Bangladesh CA / pharmacist compliance sign-off before production go-live.
