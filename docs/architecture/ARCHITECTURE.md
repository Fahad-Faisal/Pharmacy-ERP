# CareGrid Pharmacy ERP — System Architecture (v2.2 — Final Corrected Blueprint)

**Status:** Approved for Controlled Milestone-Based Backend Implementation (M0–M10)  
**Domain:** Hybrid Online Pharmacy & Multi-Warehouse Pharmacy Operations ERP (Dhaka, Gazipur, Bangladesh — Currency: `BDT`)  
**Style:** Layered Modular Monolith (NestJS + Fastify + Strict TypeScript, Spring Boot Migration-Ready)

---

## 1. Architectural Vision & Core Invariants

CareGrid Pharmacy ERP is a **layered modular monolith** with strict domain boundaries, database-enforced invariants, and vendor-neutral infrastructure ports. It serves customers/patients, pharmacists, warehouse staff/managers, procurement officers, partner pharmacies, delivery riders, dispatchers, finance/accounting teams, HR, operations managers, administrators, and executives.

### Non-Negotiable Engineering Principles

1. **Framework-Independent Domain Core**: Pure domain rules, state machines, BDT `Money` math (`Decimal.js`, zero floating-point arithmetic), FEFO allocation, commission formulas, and double-entry journal balancing reside in pure TypeScript modules without NestJS HTTP or database driver decorators.
2. **Single Connection & Transaction Ownership**: Every request and worker unit of work owns **one** PostgreSQL transaction on **one** pinned `PoolClient` managed exclusively by `TransactionManager`. Cross-connection transaction splitting and silent nested context/mode switching are structurally prohibited.
3. **Layered Authorization + Scope-Aware RLS**: Server-side RBAC + scope assertions are the primary authorization layer; PostgreSQL Row-Level Security (`ENABLE` + `FORCE ROW LEVEL SECURITY`) under `NOBYPASSRLS` runtime roles is mandatory database-layer defense in depth—and **a permission alone never grants unrestricted cross-organization access**.
4. **Canonical SQL Schema Ownership**: Version-controlled PostgreSQL/PostGIS SQL migrations in `migrations/` are the sole source of truth for schema, PostGIS `GEOGRAPHY` columns, GiST indexes, triggers, RLS policies, and DML grants.
5. **Multi-Consumer Lease-Fenced Outbox**: Domain events are written atomically with business state mutations and fanned out to per-consumer delivery records claimed with monotonic `claim_generation` + cryptographic `lease_token` fencing, processed by serverless-compatible workers with idempotent consumers.
6. **Spring Boot Portability**: Versioned `/api/v1/*` REST contracts, OpenAPI specifications, standards-based OIDC/JWKS authentication, explicit SQL migrations, and pure domain logic allow incremental or complete migration to Java 21+ / Spring Boot 3.x without breaking the Next.js frontend.

---

## 2. Database Transaction Ownership, Context & Propagation Rules

### 2.1 Single Connection & Transaction Ownership

CareGrid establishes **one canonical runtime database layer**:

- **Sole Runtime Pool**: A single `pg.Pool` owned exclusively by `TransactionManager` inside `src/infrastructure/database/`.
- **No Competing Runtime ORM Pool**: `PrismaClient` is **not** used at runtime. All repositories—standard CRUD, `SELECT ... FOR UPDATE` stock locks, PostGIS spatial queries, double-entry ledger postings, audit writes, and outbox inserts—execute parameterized SQL through a single `DbSession` interface backed by the active transaction's `PoolClient`.
- **Mandatory Transaction Boundary**: Repositories cannot inject `pg.Pool` directly; they accept `DbSession` (passed explicitly or retrieved from the active `AsyncLocalStorage` transaction context). ESLint `no-restricted-imports` forbids importing `pg` or `@prisma/client` anywhere under `src/modules/**`.

### 2.2 Transaction Security Context Establishment, Inheritance, Validation & Clearing

1. **Establishment (Root Transaction Only)**:
   - Immediately after `BEGIN ISOLATION LEVEL ...`, `TransactionManager` normalizes the verified `DbSecurityContext` (sorting `orgIds`, `locationIds`, and `permissions` into deterministic canonical order) and computes an immutable `securityFingerprint`.
   - Applies transaction-local PostgreSQL GUCs **once** using `set_config(name, value, true)` (`is_local = true`).
   - Stores an immutable `ActiveTxScope` in `AsyncLocalStorage`:
     `{ txId, session, securityCtx, securityFingerprint, readOnly, isolation, savepointSeq }`.
2. **Nested Inheritance & Incompatibility Rejection**:
   - Nested `REQUIRED` calls join the existing transaction on the exact same `PoolClient` and **inherit its original security context**.
   - If a nested call omits `securityCtx` (or calls `runInActiveOrNew`), it inherits `active.securityCtx` automatically.
   - If a nested call supplies an explicit `securityCtx`, `TransactionManager` compares `fingerprint(normalize(securityCtx))` against `active.securityFingerprint`.
   - **If ANY security attribute differs** (`userId`, `actorKind`, `orgIds`, `locationIds`, `permissions`, or `isGlobalAdmin`), `TransactionManager` **immediately throws `IncompatibleTransactionContextError`** (HTTP `500` internal invariant error, logged with `txId`, `outerActorKind`, and `innerActorKind`, never logging tokens/secrets).
   - A nested call is **strictly prohibited** from calling `set_config('app.*', ...)` again or switching principal, tenant, organization, or authorization scope mid-transaction.
3. **Clearing & Pool-Leakage Prevention**:
   - Because every GUC uses `is_local = true` (`SET LOCAL`), PostgreSQL automatically resets all `app.*` settings when the transaction ends via `COMMIT` or `ROLLBACK`.
   - **Broken-Connection Safety**: If `ROLLBACK` itself throws (e.g., network/socket failure or statement abort), `TransactionManager` calls `client.release(rollbackError)` so `pg.Pool` **destroys** the physical connection instead of returning a potentially dirty connection to the pool.
