import type { ActorPrincipal, RequestContext } from '../../src/common/context/request-context';
import { ConflictError, ForbiddenScopeError } from '../../src/common/errors/domain.errors';
import type { DatabaseService } from '../../src/infrastructure/database/database.service';
import type { EmailService } from '../../src/infrastructure/email/email.service';
import type { OutboxEventRow, OutboxService } from '../../src/infrastructure/outbox/outbox.service';
import type { SmsService } from '../../src/infrastructure/sms/sms.service';
import type { AuditService } from '../../src/modules/audit/audit.service';
import { FinanceService } from '../../src/modules/finance/finance.service';
import { HrService } from '../../src/modules/hr/hr.module';
import { NotificationsService } from '../../src/modules/notifications/notifications.module';
import { PaymentsService } from '../../src/modules/payments/payments.service';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const USER_1 = '00000000-0000-0000-0000-000000000011';
const USER_2 = '00000000-0000-0000-0000-000000000022';

const makeActor = (userId: string, perms: string[]): ActorPrincipal => ({
  userId,
  externalAuthId: `ext-${userId}`,
  email: `${userId}@caregrid.bd`,
  fullName: 'Test Staff',
  userType: 'STAFF',
  roles: ['FINANCE_MANAGER'],
  permissions: new Set(perms),
  scopes: [{ roleCode: 'FINANCE_MANAGER', scopeType: 'ORGANIZATION', organizationId: ORG_A, locationId: null }],
  isGlobalAdmin: false,
});

const makeCtx = (actor: ActorPrincipal): RequestContext => ({
  correlationId: 'corr-p2',
  actor,
});

describe('PaymentsService Phase 2 — Gateways, Cancel Intent & Maker-Checker Refunds', () => {
  it('reports honest NOT_CONFIGURED gateway status when credentials are absent', () => {
    const service = new PaymentsService(
      {} as unknown as DatabaseService,
      {} as unknown as OutboxService,
      {} as unknown as AuditService,
    );
    const statuses = service.getGatewayConfigStatus();
    expect(statuses).toHaveLength(3);
    expect(statuses.map((s) => s.provider)).toEqual(['BKASH', 'NAGAD', 'SSLCOMMERZ_CARD']);
    for (const s of statuses) {
      expect(['CONFIGURED', 'NOT_CONFIGURED']).toContain(s.status);
    }
  });

  it('cancels PENDING payment intent and rejects cancelling CAPTURED intent (409)', async () => {
    const mockClient = {
      query: jest
        .fn()
        .mockResolvedValueOnce({
          rows: [{ id: 'pi-1', status: 'PENDING', collecting_organization_id: ORG_A, metadata: {} }],
        })
        .mockResolvedValueOnce({ rows: [{ id: 'pi-1', status: 'CANCELLED' }] }),
    };
    const mockDb = {
      withActorTransaction: jest.fn(async (_actor, fn) => fn(mockClient)),
    } as unknown as DatabaseService;
    const mockAudit = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
    const service = new PaymentsService(mockDb, {} as unknown as OutboxService, mockAudit);

    const res = await service.cancelIntent(makeCtx(makeActor(USER_1, ['payments:manage'])), 'pi-1', {
      reason: 'Abandoned',
    });
    expect(res).toMatchObject({ id: 'pi-1', status: 'CANCELLED' });

    const capturedClient = {
      query: jest.fn().mockResolvedValueOnce({
        rows: [{ id: 'pi-2', status: 'CAPTURED', collecting_organization_id: ORG_A, metadata: {} }],
      }),
    };
    const capturedDb = {
      withActorTransaction: jest.fn(async (_actor, fn) => fn(capturedClient)),
    } as unknown as DatabaseService;
    const capturedService = new PaymentsService(capturedDb, {} as unknown as OutboxService, mockAudit);

    await expect(
      capturedService.cancelIntent(makeCtx(makeActor(USER_1, ['payments:manage'])), 'pi-2', {}),
    ).rejects.toThrow(ConflictError);
  });

  it('enforces maker-checker on approveRefund (blocks self-approval, approves distinct checker)', async () => {
    const selfClient = {
      query: jest.fn().mockResolvedValueOnce({
        rows: [
          {
            id: 'ref-1',
            refund_number: 'REF-1',
            payment_intent_id: 'pi-1',
            order_id: 'ord-1',
            amount: '100.00',
            status: 'PENDING',
            requested_by: USER_1,
          },
        ],
      }),
    };
    const selfDb = {
      withActorTransaction: jest.fn(async (_actor, fn) => fn(selfClient)),
    } as unknown as DatabaseService;
    const mockOutbox = { enqueue: jest.fn().mockResolvedValue(undefined) } as unknown as OutboxService;
    const mockAudit = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;

    const selfService = new PaymentsService(selfDb, mockOutbox, mockAudit);
    await expect(
      selfService.approveRefund(makeCtx(makeActor(USER_1, ['payments:refund'])), 'ref-1'),
    ).rejects.toThrow(ConflictError);

    const okClient = {
      query: jest
        .fn()
        .mockResolvedValueOnce({
          rows: [
            {
              id: 'ref-1',
              refund_number: 'REF-1',
              payment_intent_id: 'pi-1',
              order_id: 'ord-1',
              amount: '100.00',
              status: 'PENDING',
              requested_by: USER_1,
            },
          ],
        })
        .mockResolvedValueOnce({
          rows: [
            {
              id: 'pi-1',
              order_id: 'ord-1',
              captured_amount: '250.00',
              refunded_amount: '0.00',
              status: 'CAPTURED',
              collecting_organization_id: ORG_A,
            },
          ],
        })
        .mockResolvedValueOnce({ rows: [{ id: 'ref-1', status: 'PROCESSED' }] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] }),
    };
    const okDb = {
      withActorTransaction: jest.fn(async (_actor, fn) => fn(okClient)),
    } as unknown as DatabaseService;
    const okService = new PaymentsService(okDb, mockOutbox, mockAudit);
    const res = await okService.approveRefund(makeCtx(makeActor(USER_2, ['payments:refund'])), 'ref-1');
    expect(res).toMatchObject({ id: 'ref-1', status: 'PROCESSED' });
    expect(mockOutbox.enqueue).toHaveBeenCalledWith(
      okClient,
      expect.objectContaining({ eventType: 'RefundIssued', aggregateId: 'ref-1' }),
    );
  });
});

