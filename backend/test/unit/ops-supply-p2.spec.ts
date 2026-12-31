import * as crypto from 'crypto';
import type { ActorPrincipal, RequestContext } from '../../src/common/context/request-context';
import {
  ConflictError,
  ForbiddenError,
  ForbiddenScopeError,
} from '../../src/common/errors/domain.errors';
import { InventoryService } from '../../src/modules/inventory/inventory.service';
import { LogisticsService } from '../../src/modules/logistics/logistics.service';
import { OrdersService } from '../../src/modules/orders/orders.service';
import { PartnersService } from '../../src/modules/partners/partners.service';
import { PickupPointsService } from '../../src/modules/pickup-points/pickup-points.module';
import { PrescriptionsService } from '../../src/modules/prescriptions/prescriptions.service';
import { ProcurementService } from '../../src/modules/procurement/procurement.service';
import { WarehouseOpsService } from '../../src/modules/warehouse-ops/warehouse-ops.service';

function makeActor(overrides: Partial<ActorPrincipal> = {}): ActorPrincipal {
  return {
    userId: 'user-1',
    externalAuthId: null,
    email: 'ops@caregrid.test',
    fullName: 'Ops Staff',
    userType: 'STAFF',
    roles: ['OPERATIONS_MANAGER'],
    permissions: new Set([
      'orders:manage',
      'orders:read:all',
      'inventory:adjust:approve',
      'inventory:transfer',
      'procurement:manage',
      'procurement:po:approve',
      'partners:manage',
      'partners:settle',
      'partners:approve',
      'logistics:dispatch',
      'logistics:deliver',
      'pickup:manage',
      'warehouse:manage',
    ]),
    scopes: [
      {
        roleCode: 'OPERATIONS_MANAGER',
        scopeType: 'ORGANIZATION',
        organizationId: 'org-1',
        locationId: 'loc-1',
      },
    ],
    isGlobalAdmin: false,
    ...overrides,
  };
}

function makeCtx(actor: ActorPrincipal): RequestContext {
  return { correlationId: 'corr-p2', actor };
}