4. **Business Audit Atomicity**:
   - Business audit writes (`audit_logs`, `prescription_access_audits`) join the active transaction via `REQUIRED` propagation so audit records commit or roll back atomically with the business state change.
   - Unauthenticated/rejected security events (`security_events` for invalid JWT, failed login, or rate-limit rejection) have no outer business transaction and run in their own short standalone write transaction.

### 2.3 Read-Only Mode & Isolation-Level Compatibility Rules

`TxOptions` treats `readOnly` and `isolation` as **tri-state / optional** (`undefined` = inherit outer mode when nested; defaults to `readOnly: false, isolation: 'READ COMMITTED'` **only** on a brand-new root transaction):

#### Read-Only Propagation Matrix

| Outer Transaction Mode | Nested `opts.readOnly` | Behavior |
| --- | --- | --- |
| `READ ONLY` | `undefined` (omitted) | **Allowed** — inherits `READ ONLY`; omitted option is **never** interpreted as write-upgrade intent (PostgreSQL still blocks accidental write SQL with `25006`) |
| `READ ONLY` | `true` (explicit read-only) | **Allowed** — remains `READ ONLY` |
| `READ ONLY` | `false` (explicit write intent) | **REJECTED immediately** — throws `ReadOnlyTransactionUpgradeError` before issuing any write SQL |
| `READ WRITE` | `undefined` (omitted) | **Allowed** — inherits `READ WRITE` |
| `READ WRITE` | `true` (explicit read-only) | **Allowed** — compatible; executes within existing `READ WRITE` transaction |
| `READ WRITE` | `false` (explicit write) | **Allowed** — remains `READ WRITE` |

#### Isolation-Level Compatibility Matrix

Strictness rank: `READ COMMITTED (1) < REPEATABLE READ (2) < SERIALIZABLE (3)`.

| Outer Isolation | Nested `opts.isolation` | Behavior |
| --- | --- | --- |
| Any | `undefined` (omitted) | **Allowed** — inherits outer isolation level |
| `SERIALIZABLE` / `REPEATABLE READ` | Equal or weaker (`READ COMMITTED`) | **Allowed** — outer transaction already guarantees equal or stronger isolation |
| `READ COMMITTED` | Stricter (`REPEATABLE READ` or `SERIALIZABLE`) | **REJECTED immediately** — throws `IncompatibleIsolationLevelError` (PostgreSQL cannot upgrade isolation mid-transaction, and silent downgrade would violate concurrency invariants) |
| `REPEATABLE READ` | Stricter (`SERIALIZABLE`) | **REJECTED immediately** — throws `IncompatibleIsolationLevelError` |

#### Propagation & Savepoints Summary

- **`REQUIRED` (Only Business Propagation)**: Joins existing transaction on the same `PoolClient`.
- **Explicit Opt-In Savepoint (`runInSavepoint`)**: Used only when a caller intentionally catches and recovers from an expected SQL error (e.g., optimistic unique constraint violation) inside an outer transaction: `SAVEPOINT sp_<n>` → callback → on success `RELEASE SAVEPOINT sp_<n>` → on error `ROLLBACK TO SAVEPOINT sp_<n>` followed by `RELEASE SAVEPOINT sp_<n>`.
- **`REQUIRES_NEW` Prohibited for Normal Business Operations**: Omitted from public business `TxOptions`. Independent nested connections risk self-deadlock on rows locked by the outer transaction, pool-starvation deadlock under concurrency, and phantom committed audit/ledger rows when the outer transaction rolls back.

### 2.4 Canonical `TransactionManager` Reference Specification

```typescript
// src/infrastructure/database/transaction-manager.ts (Design Specification v2.2)
export type TxIsolationLevel = 'READ COMMITTED' | 'REPEATABLE READ' | 'SERIALIZABLE';

const ISOLATION_RANK: Record<TxIsolationLevel, number> = {
  'READ COMMITTED': 1,
  'REPEATABLE READ': 2,
  SERIALIZABLE: 3,
};

export interface TxOptions {
  isolation?: TxIsolationLevel;
  readOnly?: boolean; // undefined => inherit outer mode when nested; false when root
}

export class TransactionManager {
  async run<T>(
    securityCtx: DbSecurityContext | undefined,
    fn: (tx: DbSession) => Promise<T>,
    opts: TxOptions = {},
  ): Promise<T> {
    const active = this.als.getStore();
    if (active) {
      // 1. Validate security context compatibility (never silently switch scope/principal)
      if (securityCtx !== undefined) {
        const requestedFp = computeSecurityFingerprint(normalizeSecurityContext(securityCtx));
        if (requestedFp !== active.securityFingerprint) {
          throw new IncompatibleTransactionContextError(active.txId, active.securityCtx.actorKind, securityCtx.actorKind);
        }
      }
      // 2. Validate read-only mode compatibility (omitted => inherit; explicit false in RO => reject)
      if (active.readOnly && opts.readOnly === false) {
        throw new ReadOnlyTransactionUpgradeError(active.txId);
      }
      // 3. Validate isolation-level compatibility (cannot upgrade stricter mid-transaction)
      if (opts.isolation !== undefined && ISOLATION_RANK[opts.isolation] > ISOLATION_RANK[active.isolation]) {
        throw new IncompatibleIsolationLevelError(active.txId, active.isolation, opts.isolation);
      }
      return fn(active.session);
    }

    if (!securityCtx) {
      throw new MissingTransactionSecurityContextError();
    }

    const normalized = normalizeSecurityContext(securityCtx);
    const fingerprint = computeSecurityFingerprint(normalized);
    const isolation: TxIsolationLevel = opts.isolation ?? 'READ COMMITTED';
    const readOnly = opts.readOnly ?? false;

    const client = await this.pool.connect();
    let releaseErr: Error | undefined;
    try {
      await client.query(`BEGIN ISOLATION LEVEL ${isolation} ${readOnly ? 'READ ONLY' : 'READ WRITE'}`);
      await this.applyTransactionLocalContext(client, normalized);

      const session: DbSession = {
        query: (sql, params) => client.query(sql, params as unknown[]),
      };

      const scope: ActiveTxScope = {
        txId: crypto.randomUUID(),
        session,
        securityCtx: Object.freeze(normalized),
        securityFingerprint: fingerprint,
        readOnly,
        isolation,
        savepointSeq: 0,
      };

      const result = await this.als.run(scope, () => fn(session));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (rbErr) {
        // Destroy broken/dirty physical connection rather than returning it to pg.Pool
        releaseErr = rbErr instanceof Error ? rbErr : new Error(String(rbErr));
      }
      throw err;
    } finally {
      client.release(releaseErr);
    }
  }

  async runInSavepoint<T>(fn: (tx: DbSession) => Promise<T>): Promise<T> {
    const active = this.als.getStore();
    if (!active) {
      throw new Error('runInSavepoint requires an active outer transaction');
    }
    const spName = `sp_${++active.savepointSeq}`;
    await active.session.query(`SAVEPOINT ${spName}`);
    try {
      const result = await fn(active.session);
      await active.session.query(`RELEASE SAVEPOINT ${spName}`);
      return result;
    } catch (err) {
      await active.session.query(`ROLLBACK TO SAVEPOINT ${spName}`);
      await active.session.query(`RELEASE SAVEPOINT ${spName}`);
      throw err;
    }
  }
}
```

