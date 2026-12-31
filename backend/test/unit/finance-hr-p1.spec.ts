import type { ActorPrincipal, RequestContext } from '../../src/common/context/request-context';
import {
  ConflictError,
  ForbiddenScopeError,
  ValidationDomainError,
} from '../../src/common/errors/domain.errors';
import type { DatabaseService } from '../../src/infrastructure/database/database.service';
import type { OutboxService } from '../../src/infrastructure/outbox/outbox.service';
import type { AuditService } from '../../src/modules/audit/audit.service';
import { FinanceService } from '../../src/modules/finance/finance.service';
import { HrService } from '../../src/modules/hr/hr.module';
import { PaymentsService } from '../../src/modules/payments/payments.service';
import {
  hasGlobalReportingAccess,
  ReportingService,
} from '../../src/modules/reporting/reporting.module';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const ORG_B = '22222222-2222-4222-8222-222222222222';

const makeSuperAdmin = (): ActorPrincipal => ({
  userId: '00000000-0000-0000-0000-000000000001',
  externalAuthId: 'ext-super',
  email: 'super@caregrid.bd',
  fullName: 'Superadmin',
  userType: 'STAFF',
  roles: ['SUPERADMIN'],
  permissions: new Set(['finance:coa:manage', 'hr:manage', 'payments:refund', 'reporting:read']),
  scopes: [{ roleCode: 'SUPERADMIN', scopeType: 'GLOBAL', organizationId: null, locationId: null }],
  isGlobalAdmin: true,
  isSuperAdmin: true,
});

const makeSystemAdmin = (): ActorPrincipal => ({
  userId: '00000000-0000-0000-0000-000000000002',
  externalAuthId: 'ext-sysadmin',
  email: 'sysadmin@caregrid.bd',
  fullName: 'System Admin',
  userType: 'STAFF',
  roles: ['SYSTEM_ADMIN'],
  permissions: new Set(['reporting:read', 'reporting:finance:read']),
  scopes: [{ roleCode: 'SYSTEM_ADMIN', scopeType: 'GLOBAL', organizationId: null, locationId: null }],
  isGlobalAdmin: true,
  isSuperAdmin: false,
});

const makeOrgStaff = (orgId: string): ActorPrincipal => ({
  userId: '00000000-0000-0000-0000-000000000003',
  externalAuthId: 'ext-org',
  email: 'staff@caregrid.bd',
  fullName: 'Org Staff',
  userType: 'STAFF',
  roles: ['FINANCE_MANAGER'],
  permissions: new Set([
    'finance:coa:manage',
    'hr:manage',
    'hr:payroll:manage',
    'payments:refund',
    'reporting:read',
    'reporting:finance:read',
  ]),
  scopes: [
    { roleCode: 'FINANCE_MANAGER', scopeType: 'ORGANIZATION', organizationId: orgId, locationId: null },
  ],
  isGlobalAdmin: false,
});

const makeUnscopedStaff = (): ActorPrincipal => ({
  userId: '00000000-0000-0000-0000-000000000004',
  externalAuthId: 'ext-unscoped',
  email: 'unscoped@caregrid.bd',
  fullName: 'Unscoped Staff',
  userType: 'STAFF',
  roles: ['STAFF'],
  permissions: new Set(['hr:manage', 'payments:refund', 'reporting:read']),
  scopes: [{ roleCode: 'STAFF', scopeType: 'SELF', organizationId: null, locationId: null }],
  isGlobalAdmin: false,
});

const makeCtx = (actor: ActorPrincipal): RequestContext => ({
  correlationId: 'corr-test',
  actor,
});

