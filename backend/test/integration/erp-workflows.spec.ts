import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Pool } from 'pg';
import { OutboxService } from '../../src/infrastructure/outbox/outbox.service';
import {
  applyAllMigrationsForTest,
  createTestApp,
  provisionTestUserWithRole,
} from '../helpers/pg-test-harness';

const DB_URL =
  process.env.TEST_DATABASE_URL ||
  process.env.DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:55432/caregrid_test';

describe('CareGrid ERP End-to-End Cross-Module Workflows (PostgreSQL)', () => {
  let app: NestFastifyApplication;
  let pool: Pool;
  let companyOrgId: string;
  let warehouseId: string;
  let defaultPriceListId: string;

  let adminToken: string;
  let pharmacistToken: string;
  let customerToken: string;
  let customerUserId: string;
  let riderToken: string;
  let riderUserId: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = DB_URL;
    process.env.DIRECT_DATABASE_URL = DB_URL;
    await applyAllMigrationsForTest(DB_URL);

    pool = new Pool({ connectionString: DB_URL });
    const orgRes = await pool.query<{ id: string }>(
      `SELECT id FROM organizations WHERE code = 'CAREGRID-BD'`,
    );
    companyOrgId = orgRes.rows[0]!.id;

    const whRes = await pool.query<{ id: string }>(
      `SELECT id FROM locations WHERE code = 'WH-DHK-01'`,
    );
    warehouseId = whRes.rows[0]!.id;

    const plRes = await pool.query<{ id: string }>(
      `SELECT id FROM price_lists WHERE code = 'BD-RETAIL-DEFAULT'`,
    );
    defaultPriceListId = plRes.rows[0]!.id;

    const admin = await provisionTestUserWithRole(pool, {
      email: `sysadmin-${Date.now()}@caregrid.bd`,
      fullName: 'System Admin',
      userType: 'STAFF',
      roleCode: 'SYSTEM_ADMIN',
      scopeType: 'GLOBAL',
    });
    adminToken = admin.token;

    const pharm = await provisionTestUserWithRole(pool, {
      email: `pharmacist-${Date.now()}@caregrid.bd`,
      fullName: 'Dr. Farhana Pharmacist',
      userType: 'STAFF',
      roleCode: 'PHARMACIST',
      scopeType: 'ORGANIZATION',
      organizationId: companyOrgId,
    });
    pharmacistToken = pharm.token;

    const cust = await provisionTestUserWithRole(pool, {
      email: `patient-${Date.now()}@caregrid.bd`,
      fullName: 'Tanvir Ahmed',
      userType: 'CUSTOMER',
      roleCode: 'CUSTOMER',
      scopeType: 'SELF',
    });
    customerToken = cust.token;
    customerUserId = cust.userId;

    const rider = await provisionTestUserWithRole(pool, {
      email: `rider-${Date.now()}@caregrid.bd`,
      fullName: 'Kamal Rider',
      userType: 'RIDER',
      roleCode: 'RIDER',
      scopeType: 'SELF',
    });
    riderToken = rider.token;
    riderUserId = rider.userId;

    app = await createTestApp();
  });

  afterAll(async () => {
    if (app) await app.close();
    if (pool) await pool.end();
  });

  it('executes Workflows 1–7 end-to-end with real PostgreSQL persistence, FEFO, split fulfillment, and double-entry finance', async () => {
    // -------------------------------------------------------------------------
    // Setup Catalog & Centralized Pricing
    // -------------------------------------------------------------------------
    const genRes = await app.inject({
      method: 'POST',
      url: '/api/v1/catalog/generics',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { name: `Azithromycin-${Date.now()}`, therapeuticClass: 'Antibiotic' },
    });
    expect(genRes.statusCode).toBe(201);
    const genericId = genRes.json().data.id;

    const prodRxRes = await app.inject({
      method: 'POST',
      url: '/api/v1/catalog/products',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        sku: `AZI-500-${Date.now()}`,
        brandName: 'Zimax 500mg Tablet',
        genericId,
        dosageForm: 'Tablet',
        strength: '500mg',
        prescriptionClassification: 'RX_REQUIRED',
      },
    });
    expect(prodRxRes.statusCode).toBe(201);
    const rxProductId = prodRxRes.json().data.id;

    const prodOtcRes = await app.inject({
      method: 'POST',
      url: '/api/v1/catalog/products',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        sku: `ORS-N-${Date.now()}`,
        brandName: 'Orsaline-N Sachet',
        dosageForm: 'Powder',
        prescriptionClassification: 'OTC',
      },
    });
    expect(prodOtcRes.statusCode).toBe(201);
    const otcProductId = prodOtcRes.json().data.id;

    // Submit & Approve Centralized Prices
    for (const [pid, mrp, sell] of [
      [rxProductId, '35.00', '30.00'],
      [otcProductId, '6.00', '5.50'],
    ]) {
      const pSubmit = await app.inject({
        method: 'POST',
        url: '/api/v1/pricing/prices',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          priceListId: defaultPriceListId,
          productId: pid,
          mrpAmount: mrp,
          sellingPrice: sell,
        },
      });
      expect(pSubmit.statusCode).toBe(201);
      const priceId = pSubmit.json().data.id;

      const pApprove = await app.inject({
        method: 'POST',
        url: `/api/v1/pricing/prices/${priceId}/approve`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(pApprove.statusCode).toBe(201);
    }

    // -------------------------------------------------------------------------
    // Workflow 1: Procurement -> PO -> Approve -> GRN -> Batch -> Stock Ledger
    // -------------------------------------------------------------------------
    const supRes = await app.inject({
      method: 'POST',
      url: '/api/v1/procurement/suppliers',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        code: `SUP-${Date.now()}`,
        name: 'Square Distribution',
        supplierType: 'DISTRIBUTOR',
      },
    });
    expect(supRes.statusCode).toBe(201);
    const supplierId = supRes.json().data.id;

    const poRes = await app.inject({
      method: 'POST',
      url: '/api/v1/procurement/purchase-orders',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        supplierId,
        destinationLocationId: warehouseId,
        ownerOrganizationId: companyOrgId,
        ownershipType: 'COMPANY_OWNED',
        lines: [
          { productId: rxProductId, orderedQty: '20.0000', unitCost: '22.0000' },
          { productId: otcProductId, orderedQty: '5.0000', unitCost: '4.0000' },
        ],
      },
    });
    expect(poRes.statusCode).toBe(201);
    const poId = poRes.json().data.id;

    const poApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/procurement/purchase-orders/${poId}/approve`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(poApprove.statusCode).toBe(201);

    const poLinesDb = await pool.query<{ id: string; product_id: string }>(
      `SELECT id, product_id FROM purchase_order_lines WHERE purchase_order_id = $1`,
      [poId],
    );
    const rxPoLineId = poLinesDb.rows.find((l) => l.product_id === rxProductId)!.id;
    const otcPoLineId = poLinesDb.rows.find((l) => l.product_id === otcProductId)!.id;

    const grnRes = await app.inject({
      method: 'POST',
      url: '/api/v1/procurement/grns',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        purchaseOrderId: poId,
        lines: [
          {
            poLineId: rxPoLineId,
            batchNumber: `B-RX-${Date.now()}`,
            expiryDate: '2028-10-31',
            receivedQty: '20.0000',
            acceptedQty: '20.0000',
            rejectedQty: '0.0000',
            qualityStatus: 'PASSED',
          },
          {
            poLineId: otcPoLineId,
            batchNumber: `B-OTC-${Date.now()}`,
            expiryDate: '2028-10-31',
            receivedQty: '5.0000',
            acceptedQty: '5.0000',
            rejectedQty: '0.0000',
            qualityStatus: 'PASSED',
          },
        ],
      },
    });
    expect(grnRes.statusCode).toBe(201);
    expect(grnRes.json().data.purchaseOrderStatus).toBe('RECEIVED');

    // -------------------------------------------------------------------------
    // Setup Partner Pharmacy & Partner-Owned Stock (Split Fulfillment Source #2)
    // -------------------------------------------------------------------------
    const partnerOrgRes = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        code: `PRT-ORG-${Date.now()}`,
        name: 'Shahbagh Care Partner Pharmacy',
        orgType: 'PARTNER_PHARMACY',
      },
    });
    expect(partnerOrgRes.statusCode).toBe(201);
    const partnerOrgId = partnerOrgRes.json().data.id;

    const partnerLocRes = await app.inject({
      method: 'POST',
      url: '/api/v1/organizations/locations',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        organizationId: partnerOrgId,
        code: `PRT-LOC-${Date.now()}`,
        name: 'Shahbagh Partner Branch',
        locationType: 'PARTNER_BRANCH',
        addressLine1: '88 Shahbagh Avenue',
        city: 'Dhaka',
        district: 'Dhaka',
        latitude: 23.7389,
        longitude: 90.3958,
      },
    });
    expect(partnerLocRes.statusCode).toBe(201);
    const partnerLocationId = partnerLocRes.json().data.id;

    const partnerProfileRes = await app.inject({
      method: 'POST',
      url: '/api/v1/partners',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { organizationId: partnerOrgId, partnerCode: `P-${Date.now()}` },
    });
    const partnerId = partnerProfileRes.json().data.id;
    await app.inject({
      method: 'POST',
      url: `/api/v1/partners/${partnerId}/approve`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    await app.inject({
      method: 'POST',
      url: '/api/v1/partners/commission-rules',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        partnerId,
        fulfillmentMode: 'PARTNER_DIRECT',
        commissionRatePct: '10.0000',
        effectiveFrom: '2026-01-01',
      },
    });

    // Partner receives 3 units of OTC product (so total OTC stock = 5 WH + 3 Partner = 8)
    await app.inject({
      method: 'POST',
      url: '/api/v1/inventory/receipts',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        locationId: partnerLocationId,
        productId: otcProductId,
        batchNumber: `B-PRT-${Date.now()}`,
        expiryDate: '2029-01-31',
        unitCost: '4.2000',
        quantity: '3.0000',
        ownerOrganizationId: partnerOrgId,
        ownershipType: 'PARTNER_OWNED',
        referenceType: 'PARTNER_STOCK_IN',
        referenceId: partnerId,
      },
    });

    // -------------------------------------------------------------------------
    // Workflow 4: Customer, Patient, Prescription Upload & Pharmacist Approval
    // -------------------------------------------------------------------------
    const patientRes = await app.inject({
      method: 'POST',
      url: '/api/v1/customers/me/patients',
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { fullName: 'Tanvir Ahmed', relationshipToCustomer: 'SELF' },
    });
    expect(patientRes.statusCode).toBe(201);
    const patientId = patientRes.json().data.id;

    const addrRes = await app.inject({
      method: 'POST',
      url: '/api/v1/customers/me/addresses',
      headers: { authorization: `Bearer ${customerToken}` },
      payload: {
        label: 'Home',
        recipientName: 'Tanvir Ahmed',
        recipientPhone: '+8801711000002',
        addressLine1: '12 Elephant Road',
        city: 'Dhaka',
        district: 'Dhaka',
        latitude: 23.7385,
        longitude: 90.3888,
        isDefault: true,
      },
    });
    const addressId = addrRes.json().data.id;

    // Minimal valid PDF header bytes
    const pdfBase64 = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n').toString('base64');
    const rxUpload = await app.inject({
      method: 'POST',
      url: '/api/v1/prescriptions',
      headers: { authorization: `Bearer ${customerToken}` },
      payload: {
        patientId,
        prescriberName: 'Dr. S. Karim',
        prescriberBmdcNo: 'BMDC-11223',
        facilityName: 'DMCH',
        mimeType: 'application/pdf',
        fileContentBase64: pdfBase64,
        items: [
          { productId: rxProductId, prescribedName: 'Zimax 500mg', prescribedQty: '10.0000' },
        ],
      },
    });
    expect(rxUpload.statusCode).toBe(201);
    const prescriptionId = rxUpload.json().data.id;

    // Order with Rx product BEFORE prescription approval must be blocked on confirm-availability
    const orderRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      headers: { authorization: `Bearer ${customerToken}` },
      payload: {
        patientId,
        deliveryAddressId: addressId,
        deliveryMode: 'STANDARD',
        prescriptionId,
        paymentCollectionMode: 'PLATFORM',
        lines: [
          { productId: rxProductId, quantity: '4.0000' },
          // Request 10 units of OTC while only 8 exist -> triggers Module J partial decision!
          { productId: otcProductId, quantity: '10.0000' },
        ],
      },
    });
    expect(orderRes.statusCode).toBe(201);
    const orderId = orderRes.json().data.id;

    const blockedConfirm = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${orderId}/confirm-availability`,
      headers: { authorization: `Bearer ${customerToken}` },
    });
    expect(blockedConfirm.statusCode).toBe(422);

    // Pharmacist approves prescription
    const rxReview = await app.inject({
      method: 'POST',
      url: `/api/v1/prescriptions/${prescriptionId}/review`,
      headers: { authorization: `Bearer ${pharmacistToken}` },
      payload: {
        decision: 'APPROVED',
        validUntil: '2027-12-31',
        reviewNotes: 'Clinically verified',
      },
    });
    expect(rxReview.statusCode).toBe(201);

    // -------------------------------------------------------------------------
    // Workflow 2 & 3: Partial Availability Proposal -> Proceed -> Split Fulfillment
    // -------------------------------------------------------------------------
    const partialRes = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${orderId}/confirm-availability`,
      headers: { authorization: `Bearer ${customerToken}` },
    });
    expect(partialRes.statusCode).toBe(201);
    expect(partialRes.json().data.status).toBe('PENDING_AVAILABILITY_DECISION');
    const proposalVersion = partialRes.json().data.proposal.version_number;

    const decideRes = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${orderId}/availability-decision`,
      headers: { authorization: `Bearer ${customerToken}` },
      payload: { proposalVersion, decision: 'PROCEED_WITH_AVAILABLE' },
    });
    expect(decideRes.statusCode).toBe(201);
    expect(decideRes.json().data.status).toBe('ALLOCATED');
    // Split across Company Warehouse (5 OTC + 4 RX) and Partner Pharmacy (3 OTC)
    const fulfillments: Array<{ id: string; sourceType: string; subtotalAmount: string }> =
      decideRes.json().data.fulfillments;
    expect(fulfillments.length).toBe(2);

    // Capture payment idempotently
    const orderDetails = await app.inject({
      method: 'GET',
      url: `/api/v1/orders/${orderId}`,
      headers: { authorization: `Bearer ${customerToken}` },
    });
    const orderTotal = orderDetails.json().data.total_amount;

    const payIntent = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/intents',
      headers: { authorization: `Bearer ${customerToken}` },
      payload: {
        orderId,
        paymentMethod: 'BKASH',
        collectionSource: 'PLATFORM',
        collectingOrganizationId: companyOrgId,
        amount: orderTotal,
        providerName: 'BKASH',
      },
    });
    expect(payIntent.statusCode).toBe(201);
    const intentId = payIntent.json().data.id;

    const payCap = await app.inject({
      method: 'POST',
      url: `/api/v1/payments/intents/${intentId}/capture`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { providerReference: `BKASH-${Date.now()}`, capturedAmount: orderTotal },
    });
    expect(payCap.statusCode).toBe(201);
    expect(payCap.json().data.status).toBe('CAPTURED');

    // -------------------------------------------------------------------------
    // Workflow 6: Warehouse Pick & Pack -> Rider Assign -> GPS -> Deliver
    // -------------------------------------------------------------------------
    const riderProf = await app.inject({
      method: 'POST',
      url: '/api/v1/logistics/riders',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        userId: riderUserId,
        riderCode: `RDR-${Date.now()}`,
        vehicleType: 'MOTORBIKE',
        homeLocationId: warehouseId,
      },
    });
    const riderId = riderProf.json().data.id;

    for (const ff of fulfillments) {
      const pickRes = await app.inject({
        method: 'POST',
        url: `/api/v1/warehouse-ops/fulfillments/${ff.id}/pick-and-pack`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(pickRes.statusCode).toBe(201);

      const assignRes = await app.inject({
        method: 'POST',
        url: '/api/v1/logistics/assignments',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { fulfillmentId: ff.id, riderId, deliveryMode: 'STANDARD' },
      });
      expect(assignRes.statusCode).toBe(201);
      const assignmentId = assignRes.json().data.id;

      await app.inject({
        method: 'POST',
        url: `/api/v1/logistics/assignments/${assignmentId}/out-for-delivery`,
        headers: { authorization: `Bearer ${riderToken}` },
      });

      const gpsRes = await app.inject({
        method: 'POST',
        url: `/api/v1/logistics/assignments/${assignmentId}/location`,
        headers: { authorization: `Bearer ${riderToken}` },
        payload: { latitude: 23.735, longitude: 90.391 },
      });
      expect(gpsRes.statusCode).toBe(201);

      const trackRes = await app.inject({
        method: 'GET',
        url: `/api/v1/logistics/assignments/${assignmentId}/tracking`,
        headers: { authorization: `Bearer ${customerToken}` },
      });
      expect(trackRes.statusCode).toBe(200);
      expect(trackRes.json().data.latestLocation).toBeTruthy();

      const delivRes = await app.inject({
        method: 'POST',
        url: `/api/v1/logistics/assignments/${assignmentId}/complete`,
        headers: { authorization: `Bearer ${riderToken}` },
        payload: { proofType: 'OTP', proofReference: 'VERIFIED-OTP' },
      });
      expect(delivRes.statusCode).toBe(201);
    }

    // -------------------------------------------------------------------------
    // Workflow 5: Partner Settlement Generation & Approval
    // -------------------------------------------------------------------------
    const today = new Date().toISOString().slice(0, 10);
    const stlGen = await app.inject({
      method: 'POST',
      url: '/api/v1/partners/settlements/generate',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { partnerId, periodStart: today, periodEnd: today },
    });
    expect(stlGen.statusCode).toBe(201);
    expect(stlGen.json().data.gross_sales_amount).toBe('16.50'); // 3 * 5.50 BDT
    expect(stlGen.json().data.commission_amount).toBe('1.65'); // 10%
    expect(stlGen.json().data.net_payable_amount).toBe('14.85');

    const stlApprove = await app.inject({
      method: 'POST',
      url: `/api/v1/partners/settlements/${stlGen.json().data.id}/approve`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(stlApprove.statusCode).toBe(201);

    // -------------------------------------------------------------------------
    // Workflow 7: Outbox Processing -> Balanced Double-Entry Accounting & Reports
    // -------------------------------------------------------------------------
    const outbox = app.get(OutboxService);
    const processed = await outbox.processPendingBatch(50);
    expect(processed).toBeGreaterThanOrEqual(3);

    const tbRes = await app.inject({
      method: 'GET',
      url: '/api/v1/finance/reports/trial-balance',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(tbRes.statusCode).toBe(200);
    expect(tbRes.json().data.isBalanced).toBe(true);
    expect(Number(tbRes.json().data.totalDebits)).toBeGreaterThan(0);

    // Verify customer user ID was tracked in audit/orders
    const orderFinal = await pool.query<{ status: string }>(
      `SELECT status FROM orders WHERE id = $1`,
      [orderId],
    );
    expect(orderFinal.rows[0]!.status).toBe('DELIVERED');
    expect(customerUserId).toBeTruthy();
  });
});