---

## 3. PostgreSQL Roles, RLS, & Migration / Backfill Operating Model

### 3.1 Authorization Trust Boundary & Honest Limitations of Custom GUCs

- **Primary Authorization Layer**: NestJS `JwtAuthGuard`, `PermissionsGuard`, and domain scope assertions (`hasOrganizationScope`, `hasLocationScope`, ownership checks).
- **Database Defense-in-Depth Layer**: PostgreSQL RLS (`ENABLE` + `FORCE ROW LEVEL SECURITY`) under `NOBYPASSRLS` runtime roles blocks missing `WHERE` clauses or repository filtering bugs from leaking cross-customer, cross-organization, or clinical records.
- **Explicit SQL Injection Disclaimer**: Transaction-local custom GUCs (`set_config('app.*', ..., true)`) are populated solely from verified server-side principal hydration, never from client inputs. However, because API requests share `caregrid_api_runtime`, **custom GUCs are defense in depth against application scoping bugs—not a complete defense against arbitrary SQL injection**. 100% parameterized queries, static analysis, DTO validation, and minimal DML grants remain mandatory primary controls.

### 3.2 Two-Stage PostgreSQL Role Bootstrap & Privilege Separation

Do **not** assume `caregrid_migrator` has `CREATEROLE` or `SUPERUSER` privileges. Role creation is strictly separated from schema migrations:

#### Stage 0 — One-Time Administrative Bootstrap (Outside `migrations/`)

Executed **once per environment** by a database administrator via Supabase SQL Editor or privileged admin connection (`postgres` admin role):
1. Creates NOLOGIN group roles (`caregrid_api_role`, `caregrid_worker_role`, `caregrid_reporter_role`) and LOGIN roles (`caregrid_migrator`, `caregrid_api_runtime`, `caregrid_worker_runtime`, `caregrid_readonly_reporter`)—all with **`NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`**.
2. Grants `USAGE, CREATE ON SCHEMA public` to `caregrid_migrator` ONLY; grants `USAGE` ONLY (no `CREATE`, no DDL) to the runtime group roles.
3. Revokes default `PUBLIC`, `anon`, and `authenticated` privileges on private ERP schema objects and functions (`REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC`).

#### Stage 1 — Schema Migrations (Executed as `caregrid_migrator`)

Executed by CI/CD over `DIRECT_DATABASE_URL` (`caregrid_migrator`):
- `caregrid_migrator` creates and owns all ERP tables, sequences, triggers, indexes, views, and functions. Runtime roles **never** own protected tables and hold **zero DDL privileges**.
- Grants explicit least-privilege DML/sequence/function permissions to `caregrid_api_role`, `caregrid_worker_role`, and `caregrid_reporter_role`.

### 3.3 Database Role Matrix

| PostgreSQL Role | Attributes & Membership | Connection Path | Permitted Grants | RLS & Ownership | Secret Custody |
| --- | --- | --- | --- | --- | --- |
| `postgres` (Supabase Admin) | Managed admin (`CREATEROLE`) | Manual Stage-0 bootstrap only | One-time role creation & extensions (`postgis`, `pgcrypto`) | Never used by CI, API, or Worker | Break-glass platform vault |
| `caregrid_migrator` | `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS` | `DIRECT_DATABASE_URL` (direct port 5432) | DDL (`CREATE/ALTER/DROP`), explicit `GRANT`s; owns all ERP tables/functions | Table owner; subject to `FORCE RLS`, uses dedicated `rls_migrator_maintenance` policy ONLY during audited migration/backfill | CI/CD release pipeline secret only |
| `caregrid_api_runtime` | `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`, member of `caregrid_api_role` | `DATABASE_URL` (Supavisor/PgBouncer transaction pooler) | `SELECT/INSERT/UPDATE` on operational tables; `SELECT/INSERT` ONLY on append-only tables (`audit_logs`, `stock_ledger_entries`, `prescription_access_audits`); `USAGE` on sequences; explicit `EXECUTE` on allowlisted functions; **zero DDL** | **Enforced (`FORCE ROW LEVEL SECURITY`)**; owns zero tables; cannot use maintenance policy | API container secret manager |
| `caregrid_worker_runtime` | `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`, member of `caregrid_worker_role` | `WORKER_DATABASE_URL` (pooled) | `SELECT` on `domain_outbox_events`; `SELECT/UPDATE` on `domain_outbox_deliveries`; `SELECT/INSERT` on `outbox_consumer_dedup`, `journal_entries`, `journal_lines`, `notifications`; **zero DDL**, zero prescription document access | **Enforced (`FORCE ROW LEVEL SECURITY`)**; owns zero tables | Worker container secret manager |
| `caregrid_readonly_reporter` | `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`, member of `caregrid_reporter_role` | `REPORTING_DATABASE_URL` (replica/pooled) | `SELECT` ONLY on reporting views / non-clinical tables; excluded from `prescription_documents` & `security_events` | **Enforced (`FORCE ROW LEVEL SECURITY`)**; owns zero tables | Reporting service secret manager |
| `anon` / `authenticated` | Supabase managed | PostgREST (unused by ERP API) | Revoked on private ERP tables | Fail-closed | Public key |
| `service_role` | `BYPASSRLS` | **NEVER connected to PostgreSQL** | HTTPS Storage signed URLs / Auth Admin SDK only | N/A | Server-only API secret manager |

