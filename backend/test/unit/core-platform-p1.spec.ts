import {
  ConflictError,
  ForbiddenError,
  ForbiddenScopeError,
  ValidationDomainError,
} from '../../src/common/errors/domain.errors';
import type { ActorPrincipal, RequestContext } from '../../src/common/context/request-context';
import { IdentityService } from '../../src/modules/identity/identity.service';
import { OrganizationsService } from '../../src/modules/organizations/organizations.service';
import { CatalogService } from '../../src/modules/catalog/catalog.service';
import { CustomersService } from '../../src/modules/customers/customers.service';
import { PricingService } from '../../src/modules/pricing/pricing.service';
import { AdministrationService } from '../../src/modules/administration/administration.module';

function makeActor(overrides: Partial<ActorPrincipal> = {}): ActorPrincipal {
  return {
    userId: 'user-1',
    externalAuthId: null,
    email: 'admin@caregrid.test',
    fullName: 'Core Admin',
    userType: 'STAFF',
    roles: ['SYSTEM_ADMIN'],
    permissions: new Set([
      'identity:users:read',
      'identity:users:manage',
      'identity:roles:assign',
      'identity:roles:manage',
      'organizations:manage',
      'locations:manage',
      'catalog:manage',
      'pricing:manage',
      'compliance:manage',
      'admin:settings:manage',
      'outbox:replay',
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
  return { correlationId: 'corr-core-1', actor };
}

describe('core-platform Phase 1 unit tests', () => {
  describe('IdentityService', () => {
    it('blocks non-SUPERADMIN from revoking a SUPERADMIN role assignment', async () => {
      const client = {
        query: jest.fn().mockResolvedValueOnce({
          rows: [
            {
              id: 'assign-1',
              user_id: 'user-2',
              role_code: 'SUPERADMIN',
              scope_type: 'GLOBAL',
              organization_id: null,
              location_id: null,
              is_active: true,
            },
          ],
        }),
      };
      const db = {
        withTransaction: jest.fn((fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new IdentityService(db as never, { record: jest.fn() } as never);

      await expect(
        svc.revokeRoleAssignment(makeCtx(makeActor()), 'user-2', 'assign-1'),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('blocks deleting a system role with ConflictError', async () => {
      const client = {
        query: jest.fn().mockResolvedValueOnce({
          rows: [{ id: 'role-1', code: 'PHARMACIST', name: 'Pharmacist', is_system_role: true }],
        }),
      };
      const db = {
        withTransaction: jest.fn((fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new IdentityService(db as never, { record: jest.fn() } as never);

      await expect(svc.deleteRole(makeCtx(makeActor()), 'role-1')).rejects.toBeInstanceOf(
        ConflictError,
      );
    });

    it('enforces organization scope on listSecurityEvents for non-global actors', async () => {
      const db = { query: jest.fn() };
      const svc = new IdentityService(db as never, { record: jest.fn() } as never);
      const unscopedActor = makeActor({
        roles: ['OPS_MANAGER'],
        scopes: [],
        isGlobalAdmin: false,
      });

      await expect(svc.listSecurityEvents(unscopedActor)).rejects.toBeInstanceOf(
        ForbiddenScopeError,
      );
    });
  });

  describe('OrganizationsService', () => {
    it('blocks organization deactivation with ConflictError when active locations exist', async () => {
      const client = {
        query: jest
          .fn()
          .mockResolvedValueOnce({ rows: [{ id: 'org-1', status: 'ACTIVE' }] })
          .mockResolvedValueOnce({ rows: [{ count: '3' }] }),
      };
      const db = {
        withTransaction: jest.fn((fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new OrganizationsService(db as never, { record: jest.fn() } as never);

      await expect(
        svc.deactivateOrganization(makeCtx(makeActor()), 'org-1'),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it('blocks location deactivation with ConflictError when positive stock balances exist', async () => {
      const client = {
        query: jest
          .fn()
          .mockResolvedValueOnce({
            rows: [{ id: 'loc-1', organization_id: 'org-1', status: 'ACTIVE' }],
          })
          .mockResolvedValueOnce({ rows: [{ count: '5' }] }),
      };
      const db = {
        withTransaction: jest.fn((fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new OrganizationsService(db as never, { record: jest.fn() } as never);

      await expect(svc.deactivateLocation(makeCtx(makeActor()), 'loc-1')).rejects.toBeInstanceOf(
        ConflictError,
      );
    });
  });

  describe('CatalogService', () => {
    it('blocks generic deletion when active products reference it', async () => {
      const client = {
        query: jest
          .fn()
          .mockResolvedValueOnce({ rows: [{ id: 'gen-1', name: 'Paracetamol' }] })
          .mockResolvedValueOnce({ rows: [{ count: '2' }] }),
      };
      const db = {
        withTransaction: jest.fn((fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new CatalogService(db as never, { record: jest.fn() } as never);

      await expect(svc.deleteGeneric(makeCtx(makeActor()), 'gen-1')).rejects.toBeInstanceOf(
        ConflictError,
      );
    });
  });

  describe('CustomersService', () => {
    it('blocks deleting an address referenced by existing orders', async () => {
      const client = {
        query: jest
          .fn()
          .mockResolvedValueOnce({ rows: [{ id: 'addr-1', customer_id: 'cust-1' }] })
          .mockResolvedValueOnce({ rows: [{ count: '1' }] }),
      };
      const db = {
        query: jest.fn().mockResolvedValueOnce({
          rows: [
            {
              id: 'cust-1',
              user_id: 'user-1',
              customer_code: 'CUST-1',
              preferred_language: 'bn',
              marketing_opt_in: false,
              status: 'ACTIVE',
              full_name: 'Ayesha',
              email: 'ayesha@test.local',
              phone: '+8801711000001',
            },
          ],
        }),
        withActorTransaction: jest.fn((_actor, fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new CustomersService(db as never, { record: jest.fn() } as never);

      await expect(
        svc.deleteMyAddress(
          makeCtx(makeActor({ userType: 'CUSTOMER', isGlobalAdmin: false })),
          'addr-1',
        ),
      ).rejects.toBeInstanceOf(ConflictError);
    });
  });

  describe('PricingService', () => {
    it('blocks deactivating the default price list', async () => {
      const client = {
        query: jest.fn().mockResolvedValueOnce({
          rows: [{ id: 'pl-1', is_default: true, is_active: true }],
        }),
      };
      const db = {
        withTransaction: jest.fn((fn: (c: typeof client) => unknown) => fn(client)),
      };
      const svc = new PricingService(db as never, {} as never, { record: jest.fn() } as never);

      await expect(svc.deactivatePriceList(makeCtx(makeActor()), 'pl-1')).rejects.toBeInstanceOf(
        ValidationDomainError,
      );
    });
  });

  describe('AdministrationService', () => {
    it('revokes a compliance license and records an audit entry', async () => {
      const client = {
        query: jest
          .fn()
          .mockResolvedValueOnce({
            rows: [{ id: 'lic-1', organization_id: 'org-1', status: 'ACTIVE' }],
          })
          .mockResolvedValueOnce({ rows: [{ id: 'lic-1', status: 'REVOKED' }] }),
      };
      const db = {
        withTransaction: jest.fn((fn: (c: typeof client) => unknown) => fn(client)),
      };
      const audit = { record: jest.fn().mockResolvedValue(undefined) };
      const svc = new AdministrationService(db as never, {} as never, audit as never);

      const res = await svc.revokeLicense(makeCtx(makeActor()), 'lic-1');
      expect(res).toEqual({ id: 'lic-1', status: 'REVOKED' });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'COMPLIANCE_LICENSE_REVOKED', resourceId: 'lic-1' }),
        client,
      );
    });
  });
});