describe('FinanceService Phase 1 — Chart of Accounts PATCH/DELETE', () => {
  it('blocks deactivating an account that has posted journal lines with ConflictError (409)', async () => {
    const mockClient = {
      query: jest
        .fn()
        .mockResolvedValueOnce({
          rows: [
            {
              id: 'acc-1',
              account_code: '1010',
              account_name: 'Cash',
              is_system_account: false,
              is_active: true,
            },
          ],
        })
        .mockResolvedValueOnce({ rows: [{ cnt: 3 }] }),
    };
    const mockDb = {
      withActorTransaction: jest.fn(async (_actor, fn) => fn(mockClient)),
    } as unknown as DatabaseService;
    const mockOutbox = { registerHandler: jest.fn() } as unknown as OutboxService;
    const mockAudit = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;

    const service = new FinanceService(mockDb, mockOutbox, mockAudit);

    await expect(service.deactivateAccount(makeCtx(makeOrgStaff(ORG_A)), 'acc-1')).rejects.toThrow(
      ConflictError,
    );
  });

  it('soft-deactivates an unused non-system account and records audit log', async () => {
    const mockClient = {
      query: jest
        .fn()
        .mockResolvedValueOnce({
          rows: [
            {
              id: 'acc-2',
              account_code: '5999',
              account_name: 'Misc Expense',
              is_system_account: false,
              is_active: true,
            },
          ],
        })
        .mockResolvedValueOnce({ rows: [{ cnt: 0 }] })
        .mockResolvedValueOnce({
          rows: [{ id: 'acc-2', account_code: '5999', is_active: false }],
        }),
    };
    const mockDb = {
      withActorTransaction: jest.fn(async (_actor, fn) => fn(mockClient)),
    } as unknown as DatabaseService;
    const mockOutbox = { registerHandler: jest.fn() } as unknown as OutboxService;
    const mockAudit = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;

    const service = new FinanceService(mockDb, mockOutbox, mockAudit);
    const res = await service.deactivateAccount(makeCtx(makeOrgStaff(ORG_A)), 'acc-2');

    expect(res).toMatchObject({ id: 'acc-2', is_active: false });
    expect(mockAudit.record).toHaveBeenCalledTimes(1);
  });

  it('rejects self-parenting on updateAccount', async () => {
    const mockClient = {
      query: jest.fn().mockResolvedValueOnce({
        rows: [
          {
            id: 'acc-3',
            account_code: '1200',
            account_name: 'Bank',
            account_type: 'ASSET',
            normal_balance: 'DEBIT',
            parent_account_id: null,
            is_system_account: false,
            is_active: true,
          },
        ],
      }),
    };
    const mockDb = {
      withActorTransaction: jest.fn(async (_actor, fn) => fn(mockClient)),
    } as unknown as DatabaseService;
    const mockOutbox = { registerHandler: jest.fn() } as unknown as OutboxService;
    const mockAudit = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;

    const service = new FinanceService(mockDb, mockOutbox, mockAudit);
    await expect(
      service.updateAccount(makeCtx(makeOrgStaff(ORG_A)), 'acc-3', { parentAccountId: 'acc-3' }),
    ).rejects.toThrow(ValidationDomainError);
  });
});