#### Zero-Downtime Credential Rotation

- Rotate runtime credentials by provisioning dual login members (`caregrid_api_runtime_a` / `caregrid_api_runtime_b`) under `caregrid_api_role`, rolling containers to the new login, verifying zero active sessions on the old role via `pg_stat_activity`, and executing `ALTER ROLE <old> NOLOGIN` + `DROP ROLE <old>`.

### 3.4 RLS and Migration / Backfill Operating Model Under `FORCE ROW LEVEL SECURITY`

Enabling `FORCE ROW LEVEL SECURITY` applies RLS policies even to the table owner (`caregrid_migrator`). Without an explicit migration/backfill model, a data-backfill migration (`UPDATE orders SET ...`) running as `caregrid_migrator` (`NOBYPASSRLS`) would silently match `0` rows!

CareGrid resolves this **without granting `BYPASSRLS` to any runtime or migration role and without weakening runtime policies**:

1. **Role-Targeted Maintenance Policy (Applies Strictly to `caregrid_migrator` ONLY)**:
   Every RLS-protected table includes an explicit maintenance policy scoped **solely `TO caregrid_migrator`**:
   ```sql
   CREATE POLICY rls_migrator_maintenance ON orders
     FOR ALL TO caregrid_migrator
     USING (current_setting('app.maintenance_mode', true) = 'migration_backfill')
     WITH CHECK (current_setting('app.maintenance_mode', true) = 'migration_backfill');
   ```
   - **Why this is safe**:
     - PostgreSQL evaluates `TO caregrid_migrator` policies **only** when `CURRENT_USER` is `caregrid_migrator`. Even if a runtime connection (`caregrid_api_runtime` or `caregrid_worker_runtime`) sets `app.maintenance_mode = 'migration_backfill'`, PostgreSQL completely ignores this policy and keeps strict runtime RLS enforced.
     - Even under `caregrid_migrator`, queries default to fail-closed (`0` rows) unless `migrate.ts` or an authorized backfill job explicitly sets `SET LOCAL app.maintenance_mode = 'migration_backfill'` inside its transaction.
     - Works cleanly on managed Supabase without needing `BYPASSRLS` on `caregrid_migrator`.
2. **Controlled & Auditable Backfill Execution**:
   - Schema migrations run through `scripts/migrate.ts` (under `pg_advisory_lock`) setting `SET LOCAL app.maintenance_mode = 'migration_backfill'` inside each migration transaction.
   - Online data backfills run in bounded chunks (`LIMIT 1000` per transaction to avoid long locks), require a recorded change ticket (`SET LOCAL app.maintenance_ticket_id = 'CHG-...'`), and insert start/completion/row-count records into `audit_logs` (`MAINTENANCE_BACKFILL_EXECUTED`).
3. **Emergency Operations & Approval Governance**:
   - Emergency production data operations require: (a) two-person approval (Engineering Lead + Security/Ops Lead, plus Finance Lead for accounting tables), (b) a tracked change ticket ID logged to `audit_logs`, (c) dry-run validation against a staging/backup snapshot first, and (d) strict prohibition on modifying or deleting immutable ledger rows (`stock_ledger_entries`, `POSTED` `journal_entries`/`journal_lines`, `audit_logs`)—corrections must always use compensating or reversal entries.
4. **Automated Role & RLS State Verification Queries (CI & Pre-Deploy Gate)**:
   ```sql
   -- 1. Verify zero runtime or migrator roles hold SUPERUSER, BYPASSRLS, or CREATEROLE
   SELECT rolname, rolsuper, rolbypassrls, rolcreaterole
   FROM pg_roles
   WHERE rolname IN ('caregrid_migrator','caregrid_api_runtime','caregrid_worker_runtime','caregrid_readonly_reporter');
   -- Expected: ALL false

   -- 2. Verify all protected tables are owned by caregrid_migrator and have ENABLE + FORCE RLS
   SELECT c.relname, pg_get_userbyid(c.relowner) AS owner, c.relrowsecurity, c.relforcerowsecurity
   FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relname IN (
     'customer_profiles','customer_addresses','patient_profiles','prescriptions','prescription_documents',
     'orders','order_lines','order_fulfillments','inventory_balances','stock_ledger_entries',
     'partner_profiles','partner_agreements','partner_settlements','payment_intents','refunds',
     'journal_entries','journal_lines','hr_employees','hr_payslips','audit_logs'
   );
   -- Expected: owner = 'caregrid_migrator', relrowsecurity = true, relforcerowsecurity = true

   -- 3. Verify rls_migrator_maintenance policies apply ONLY to caregrid_migrator
   SELECT tablename, policyname, roles
   FROM pg_policies
   WHERE policyname = 'rls_migrator_maintenance';
   -- Expected: roles = '{caregrid_migrator}' for every row
   ```

