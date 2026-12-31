import type { ActorPrincipal, RequestContext } from '../../src/common/context/request-context';
import {
  hasLocationScope,
  hasOrganizationScope,
  isVerifiedSuperAdmin,
} from '../../src/common/context/request-context';
import { ForbiddenError } from '../../src/common/errors/domain.errors';
import { IdentityService } from '../../src/modules/identity/identity.service';
import { AdministrationService } from '../../src/modules/administration/administration.module';
import { DatabaseService } from '../../src/infrastructure/database/database.service';
import type { ConfigService } from '@nestjs/config';
import type { AuditService } from '../../src/modules/audit/audit.service';
import type { InventoryService } from '../../src/modules/inventory/inventory.service';

const makeSuperAdmin = (): ActorPrincipal => ({
  userId: '00000000-0000-0000-0000-000000000001',
  externalAuthId: 'ext-super',
  email: 'superadmin@caregrid.bd',
  fullName: 'CareGrid Superadmin',
  userType: 'STAFF',
  roles: ['SUPERADMIN'],
  permissions: new Set(),
  scopes: [{ roleCode: 'SUPERADMIN', scopeType: 'GLOBAL', organizationId: null, locationId: null }],
  isGlobalAdmin: true,
  isSuperAdmin: true,
});

const makeSystemAdmin = (): ActorPrincipal => ({
  userId: '00000000-0000-0000-0000-000000000002',
  externalAuthId: 'ext-admin',
  email: 'admin@caregrid.bd',
  fullName: 'CareGrid System Admin',
  userType: 'STAFF',
  roles: ['SYSTEM_ADMIN'],
  permissions: new Set(['identity:roles:assign', 'admin:settings:manage']),
  scopes: [
    { roleCode: 'SYSTEM_ADMIN', scopeType: 'GLOBAL', organizationId: null, locationId: null },
  ],
  isGlobalAdmin: true,
  isSuperAdmin: false,
});

const makeOrgStaff = (): ActorPrincipal => ({
  userId: '00000000-0000-0000-0000-000000000003',
  externalAuthId: 'ext-org',
  email: 'ops@caregrid.bd',
  fullName: 'Org Ops Manager',
  userType: 'STAFF',
  roles: ['OPS_MANAGER'],
  permissions: new Set(['organizations:read']),
  scopes: [
    {
      roleCode: 'OPS_MANAGER',
      scopeType: 'ORGANIZATION',
      organizationId: 'org-1',
      locationId: null,
    },
  ],
  isGlobalAdmin: false,
});