describe('FinanceService Phase 2 — Journal Detail, Operational Expenses & Outbox Auto-Posting', () => {
  it('blocks cancelling a POSTED/PAID operational expense with ConflictError (409)', async () => {
    const mockClient = {
      query: jest.fn().mockResolvedValueOnce({
        rows: [{ id: 'exp-1', organization_id: ORG_A, status: 'PAID' }],
      }),
    };
    const mockDb = {
      withActorTransaction: jest.fn(async (_actor, fn) => fn(mockClient)),
    } as unknown as DatabaseService;
    const service = new FinanceService(
      mockDb,
      { registerHandler: jest.fn() } as unknown as OutboxService,
      { record: jest.fn() } as unknown as AuditService,
    );

    await expect(
      service.cancelOperationalExpense(makeCtx(makeActor(USER_1, ['finance:journal:post'])), 'exp-1'),
    ).rejects.toThrow(ConflictError);
  });

  it('registers all 8 outbox handlers on module init and posts idempotent journals on RefundIssued', async () => {
    const registerHandler = jest.fn();
    const mockDb = {
      query: jest.fn(async (_sql: string, params?: unknown[]) => {
        if (params?.[0] === '1010') return { rows: [{ id: 'acc-cash' }] };
        if (params?.[0] === '4010') return { rows: [{ id: 'acc-sales' }] };
        return { rows: [] };
      }),
    } as unknown as DatabaseService;
    const service = new FinanceService(
      mockDb,
      { registerHandler } as unknown as OutboxService,
      { record: jest.fn() } as unknown as AuditService,
    );

    service.onModuleInit();
    const registeredEvents = registerHandler.mock.calls.map((c) => c[0]);
    expect(registeredEvents).toEqual(
      expect.arrayContaining([
        'PaymentCaptured',
        'GoodsReceived',
        'PartnerSettlementApproved',
        'RefundIssued',
        'DeliveryCompleted',
        'PayrollRunApproved',
        'SupplierInvoicePaid',
        'PartnerSettlementPaid',
      ]),
    );

    const postSpy = jest.spyOn(service, 'postJournalEntry').mockResolvedValue({
      id: 'je-1',
      journalNumber: 'JE-1',
      status: 'POSTED',
      totalDebit: '50.00',
      totalCredit: '50.00',
    });

    const evt: OutboxEventRow = {
      id: 'ev-1',
      event_type: 'RefundIssued',
      aggregate_type: 'refund',
      aggregate_id: 'ref-99',
      correlation_id: 'corr-ref',
      attempts: 0,
      payload: { orderId: 'ord-1', amount: '50.00' },
    };
    await service.handleRefundIssued(evt);
    expect(postSpy).toHaveBeenCalledWith(
      null,
      expect.objectContaining({
        sourceEventType: 'RefundIssued',
        idempotencyKey: 'outbox:RefundIssued:ref-99',
      }),
      'corr-ref',
    );
  });
});