### 3.5 Scope-Aware RLS Policy Matrix (`USING` + `WITH CHECK`) & Acyclic Policy Graph

**Core Rule**: A permission string alone **never** grants unrestricted cross-organization access. Every table enforces both `USING` (reads/targets) and `WITH CHECK` (inserts/updates).

To prevent RLS recursion (`42P17`) and secondary-table RLS surprises, immutable tenant/owner columns are denormalized onto child tables and enforced by PostgreSQL **composite foreign keys** (`customer_user_id` via `(customer_id, customer_user_id) REFERENCES customer_profiles(id, user_id)`; `custodian_organization_id` via `(location_id, custodian_organization_id) REFERENCES locations(id, organization_id)`). Every policy evaluates locally on its own row columns.

| Domain / Table(s) | `USING` (Visibility) | `WITH CHECK` (Write Guard) |
| --- | --- | --- |
| **`customer_profiles`, `patient_profiles`, `customer_addresses`** | `is_global_admin` OR (`actor_kind = 'CUSTOMER'` AND `customer_user_id = current_user_id`) OR (`actor_kind = 'STAFF'` AND `'customers:read'` ∈ perms AND `managing_organization_id` ∈ `org_ids`) | Customers write only own `customer_user_id`; staff require `managing_organization_id` ∈ `org_ids` |
| **`prescriptions`, `prescription_documents`** | `is_global_admin` OR (`actor_kind = 'CUSTOMER'` AND `customer_user_id = current_user_id`) OR (`actor_kind = 'STAFF'` AND `'prescriptions:review'` ∈ perms AND `managing_organization_id` ∈ `org_ids` AND (`status IN ('UPLOADED','IN_REVIEW','CLARIFICATION_REQUESTED')` OR `assigned_pharmacist_id = current_user_id` OR `reviewed_by_pharmacist_id = current_user_id`)) | Customers may only `INSERT` under own `customer_user_id` with `status = 'UPLOADED'`; pharmacists require `'prescriptions:review'` AND `managing_organization_id` ∈ `org_ids`. Warehouse, riders, and partners see **0 rows**. |
| **`orders`, `order_lines`** | `is_global_admin` OR (`actor_kind = 'CUSTOMER'` AND `customer_user_id = current_user_id`) OR (`actor_kind = 'STAFF'` AND `managing_organization_id` ∈ `org_ids`) | Customers write only own `customer_user_id`; staff require `managing_organization_id` ∈ `org_ids` |
| **`order_fulfillments`** | `is_global_admin` OR `customer_user_id = current_user_id` OR `source_organization_id` ∈ `org_ids` OR `source_location_id` ∈ `location_ids` | Writes require global admin or matching `source_organization_id` / `source_location_id` |
| **`inventory_balances`, `stock_ledger_entries`** | `is_global_admin` OR `owner_organization_id` ∈ `org_ids` OR `custodian_organization_id` ∈ `org_ids` OR `location_id` ∈ `location_ids` | Writes require location/custodian scope; `PARTNER_USER` can write ONLY `owner_organization_id` ∈ `org_ids` AND `ownership_type <> 'COMPANY_OWNED'` |
| **`partner_profiles`, `partner_agreements`, `partner_settlements`** | `is_global_admin` OR `organization_id` ∈ `org_ids` OR (`actor_kind = 'STAFF'` AND `'partners:read'` ∈ perms AND `managing_organization_id` ∈ `org_ids`) | Partners cannot self-approve agreements/settlements or alter commission rules; staff require `managing_organization_id` ∈ `org_ids` |
| **`payment_intents`, `refunds`** | `is_global_admin` OR (`actor_kind = 'CUSTOMER'` AND `customer_user_id = current_user_id`) OR (`collecting_organization_id` ∈ `org_ids` AND `'payments:read'`/`'payments:manage'` ∈ perms) | Customers may only create `PENDING` intents for own `customer_user_id`; capture/refund requires `collecting_organization_id` ∈ `org_ids` + permission |
| **`journal_entries`, `journal_lines`** | `is_global_admin` OR (`organization_id` ∈ `org_ids` AND `'finance:read'` ∈ perms) OR `actor_kind = 'OUTBOX_WORKER'` | Writes allowed only for `is_global_admin`, scoped finance staff (`organization_id` ∈ `org_ids`), or `OUTBOX_WORKER` |
| **`hr_employees`, `hr_payslips`** | `is_global_admin` OR `employee_user_id = current_user_id` OR (`actor_kind = 'STAFF'` AND `'hr:manage'` ∈ perms AND `organization_id` ∈ `org_ids`) | Employees read-only on own payslips; HR writes require `organization_id` ∈ `org_ids` |
| **`audit_logs`** | `is_global_admin` OR (`organization_id` ∈ `org_ids` AND `'audit:read'` ∈ perms) | `INSERT` allowed for authenticated actor/worker; `UPDATE`/`DELETE` revoked + trigger-blocked |

If any future policy requires a `SECURITY DEFINER` helper, it must live in schema `authz`, be owned by a minimal non-superuser lookup role, pin `SET search_path = pg_catalog, authz, public`, be `STABLE` with zero dynamic SQL, and revoke `PUBLIC` execute grants.

---

## 4. Multi-Consumer Transactional Outbox & Lease Fencing Design

### 4.1 Execution Modes (Serverless & Container Compatible)

In-process `setInterval` timers are **prohibited** in production HTTP API containers:
1. **Mode A — Independently Deployed Worker Container (Default)**: `node dist/src/worker.js` running a bounded adaptive poll loop (`1s–5s`) with graceful `SIGTERM` drain as `caregrid_worker_runtime`.
2. **Mode B — Bounded Serverless Invocation**: External scheduler invokes `POST /internal/outbox/process` (HMAC/OIDC authenticated, never public) with strict execution budgets (`maxBatchSize = 25`, `maxWallClockMs = 8000`, per-delivery timeout `< 5000ms`).

