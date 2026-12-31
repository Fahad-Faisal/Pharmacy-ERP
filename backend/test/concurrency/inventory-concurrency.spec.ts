import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Pool } from 'pg';
import {
  applyAllMigrationsForTest,
  createTestApp,
  provisionTestUserWithRole,
} from '../helpers/pg-test-harness';

const DB_URL =
  process.env.TEST_DATABASE_URL ||
  process.env.DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:55432/caregrid_test';

describe('Inventory Concurrency & Zero-Oversell Verification (PostgreSQL)', () => {
  let app: NestFastifyApplication;
  let pool: Pool;
  let adminToken: string;
  let companyOrgId: string;
  let warehouseId: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = DB_URL;
    process.env.DIRECT_DATABASE_URL = DB_URL;
    await applyAllMigrationsForTest(DB_URL);

    pool = new Pool({ connectionString: DB_URL });
    companyOrgId = (
      await pool.query<{ id: string }>(`SELECT id FROM organizations WHERE code = 'CAREGRID-BD'`)
    ).rows[0]!.id;
    warehouseId = (
      await pool.query<{ id: string }>(`SELECT id FROM locations WHERE code = 'WH-DHK-01'`)
    ).rows[0]!.id;

    const admin = await provisionTestUserWithRole(pool, {
      email: `conc-admin-${Date.now()}@caregrid.bd`,
      fullName: 'Concurrency Admin',
      userType: 'STAFF',
      roleCode: 'SYSTEM_ADMIN',
      scopeType: 'GLOBAL',
    });
    adminToken = admin.token;
    app = await createTestApp();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('prevents overselling when 10 simultaneous reservation requests compete for 5 units', async () => {
    const prodRes = await app.inject({
      method: 'POST',
      url: '/api/v1/catalog/products',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        sku: `RACE-${Date.now()}`,
        brandName: 'RaceGuard Paracetamol 500mg',
        dosageForm: 'Tablet',
        prescriptionClassification: 'OTC',
      },
    });
    expect(prodRes.statusCode).toBe(201);
    const productId = prodRes.json().data.id;

    const receiptRes = await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/receipts',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        locationId: warehouseId,
        productId,
        batchNumber: `RACE-B1-${Date.now()}`,
        expiryDate: '2028-12-31',
        unitCost: '1.5000',
        quantity: '5.0000',
        ownerOrganizationId: companyOrgId,
        ownershipType: 'COMPANY_OWNED',
        referenceType: 'CONCURRENCY_TEST',
        referenceId: productId,
      },
    });
    expect(receiptRes.statusCode).toBe(201);
    const balanceId = receiptRes.json().data.balanceId;

    // Fire 10 simultaneous 1-unit reservation requests in parallel
    const attempts = Array.from({ length: 10 }, () =>
      app.inject({
        method: 'POST',
        url: '/api/v1/inventory/reservations',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          productId,
          locationId: warehouseId,
          quantity: '1.0000',
        },
      }),
    );

    const results = await Promise.all(attempts);
    const successes = results.filter((r) => r.statusCode === 201);
    const rejections = results.filter((r) => r.statusCode === 409);

    expect(successes.length).toBe(5);
    expect(rejections.length).toBe(5);

    const balCheck = await pool.query<{ available_qty: string; reserved_qty: string }>(
      `SELECT available_qty::text, reserved_qty::text FROM inventory_balances WHERE id = $1`,
      [balanceId],
    );
    expect(Number(balCheck.rows[0]!.available_qty)).toBe(0);
    expect(Number(balCheck.rows[0]!.reserved_qty)).toBe(5);

    // Reconcile against immutable stock ledger
    const reconRes = await app.inject({
      method: 'GET',
      url: `/api/v1/inventory/balances/${balanceId}/reconcile`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(reconRes.statusCode).toBe(200);
    expect(reconRes.json().data.reconciled).toBe(true);
  });
});
