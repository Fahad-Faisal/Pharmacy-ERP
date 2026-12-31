# CareGrid Pharmacy ERP — Architecture Verification & Test Plan

**Authoritative Architecture:** [ARCHITECTURE.md](file:///i:/ERP-pharmacy-antigravity-repo/ARCHITECTURE.md) (v2.2)  
**Implementation Roadmap:** [BACKEND_IMPLEMENTATION_PLAN.md](file:///i:/ERP-pharmacy-antigravity-repo/BACKEND_IMPLEMENTATION_PLAN.md)

Every critical persistence, authorization, RLS, outbox, and concurrency test below MUST execute against a real **PostgreSQL 16+ with PostGIS** (`postgis/postgis:16-3.4`) instance—never mocked repositories—and runtime tests MUST connect strictly as **`caregrid_api_runtime`** / **`caregrid_worker_runtime`** (`NOBYPASSRLS`).

---

## 1. Transaction Context, Read-Only & Isolation Propagation Tests (`M1`)

Target suite: `test/integration/transaction-manager.spec.ts`

| Test ID | Scenario / Combination | Expected Outcome |
| --- | --- | --- |
| **TX-01** | Outer `READ WRITE` (`ctxA`) → nested `run(undefined, fn)` (omitted context & options) | Joins exact same `PoolClient` (`pg_backend_pid()` identical), inherits `ctxA` and `READ WRITE`; commits atomically. |
| **TX-02** | Outer `READ WRITE` (`ctxA`) → nested `run(ctxA_reorderedArrays, fn)` (same actor/orgs/perms in different array order) | Canonical normalization produces identical fingerprint; joins outer TX cleanly. |
| **TX-03** | Outer `READ WRITE` (`ctxA`, Customer A) → nested `run(ctxB, fn)` (Customer B or Staff or Global Admin) | Throws **`IncompatibleTransactionContextError`** before running inner SQL; outer TX rolls back cleanly; `set_config` is never re-invoked. |
| **TX-04** | Outer `READ WRITE` (`ctxA`, Org 1) → nested `run(ctxA_withOrg2, fn)` (same user, expanded org scope) | Throws **`IncompatibleTransactionContextError`**; prevents mid-transaction privilege/scope escalation. |
| **TX-05** | Outer `READ ONLY` (`{ readOnly: true }`) → nested `run(undefined, fn, {})` (omitted `readOnly`) | **Succeeds** — inherits `READ ONLY`; omitted option is NOT treated as write upgrade. |
| **TX-06** | Outer `READ ONLY` (`{ readOnly: true }`) → nested `run(undefined, fn, { readOnly: true })` | **Succeeds** — stays `READ ONLY`. |
| **TX-07** | Outer `READ ONLY` (`{ readOnly: true }`) → nested `run(undefined, fn, { readOnly: false })` | Immediately throws **`ReadOnlyTransactionUpgradeError`** before issuing any SQL. |
| **TX-08** | Outer `READ ONLY` → nested `run(undefined, fn)` (omitted `readOnly`) attempts raw `INSERT`/`UPDATE` | Rejected by PostgreSQL with SQLSTATE **`25006`** (`read_only_sql_transaction`). |
| **TX-09** | Outer `READ WRITE` (`{ readOnly: false }`) → nested `run(undefined, fn, { readOnly: true })` | **Succeeds** — explicit read-only nested call is compatible with existing `READ WRITE` TX. |
| **TX-10** | Outer `READ COMMITTED` → nested `isolation: 'REPEATABLE READ'` or `'SERIALIZABLE'` | Immediately throws **`IncompatibleIsolationLevelError`**. |
| **TX-11** | Outer `REPEATABLE READ` → nested `isolation: 'SERIALIZABLE'` | Immediately throws **`IncompatibleIsolationLevelError`**. |
| **TX-12** | Outer `SERIALIZABLE` → nested `isolation: 'READ COMMITTED'` or omitted | **Succeeds** — outer isolation already equals or exceeds nested requirement. |
| **TX-13** | Outer `READ WRITE` → `runInSavepoint` fails with unique constraint (`23505`), caller catches error and continues outer TX | `ROLLBACK TO SAVEPOINT` + `RELEASE SAVEPOINT` executed; outer TX remains healthy and commits prior/subsequent writes. |
| **TX-14** | Outer business mutation writes `audit_logs` then throws an error | Both business row AND `audit_logs` row roll back atomically (zero phantom audit rows). |
| **TX-15** | Pool size `max: 1`: TX 1 runs as `SYSTEM_ADMIN` (`GLOBAL`), commits; TX 2 runs as Customer B; TX 3 runs with empty GUCs | TX 2 sees zero admin GUCs; TX 3 returns `0` rows on all RLS tables (zero pooled connection leakage). |
| **TX-16** | Simulated broken connection where `ROLLBACK` itself throws | `client.release(err)` destroys physical connection; next `pool.connect()` receives a fresh clean backend PID. |

---

## 2. Database Role Privilege, Scope-Aware RLS & Migration Compatibility Tests (`M1–M2`)

Target suites: `test/security/db-roles-and-migrations.spec.ts`, `test/security/rls-runtime-role.spec.ts`

| Test ID | Scenario | Expected Outcome |
| --- | --- | --- |
| **RLS-01** | Query `pg_roles` for `caregrid_migrator`, `caregrid_api_runtime`, `caregrid_worker_runtime`, `caregrid_readonly_reporter` | `rolsuper = false`, `rolbypassrls = false`, `rolcreaterole = false` for all four roles. |
| **RLS-02** | Query `pg_class` for all 20 protected tables | `tableowner = 'caregrid_migrator'`, `relrowsecurity = true`, `relforcerowsecurity = true` on every protected table. |
| **RLS-03** | Execute `CREATE TABLE`, `ALTER TABLE`, `DROP TABLE`, `TRUNCATE orders`, and `DELETE FROM audit_logs` as `caregrid_api_runtime` and `caregrid_worker_runtime` | Every statement rejected with PostgreSQL **`42501`** (`insufficient_privilege`). |
| **RLS-04** | Connect as `caregrid_api_runtime` with unset GUCs; run `SELECT *` on `prescriptions`, `orders`, `inventory_balances`, `journal_entries`, `hr_payslips`, `audit_logs` | Every query returns **`0` rows** (fail-closed). |
| **RLS-05** | Connect as `caregrid_api_runtime`, execute `SET LOCAL app.maintenance_mode = 'migration_backfill'`, and query `orders` / `prescriptions` without valid actor GUCs | Returns **`0` rows** — `rls_migrator_maintenance` applies ONLY `TO caregrid_migrator` and is ignored by PostgreSQL for runtime roles. |
| **RLS-06** | Connect as `caregrid_migrator` (under `FORCE RLS`) without setting `app.maintenance_mode` vs WITH `SET LOCAL app.maintenance_mode = 'migration_backfill'` | Without flag: returns `0` rows (fail-closed). With flag inside migration/backfill TX: `UPDATE` backfill succeeds across all rows and logs audit record. |
| **RLS-07** | Pharmacist scoped to Org A (`prescriptions:review` + `org_ids=[OrgA]`) queries/updates Prescription belonging to Org B | Returns **`0` rows** on `SELECT` and `0` rows affected / `42501` on `UPDATE` (proving permission alone does not grant cross-org access). |
| **RLS-08** | Warehouse manager, rider, and partner manager execute raw `SELECT * FROM prescriptions` and `prescription_documents` under `caregrid_api_runtime` | Returns **`0` rows** even without application-layer guard. |
| **RLS-09** | Customer A attempts `INSERT INTO orders` / `prescriptions` supplying Customer B's `customer_id` / `customer_user_id` | Rejected by RLS **`WITH CHECK`** (and composite FK mismatch). |
| **RLS-10** | Partner user (Org P1) attempts `INSERT INTO inventory_balances` with `ownership_type = 'COMPANY_OWNED'` or `owner_organization_id = OrgP2` | Rejected by RLS **`WITH CHECK`** (`42501`). |
| **RLS-11** | Multi-table join (`orders` + `order_fulfillments` + `payment_intents` + `prescriptions` + `prescription_documents`) under Customer A, Pharmacist Org A, and Global Admin | Completes cleanly with **zero `42P17` infinite recursion errors** and returns only authorized rows. |
| **RLS-12** | Connect as `caregrid_readonly_reporter` and attempt `SELECT` on `prescription_documents` or `security_events` or any `INSERT`/`UPDATE` | Rejected with **`42501`**. |

---

## 3. Multi-Consumer Outbox & Lease Fencing Concurrency Tests (`M3`)

Target suites: `test/concurrency/outbox-lease-fencing.spec.ts`, `test/integration/outbox-multi-consumer.spec.ts`

| Test ID | Scenario | Expected Outcome |
| --- | --- | --- |
| **OBX-01** | Enqueue `PaymentCaptured` with 2 registered consumers (`finance.post_payment_v1`, `notifications.payment_receipt_v1`) | 1 `domain_outbox_events` row + 2 `PENDING` rows in `domain_outbox_deliveries` committed in the business TX. |
| **OBX-02** | Partial consumer failure: `finance` succeeds, `notifications` throws retryable SMTP 503 | `finance` delivery permanently `PROCESSED` (`processed_at` set) and **never invoked again**; only `notifications` moves to `FAILED` with exponential backoff + jitter. |
| **OBX-03** | **Stale Worker Fencing (Critical Concurrency Test)**: Worker A claims delivery (`gen=1, token=T1`, lease `2s`), pauses `3s`. Worker B reclaims expired delivery (`gen=2, token=T2`). Worker A wakes up and tries heartbeat, `PROCESSED` ack, and `FAILED` update using `(gen=1, token=T1)`. | ALL three Worker A mutations affect **`0` rows** (`outbox_stale_ack_rejected_total` / `outbox_lease_lost_total` incremented); Worker B's `gen=2` claim remains untouched and completes cleanly to `PROCESSED`. |
| **OBX-04** | **Same-Pod Reclaim Collision**: Same `locked_by = 'worker-pod-1'` claims expired delivery on a second coroutine (`gen=2, token=T2`) while first coroutine still holds `(gen=1, token=T1)` | First coroutine's stale ack is rejected because `(lease_token, claim_generation)` differs even though `locked_by` is identical! |
| **OBX-05** | 10 concurrent worker instances call claim SQL simultaneously for 15 pending deliveries | Each delivery claimed by **at most 1** worker (`FOR UPDATE SKIP LOCKED`), zero duplicate active leases. |
| **OBX-06** | Consumer commits side effect (`journal_entries` + `outbox_consumer_dedup`), then crashes before acking delivery; lease expires and Worker B reclaims | Worker B runs consumer, hits `ON CONFLICT DO NOTHING` on `outbox_consumer_dedup`, skips duplicate journal creation (still exactly 1 journal entry), and marks delivery `PROCESSED`. |
| **OBX-07** | Poison event (non-retryable schema error) or expired lease with `attempts >= max_attempts` | Delivery transitions directly to `DEAD_LETTER` (`dead_lettered_at` set, `outbox_dead_letter_total` incremented). |
| **OBX-08** | Non-admin user calls `POST /api/v1/administration/outbox/deliveries/:id/replay` vs `SYSTEM_ADMIN` with `reason` | Non-admin gets `403`. Admin succeeds: target delivery resets to `PENDING`, `attempts = 0`, **`claim_generation` stays monotonically preserved**, sibling `PROCESSED` delivery untouched, and `OUTBOX_DELIVERY_REPLAYED` written to `audit_logs`. |

---

## 4. JWT Hardening & Rate-Limiter Degraded Mode Tests (`M2 & M8`)

Target suites: `test/security/jwt-hardening.spec.ts`, `test/security/rate-limiter-degraded.spec.ts`, `test/security/rider-gps-and-otp-lockout.spec.ts`

| Test ID | Scenario | Expected Outcome |
| --- | --- | --- |
| **SEC-01** | Boot app with `NODE_ENV=production` and `AUTH_JWT_MODE=hybrid` or `hs256_test` | Application fails closed at startup (throws fatal configuration error). |
| **SEC-02** | Send JWT signed with `alg: none`, or HS256 token signed with public RSA/EC key while in `jwks` mode | Rejected with HTTP `401` (`AUTH_TOKEN_INVALID`); logged to `security_events`. |
| **SEC-03** | Send JWT with future `nbf` (> 30s ahead), expired `exp` (> 30s past), wrong `iss`, wrong `aud`, or `sub` matching internal `users.id` instead of `users.external_auth_id` | Rejected with HTTP `401`. |
| **SEC-04** | JWKS rotation: sign token with newly rotated `kid_2` on mock JWKS server | Unknown `kid_2` triggers cooldown-gated JWKS refresh and succeeds; flood of 50 random forged `kid`s triggers at most 1 JWKS fetch per 30s cooldown window. |
| **SEC-05** | Simulate Redis outage (`ECONNREFUSED`) during OTP/pickup verification (6 bad attempts) | PostgreSQL row locks after 5 failed attempts (`429`/`403`) completely independent of Redis! |
| **SEC-06** | Simulate Redis outage + absent Edge WAF header + burst on `POST /identity/register/customer` and `POST /payments/intents` | Strict local cap triggers; burst above safety circuit fails closed (`503`), emits `ratelimit_store_healthy=0` alert; `GET /catalog/products` stays fail-open at tightened local threshold; restores automatically after 3 healthy Redis probes. |

---

## 5. Inventory Concurrency, Finance & PostGIS Spatial Tests (`M4–M7`)

Target suites: `test/concurrency/inventory-concurrency.spec.ts`, `test/concurrency/payment-idempotency.spec.ts`, `test/integration/spatial-postgis.spec.ts`

| Test ID | Scenario | Expected Outcome |
| --- | --- | --- |
| **CON-01** | 20 parallel FEFO reservation requests (each requesting 1 unit) competing for 7 units across 2 batches (early expiry = 3 units, later expiry = 4 units) | Exactly **7 succeed** (3 from earlier batch first, 4 from later batch), **13 fail with `409`**, `available_qty = 0`, `reserved_qty = 7`, `0` deadlocks (`40P01`), 100% ledger reconciliation. |
| **CON-02** | 10 parallel identical `POST /payments/intents/:id/capture` callbacks with same `providerReference` and `Idempotency-Key` | Exactly **1 capture**, **1 `PaymentCaptured` outbox event**, **1 balanced journal entry**; concurrent replays return idempotent response. |
| **GEO-01** | Axis-order check: store DMCH (`lat: 23.7259, lon: 90.3976`) and query `ST_Distance` to Gazipur (`lat: 23.9999, lon: 90.4203`) | Returns ~30.5 km (proving `(lon, lat)` was NOT swapped into `(lat, lon)` which would place points in the Indian Ocean/Arabia). |
| **GEO-02** | Insert delivery zone polygon with invalid self-intersection or wrong SRID (`3857`) | Rejected by PostgreSQL `CHECK` constraint (`SRID=4326` & `ST_IsValid`). |
| **GEO-03** | Point lying exactly on the polygon boundary edge shared by Zone A (`priority=1`) and Zone B (`priority=2`) | `ST_Covers` includes the boundary edge; deterministic tie-break selects Zone A consistently. |
| **GEO-04** | Run `EXPLAIN (FORMAT JSON)` on `ST_DWithin` pickup discovery and `ST_Covers` zone lookup (with `enable_seqscan = off`) | Plan confirms **`Index Scan`** / **`Bitmap Index Scan`** on GiST indexes (`idx_locations_geo_point`, `idx_delivery_zones_boundary`). |
| **GEO-05** | Mock `IGeocodingProvider` and `IRoutingProvider` timeouts (5s) during checkout and rider dispatch | Checkout accepts manual pin + area; dispatch completes with `etaSource: 'ESTIMATED_FALLBACK'`. |

---

## 6. CI Automation Recommendations

### Pull-Request Pipeline (Mandatory Fast Gate — `< 5 min`)

1. **Services**: `postgis/postgis:16-3.4` + `redis:7-alpine`.
2. **Static Gates**: `npm run format:check` → `npm run lint` → `npm run lint:arch` (`.dependency-cruiser.cjs`) → `npm run typecheck` → `npm run build`.
3. **Database & Role Bootstrap**:
   - Assert `SELECT PostGIS_Version()`.
   - Run `scripts/bootstrap-db-roles.sql` (Stage-0 admin).
   - Run `npm run db:migrate` as `caregrid_migrator` (verify advisory lock + idempotency by running twice).
   - Execute the 3 SQL privilege & RLS verification queries from `ARCHITECTURE.md §3.4` (fail build on any mismatch).
4. **Automated Test Execution** (connecting API tests strictly as `caregrid_api_runtime` and worker tests as `caregrid_worker_runtime`):
   - `npm run test:unit` + `test/architecture/module-boundaries.spec.ts`
   - `npm run test:integration` (including `transaction-manager.spec.ts`, `spatial-postgis.spec.ts`, `outbox-multi-consumer.spec.ts`, workflows 1–7)
   - `npm run test:concurrency` (`inventory-concurrency.spec.ts`, `outbox-lease-fencing.spec.ts`, `payment-idempotency.spec.ts`)
   - `npm run test:security` (`rls-runtime-role.spec.ts`, `db-roles-and-migrations.spec.ts`, `jwt-hardening.spec.ts`, `rate-limiter-degraded.spec.ts`)
5. **Contract Verification**: `npm run openapi:export` + diff check / Spectral OpenAPI lint.

### Nightly / Pre-Release Pipeline (Staging Infrastructure)

1. Run **4 k6 Load-Test Scenarios** (`inventory-contention`, `checkout-throughput`, `payment-callback-storm`, `reporting-under-load`) against staging and archive `p50`/`p95`/`p99`, lock-wait, and pool-saturation reports.
2. Run **Redis-outage chaos check** verifying degraded-mode alerts and automatic circuit recovery.
3. Run **quarterly staging PITR backup restore drill** measuring actual RPO and RTO against initial design objectives.