### 4.2 Two-Table Multi-Consumer Data Model & Event Registry

- **`domain_outbox_events`** (immutable event fact): `id`, `event_type`, `schema_version`, `aggregate_type`, `aggregate_id`, `payload`, `correlation_id`, `created_at`.
- **`domain_outbox_deliveries`** (per-consumer lease-fenced delivery state):
  - `id UUID PRIMARY KEY`, `event_id UUID REFERENCES domain_outbox_events(id)`, `consumer_name VARCHAR(120)`
  - `status VARCHAR(24)` (`PENDING | PROCESSING | PROCESSED | FAILED | DEAD_LETTER`)
  - **`claim_generation BIGINT NOT NULL DEFAULT 0`** (monotonically incremented on every claim/reclaim)
  - **`lease_token UUID`** (fresh `gen_random_uuid()` per claim)
  - `locked_by VARCHAR(120)`, `locked_until TIMESTAMPTZ`
  - `attempts INT NOT NULL DEFAULT 0`, `max_attempts INT NOT NULL DEFAULT 5`, `next_attempt_at TIMESTAMPTZ`, `last_error TEXT`, `processed_at TIMESTAMPTZ`, `dead_lettered_at TIMESTAMPTZ`
  - `UNIQUE (event_id, consumer_name)`
- **`outbox_consumer_dedup`**: `PRIMARY KEY (consumer_name, event_id)`, `processed_at TIMESTAMPTZ`.

`OutboxConsumerRegistry` maps each `(event_type, supportedMajorVersion)` to registered consumers. Inside the business TX, `outboxRepo.enqueue(tx, event)` writes 1 `domain_outbox_events` row + 1 `PENDING` row per consumer in `domain_outbox_deliveries`. Additive optional fields stay within the same `schema_version`; breaking changes bump `schema_version` with dual-version upcasters during zero-downtime rollouts.

### 4.3 Lease Fencing, Heartbeats, Reclaims & Stale-Worker Rejection

```mermaid
stateDiagram-v2
    [*] --> PENDING: Business TX writes event + per-consumer delivery rows
    PENDING --> PROCESSING: Atomic Claim (claim_generation++, new lease_token, locked_until)
    PROCESSING --> PROCESSING: Fenced Heartbeat (matches lease_token + claim_generation)
    PROCESSING --> PROCESSED: Fenced Ack (matches lease_token + claim_generation)
    PROCESSING --> FAILED: Fenced Failure & attempts < max_attempts (Exp Backoff + Jitter)
    PROCESSING --> PROCESSING: Lease Expired -> Reclaimed (claim_generation++, new lease_token)
    PROCESSING --> DEAD_LETTER: Poison Error OR attempts >= max_attempts (Fenced or Reclaim Sweeper)
    FAILED --> PROCESSING: next_attempt_at <= NOW()
    DEAD_LETTER --> PENDING: Authorized Audited Admin Replay (resets attempts, keeps generation monotonic)
```

1. **Concurrency-Safe Claim & Reclaim SQL**:
   ```sql
   WITH claimable AS (
     SELECT id
     FROM domain_outbox_deliveries
     WHERE (status IN ('PENDING', 'FAILED') AND next_attempt_at <= NOW())
        OR (status = 'PROCESSING' AND locked_until < NOW())
     ORDER BY next_attempt_at ASC, created_at ASC
     LIMIT $1
     FOR UPDATE SKIP LOCKED
   )
   UPDATE domain_outbox_deliveries d
   SET status = CASE WHEN d.attempts >= d.max_attempts THEN 'DEAD_LETTER' ELSE 'PROCESSING' END,
       dead_lettered_at = CASE WHEN d.attempts >= d.max_attempts THEN NOW() ELSE NULL END,
       last_error = CASE WHEN d.attempts >= d.max_attempts THEN 'LEASE_EXPIRED_MAX_ATTEMPTS' ELSE d.last_error END,
       locked_by = CASE WHEN d.attempts >= d.max_attempts THEN NULL ELSE $2 END,
       lease_token = CASE WHEN d.attempts >= d.max_attempts THEN NULL ELSE gen_random_uuid() END,
       claim_generation = d.claim_generation + 1,
       locked_until = CASE WHEN d.attempts >= d.max_attempts THEN NULL ELSE NOW() + ($3 || ' seconds')::interval END,
       attempts = CASE WHEN d.attempts >= d.max_attempts THEN d.attempts ELSE d.attempts + 1 END
   FROM claimable
   WHERE d.id = claimable.id
   RETURNING d.*;
   ```
   *(Rows transitioned to `DEAD_LETTER` by the sweeper branch are alerted and skipped by the worker batch.)*

2. **Strict Fencing on Every Worker Mutation**:
   Every heartbeat, completion, retry/failure, and dead-letter update **MUST** include:
   ```sql
   WHERE id = $1
     AND lease_token = $2
     AND claim_generation = $3
     AND status = 'PROCESSING'
   ```
   - **Heartbeat** additionally requires `AND locked_until > NOW()`. If `rowCount === 0`, the worker immediately aborts (`LeaseLostError`) and increments `outbox_lease_lost_total`.
   - **Stale Worker Acknowledgement**: If Worker A stalls past `locked_until` and Worker B reclaims the delivery (`claim_generation = 2`, `lease_token = T2`), Worker A's subsequent `PROCESSED` or `FAILED` update with `(claim_generation = 1, lease_token = T1)` affects **`0` rows** and is rejected cleanly (`outbox_stale_ack_rejected_total`), leaving Worker B's claim intact!
3. **Partial Failure & Idempotent Consumers**:
   - If Consumer 1 (`finance.post_payment_v1`) succeeds and Consumer 2 (`notifications.payment_receipt_v1`) fails, Consumer 1 stays `PROCESSED` permanently while only Consumer 2 retries with full-jitter exponential backoff (`min(900s, random(0, 5s * 2^attempts))`).
   - Every consumer runs inside its own DB transaction starting with `INSERT INTO outbox_consumer_dedup (consumer_name, event_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING event_id` alongside domain unique keys (`journal_entries.idempotency_key`, `notifications.idempotency_key`), guaranteeing effectively-once side effects even if a worker crashes between consumer commit and delivery ack.
