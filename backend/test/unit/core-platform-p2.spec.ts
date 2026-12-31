import { ConflictError, ForbiddenError } from '../../src/common/errors/domain.errors';
import type { ActorPrincipal, RequestContext } from '../../src/common/context/request-context';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { AdministrationService } from '../../src/modules/administration/administration.module';

function makeActor(overrides: Partial<ActorPrincipal> = {}): ActorPrincipal {
  return {
    userId: 'approver-1',
    externalAuthId: null,
    email: 'approver@caregrid.test',
    fullName: 'Approver Admin',
    userType: 'STAFF',
    roles: ['SYSTEM_ADMIN'],
    permissions: new Set([
      'pricing:approve',
      'pricing:read',
      'compliance:recall',
      'admin:settings:manage',
    ]),
    scopes: [
      {
        roleCode: 'SYSTEM_ADMIN',
        scopeType: 'GLOBAL',
        organizationId: null,
        locationId: null,
      },
    ],
    isGlobalAdmin: true,
    ...overrides,
  };
}

function makeCtx(actor: ActorPrincipal): RequestContext {
  return { correlationId: 'corr-core-p2', actor };
}

describe('core-platform Phase 2 unit tests', () => {
  describe('PricingService', () => {
    it('enforces maker-checker when rejecting own price revision', async () => {
      const client = {
        query: jest.fn().mockResolvedValueOnce({
          rows: [
            {
              id: 'price-1',
              product_id: 'prod-1',
              status: 'PENDING_APPROVAL',
              created_by: 'approver-1',
            },
          ],
        }),
      };
      const db = {
        withTransaction: jest.fn((fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new PricingService(db as never, {} as never, { record: jest.fn() } as never);

      await expect(
        svc.rejectProductPrice(makeCtx(makeActor()), 'price-1', { reason: 'Self reject' }),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('applies PLATFORM_PRICE_LOCK partner pricing rule and blocks promo discount', async () => {
      const db = {
        query: jest
          .fn()
          .mockResolvedValueOnce({
            rows: [
              {
                price_list_id: 'pl-1',
                mrp_amount: '100.00',
                selling_price: '90.00',
                currency: 'BDT',
              },
            ],
          })
          .mockResolvedValueOnce({
            rows: [{ rule_type: 'PLATFORM_PRICE_LOCK', value_numeric: '0.0000' }],
          }),
      };
      const cache = {
        get: jest.fn().mockResolvedValue(null),
        set: jest.fn().mockResolvedValue(undefined),
      };
      const svc = new PricingService(db as never, cache as never, { record: jest.fn() } as never);

      const res = await svc.resolveEffectivePrice({
        productId: 'prod-1',
        quantity: 2,
        partnerOrganizationId: 'partner-org-1',
        promoCode: 'CARE10',
      });
      expect(res.unitSellingPrice).toBe('90.00');
      expect(res.discountAmount).toBe('0.00');
      expect(res.lineTotal).toBe('180.00');
    });
  });

  describe('AdministrationService', () => {
    it('blocks resolving an already CLOSED recall with ConflictError', async () => {
      const client = {
        query: jest.fn().mockResolvedValueOnce({
          rows: [{ id: 'rec-1', status: 'CLOSED', recall_number: 'RCL-1' }],
        }),
      };
      const db = {
        withTransaction: jest.fn((fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new AdministrationService(db as never, {} as never, { record: jest.fn() } as never);

      await expect(
        svc.resolveProductRecall(makeCtx(makeActor()), 'rec-1', { status: 'CLOSED' }),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it('creates an approval policy and records audit trail', async () => {
      const client = {
        query: jest
          .fn()
          .mockResolvedValueOnce({ rows: [] })
          .mockResolvedValueOnce({
            rows: [
              {
                id: 'pol-1',
                policy_code: 'PO_HIGH_VALUE',
                module: 'procurement',
                action_type: 'APPROVE_PO',
                required_role_code: 'FINANCE_MANAGER',
                dual_approval_required: true,
                is_active: true,
              },
            ],
          }),
      };
      const db = {
        withTransaction: jest.fn((fn: (c: typeof client) => unknown) => fn(client)),
      };
      const audit = { record: jest.fn().mockResolvedValue(undefined) };
      const svc = new AdministrationService(db as never, {} as never, audit as never);

      const res = await svc.createApprovalPolicy(makeCtx(makeActor()), {
        policyCode: 'po_high_value',
        module: 'procurement',
        actionType: 'APPROVE_PO',
        requiredRoleCode: 'FINANCE_MANAGER',
        thresholdAmount: '50000.00',
        dualApprovalRequired: true,
      });
      expect((res as { policy_code: string }).policy_code).toBe('PO_HIGH_VALUE');
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'APPROVAL_POLICY_CREATED', resourceId: 'pol-1' }),
        client,
      );
    });
  });
});
