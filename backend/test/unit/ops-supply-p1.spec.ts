import { ConflictError, ForbiddenError, ForbiddenScopeError } from '../../src/common/errors/domain.errors';
import type { ActorPrincipal, RequestContext } from '../../src/common/context/request-context';
import { LogisticsService } from '../../src/modules/logistics/logistics.service';
import { OrdersService } from '../../src/modules/orders/orders.service';
import { PartnersService } from '../../src/modules/partners/partners.service';
import { ProcurementService } from '../../src/modules/procurement/procurement.service';

function makeActor(overrides: Partial<ActorPrincipal> = {}): ActorPrincipal {
  return {
    userId: 'user-1',
    externalAuthId: null,
    email: 'ops@caregrid.test',
    fullName: 'Ops User',
    userType: 'STAFF',
    roles: ['PROCUREMENT_OFFICER'],
    permissions: new Set(['procurement:manage', 'procurement:po:create', 'partners:manage']),
    scopes: [
      {
        roleCode: 'PROCUREMENT_OFFICER',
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
  return {
    correlationId: 'corr-1',
    actor,
  };
}

describe('ops-supply Phase 1 unit tests', () => {
  describe('ProcurementService', () => {
    it('blocks supplier deactivation with ConflictError when active POs exist', async () => {
      const client = {
        query: jest
          .fn()
          .mockResolvedValueOnce({ rows: [{ id: 'sup-1', status: 'ACTIVE' }] })
          .mockResolvedValueOnce({ rows: [{ cnt: '2' }] }),
      };
      const db = {
        withActorTransaction: jest.fn((_actor, fn: (c: typeof client) => unknown) => fn(client)),
      };
      const audit = { record: jest.fn() };
      const svc = new ProcurementService(db as never, {} as never, {} as never, audit as never);

      await expect(svc.deactivateSupplier(makeCtx(makeActor()), 'sup-1')).rejects.toBeInstanceOf(
        ConflictError,
      );
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('deactivates supplier and writes audit when no active POs exist', async () => {
      const client = {
        query: jest
          .fn()
          .mockResolvedValueOnce({ rows: [{ id: 'sup-1', status: 'ACTIVE' }] })
          .mockResolvedValueOnce({ rows: [{ cnt: '0' }] })
          .mockResolvedValueOnce({ rows: [{ id: 'sup-1', status: 'INACTIVE' }] }),
      };
      const db = {
        withActorTransaction: jest.fn((_actor, fn: (c: typeof client) => unknown) => fn(client)),
      };
      const audit = { record: jest.fn().mockResolvedValue(undefined) };
      const svc = new ProcurementService(db as never, {} as never, {} as never, audit as never);

      const res = await svc.deactivateSupplier(makeCtx(makeActor()), 'sup-1');
      expect(res).toEqual({ id: 'sup-1', status: 'INACTIVE' });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'SUPPLIER_DEACTIVATED', resourceId: 'sup-1' }),
        client,
      );
    });

    it('blocks PO cancellation when GRNs already exist', async () => {
      const client = {
        query: jest
          .fn()
          .mockResolvedValueOnce({
            rows: [
              {
                id: 'po-1',
                status: 'APPROVED',
                destination_location_id: 'loc-1',
                location_org_id: 'org-1',
              },
            ],
          })
          .mockResolvedValueOnce({ rows: [{ cnt: '1' }] }),
      };
      const db = {
        withActorTransaction: jest.fn((_actor, fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new ProcurementService(db as never, {} as never, {} as never, { record: jest.fn() } as never);

      await expect(svc.cancelPurchaseOrder(makeCtx(makeActor()), 'po-1')).rejects.toBeInstanceOf(
        ConflictError,
      );
    });
  });

  describe('PartnersService', () => {
    it('enforces organization scope on partner update', async () => {
      const client = {
        query: jest.fn().mockResolvedValueOnce({
          rows: [
            {
              id: 'prt-1',
              organization_id: 'org-other',
              dgda_pharmacy_license: null,
              trade_license_no: null,
              onboarding_status: 'UNDER_REVIEW',
            },
          ],
        }),
      };
      const db = {
        withActorTransaction: jest.fn((_actor, fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new PartnersService(db as never, {} as never, { record: jest.fn() } as never);

      await expect(
        svc.updatePartner(makeCtx(makeActor()), 'prt-1', { dgdaPharmacyLicense: 'DGDA-999' }),
      ).rejects.toBeInstanceOf(ForbiddenScopeError);
    });

    it('blocks partner deactivation when draft/pending settlements exist', async () => {
      const client = {
        query: jest
          .fn()
          .mockResolvedValueOnce({
            rows: [{ id: 'prt-1', organization_id: 'org-1', onboarding_status: 'APPROVED' }],
          })
          .mockResolvedValueOnce({ rows: [{ cnt: '1' }] }),
      };
      const db = {
        withActorTransaction: jest.fn((_actor, fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new PartnersService(db as never, {} as never, { record: jest.fn() } as never);

      await expect(svc.deactivatePartner(makeCtx(makeActor()), 'prt-1')).rejects.toBeInstanceOf(
        ConflictError,
      );
    });
  });

  describe('LogisticsService', () => {
    it('rejects listAssignments when actor lacks logistics:dispatch and logistics:deliver', async () => {
      const db = { query: jest.fn() };
      const svc = new LogisticsService(db as never, {} as never, {} as never, { record: jest.fn() } as never);
      const actor = makeActor({ permissions: new Set(['orders:read']) });

      await expect(svc.listAssignments(actor)).rejects.toBeInstanceOf(ForbiddenError);
      expect(db.query).not.toHaveBeenCalled();
    });

    it('scopes dispatcher listAssignments by actor organization/location', async () => {
      const db = { query: jest.fn().mockResolvedValue({ rows: [{ id: 'da-1' }] }) };
      const svc = new LogisticsService(db as never, {} as never, {} as never, { record: jest.fn() } as never);
      const actor = makeActor({ permissions: new Set(['logistics:dispatch']) });

      const rows = await svc.listAssignments(actor);
      expect(rows).toEqual([{ id: 'da-1' }]);
      expect(db.query).toHaveBeenCalledWith(
        expect.stringContaining('f.source_organization_id = ANY($1::uuid[])'),
        [['org-1'], ['loc-1']],
      );
    });

    it('blocks rider deactivation when active deliveries exist', async () => {
      const client = {
        query: jest
          .fn()
          .mockResolvedValueOnce({ rows: [{ id: 'rdr-1', availability_status: 'ON_DELIVERY' }] })
          .mockResolvedValueOnce({ rows: [{ cnt: '1' }] }),
      };
      const db = {
        withActorTransaction: jest.fn((_actor, fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new LogisticsService(db as never, {} as never, {} as never, { record: jest.fn() } as never);

      await expect(svc.deactivateRiderProfile(makeCtx(makeActor()), 'rdr-1')).rejects.toBeInstanceOf(
        ConflictError,
      );
    });
  });

  describe('OrdersService', () => {
    it('applies search and status filters in listOrders', async () => {
      const db = {
        query: jest
          .fn()
          .mockResolvedValueOnce({ rows: [{ count: '1' }] })
          .mockResolvedValueOnce({ rows: [{ id: 'ord-1', order_number: 'ORD-123' }] }),
      };
      const svc = new OrdersService(
        db as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
      );
      const actor = makeActor({ permissions: new Set(['orders:read:all']) });

      const result = await svc.listOrders(actor, {
        page: 1,
        limit: 20,
        sortOrder: 'desc',
        status: 'ALLOCATED',
        search: 'ORD-123',
      });

      expect(result.items).toHaveLength(1);
      expect(db.query).toHaveBeenNthCalledWith(
        1,
        expect.stringContaining('o.status = $1 AND (o.order_number ILIKE $2'),
        ['ALLOCATED', '%ORD-123%'],
      );
    });
  });
});