describe('SUPERADMIN Scope, Privilege Escalation Guards & Outbox Access', () => {
  it('recognizes verified GLOBAL SUPERADMIN across all orgs and locations', () => {
    const superAdmin = makeSuperAdmin();
    expect(isVerifiedSuperAdmin(superAdmin)).toBe(true);
    expect(hasOrganizationScope(superAdmin, 'any-org-id')).toBe(true);
    expect(hasLocationScope(superAdmin, 'any-loc-id', 'any-org-id')).toBe(true);
  });

  it('does not treat SYSTEM_ADMIN or scoped roles as SUPERADMIN', () => {
    expect(isVerifiedSuperAdmin(makeSystemAdmin())).toBe(false);
    expect(isVerifiedSuperAdmin(makeOrgStaff())).toBe(false);
    expect(hasOrganizationScope(makeOrgStaff(), 'org-2')).toBe(false);
    expect(hasLocationScope(makeOrgStaff(), 'loc-9', 'org-2')).toBe(false);
  });

  it('blocks SYSTEM_ADMIN from escalating any user to SUPERADMIN', async () => {
    const mockDb = {} as unknown as DatabaseService;
    const mockAudit = {} as unknown as AuditService;
    const identity = new IdentityService(mockDb, mockAudit);

    const ctx: RequestContext = {
      correlationId: 'corr-1',
      actor: makeSystemAdmin(),
    };

    await expect(
      identity.assignRole(ctx, '00000000-0000-0000-0000-000000000099', {
        roleCode: 'SUPERADMIN',
        scopeType: 'GLOBAL',
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it('exposes isSuperAdmin=true on getCurrentProfile only for verified SUPERADMIN', () => {
    const identity = new IdentityService(
      {} as unknown as DatabaseService,
      {} as unknown as AuditService,
    );
    expect(identity.getCurrentProfile(makeSuperAdmin()).isSuperAdmin).toBe(true);
    expect(identity.getCurrentProfile(makeSystemAdmin()).isSuperAdmin).toBe(false);
    expect(identity.getCurrentProfile(makeOrgStaff()).isSuperAdmin).toBe(false);
  });

  it('allows verified GLOBAL SUPERADMIN to replay outbox events while blocking non-global staff', async () => {
    const mockClient = {
      query: jest
        .fn()
        .mockResolvedValueOnce({
          rows: [{ id: 'ev-1', status: 'FAILED', event_type: 'PaymentCaptured' }],
        })
        .mockResolvedValueOnce({
          rows: [{ id: 'ev-1', event_type: 'PaymentCaptured', status: 'PENDING', attempts: 1 }],
        }),
    };
    const mockDb = {
      withTransaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(mockClient)),
    } as unknown as DatabaseService;
    const mockAudit = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
    const mockInventory = {} as unknown as InventoryService;
    const adminService = new AdministrationService(mockDb, mockInventory, mockAudit);

    const res = await adminService.replayOutboxEvent(
      { correlationId: 'corr-2', actor: makeSuperAdmin() },
      'ev-1',
      { reason: 'Recovered downstream worker' },
    );
    expect(res).toMatchObject({ id: 'ev-1', status: 'PENDING' });

    await expect(
      adminService.replayOutboxEvent(
        { correlationId: 'corr-3', actor: makeOrgStaff() },
        'ev-1',
        { reason: 'Unauthorized attempt' },
      ),
    ).rejects.toThrow(ForbiddenError);
  });

  it('sets PostgreSQL RLS session context strictly for verified GLOBAL SUPERADMIN only', async () => {
    const queryCalls: Array<{ sql: string; params?: unknown[] }> = [];
    const mockClient = {
      query: jest.fn(async (sql: string, params?: unknown[]) => {
        queryCalls.push({ sql, params });
        return { rows: [] };
      }),
      release: jest.fn(),
    };

    const configService = { get: jest.fn(() => undefined) } as unknown as ConfigService;
    const dbService = new DatabaseService(configService);
    const fakePool = {
      connect: jest.fn(async () => mockClient),
      end: jest.fn(async () => undefined),
    };
    Object.defineProperty(dbService, 'pool', { value: fakePool });

    try {
      // 1. Verified GLOBAL SUPERADMIN
      await dbService.withActorTransaction(makeSuperAdmin(), async () => 'ok');
      expect(queryCalls).toContainEqual({
        sql: `SELECT set_config('app.bypass_rls', $1, true)`,
        params: ['true'],
      });
      expect(queryCalls).toContainEqual({
        sql: `SELECT set_config('app.is_superadmin', $1, true)`,
        params: ['true'],
      });
      expect(queryCalls).toContainEqual({
        sql: `SELECT set_config('app.current_role', $1, true)`,
        params: ['SUPERADMIN'],
      });

      // 2. Non-GLOBAL SUPERADMIN customer must NOT get RLS bypass or SUPERADMIN role context
      queryCalls.length = 0;
      const nonGlobalSuperCustomer: ActorPrincipal = {
        userId: '00000000-0000-0000-0000-000000000004',
        externalAuthId: 'ext-bad-super',
        email: 'scoped-super@caregrid.bd',
        fullName: 'Unverified Superadmin',
        userType: 'CUSTOMER',
        roles: ['SUPERADMIN'],
        permissions: new Set(),
        scopes: [
          {
            roleCode: 'SUPERADMIN',
            scopeType: 'SELF',
            organizationId: null,
            locationId: null,
          },
        ],
        isGlobalAdmin: false,
      };
      await dbService.withActorTransaction(nonGlobalSuperCustomer, async () => 'ok');
      expect(queryCalls).toContainEqual({
        sql: `SELECT set_config('app.bypass_rls', $1, true)`,
        params: ['false'],
      });
      expect(queryCalls).toContainEqual({
        sql: `SELECT set_config('app.is_superadmin', $1, true)`,
        params: ['false'],
      });
      const roleCall = queryCalls.find((c) => c.sql.includes(`'app.current_role'`));
      expect(roleCall?.params).toEqual(['']);

      // 3. Verified GLOBAL SYSTEM_ADMIN gets SYSTEM_ADMIN role and app.is_superadmin = 'false'
      queryCalls.length = 0;
      await dbService.withActorTransaction(makeSystemAdmin(), async () => 'ok');
      expect(queryCalls).toContainEqual({
        sql: `SELECT set_config('app.is_superadmin', $1, true)`,
        params: ['false'],
      });
      expect(queryCalls).toContainEqual({
        sql: `SELECT set_config('app.current_role', $1, true)`,
        params: ['SYSTEM_ADMIN'],
      });
    } finally {
      await dbService.onModuleDestroy();
    }
  });
});
