# CareGrid Pharmacy ERP — Architecture Review & Decision Record

**Date:** 2026-12-13  
**Reviewed Artifacts:** `ARCHITECTURE.md` (v1), `DATABASE_DESIGN.md`, `SECURITY.md`, `migrations/001..010`, `prisma/schema.prisma`, `scripts/migrate.ts`, and `src/infrastructure/*` / `src/common/guards/*`  
**Outcome:** Approved modular monolith direction preserved; 10 architectural defects resolved in revised [ARCHITECTURE.md](file:///i:/ERP-pharmacy-antigravity-repo/ARCHITECTURE.md) (v2.0).

---

## 1. Issues Found During Audit

| # | Area | Concrete Issue Found in v1 Architecture & Codebase | Severity |
| --- | --- | --- | --- |
| 1 | **Database Transaction Ownership** | v1 `ARCHITECTURE.md` simultaneously specified `pg.Pool + PrismaService + TransactionManager` while `prisma/schema.prisma` existed alongside `DatabaseService` (`pg.Pool`). Mixing a `PrismaClient` pool and a `pg.Pool` creates cross-connection transaction splitting, broken rollbacks, and self-deadlock risk when combining ORM calls with `SELECT ... FOR UPDATE` or PostGIS queries. Furthermore, `DatabaseService.query()` allowed non-transactional pool calls even while a transaction was open. | **Critical** |
| 2 | **Supabase RLS & Database Roles** | (a) Runtime connected as a single default DB role (in local/Supabase often `postgres` or `service_role`, which carry `BYPASSRLS` and silently disable all RLS). (b) `DatabaseService.withTransaction()` unconditionally set `app.bypass_rls = 'true'`, and `withActorTransaction()` set `bypass_rls = 'true'` for every non-`CUSTOMER` user (warehouse, rider, partner), nullifying org/location isolation at the DB layer. (c) `app.current_org_ids` and `app.current_location_ids` were referenced in docs but never populated or enforced in RLS policies. (d) `FORCE ROW LEVEL SECURITY` was missing. | **Critical** |
| 3 | **Outbox Worker & Serverless Compatibility** | `OutboxService` launched an in-process `setInterval()` on `OnModuleInit` (incompatible with Vercel/serverless execution and causes duplicate pollers across API replicas). Additionally, rows claimed as `status = 'PROCESSING'` had **no `locked_until` lease or `locked_by` owner**, meaning a worker crash mid-execution leaves events permanently stuck in `PROCESSING`, and there was no consumer deduplication inbox table (`outbox_consumer_dedup`). | **High** |
| 4 | **Circular Module Dependencies** | v1 Section 4 declared circular dependencies: `pricing → partners`, `orders → pricing & partners`, and `partners → orders`; plus `procurement → finance`, `payments → finance`, and `partners → finance` while `finance` consumes their events. No automated CI lint or dependency-cruiser check existed to prevent cycles. | **High** |
| 5 | **Redis Cache & Rate Limiting** | `CacheService.delByPrefix()` used blocking O(N) `redis.keys(...)` (dangerous in production Redis). In-memory fallback applied indiscriminately without a cache classification policy. `@nestjs/throttler` defaulted to per-process memory rather than Redis, breaking rate limiting across multiple containers/serverless instances, with no documented degraded-mode policy. | **High** |
| 6 | **JWT Verification Hardening** | `JwtAuthGuard` did not pass an explicit `algorithms` allowlist to `jwtVerify`. `AUTH_JWT_MODE=hybrid` silently fell back from JWKS failure to HS256 (algorithm/key downgrade vector if misconfigured in production). No explicit `clockTolerance`, JWKS refresh cooldown, or structured auth error codes were specified. Subject lookup `WHERE external_auth_id = $1 OR id::text = $1` risked external-vs-internal UUID conflation. | **Critical** |
| 7 | **Competing Migration Histories** | Both `migrations/001..010.sql` (`scripts/migrate.ts` using `schema_migrations`) and `prisma/schema.prisma` (with 7 partial tables) existed in the repository without forbidding `prisma migrate` / `prisma db push`. Running Prisma migrations would create `_prisma_migrations` and collide with raw SQL triggers, RLS policies, and PostGIS `GEOGRAPHY` columns. `migrate.ts` also lacked a PostgreSQL advisory lock against concurrent CI runs. | **High** |
| 8 | **Maps & Spatial Layer Mixing** | Spatial SQL (`haversine_distance_km`) was embedded directly inside `OrganizationsService` and `PickupPointsService` rather than isolated in a PostGIS `SpatialRepository`, while `MapsService` mixed pure distance math without separating external geocoding, routing, and map tile provider ports. `delivery_zones` lacked PostGIS `GEOGRAPHY(Polygon, 4326)` GiST index design. | **Medium** |
| 9 | **Hosting & Serverless Assumptions** | Deployment boundaries between Vercel (Next.js frontend), ERP API runtime, background worker, and managed data services were under-specified, risking accidental deployment of stateful NestJS timers onto Vercel serverless functions or reliance on pausing free-tier databases in production. | **Medium** |
| 10 | **Missing Architecture Artifacts** | v1 lacked an explicit STRIDE Threat Model, Database Role Matrix, formal Module Dependency Rules, Transaction Code Patterns, Outbox State Machine, Deployment Topology diagram, and quantitative Performance/Reliability SLOs. | **Medium** |

---

## 2. Architectural Decisions Made (ADRs)

1. **ADR-01 — Single `pg.Pool` + `TransactionManager` (No Dual Prisma Runtime Pool)**:
   - `TransactionManager` owning a single `pg.Pool` is the sole runtime connection and transaction boundary. All CRUD, `SELECT ... FOR UPDATE`, PostGIS spatial queries, audit writes, and outbox writes execute on the same pinned `PoolClient` via `DbSession`, guarded by `AsyncLocalStorage` against cross-connection splitting.
2. **ADR-02 — Defense-in-Depth RLS with `NOBYPASSRLS` Runtime Roles**:
   - Introduced a 5-role PostgreSQL Role Matrix (`caregrid_migrator`, `caregrid_api_runtime`, `caregrid_worker_runtime`, `caregrid_readonly_reporter`, and locked-down Supabase `anon`/`authenticated`).
   - Backend connects strictly as `caregrid_api_runtime` (`NOBYPASSRLS`) with `FORCE ROW LEVEL SECURITY` on protected tables. Every transaction sets transaction-local GUCs via `set_config(..., true)` (`SET LOCAL`), removing blanket `app.bypass_rls = 'true'` for non-customer roles and preventing Supavisor/PgBouncer pool leakage.
3. **ADR-03 — Lease-Based, Serverless-Compatible Outbox**:
   - Removed in-process `setInterval` from the HTTP API production model. Added `locked_by`, `locked_until`, `max_attempts`, `dead_lettered_at`, atomic `FOR UPDATE SKIP LOCKED` lease reclamation, fenced completion updates, exponential backoff with jitter, dead-letter replay API, and transactional `outbox_consumer_dedup` inbox table. Supports both a dedicated container worker (`node dist/src/worker.js`) and bounded authenticated cron invocation (`POST /internal/outbox/process`).
4. **ADR-04 — Strict 6-Tier Module DAG + CI Enforcement**:
   - Eliminated all circular dependencies: `pricing` keys partner rules on Tier-1 `organization_id`; `partners` owns onboarding/agreements/commission rules (Tier 3) without importing `orders` or `finance`; `partner-settlements` (Tier 4) reads fulfillments via an `orders` read port and emits `PartnerSettlementApproved` to outbox; `finance` and `notifications` (Tier 5) consume outbox events asynchronously. Enforced via `dependency-cruiser` (`npm run lint:arch`), ESLint `import/no-cycle`, and architectural unit tests.
5. **ADR-05 — Strict Redis Cache Classification & Safe Rate-Limit Degradation**:
   - Redis is prohibited as an authoritative store for inventory, payments, idempotency, prescriptions, or financial locks. Replaced `KEYS *` with O(1) namespace version counters / bounded `SCAN` + `UNLINK`. Defined explicit local LRU fallback rules (display/catalog/zones only, short TTL) and Redis-backed `@nestjs/throttler` with strict degraded-mode fallback + edge WAF shield for high-risk routes.
6. **ADR-06 — Hardened OIDC/JWKS JWT Verification**:
   - Production requires `AUTH_JWT_MODE=jwks` with explicit `algorithms: ['ES256', 'RS256']`, zero HS256 fallback, exact `iss`/`aud`/`exp` validation (`clockTolerance <= 30s`), JWKS caching with 30s refresh cooldown, strict `users.external_auth_id = sub` lookup, and full compatibility with Spring Security OAuth2 Resource Server.
7. **ADR-07 — Single Canonical Raw SQL Migration History**:
   - `migrations/*.sql` + `scripts/migrate.ts` (upgraded with `pg_advisory_lock`) is the sole migration authority. Competing Prisma migration commands are forbidden, and partial `prisma/schema.prisma` is retired from schema ownership.
8. **ADR-08 — Separation of PostGIS Spatial Repository & External Maps Ports**:
   - Consolidated PostGIS queries (`ST_Covers`, `ST_DWithin`, KNN `<->` over GiST-indexed `GEOGRAPHY` columns) into `ISpatialRepository` participating in `TransactionManager`. Separated optional Bangladesh-friendly external integrations into `IGeocodingProvider` (e.g., Barikoi/Nominatim), `IRoutingProvider` (OSRM/Barikoi), and `IMapTileConfigProvider`.
9. **ADR-09 — Separated Execution Planes & Portable Hosting**:
   - Vercel hosts **only** the Next.js frontend. The NestJS + Fastify API and Outbox Worker deploy as portable OCI containers (Railway, Fly.io, Render, AWS ECS, Cloud Run, etc.) connected to managed Supabase PostgreSQL + PostGIS (via Supavisor transaction pooler), Supabase Auth, Supabase Storage, and Redis Cloud.
10. **ADR-10 — Formal Operational & Security Specifications**:
    - Added STRIDE Threat Model, Database Role Matrix, Transaction Patterns, Outbox State Machine, Deployment Topology, and quantitative SLO / pool-sizing / timeout budgets directly into `ARCHITECTURE.md`.

---

## 3. Tradeoffs Considered

| Decision | Chosen Approach | Alternative Rejected | Tradeoff & Rationale |
| --- | --- | --- | --- |
| **Runtime DB Access** | Single `pg.Pool` + `TransactionManager` + typed SQL repositories | Prisma ORM (`PrismaClient`) + `$queryRaw` | **Tradeoff**: Slightly more boilerplate SQL mapping vs Prisma's generated fluent CRUD. **Why chosen**: Eliminates dual-pool splitting completely, removes Prisma's Rust engine memory footprint, handles PostGIS/triggers/RLS/`FOR UPDATE` natively, and translates 1:1 to Spring Boot jOOQ/JDBC. |
| **RLS Enforcement** | Defense-in-depth (`NOBYPASSRLS` + `FORCE ROW LEVEL SECURITY` + `SET LOCAL`) | App-only authorization with `service_role` DB connection | **Tradeoff**: Every query (including reads) must run inside `BEGIN ... COMMIT` with `set_config(..., true)`, adding ~0.3–0.8 ms overhead per transaction. **Why chosen**: Healthcare prescription records and multi-partner financial data warrant database-enforced tenant isolation against coding mistakes and SQL bugs. |
| **Outbox Execution** | Dedicated container worker OR bounded authenticated HTTP cron | In-process `setInterval` or introducing RabbitMQ/Kafka now | **Tradeoff**: One extra lightweight worker deployment (or cron trigger) vs single-process `setInterval`. **Why chosen**: Prevents lost/duplicate jobs, supports serverless invocation if needed, and avoids premature RabbitMQ/Kafka operational complexity until throughput demands it. |
| **Migration Tooling** | Versioned SQL files (`migrations/`) with advisory lock + SHA-256 checksums | Prisma Migrate | **Tradeoff**: Developers write PostgreSQL DDL explicitly instead of auto-diffing a Prisma DSL. **Why chosen**: Zero friction with PostGIS `GEOGRAPHY`, GiST indexes, triggers, RLS policies, and role grants; directly compatible with Flyway in Spring Boot. |
| **API Hosting** | Stateless OCI container runtime (separate from Vercel Next.js) | Running NestJS API inside Vercel Serverless Functions | **Tradeoff**: Two hosting targets (Vercel + container platform) instead of one. **Why chosen**: Eliminates NestJS cold starts, serverless timeout truncation on multi-warehouse allocations/settlements, and connection pool exhaustion. |

---

## 4. Security Consequences

1. **Closing the RLS Bypass Gap**: Switching the runtime connection to `caregrid_api_runtime` (`NOBYPASSRLS`) and enabling `FORCE ROW LEVEL SECURITY` transforms RLS from passive documentation into active engine-level enforcement. Removing blanket `app.bypass_rls = 'true'` for non-customers ensures warehouse staff, riders, and partner managers cannot read prescriptions or other partners' stock even if a service method omits a filter.
2. **Eliminating Pooled Context Leakage**: Enforcing `set_config(..., true)` (`SET LOCAL`) inside explicit transactions and verifying with a `max: 1` pool leakage test guarantees tenant context never bleeds across requests under Supavisor/PgBouncer transaction pooling.
3. **Eliminating JWT Downgrade & Subject Collision Risks**: Enforcing `algorithms: ['ES256', 'RS256']`, disabling `hybrid` fallback in production, and matching `sub` exclusively against `users.external_auth_id` blocks `alg: none`, HS256-with-public-key confusion, and internal UUID collision attacks.
4. **Hardening Internal Worker Endpoints**: If serverless bounded invocation (`POST /internal/outbox/process`) is used, it introduces an internal trigger surface that MUST require HMAC/OIDC machine authentication and IP/network restriction—never public unauthenticated access.
5. **Redis DoS Resilience**: Eliminating `KEYS *` prevents an attacker or frequent price approval from stalling single-threaded Redis; distributed rate limiting + strict low-burst degraded-mode fallback protects registration, uploads, and OTP endpoints even during a Redis outage.

---

## 5. Migration Consequences

### 5.1 Immediate Alignment Work Required Before Continuing Backend Implementation

Before declaring Phase 1 hardening complete, the following code/migration deltas must be executed cleanly against the existing prototype implementation:
1. **New SQL Migrations (`011`–`012`)**:
   - `011_db_roles_and_hardened_rls.sql`: Create least-privilege roles (`caregrid_api_runtime`, `caregrid_worker_runtime`, `caregrid_readonly_reporter`), `FORCE ROW LEVEL SECURITY`, replace `app.bypass_rls` policies with granular org/location/permission policies, and revoke `anon`/`authenticated` access to private ERP tables.
   - `012_outbox_leases_and_postgis_zones.sql`: Add `locked_by`, `locked_until`, `max_attempts`, `dead_lettered_at`, `schema_version` to `domain_outbox_events`; create `outbox_consumer_dedup`; add PostGIS `zone_boundary` / `center_point` GiST indexes on `delivery_zones`.
2. **Infrastructure Refactoring**:
   - Refactor `DatabaseService` into `TransactionManager` with `AsyncLocalStorage` active-tx tracking, `DbSession` enforcement, and full `set_config(..., true)` security context hydration (`current_user_id`, `actor_kind`, `current_org_ids`, `current_location_ids`, `current_permissions`, `is_global_admin`).
   - Upgrade `scripts/migrate.ts` with `pg_advisory_lock` and remove `prisma/schema.prisma` / Prisma CLI migration scripts to prevent competing migration histories.
   - Refactor `OutboxService` to remove unconditional in-process `setInterval`, implement lease-based claiming/fencing + `outbox_consumer_dedup`, and add standalone `src/worker.ts` entrypoint + bounded internal invocation handler.
   - Harden `JwtAuthGuard` (`algorithms` allowlist, fail-fast on non-JWKS in prod, `clockTolerance`, `external_auth_id`-only match).
   - Replace `redis.keys` in `CacheService` with namespace versioning / `SCAN` + `UNLINK`, add LRU bounds, and wire Redis storage for `@nestjs/throttler`.
   - Extract `SpatialRepository` (`src/infrastructure/spatial/`) and external `IGeocodingProvider` / `IRoutingProvider` / `IMapTileConfigProvider` interfaces.
   - Add `.dependency-cruiser.cjs`, ESLint `import/no-cycle`, `no-restricted-imports` (blocking `pg` in `src/modules/**`), and RLS/pool-leakage integration tests running as `caregrid_api_runtime`.

### 5.2 Long-Term Spring Boot Migration Consequences

- **Positive Acceleration**: Retiring Prisma and standardizing on explicit SQL migrations (`migrations/*.sql`), single-pool `TransactionManager` (`@Transactional` equivalent), pure domain logic, and strict JWKS OIDC (`spring-boot-starter-oauth2-resource-server`) dramatically lowers the cost of migrating to Java 21 / Spring Boot 3.x + Flyway + jOOQ/JDBC.
- **Contract Stability**: The Next.js frontend remains 100% insulated via `/api/v1/*` and `openapi.generated.json`.

---

## 6. Remaining Open Risks

| Risk | Likelihood | Impact | Mitigation & Owner |
| --- | --- | --- | --- |
| **Supabase Managed Role Creation Limits**: Some managed Supabase Postgres tiers restrict `CREATE ROLE` permissions unless executed via the Supabase dashboard/superuser SQL editor. | Medium | High | Test role-provisioning script (`011`) on a live Supabase staging project early; maintain a documented fallback playbook using Supabase's pre-configured custom role setup while strictly preserving `NOBYPASSRLS`. |
| **PostGIS Availability in Developer Windows Environments**: Local Windows PostgreSQL installers frequently omit PostGIS binaries by default. | High | Low | Mandate Docker (`postgis/postgis:16-3.4`) in CI and staging so PostGIS GiST/polygon queries are always exercised in automated pipelines; restrict `haversine_distance_km` fallback strictly to non-PostGIS dev laptops. |
| **Bangladesh Regulatory & Accounting Nuances**: DGDA narcotic/controlled drug dispensing logs, VAT/AIT withholding on partner commissions, and Bangladesh Labour Act statutory payroll deductions require domain sign-off. | Medium | High | Keep tax/statutory payroll rules configuration-driven (`hr_payroll_components`, posting templates) and schedule formal review with a Bangladesh Chartered Accountant and licensed pharmacist before production go-live. |
| **Payment Gateway Webhook Authenticity**: Live bKash, Nagad, and SSLCommerz integrations require production merchant certificates, IPN signature verification, and reconciliation jobs against settlement files. | Medium | High | Keep provider adapters behind strict interfaces; do not enable live online capture until verified HMAC/IPN validation and reconciliation tests pass in sandbox. |
| **Outbox Consumer Lag During Traffic Spikes**: Burst order/payment traffic (e.g., promotions or hospital supply surges) could delay accounting/notification consumers if a single worker falls behind. | Low | Medium | Monitor `outbox_pending_count` and `outbox_oldest_age_seconds` metrics; scale worker replicas horizontally (`FOR UPDATE SKIP LOCKED` supports safe parallel claiming without duplicate processing). |
| **Stale Cached Prices Between Browse & Checkout**: Short-TTL cached retail prices (≤ 30s) could differ from a just-approved price update. | Low | Low | Already mitigated architecturally: `OrdersService.createOrder` MUST always read authoritative approved prices from PostgreSQL (bypassing display cache) and snapshot them onto `order_lines`. |