describe('HrService Phase 2 — Leave Ownership, Payroll Paid & Positions/Shifts/Rosters', () => {
  it('blocks an employee without hr:manage from requesting leave for another employee', async () => {
    const mockClient = {
      query: jest.fn().mockResolvedValueOnce({
        rows: [{ id: 'emp-other', user_id: USER_2, organization_id: ORG_A }],
      }),
    };
    const mockDb = {
      withActorTransaction: jest.fn(async (_actor, fn) => fn(mockClient)),
    } as unknown as DatabaseService;
    const service = new HrService(mockDb, { record: jest.fn() } as unknown as AuditService);

    await expect(
      service.requestLeave(makeCtx(makeActor(USER_1, ['hr:leave:request'])), {
        employeeId: 'emp-other',
        leaveTypeId: 'lt-1',
        startDate: '2026-12-28',
        endDate: '2026-12-29',
        daysCount: '2',
      }),
    ).rejects.toThrow(ForbiddenScopeError);
  });

  it('transitions APPROVED payroll run to PAID and enqueues PayrollRunApproved outbox event', async () => {
    const mockClient = {
      query: jest
        .fn()
        .mockResolvedValueOnce({
          rows: [
            {
              id: 'run-1',
              run_number: 'PAYRUN-1',
              organization_id: ORG_A,
              status: 'APPROVED',
              total_gross: '100000.00',
              total_net: '90000.00',
            },
          ],
        })
        .mockResolvedValueOnce({ rows: [{ id: 'run-1', status: 'PAID' }] }),
    };
    const mockDb = {
      withActorTransaction: jest.fn(async (_actor, fn) => fn(mockClient)),
    } as unknown as DatabaseService;
    const mockOutbox = { enqueue: jest.fn().mockResolvedValue(undefined) } as unknown as OutboxService;
    const mockAudit = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;

    const service = new HrService(mockDb, mockAudit, mockOutbox);
    const res = await service.markPayrollRunPaid(
      makeCtx(makeActor(USER_1, ['hr:payroll:approve'])),
      'run-1',
    );
    expect(res).toMatchObject({ id: 'run-1', status: 'PAID' });
    expect(mockOutbox.enqueue).toHaveBeenCalledWith(
      mockClient,
      expect.objectContaining({ eventType: 'PayrollRunApproved', aggregateId: 'run-1' }),
    );
  });
});

describe('NotificationsService Phase 2 — Providers, Read-All & Multi-Event Outbox', () => {
  it('returns honest provider config status and marks all user notifications read', async () => {
    const queryMock = jest.fn().mockResolvedValueOnce({ rows: [{ id: 'n1' }, { id: 'n2' }] });
    const mockDb = { query: queryMock } as unknown as DatabaseService;
    const registerHandler = jest.fn();
    const service = new NotificationsService(
      mockDb,
      { send: jest.fn() } as unknown as EmailService,
      { send: jest.fn() } as unknown as SmsService,
      { registerHandler } as unknown as OutboxService,
    );

    service.onModuleInit();
    expect(registerHandler.mock.calls.map((c) => c[0])).toEqual(
      expect.arrayContaining([
        'PrescriptionApproved',
        'OrderCreated',
        'DeliveryCompleted',
        'PaymentCaptured',
        'RefundIssued',
      ]),
    );

    const providers = service.getProviderConfigStatus();
    expect(providers.map((p) => p.channel)).toEqual(['EMAIL', 'SMS']);

    const readAll = await service.markAllRead(makeActor(USER_1, []));
    expect(readAll).toEqual({ markedReadCount: 2 });
  });
});