describe('HrService Phase 1 — CRUD & Organization Scoping', () => {
  it('scopes listEmployees, listLeaveRequests, and listPayrollRuns by org and fails closed when unscoped', async () => {
    const queryMock = jest.fn().mockResolvedValue({ rows: [{ id: 'row-1' }] });
    const mockDb = { query: queryMock } as unknown as DatabaseService;
    const mockAudit = { record: jest.fn() } as unknown as AuditService;
    const service = new HrService(mockDb, mockAudit);

    // Unscoped non-superadmin fails closed without querying DB
    expect(await service.listEmployees(makeUnscopedStaff())).toEqual([]);
    expect(await service.listLeaveRequests(makeUnscopedStaff())).toEqual([]);
    expect(await service.listPayrollRuns(makeUnscopedStaff())).toEqual([]);
    expect(queryMock).not.toHaveBeenCalled();

    // Org-scoped staff passes orgIds filter
    await service.listEmployees(makeOrgStaff(ORG_A));
    expect(queryMock).toHaveBeenLastCalledWith(expect.stringContaining('e.organization_id = ANY($1::uuid[])'), [
      [ORG_A],
    ]);

    await service.listLeaveRequests(makeOrgStaff(ORG_A));
    expect(queryMock).toHaveBeenLastCalledWith(expect.stringContaining('e.organization_id = ANY($1::uuid[])'), [
      [ORG_A],
    ]);

    await service.listPayrollRuns(makeOrgStaff(ORG_A));
    expect(queryMock).toHaveBeenLastCalledWith(expect.stringContaining('organization_id = ANY($1::uuid[])'), [
      [ORG_A],
    ]);

    // Verified GLOBAL SUPERADMIN runs global query without org filter
    await service.listEmployees(makeSuperAdmin());
    expect(queryMock.mock.calls[queryMock.mock.calls.length - 1]![1]).toBeUndefined();
  });

  it('blocks deactivating a department with active employees (409) and enforces org scope on employees', async () => {
    const mockClient = {
      query: jest
        .fn()
        .mockResolvedValueOnce({
          rows: [{ id: 'dept-1', organization_id: ORG_A, code: 'OPS', name: 'Ops', is_active: true }],
        })
        .mockResolvedValueOnce({ rows: [{ cnt: 2 }] }),
    };
    const mockDb = {
      withActorTransaction: jest.fn(async (_actor, fn) => fn(mockClient)),
    } as unknown as DatabaseService;
    const mockAudit = { record: jest.fn() } as unknown as AuditService;
    const service = new HrService(mockDb, mockAudit);

    await expect(service.deactivateDepartment(makeCtx(makeOrgStaff(ORG_A)), 'dept-1')).rejects.toThrow(
      ConflictError,
    );

    // Cross-org employee deactivation must fail with ForbiddenScopeError
    const crossOrgClient = {
      query: jest.fn().mockResolvedValueOnce({
        rows: [{ id: 'emp-1', organization_id: ORG_B, full_name: 'Other Org Emp', employment_status: 'ACTIVE' }],
      }),
    };
    const crossOrgDb = {
      withActorTransaction: jest.fn(async (_actor, fn) => fn(crossOrgClient)),
    } as unknown as DatabaseService;
    const crossOrgService = new HrService(crossOrgDb, mockAudit);

    await expect(
      crossOrgService.deactivateEmployee(makeCtx(makeOrgStaff(ORG_A)), 'emp-1'),
    ).rejects.toThrow(ForbiddenScopeError);
  });

  it('blocks deactivating a leave type with pending leave requests (409)', async () => {
    const mockClient = {
      query: jest
        .fn()
        .mockResolvedValueOnce({
          rows: [{ id: 'lt-1', code: 'ANNUAL', name: 'Annual', is_active: true }],
        })
        .mockResolvedValueOnce({ rows: [{ cnt: 1 }] }),
    };
    const mockDb = {
      withActorTransaction: jest.fn(async (_actor, fn) => fn(mockClient)),
    } as unknown as DatabaseService;
    const mockAudit = { record: jest.fn() } as unknown as AuditService;
    const service = new HrService(mockDb, mockAudit);

    await expect(service.deactivateLeaveType(makeCtx(makeOrgStaff(ORG_A)), 'lt-1')).rejects.toThrow(
      ConflictError,
    );
  });
});

