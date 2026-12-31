# CareGrid Pharmacy ERP — Final Architecture Review & Verification Record

**Date:** 2026-12-13  
**Authoritative Architecture Version:** [ARCHITECTURE.md](file:///i:/ERP-pharmacy-antigravity-repo/ARCHITECTURE.md) (**v2.2 — Final Corrected Blueprint**)  
**Companion Plans:** [BACKEND_IMPLEMENTATION_PLAN.md](file:///i:/ERP-pharmacy-antigravity-repo/BACKEND_IMPLEMENTATION_PLAN.md), [ARCHITECTURE_TEST_PLAN.md](file:///i:/ERP-pharmacy-antigravity-repo/ARCHITECTURE_TEST_PLAN.md)

---

## 1. Final-Pass Findings & Severity (Four Implementation Blockers Resolved in v2.2)

During the final architecture audit of v2.1 and the repository baseline, four remaining implementation-blocking defects were identified and resolved in [ARCHITECTURE.md](file:///i:/ERP-pharmacy-antigravity-repo/ARCHITECTURE.md) (v2.2):

| Blocker # | Finding | Severity | Concrete Technical Defect in v2.1 / Prototype |
| --- | --- | --- | --- |
| **B1** | **Silent Nested Security Context Switching** | **Critical** | v2.1 `TransactionManager.run(securityCtx, fn)` joined an active transaction without comparing the nested `securityCtx` against the active transaction's `securityCtx`, risking silent principal/tenant/scope mismatch (or, if `set_config` were re-applied, mid-transaction privilege mutation). Also lacked `client.release(err)` connection-destruction handling if `ROLLBACK` failed. |
| **B2** | **Broken Omitted `readOnly` & Missing Isolation Validation** | **High** | v2.1 checked `if (active.readOnly && !opts.readOnly)` — treating an omitted `opts.readOnly` (`undefined`) as an illegal write-upgrade attempt inside a `READ ONLY` transaction, and failed to validate nested `opts.isolation` strictness compatibility (`READ COMMITTED < REPEATABLE READ < SERIALIZABLE`). |
| **B3** | **Outbox Lease Fencing Gap (`locked_by` Insufficient)** | **High** | Fencing completion solely on `locked_by` fails if the same worker pod/invocation name reclaims an expired lease or executes concurrent overlapping coroutines. Needed a monotonically increasing `claim_generation` + fresh per-claim `lease_token` (`UUID`) checked on every heartbeat, completion, retry, and dead-letter transition. |
| **B4** | **`FORCE ROW LEVEL SECURITY` Blocking `caregrid_migrator` Backfills** | **Critical** | Enabling `FORCE ROW LEVEL SECURITY` on tables owned by `caregrid_migrator` (`NOBYPASSRLS`) causes future data-backfill SQL migrations (`UPDATE`/`INSERT...SELECT`) to silently match `0` rows unless an explicit, role-isolated migration/backfill model exists that neither grants `BYPASSRLS` to runtime roles nor weakens production policies. |

---

## 2. Corrections Made Across Review Rounds (v1 → v2.1 → v2.2)

- **Blocker B1 Resolved ([ARCHITECTURE.md §2.2 & §2.4](file:///i:/ERP-pharmacy-antigravity-repo/ARCHITECTURE.md))**: `ActiveTxScope` stores a frozen normalized `securityCtx` and canonical `securityFingerprint`. Nested `REQUIRED` calls inherit the original context when omitted, strictly validate equality when supplied, throw `IncompatibleTransactionContextError` on any principal/tenant/org/location/permission/admin mismatch, never re-invoke `set_config`, destroy dirty connections via `client.release(rollbackErr)` on failed rollback, and preserve atomic in-transaction business audits.
- **Blocker B2 Resolved ([ARCHITECTURE.md §2.3 & §2.4](file:///i:/ERP-pharmacy-antigravity-repo/ARCHITECTURE.md))**: Implemented tri-state `opts.readOnly` (`undefined` inherits outer mode; `false` inside `READ ONLY` throws `ReadOnlyTransactionUpgradeError`; `true` inside `READ WRITE` is allowed) and strict isolation-level compatibility (nested stricter isolation throws `IncompatibleIsolationLevelError`; equal/weaker or omitted inherits safely).
- **Blocker B3 Resolved ([ARCHITECTURE.md §4.2–4.3](file:///i:/ERP-pharmacy-antigravity-repo/ARCHITECTURE.md))**: Added monotonic `claim_generation BIGINT` and per-claim `lease_token UUID` to `domain_outbox_deliveries`, atomic claim/reclaim SQL handling expired leases and `attempts >= max_attempts` dead-lettering, strict `(id, lease_token, claim_generation, status='PROCESSING')` fencing on every heartbeat/ack/failure/DLQ mutation, consumer `outbox_consumer_dedup` idempotency, and audited `SYSTEM_ADMIN` / `outbox:replay` manual replay.
- **Blocker B4 Resolved ([ARCHITECTURE.md §3.2–3.4](file:///i:/ERP-pharmacy-antigravity-repo/ARCHITECTURE.md))**: Established role-targeted `CREATE POLICY rls_migrator_maintenance ON <table> FOR ALL TO caregrid_migrator USING/WITH CHECK (current_setting('app.maintenance_mode', true) = 'migration_backfill')` — completely invisible to runtime roles even if a runtime connection sets `app.maintenance_mode`, keeping `caregrid_migrator` `NOBYPASSRLS` and fail-closed by default, paired with chunked audited backfill procedures, two-person emergency governance, and SQL CI verification queries.
- **Prior Hardenings Preserved**: Scope-aware `USING` + `WITH CHECK` RLS across all domains, composite-FK acyclic RLS graph, Stage-0 role bootstrap & dual-login rotation, strict JWT algorithm allowlist & JWKS cooldown, 3-tier rate-limiter degraded mode, 6-tier acyclic module DAG, PostGIS axis/SRID/validity/GiST rules, and unverified-objective SLO labeling.

---

## 3. Sixteen-Area Architecture Verification Matrix

Current repository baseline audited on 2026-12-13 (`npm run lint`: PASS; `npm run typecheck`: PASS; `npm run test:unit`: 3/3 suites, 6/6 tests PASS; live PostgreSQL integration suites exist for v1 prototype only and were not re-run in this doc-only pass).

| # | Architecture Area | Verification Status | Evidence & Gap Notes |
| --- | --- | --- | --- |
| 1 | **Tenant & Organization Isolation** | **Verified by static/document review** *(v2.2 RLS design)*; **Not yet implemented** *(composite-FK RLS & `caregrid_api_runtime`)* | Prototype `src/` enforces service-level `hasOrganizationScope`/`hasLocationScope`; v2.2 composite-FK denormalized RLS policies (`011`) and runtime-role tests are scheduled in **M2**. |
| 2 | **Scope-Aware Authorization** | **Partially verified by code/test** *(prototype RBAC)*; **Not yet implemented** *(v2.2 DB-layer scope RLS)* | Prototype `PermissionsGuard` + `security-regression.spec.ts` tested in prior build; v2.2 org-scoped pharmacist clinical queue & `WITH CHECK` RLS scheduled in **M2 & M6**. |
| 3 | **RLS Policy Graph & Recursion Prevention** | **Verified by static/document review**; **Not yet implemented** | v2.2 composite-FK acyclic design eliminates `EXISTS` chains across RLS tables; schema changes & `42P17` regression tests scheduled in **M2**. |
| 4 | **Authentication / JWT Validation** | **Partially verified by code/test** *(prototype HS256 test mode)*; **Not yet implemented** *(v2.2 strict alg allowlist & fail-closed boot)*; **Requires external infrastructure** *(live Supabase JWKS)* | Prototype `JwtAuthGuard` still allows `hybrid` fallback and `OR id::text = $1`; v2.2 hardening scheduled in **M2**; live Supabase signing alg must be confirmed on staging. |
| 5 | **Runtime Role Privilege Boundaries** | **Verified by static/document review**; **Not yet implemented**; **Requires external infrastructure** *(Supabase Stage-0 role test)* | Stage-0 bootstrap SQL, `caregrid_api_runtime`/`caregrid_worker_runtime` roles, `FORCE RLS`, and CI `42501` DDL-rejection tests scheduled in **M1 & M2**. |
| 6 | **Transaction Atomicity** | **Verified by static/document review**; **Not yet implemented** *(v2.2 `TransactionManager`)* | Prototype uses `DatabaseService` (`pg.Pool`) without `AsyncLocalStorage` context fingerprinting, tri-state `readOnly`, isolation checks, or savepoints; full refactor scheduled in **M1**. |
| 7 | **Audit Logging** | **Verified by code or automated test** *(redaction unit test + prototype trigger)*; **Partially implemented** *(v2.2 in-TX enforcement across all modules)* | `test/unit/audit-redaction.spec.ts` PASS (freshly run); prototype `audit_logs` immutability trigger exists in `002`; full mandatory `DbSession` wiring scheduled in **M3**. |
| 8 | **Outbox Delivery, Lease Fencing & Replay** | **Verified by static/document review**; **Not yet implemented** | Prototype `OutboxService` uses single-table status + in-process `setInterval` without `domain_outbox_deliveries`, `claim_generation`, `lease_token`, or replay endpoint; scheduled in **M3**. |
| 9 | **Inventory Concurrency & Reservations** | **Verified by code or automated test** *(prototype FEFO test)*; **Requires production benchmarking** *(50–100 VU load test)* | Prototype `inventory.service.ts` implements `SELECT ... FOR UPDATE OF ib` + `CHECK (available_qty >= 0)` (verified earlier on PG 18.4); v2.2 `TransactionManager` alignment in **M5** & k6 contention benchmark in **M10**. |
| 10 | **Double-Entry Accounting Integrity** | **Verified by code or automated test** *(unit `Money` + prototype triggers)*; **Requires legal/compliance validation** *(Bangladesh CA review)* | `test/unit/money.spec.ts` PASS (freshly run); prototype triggers & `LedgerImbalanceError` exist; multi-consumer dedup posting in **M7**; VAT/AIT/consignment accounting requires Bangladesh CA sign-off. |
| 11 | **Prescription / Document Access Control** | **Partially verified by code/test** *(prototype RBAC + local storage)*; **Requires external infrastructure** *(Supabase Private Storage)* | Prototype blocks warehouse/rider/partner access; v2.2 org-scoped pharmacist RLS + live Supabase Storage bucket tests scheduled in **M6 & M10**. |
| 12 | **PostGIS Validation & Spatial Indexes** | **Partially verified by code/test** *(Haversine unit test `maps.spec.ts`)*; **Not yet implemented** *(`SpatialRepository`, `zone_boundary` polygon, GiST `EXPLAIN`)*; **Requires external infrastructure** *(PostGIS in Docker CI/Supabase)* | `test/unit/maps.spec.ts` PASS (freshly run); `SpatialRepository`, `ST_Covers`, SRID/validity checks, and Docker `postgis/postgis:16-3.4` CI scheduled in **M0 & M4**. |
| 13 | **Rate-Limiter Degraded Behavior** | **Verified by static/document review**; **Not yet implemented**; **Requires external infrastructure** *(Redis Cloud + Edge WAF)* | Prototype uses in-memory `@nestjs/throttler` only; Redis backing, DB-enforced OTP lockout, Tier A/B/C degraded matrix, and alerting scheduled in **M0, M2, M8**. |
| 14 | **Secrets & Environment Configuration** | **Verified by static/document review**; **Partially implemented**; **Requires external infrastructure** *(production secret manager)* | `.env.example` exists with no secrets committed; strict fail-closed boot validation for prod JWT/role/TLS settings scheduled in **M0 & M2**. |
| 15 | **Backup, Restore, RPO/RTO Assumptions** | **Verified by static/document review**; **Requires external infrastructure** & **production benchmarking** *(PITR restore drills)* | Design objectives (`RPO ≤ 5m`, `RTO ≤ 30m`) explicitly marked unverified until paid managed PITR is provisioned and quarterly restore drills succeed (**M10**). |
| 16 | **Operational Observability** | **Partially implemented** *(Pino + health endpoints)*; **Not yet implemented** *(Prometheus/OTel metrics, outbox/ratelimit alerts, dashboards)* | `/api/v1/health/live` and `/ready` exist; structured metrics (`outbox_stale_ack_rejected_total`, `ratelimit_store_healthy`, DB pool saturation) scheduled in **M3 & M10**. |

---

## 4. Remaining Risks

1. **Prototype-to-v2.2 Code Drift Until M1–M3 Execute**: Existing `src/` and `migrations/001..010` reflect the initial v1 prototype (`DatabaseService`, single-table outbox with `setInterval`, `hybrid` JWT mode, `prisma/schema.prisma`, `app.bypass_rls`). No new business features should be built on top of v1 infrastructure until **M0–M3** complete cleanly.
2. **SQL Injection Under Shared Runtime Role**: Custom GUCs cannot protect against arbitrary SQL injection on `caregrid_api_runtime`; strict parameterized SQL + SAST review remain permanently mandatory.
3. **Managed Supabase Role Ergonomics**: Stage-0 `CREATE ROLE` / schema ownership grants must be validated once against an actual Supabase staging instance.
4. **Bangladesh Regulatory, Tax & Payment Gateway Dependencies**: Live bKash/Nagad/SSLCommerz IPN verification, DGDA controlled-substance logging, VAT/AIT treatment, and Bangladesh Labour Act statutory deductions require domain/legal sign-off before production launch.
5. **Unverified Load & DR Characteristics**: No latency, throughput, availability, or recovery SLA is proven until **M10** benchmarks and restore drills pass.

---

## 5. Architecture Approval Status

- **Architecture Design Status:** **APPROVED FOR CONTROLLED BACKEND IMPLEMENTATION (Milestones M0–M10).**
- **Production Readiness Status:** **NOT PRODUCTION-READY.** The repository currently contains a verified v1 prototype plus an approved v2.2 hardened architecture; controlled implementation of M0–M10, external infrastructure integration, security testing under `caregrid_api_runtime`, load benchmarking, and regulatory/accountant sign-off are required before production launch.

---

## 6. Explicit List of Unverified Claims (Must Not Be Claimed Until Proven)

1. **`99.9%` API availability** — Design objective only; unverified until multi-AZ production hosting and uptime monitoring are live.
2. **`RPO ≤ 5 min` and `RTO ≤ 30 min`** — Design objective only; unverified until paid managed PITR backups are enabled and an actual restore drill is timed.
3. **Latency objectives (`p95 < 150ms` catalog, `< 400ms` checkout/FEFO, `< 250ms` Rx URL, `< 5s` outbox)** — Unverified until **M10** k6/Artillery load benchmarks complete on staging hardware.
4. **Live Supabase Auth JWKS (`ES256`/`RS256`), Supabase Storage signed URLs, and Stage-0 Supabase role creation** — Unverified against a live cloud Supabase project.
5. **PostGIS GiST index utilization & `ST_Covers` polygon queries** — Unverified in CI until Docker `postgis/postgis:16-3.4` test suite runs `EXPLAIN (FORMAT JSON)` (**M0/M4**).
6. **Live Redis Cloud distributed rate limiting & degraded-mode circuit recovery** — Unverified until implemented and chaos-tested in **M0/M2/M10**.
7. **Bangladesh payment gateway IPN callbacks (bKash/Nagad/SSLCommerz), SMS gateways, and Barikoi geocoding** — Unverified against live vendor sandboxes.
8. **Tax, VAT/AIT, statutory payroll, and DGDA legal compliance** — Pending formal review by Bangladesh Chartered Accountant and legal/pharmacy compliance counsel.