describe('ops-supply Phase 2 unit tests', () => {
  describe('OrdersService returns lifecycle', () => {
    it('enforces maker-checker on approveReturn', async () => {
      const client = {
        query: jest.fn().mockResolvedValueOnce({
          rows: [{ id: 'ret-1', order_id: 'ord-1', status: 'REQUESTED', requested_by: 'user-1' }],
        }),
      };
      const db = {
        withActorTransaction: jest.fn((_a, fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new OrdersService(
        db as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        { record: jest.fn() } as never,
      );

      await expect(svc.approveReturn(makeCtx(makeActor()), 'ret-1')).rejects.toBeInstanceOf(
        ForbiddenScopeError,
      );
    });
  });

  describe('PrescriptionsService withdraw & resubmit', () => {
    it('blocks withdraw when prescription is already APPROVED', async () => {
      const client = {
        query: jest.fn().mockResolvedValueOnce({
          rows: [{ id: 'rx-1', customer_id: 'cust-1', customer_user_id: 'user-1', status: 'APPROVED' }],
        }),
      };
      const db = {
        withActorTransaction: jest.fn((_a, fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new PrescriptionsService(
        db as never,
        {} as never,
        {} as never,
        {} as never,
        { record: jest.fn() } as never,
        { get: jest.fn() } as never,
      );

      await expect(svc.withdrawPrescription(makeCtx(makeActor()), 'rx-1')).rejects.toBeInstanceOf(
        ConflictError,
      );
    });

    it('blocks resubmit when prescription is not CLARIFICATION_REQUESTED', async () => {
      const client = {
        query: jest.fn().mockResolvedValueOnce({
          rows: [{ id: 'rx-1', customer_user_id: 'user-1', status: 'UPLOADED' }],
        }),
      };
      const db = {
        withActorTransaction: jest.fn((_a, fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new PrescriptionsService(
        db as never,
        {} as never,
        {} as never,
        {} as never,
        { record: jest.fn() } as never,
        { get: jest.fn() } as never,
      );

      await expect(
        svc.resubmitPrescription(makeCtx(makeActor()), 'rx-1', { notes: 'Updated scan' }),
      ).rejects.toBeInstanceOf(ConflictError);
    });
  });

  describe('InventoryService maker-checker & transfer ownership', () => {
    it('enforces maker-checker on approveAndPostAdjustment', async () => {
      const client = {
        query: jest.fn().mockResolvedValueOnce({
          rows: [
            {
              id: 'adj-1',
              inventory_balance_id: 'bal-1',
              location_id: 'loc-1',
              qty_delta: '-5.0000',
              reason: 'Damaged',
              status: 'PENDING_APPROVAL',
              requested_by: 'user-1',
            },
          ],
        }),
      };
      const db = {
        withTransaction: jest.fn((fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new InventoryService(db as never, {} as never, { record: jest.fn() } as never);

      await expect(
        svc.approveAndPostAdjustment(makeCtx(makeActor()), 'adj-1'),
      ).rejects.toBeInstanceOf(ForbiddenScopeError);
    });
  });

  describe('ProcurementService invoice payment & outbox', () => {
    it('records partial payment and enqueues SupplierInvoicePaid outbox event', async () => {
      const client = {
        query: jest
          .fn()
          .mockResolvedValueOnce({
            rows: [
              {
                id: 'inv-1',
                invoice_number: 'SINV-100',
                supplier_id: 'sup-1',
                total_amount: '1000.00',
                paid_amount: '0.00',
                status: 'OPEN',
              },
            ],
          })
          .mockResolvedValueOnce({
            rows: [{ id: 'inv-1', paid_amount: '400.00', status: 'PARTIALLY_PAID' }],
          }),
      };
      const db = {
        withActorTransaction: jest.fn((_a, fn: (c: typeof client) => unknown) => fn(client)),
      };
      const outbox = { enqueue: jest.fn().mockResolvedValue(undefined) };
      const audit = { record: jest.fn().mockResolvedValue(undefined) };
      const svc = new ProcurementService(db as never, {} as never, outbox as never, audit as never);

      const res = await svc.recordSupplierInvoicePayment(makeCtx(makeActor()), 'inv-1', {
        amount: '400.00',
        paymentReference: 'TXN-1',
      });
      expect(res).toEqual({ id: 'inv-1', paid_amount: '400.00', status: 'PARTIALLY_PAID' });
      expect(outbox.enqueue).toHaveBeenCalledWith(
        client,
        expect.objectContaining({
          eventType: 'SupplierInvoicePaid',
          payload: expect.objectContaining({ paymentAmount: '400.00', status: 'PARTIALLY_PAID' }),
        }),
      );
    });
  });

  describe('LogisticsService OTP validation', () => {
    it('rejects OTP completion when verification_code_hash does not match', async () => {
      const validHash = crypto.createHash('sha256').update('123456').digest('hex');
      const client = {
        query: jest.fn().mockResolvedValueOnce({
          rows: [
            {
              id: 'da-1',
              order_id: 'ord-1',
              fulfillment_id: 'ff-1',
              rider_id: 'rdr-1',
              rider_user_id: 'user-1',
              status: 'OUT_FOR_DELIVERY',
              verification_code_hash: validHash,
            },
          ],
        }),
      };
      const db = {
        withTransaction: jest.fn((fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new LogisticsService(
        db as never,
        { enqueue: jest.fn() } as never,
        { publish: jest.fn() } as never,
        { record: jest.fn() } as never,
      );

      await expect(
        svc.completeDelivery(makeCtx(makeActor()), 'da-1', {
          proofType: 'OTP',
          proofReference: '999999',
        }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  describe('PartnersService markSettlementPaid', () => {
    it('marks approved settlement PAID and emits PartnerSettlementPaid', async () => {
      const client = {
        query: jest
          .fn()
          .mockResolvedValueOnce({
            rows: [
              {
                id: 'stl-1',
                settlement_number: 'STL-100',
                partner_id: 'prt-1',
                organization_id: 'org-1',
                status: 'APPROVED',
                net_payable_amount: '2500.00',
              },
            ],
          })
          .mockResolvedValueOnce({ rows: [{ id: 'stl-1', status: 'PAID' }] }),
      };
      const db = {
        withActorTransaction: jest.fn((_a, fn: (c: typeof client) => unknown) => fn(client)),
      };
      const outbox = { enqueue: jest.fn().mockResolvedValue(undefined) };
      const audit = { record: jest.fn().mockResolvedValue(undefined) };
      const svc = new PartnersService(db as never, outbox as never, audit as never);

      const res = await svc.markSettlementPaid(makeCtx(makeActor()), 'stl-1', {
        paymentReference: 'EFT-99',
      });
      expect(res).toEqual({ id: 'stl-1', status: 'PAID' });
      expect(outbox.enqueue).toHaveBeenCalledWith(
        client,
        expect.objectContaining({
          eventType: 'PartnerSettlementPaid',
          payload: expect.objectContaining({ netPayableAmount: '2500.00' }),
        }),
      );
    });
  });

  describe('WarehouseOpsService & PickupPointsService', () => {
    it('reconciles cycle count variances into pending stock adjustments', async () => {
      const client = {
        query: jest
          .fn()
          .mockResolvedValueOnce({
            rows: [
              {
                id: 'cc-1',
                count_number: 'CC-1',
                location_id: 'loc-1',
                organization_id: 'org-1',
                status: 'COUNTED',
              },
            ],
          })
          .mockResolvedValueOnce({
            rows: [{ id: 'ccl-1', inventory_balance_id: 'bal-1', variance_qty: '-3.0000' }],
          })
          .mockResolvedValueOnce({ rows: [{ id: 'adj-new' }] })
          .mockResolvedValueOnce({ rows: [{ id: 'cc-1', status: 'RECONCILED' }] }),
      };
      const db = {
        withActorTransaction: jest.fn((_a, fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new WarehouseOpsService(db as never, {} as never, { record: jest.fn() } as never);

      const res = await svc.reconcileCycleCount(makeCtx(makeActor()), 'cc-1');
      expect(res.status).toBe('RECONCILED');
      expect(res.createdAdjustments).toEqual(['adj-new']);
    });

    it('returns expired pickup parcel to warehouse and decrements held count', async () => {
      const client = {
        query: jest
          .fn()
          .mockResolvedValueOnce({
            rows: [
              {
                id: 'da-pk-1',
                order_id: 'ord-1',
                pickup_location_id: 'loc-1',
                status: 'ARRIVED_AT_PICKUP_POINT',
              },
            ],
          })
          .mockResolvedValue({ rows: [] }),
      };
      const db = {
        withActorTransaction: jest.fn((_a, fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new PickupPointsService(db as never, { record: jest.fn() } as never);

      const res = await svc.returnExpiredPickup(makeCtx(makeActor()), 'da-pk-1');
      expect(res).toEqual({ assignmentId: 'da-pk-1', status: 'RETURNED_TO_WAREHOUSE' });
    });
  });
});