describe('PaymentsService Phase 1 — listRefunds Org Scoping', () => {
  it('scopes listRefunds by collecting_organization_id, fails closed if unscoped, and allows GLOBAL SUPERADMIN', async () => {
    const queryMock = jest.fn().mockResolvedValue({ rows: [{ id: 'ref-1' }] });
    const mockDb = { query: queryMock } as unknown as DatabaseService;
    const mockOutbox = {} as unknown as OutboxService;
    const mockAudit = {} as unknown as AuditService;
    const service = new PaymentsService(mockDb, mockOutbox, mockAudit);

    expect(await service.listRefunds(makeUnscopedStaff())).toEqual([]);
    expect(queryMock).not.toHaveBeenCalled();

    await service.listRefunds(makeOrgStaff(ORG_A));
    expect(queryMock).toHaveBeenLastCalledWith(
      expect.stringContaining('pi.collecting_organization_id = ANY($1::uuid[])'),
      [[ORG_A]],
    );

    await service.listRefunds(makeSuperAdmin());
    expect(queryMock.mock.calls[queryMock.mock.calls.length - 1]![1]).toBeUndefined();
  });
});

describe('ReportingService Phase 1 — Org Scoping Across All 5 Reports', () => {
  it('grants global reporting access only to verified GLOBAL SUPERADMIN and SYSTEM_ADMIN', () => {
    expect(hasGlobalReportingAccess(makeSuperAdmin())).toBe(true);
    expect(hasGlobalReportingAccess(makeSystemAdmin())).toBe(true);
    expect(hasGlobalReportingAccess(makeOrgStaff(ORG_A))).toBe(false);
    expect(hasGlobalReportingAccess(makeUnscopedStaff())).toBe(false);
  });

  it('scopes all 5 reports to authorized orgIds and fails closed when unscoped', async () => {
    const queryMock = jest.fn().mockResolvedValue({ rows: [{ total_orders: 5 }] });
    const mockDb = { query: queryMock } as unknown as DatabaseService;
    const service = new ReportingService(mockDb);

    // Unscoped actor fails closed for all 5 reports
    const salesEmpty = await service.getSalesSummary(makeUnscopedStaff());
    expect(salesEmpty).toMatchObject({ currency: 'BDT', total_orders: 0, gross_order_value_bdt: '0.00' });
    expect(
      await service.getInventoryValuation(makeUnscopedStaff(), { page: 1, limit: 20, sortOrder: 'desc' }),
    ).toEqual([]);
    expect(await service.getExpiringStock(makeUnscopedStaff(), 90)).toEqual([]);
    expect(await service.getAccountsPayableSummary(makeUnscopedStaff())).toEqual([]);
    expect(await service.getDeliveryPerformance(makeUnscopedStaff())).toEqual([]);
    expect(queryMock).not.toHaveBeenCalled();

    // Org-scoped actor passes orgIds to all 5 reports
    await service.getSalesSummary(makeOrgStaff(ORG_A));
    expect(queryMock).toHaveBeenLastCalledWith(expect.stringContaining('ANY($1::uuid[])'), [[ORG_A]]);

    await service.getInventoryValuation(makeOrgStaff(ORG_A), { page: 1, limit: 20, sortOrder: 'desc' });
    expect(queryMock).toHaveBeenLastCalledWith(expect.stringContaining('ANY($3::uuid[])'), [
      20,
      0,
      [ORG_A],
    ]);

    await service.getExpiringStock(makeOrgStaff(ORG_A), 60);
    expect(queryMock).toHaveBeenLastCalledWith(expect.stringContaining('ANY($3::uuid[])'), [
      60,
      50,
      [ORG_A],
    ]);

    await service.getAccountsPayableSummary(makeOrgStaff(ORG_A));
    expect(queryMock).toHaveBeenLastCalledWith(expect.stringContaining('ANY($1::uuid[])'), [[ORG_A]]);

    await service.getDeliveryPerformance(makeOrgStaff(ORG_A));
    expect(queryMock).toHaveBeenLastCalledWith(expect.stringContaining('ANY($1::uuid[])'), [[ORG_A]]);

    // Global SYSTEM_ADMIN runs unscoped query
    await service.getDeliveryPerformance(makeSystemAdmin());
    expect(queryMock.mock.calls[queryMock.mock.calls.length - 1]![1]).toBeUndefined();
  });
});
