# CareGrid Pharmacy ERP — Database Design

## 1. Engine & Extensions

- **Target Engine**: PostgreSQL 16+ (Supabase PostgreSQL / Docker `postgis/postgis:16-3.4`)
- **Extensions**: `pgcrypto` (`gen_random_uuid()`), `postgis` (enabled conditionally when available for `GEOGRAPHY(Point, 4326)` and GiST spatial indexing, paired with `latitude`/`longitude` `NUMERIC(10,7)` columns and `haversine_distance_km()` fallback).
- **Primary Keys**: `UUID` generated server-side via `gen_random_uuid()`.
- **Timestamps**: `TIMESTAMPTZ` stored in UTC.
- **Financial Precision**: `NUMERIC(18,2)` for monetary totals, `NUMERIC(18,4)` for unit costs/prices/quantities/rates, with explicit `currency CHAR(3) DEFAULT 'BDT'`.

## 2. Immutability & Concurrency Guarantees

1. **Stock Ledger (`stock_ledger_entries`)**: Append-only. A PostgreSQL `BEFORE UPDATE OR DELETE` trigger rejects modification of any ledger row. Corrections are posted as compensating entries.
2. **Inventory Balances (`inventory_balances`)**: `CHECK (available_qty >= 0 AND reserved_qty >= 0 AND quarantined_qty >= 0 AND damaged_qty >= 0)`. Reservations acquire `SELECT ... FOR UPDATE` row locks inside PostgreSQL `SERIALIZABLE` / `READ COMMITTED` transactions ordered deterministically by `(expiry_date ASC, batch_id ASC)` (FEFO) to avoid deadlocks and guarantee zero overselling.
3. **Accounting Journals (`journal_entries`, `journal_lines`)**: Once `journal_entries.status = 'POSTED'`, a database trigger prevents edits/deletes on both the header and its lines; corrections require reversal entries. `POST` validation ensures `SUM(debit_amount) = SUM(credit_amount)` and `SUM(debit_amount) > 0`.
4. **Audit Logs (`audit_logs`)**: Append-only trigger blocks updates and deletes. Sensitive fields (passwords, tokens, raw prescription files, card numbers) are prohibited.
5. **Transactional Outbox (`domain_outbox_events`)**: Events are written inside the mutating business transaction and dispatched idempotently.

## 3. Entity-Relationship Overview (Mermaid)

```mermaid
erDiagram
    organizations ||--o{ locations : has
    organizations ||--o{ partner_profiles : operates_as
    users ||--o{ user_role_assignments : holds
    roles ||--o{ role_permissions : grants
    catalog_generics ||--o{ catalog_products : classifies
    catalog_products ||--o{ product_prices : priced_by
    catalog_products ||--o{ product_batches : tracked_in
    locations ||--o{ inventory_balances : stores
    product_batches ||--o{ inventory_balances : balances
    inventory_balances ||--o{ stock_ledger_entries : records
    suppliers ||--o{ purchase_orders : supplies
    purchase_orders ||--o{ goods_receipt_notes : receives
    customer_profiles ||--o{ patient_profiles : manages
    patient_profiles ||--o{ prescriptions : submits
    customer_profiles ||--o{ orders : places
    orders ||--o{ order_lines : contains
    orders ||--o{ order_fulfillments : split_into
    orders ||--o{ payment_intents : paid_via
    partner_profiles ||--o{ partner_settlements : settles
    delivery_assignments ||--o{ rider_location_logs : tracks
    chart_of_accounts ||--o{ journal_lines : posts_to
    journal_entries ||--o{ journal_lines : balances
    hr_employees ||--o{ hr_payslips : receives
```

## 4. Row-Level Security (RLS) Strategy

RLS is enabled on customer, patient, prescription, order, payment, HR, and audit tables:
- Policies inspect session-local settings (`current_setting('app.current_user_id', true)` and `current_setting('app.bypass_rls', true)`).
- The NestJS API sets `SET LOCAL app.current_user_id` inside `TransactionManager` after server-side JWT + RBAC verification, and sets `app.bypass_rls = 'true'` only when the verified actor holds a documented global/scoped ERP role validated by `PermissionsGuard` and `ScopeGuard`.
- If a direct Supabase PostgREST or unprivileged connection hits these tables without backend authorization, RLS defaults to deny / strict owner isolation.