4. **Authorized Dead-Letter Replay**:
   - `POST /api/v1/administration/outbox/deliveries/:deliveryId/replay` requires `SYSTEM_ADMIN` (`GLOBAL` scope) or `outbox:replay` permission + mandatory `reason`.
   - Operates strictly on a single `DEAD_LETTER` delivery row, resets `status = 'PENDING'`, `attempts = 0`, `next_attempt_at = NOW()` (preserving monotonic `claim_generation` without resetting it!), and writes an atomic `OUTBOX_DELIVERY_REPLAYED` entry to `audit_logs`.

---

## 5. Module Dependency Graph & Acyclicity Enforcement

```mermaid
flowchart TD
    T0["Tier 0: Platform Kernel<br/>config, common, database, outbox, cache, storage, spatial, maps-ports, audit"]
    T1["Tier 1: Identity & Topology<br/>identity, organizations"]
    T2["Tier 2: Master Data & Profiles<br/>catalog, pricing, customers"]
    T3["Tier 3: Core Domain Engines<br/>inventory, prescriptions, partners, procurement"]
    T4["Tier 4: Operational Orchestrators<br/>orders, payments, warehouse-ops, logistics, pickup-points, partner-settlements"]
    T5["Tier 5: Downstream & Back Office<br/>finance, hr, notifications, reporting, administration"]

    T1 --> T0
    T2 --> T1
    T3 --> T2
    T4 --> T3
    T5 -. "Outbox Deliveries / Read Ports" .-> T4
    T5 --> T1
```

- **Directionality**: Tiers may import strictly downward (`T4 → T3 → T2 → T1 → T0`); Tier 5 consumes Tier 3–4 via outbox deliveries or narrow read ports (`IInventoryRecallPort`, read views).
- **CI Gates**: `.dependency-cruiser.cjs` (`npm run lint:arch`: `no-circular`, `no-upward-tier-imports`, `no-internal-module-reach`, `domain-purity`), ESLint `import/no-cycle` + `no-restricted-imports`, and `test/architecture/module-boundaries.spec.ts`.

---

## 6. Redis Cache & Rate-Limiter Degraded Mode

- **Authoritative Boundary**: Redis is **never** authoritative for inventory availability/reservations, orders, payments, OTP lockouts, idempotency (`idempotency_keys` in PostgreSQL), prescriptions, or financial locks. `KEYS *` is prohibited (use O(1) namespace version counters or bounded `SCAN` + `UNLINK`).
- **Local Fallback Scope**: Bounded LRU local fallback (`≤ 30–60s` TTL) is permitted ONLY for public catalog reads, browse retail price lookups (always revalidated from PostgreSQL at order creation), delivery zones, and JWKS keys. Prohibited for RBAC revocation cache and transactional data.
- **Rate-Limiter Degraded Mode**:
  - **Explicit Limitation**: Per-instance in-memory limiters do **NOT** provide global multi-replica protection (`R` replicas allow up to `R × local_limit`, and restarts clear local state). Global protection requires Redis + Edge WAF.
  - **Tier A (OTP & Pickup Code Verification)**: Authoritative PostgreSQL attempt lockout on the DB row (max 5 failed attempts; independent of Redis).
  - **Tier B (`POST /identity/register/customer`, `POST /payments/intents`, `POST /orders`, `POST /prescriptions`)**: Tight per-instance local cap + PostgreSQL quotas/idempotency; **fails closed (`503`)** on public registration and new payment intents if Redis is down AND edge WAF is degraded/bypassed or instance burst exceeds safety circuit.
  - **Tier C (Public browse & standard authenticated ops)**: Fails open to conservative local LRU limiter (`50%` threshold) so patient access and fulfillment continue uninterrupted.
  - **Observability & Recovery**: Emits `ratelimit_store_healthy`, pages ops after `> 30s` outage, probes Redis every `10s`, and restores automatically after 3 consecutive healthy probes.

---

## 7. JWT Verification & Spring Boot OAuth2 Compatibility

- **Pre-Deployment Signing Check**: Confirm active Supabase project signing key type (`ES256`/`RS256` JWKS vs legacy `HS256`) before staging/production launch.
- **Strict Single-Mode Allowlist & Fail-Closed Boot**: Production requires `AUTH_JWT_MODE=jwks` with explicit `algorithms: ['ES256', 'RS256']`. Startup fails closed if `AUTH_JWT_MODE=hybrid` or `hs256_test` in `production`/`staging`. Legacy HS256 projects must explicitly opt into `hs256_legacy_explicit` (`algorithms: ['HS256']` only, never mixed) with a migration plan to asymmetric JWKS.
- **Full Validation**: Verifies `alg`, `kid`, cryptographic signature, exact `iss`, exact `aud`, required `exp`, `nbf` (`clockTolerance <= 30s`), and UUID `sub` matched strictly against `users.external_auth_id`. JWKS uses 10m cache + 30s refresh cooldown; unknown/unreachable keys fail closed.
- **Spring Boot OAuth2 Portability**: Maps directly to `spring.security.oauth2.resourceserver.jwt.jwk-set-uri` + `issuer-uri` + custom `OAuth2TokenValidator<Jwt>` + CareGrid principal converter.

---

## 8. Canonical Database Migration System

