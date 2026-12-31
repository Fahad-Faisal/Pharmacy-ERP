# CareGrid Pharmacy ERP — Testing Guide

## Test Suites

| Suite | Command | Description |
| --- | --- | --- |
| Unit Tests | `npm run test:unit` | Pure domain tests (`Money` BDT arithmetic, audit redaction, Haversine spatial logic) |
| Integration Tests | `npm run test:integration` | Full Workflows 1–7 via HTTP `app.inject()` against real PostgreSQL |
| Concurrency Tests | `npm run test:concurrency` | 10 simultaneous reservation requests competing for 5 units (zero-oversell verification) |
| Security Tests | `npm run test:security` | IDOR, privilege escalation, prescription isolation, partner pricing lock, immutable audit triggers |
| All Tests | `npm test` | Runs all suites sequentially (`--runInBand`) |

## Running Against Local PostgreSQL

Set `TEST_DATABASE_URL` (or `DATABASE_URL`) to a PostgreSQL database (the test harness automatically applies `migrations/*.sql` and seeds baseline RBAC/CoA data):

```bash
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:55432/caregrid_test npm test
```
