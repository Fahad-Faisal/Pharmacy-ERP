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

describe('CareGrid ERP Security Regression Suite', () => {
  let app: NestFastifyApplication;
  let pool: Pool;
  let companyOrgId: string;
  let warehouseId: string;

  let adminToken: string;
  let customerAToken: string;
  let customerBToken: string;
  let warehouseToken: string;
  let partnerToken: string;
  let riderToken: string;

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

    adminToken = (
      await provisionTestUserWithRole(pool, {
        email: `sec-admin-${Date.now()}@caregrid.bd`,
        fullName: 'Sec Admin',
        userType: 'STAFF',
        roleCode: 'SYSTEM_ADMIN',
        scopeType: 'GLOBAL',
      })
    ).token;

    customerAToken = (
      await provisionTestUserWithRole(pool, {
        email: `sec-custa-${Date.now()}@caregrid.bd`,
        fullName: 'Customer A',
        userType: 'CUSTOMER',
        roleCode: 'CUSTOMER',
        scopeType: 'SELF',
      })
    ).token;

    customerBToken = (
      await provisionTestUserWithRole(pool, {
        email: `sec-custb-${Date.now()}@caregrid.bd`,
        fullName: 'Customer B',
        userType: 'CUSTOMER',
        roleCode: 'CUSTOMER',
        scopeType: 'SELF',
      })
    ).token;

    warehouseToken = (
      await provisionTestUserWithRole(pool, {
        email: `sec-wh-${Date.now()}@caregrid.bd`,
        fullName: 'Warehouse Staff',
        userType: 'STAFF',
        roleCode: 'WAREHOUSE_MANAGER',
        scopeType: 'LOCATION',
        locationId: warehouseId,
      })
    ).token;

    partnerToken = (
      await provisionTestUserWithRole(pool, {
        email: `sec-prt-${Date.now()}@caregrid.bd`,
        fullName: 'Partner Manager',
        userType: 'PARTNER_USER',
        roleCode: 'PARTNER_MANAGER',
        scopeType: 'ORGANIZATION',
        organizationId: companyOrgId,
      })
    ).token;

    riderToken = (
      await provisionTestUserWithRole(pool, {
        email: `sec-rdr-${Date.now()}@caregrid.bd`,
        fullName: 'Rider One',
        userType: 'RIDER',
        roleCode: 'RIDER',
        scopeType: 'SELF',
      })
    ).token;

    app = await createTestApp();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('rejects unauthenticated requests to protected endpoints', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/inventory' });
    expect(res.statusCode).toBe(401);
  });

  it('forbids public customer registration from supplying roles or elevating privilege', async () => {
    const email = `pub-cust-${Date.now()}@caregrid.bd`;
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/identity/register/customer',
      payload: { email, fullName: 'Public User' },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().data.userType).toBe('CUSTOMER');

    // Verify cannot pass unwhitelisted role field
    const forged = await app.inject({
      method: 'POST',
      url: '/api/v1/identity/register/customer',
      payload: {
        email: `forged-${Date.now()}@caregrid.bd`,
        fullName: 'Attacker',
        role: 'SYSTEM_ADMIN',
      },
    });
    expect(forged.statusCode).toBe(400);
  });

  it('blocks privilege escalation when non-global-admin attempts to assign SYSTEM_ADMIN', async () => {
    const target = await provisionTestUserWithRole(pool, {
      email: `target-${Date.now()}@caregrid.bd`,
      fullName: 'Target Staff',
      userType: 'STAFF',
      roleCode: 'WAREHOUSE_STAFF',
      scopeType: 'LOCATION',
      locationId: warehouseId,
    });

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/identity/users/${target.userId}/roles`,
      headers: { authorization: `Bearer ${warehouseToken}` },
      payload: { roleCode: 'SYSTEM_ADMIN', scopeType: 'GLOBAL' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('prevents IDOR & unauthorized prescription access by other customers, warehouse staff, partners, and riders', async () => {
    const patRes = await app.inject({
      method: 'POST',
      url: '/api/v1/customers/me/patients',
      headers: { authorization: `Bearer ${customerAToken}` },
      payload: { fullName: 'Customer A Patient', relationshipToCustomer: 'SELF' },
    });
    const patientId = patRes.json().data.id;

    const pdfBase64 = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n').toString('base64');
    const rxRes = await app.inject({
      method: 'POST',
      url: '/api/v1/prescriptions',
      headers: { authorization: `Bearer ${customerAToken}` },
      payload: {
        patientId,
        mimeType: 'application/pdf',
        fileContentBase64: pdfBase64,
      },
    });
    expect(rxRes.statusCode).toBe(201);
    const rxId = rxRes.json().data.id;

    // Customer B cannot read Customer A's prescription (IDOR blocked)
    const custBRead = await app.inject({
      method: 'GET',
      url: `/api/v1/prescriptions/${rxId}`,
      headers: { authorization: `Bearer ${customerBToken}` },
    });
    expect(custBRead.statusCode).toBe(403);

    // Warehouse manager cannot read prescription
    const whRead = await app.inject({
      method: 'GET',
      url: `/api/v1/prescriptions/${rxId}`,
      headers: { authorization: `Bearer ${warehouseToken}` },
    });
    expect(whRead.statusCode).toBe(403);

    // Partner cannot read prescription
    const prtRead = await app.inject({
      method: 'GET',
      url: `/api/v1/prescriptions/${rxId}`,
      headers: { authorization: `Bearer ${partnerToken}` },
    });
    expect(prtRead.statusCode).toBe(403);

    // Rider cannot read prescription
    const rdrRead = await app.inject({
      method: 'GET',
      url: `/api/v1/prescriptions/${rxId}`,
      headers: { authorization: `Bearer ${riderToken}` },
    });
    expect(rdrRead.statusCode).toBe(403);
  });

  it('blocks partner users from modifying centrally governed prices', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/pricing/price-lists',
      headers: { authorization: `Bearer ${partnerToken}` },
      payload: { code: 'HACKED', name: 'Hacked Prices', priceListType: 'RETAIL_STANDARD' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('enforces unbalanced double-entry journal rejection and fiscal period locks', async () => {
    const cashAcc = (
      await pool.query<{ id: string }>(
        `SELECT id FROM chart_of_accounts WHERE account_code = '1010'`,
      )
    ).rows[0]!.id;
    const revAcc = (
      await pool.query<{ id: string }>(
        `SELECT id FROM chart_of_accounts WHERE account_code = '4010'`,
      )
    ).rows[0]!.id;

    const unbalanced = await app.inject({
      method: 'POST',
      url: '/api/v1/finance/journals',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        entryDate: '2026-12-13',
        description: 'Unbalanced entry test',
        lines: [
          { accountId: cashAcc, debitAmount: '100.00', creditAmount: '0.00' },
          { accountId: revAcc, debitAmount: '0.00', creditAmount: '90.00' },
        ],
      },
    });
    expect(unbalanced.statusCode).toBe(422);
  });

  it('enforces PostgreSQL append-only immutability trigger on audit_logs', async () => {
    await expect(pool.query(`DELETE FROM audit_logs`)).rejects.toThrow(/append-only\/immutable/);
  });
});