- Versioned SQL files in `migrations/*.sql` executed by [migrate.ts](file:///i:/ERP-pharmacy-antigravity-repo/scripts/migrate.ts) as `caregrid_migrator` over `DIRECT_DATABASE_URL`, serialized via `pg_advisory_lock` with SHA-256 checksums in `schema_migrations`.
- Competing Prisma migrations (`prisma migrate`, `prisma db push`) are prohibited and blocked in CI; `prisma/schema.prisma` is retired during Milestone M1.

---

## 9. PostGIS & Geospatial Correctness

- **Coordinate Order**: Named `{ latitude, longitude }` DTOs; single `SpatialRepository` helper constructs `ST_SetSRID(ST_MakePoint($lon::double precision, $lat::double precision), 4326)::geography`.
- **SRID & Validity**: WGS 84 (`SRID 4326`) `GEOGRAPHY`; delivery zones enforce `CHECK (ST_SRID(zone_boundary::geometry) = 4326 AND ST_IsValid(zone_boundary::geometry))`.
- **Validation & Boundary Tie-Breaking**: Global finite bounds + configurable Bangladesh service-area bounding check (`OUTSIDE_SERVICE_AREA`); inclusive `ST_Covers(zone_boundary, point)` with deterministic tie-break `ORDER BY priority ASC, ST_Distance(center_point, point) ASC, id ASC LIMIT 1`.
- **GiST Indexes & CI**: `USING GIST` on `locations.geo_point`, `delivery_zones.zone_boundary`, `delivery_zones.center_point`; CI runs `postgis/postgis:16-3.4`, asserts `SELECT PostGIS_Version()`, and verifies GiST index eligibility via `EXPLAIN (FORMAT JSON)`.
- **External Ports & Degradation**: `IGeocodingProvider`, `IRoutingProvider`, `IMapTileConfigProvider` isolated in `src/infrastructure/maps/ports/`; geocoding outage degrades to manual map-pin + area selector, routing outage degrades to `ST_Distance * 1.35` (`etaSource: 'ESTIMATED_FALLBACK'`).

---

## 10. Hosting Topology, Operational Assumptions & Unresolved External Dependencies

```mermaid
flowchart LR
    User["Customers / Staff / Riders"] --> WAF["Edge CDN / WAF"]
    WAF --> FE["Next.js Frontend (Vercel)"]
    FE -- "HTTPS /api/v1/*" --> API["CareGrid API Cluster (OCI Containers)"]
    WAF --> API
    API --> Pooler["Supavisor / PgBouncer (Transaction Pooler)"]
    Pooler --> PG["Managed PostgreSQL 16 + PostGIS"]
    Worker["Outbox Worker (Container OR Bounded Cron)"] --> Pooler
    API --> Redis["Managed TLS Redis"]
    API --> Auth["Supabase Auth (OIDC / JWKS)"]
    API --> Storage["Supabase Storage (Private Buckets)"]
    CI["CI/CD (caregrid_migrator)"] -- "Direct Port 5432" --> PG
```

### Operational Assumptions & Initial Design Objectives (NOT Verified Production Guarantees)

> [!IMPORTANT]
> All SLO, latency, availability, and RPO/RTO metrics below are **initial design objectives**—not verified production guarantees—until proven by staging load benchmarks and tested backup restore drills.

- **Design Objectives**: Catalog/price `p95 < 150ms`; Order/FEFO `p95 < 400ms`; Rx signed URL `p95 < 250ms`; Outbox delivery `p95 < 5s`; `99.9%` availability (requires multi-replica AZ containers + HA DB/Redis); `RPO ≤ 5 min` / `RTO ≤ 30 min` (requires paid managed PITR backups + quarterly tested restore drills).
- **Role Statement Guardrails (`caregrid_api_runtime`)**: `statement_timeout = '10s'`, `lock_timeout = '3s'`, `idle_in_transaction_session_timeout = '15s'`; `DATABASE_POOL_MAX = 10–15` per container behind transaction pooler.
- **Unresolved External Dependencies**: Live Supabase staging project signing-key & Stage-0 role test; paid managed Postgres/Redis/container provider selection; Cloudflare/Edge WAF setup; Bangladesh geocoding/routing vendor selection (Barikoi vs OSM/OSRM); bKash/Nagad/SSLCommerz merchant sandbox credentials; Bangladesh CA & licensed pharmacist regulatory review (VAT/AIT, statutory payroll, DGDA controlled drugs).

---

## 11. Threat Model (STRIDE Summary)

| Threat | Scenario | Primary & Defense-in-Depth Controls |
| --- | --- | --- |
| **Spoofing** | JWT `alg: none`, HS256 downgrade, forged `kid` DoS, `sub` collision | Strict asymmetric `algorithms`; zero prod hybrid fallback; JWKS 30s cooldown; `sub = users.external_auth_id` |
| **Tampering** | Altered prices/totals, stock/journal edits, SQLi targeting GUCs, stale worker ack | Server-authoritative BDT pricing; 100% parameterized SQL; immutability triggers; zero `UPDATE`/`DELETE` on append-only tables; `(lease_token, claim_generation)` fencing |
| **Repudiation** | Disputed approvals or manual outbox replays | Atomic in-transaction `audit_logs` & `prescription_access_audits` |
| **Info Disclosure** | Cross-org pharmacist/partner leak, pooled RLS leakage, nested context switch, GPS scraping | Scope-aware `FORCE RLS` (`USING` + `WITH CHECK`); immutable `ActiveTxScope` validation; `SET LOCAL` + destroy dirty connections on failed rollback; active-delivery GPS gate + 24h TTL |
| **DoS / Race** | Concurrent overselling, OTP brute force, Redis outage flood | Deterministic FEFO `FOR UPDATE`; DB-row OTP lockout; Redis rate limit + Tier A/B fail-closed degraded policy + Edge WAF |
| **Privilege Escalation** | Public admin signup, non-global admin assigning `SYSTEM_ADMIN`, runtime DDL/maintenance-policy abuse | No public admin signup; strict `forbidNonWhitelisted`; global-admin gate; `rls_migrator_maintenance` scoped `TO caregrid_migrator` only; runtime roles own zero tables & have zero DDL |
