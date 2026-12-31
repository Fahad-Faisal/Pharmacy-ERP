import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import {
  isVerifiedSuperAdmin,
  type ActorPrincipal,
  type RequestContext,
} from '../../common/context/request-context';
import {
  ConflictError,
  DomainError,
  ForbiddenScopeError,
  LedgerImbalanceError,
  NotFoundError,
  ValidationDomainError,
} from '../../common/errors/domain.errors';
import { Money, sumMoney } from '../../common/money/money';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { OutboxEventRow, OutboxService } from '../../infrastructure/outbox/outbox.service';
import { AuditService } from '../audit/audit.service';
import {
  CreateAccountDto,
  CreateFiscalPeriodDto,
  CreateOperationalExpenseDto,
  PostJournalEntryDto,
  ReverseJournalDto,
  UpdateAccountDto,
  UpdateOperationalExpenseDto,
} from './dto/finance.dto';

@Injectable()
export class FinanceService implements OnModuleInit {
  private readonly logger = new Logger(FinanceService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.outbox.registerHandler('PaymentCaptured', (evt) => this.handlePaymentCaptured(evt));
    this.outbox.registerHandler('GoodsReceived', (evt) => this.handleGoodsReceived(evt));
    this.outbox.registerHandler('PartnerSettlementApproved', (evt) =>
      this.handlePartnerSettlementApproved(evt),
    );
    this.outbox.registerHandler('RefundIssued', (evt) => this.handleRefundIssued(evt));
    this.outbox.registerHandler('DeliveryCompleted', (evt) => this.handleDeliveryCompleted(evt));
    this.outbox.registerHandler('PayrollRunApproved', (evt) => this.handlePayrollRunApproved(evt));
    this.outbox.registerHandler('SupplierInvoicePaid', (evt) =>
      this.handleSupplierInvoicePaid(evt),
    );
    this.outbox.registerHandler('PartnerSettlementPaid', (evt) =>
      this.handlePartnerSettlementPaid(evt),
    );
  }

  async createAccount(ctx: RequestContext, dto: CreateAccountDto) {
    const res = await this.db.query(
      `INSERT INTO chart_of_accounts (account_code, account_name, account_type, normal_balance, parent_account_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [
        dto.accountCode,
        dto.accountName,
        dto.accountType,
        dto.normalBalance,
        dto.parentAccountId ?? null,
      ],
    );
    return res.rows[0];
  }

  async listAccounts() {
    const res = await this.db.query(`SELECT * FROM chart_of_accounts ORDER BY account_code ASC`);
    return res.rows;
  }

  async updateAccount(ctx: RequestContext, accountId: string, dto: UpdateAccountDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        account_code: string;
        account_name: string;
        account_type: string;
        normal_balance: string;
        parent_account_id: string | null;
        is_system_account: boolean;
        is_active: boolean;
      }>(`SELECT * FROM chart_of_accounts WHERE id = $1 FOR UPDATE`, [accountId]);
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('ChartOfAccount', accountId);
      }
      const existing = existingRes.rows[0]!;

      if (dto.parentAccountId === accountId) {
        throw new ValidationDomainError('An account cannot be its own parent');
      }

      if (dto.isActive === false) {
        if (existing.is_system_account) {
          throw new ConflictError('System accounts cannot be deactivated');
        }
        const postedCheck = await client.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt
           FROM journal_lines jl
           JOIN journal_entries je ON je.id = jl.journal_entry_id
           WHERE jl.account_id = $1 AND je.status IN ('POSTED', 'REVERSED')`,
          [accountId],
        );
        if ((postedCheck.rows[0]?.cnt ?? 0) > 0) {
          throw new ConflictError(
            'Cannot deactivate account with posted journal lines',
          );
        }
      }

      const nextName = dto.accountName ?? existing.account_name;
      const nextType = dto.accountType ?? existing.account_type;
      const nextNormalBalance = dto.normalBalance ?? existing.normal_balance;
      const nextParentId =
        dto.parentAccountId !== undefined ? dto.parentAccountId : existing.parent_account_id;
      const nextIsActive = dto.isActive !== undefined ? dto.isActive : existing.is_active;

      const updated = await client.query(
        `UPDATE chart_of_accounts
         SET account_name = $2,
             account_type = $3,
             normal_balance = $4,
             parent_account_id = $5,
             is_active = $6
         WHERE id = $1
         RETURNING *`,
        [accountId, nextName, nextType, nextNormalBalance, nextParentId, nextIsActive],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'COA_ACCOUNT_UPDATED',
          resourceType: 'chart_of_account',
          resourceId: accountId,
          correlationId: ctx.correlationId,
          beforeState: existing,
          afterState: updated.rows[0],
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async deactivateAccount(ctx: RequestContext, accountId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        account_code: string;
        account_name: string;
        is_system_account: boolean;
        is_active: boolean;
      }>(`SELECT * FROM chart_of_accounts WHERE id = $1 FOR UPDATE`, [accountId]);
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('ChartOfAccount', accountId);
      }
      const existing = existingRes.rows[0]!;

      if (existing.is_system_account) {
        throw new ConflictError('System accounts cannot be deactivated');
      }

      const postedCheck = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt
         FROM journal_lines jl
         JOIN journal_entries je ON je.id = jl.journal_entry_id
         WHERE jl.account_id = $1 AND je.status IN ('POSTED', 'REVERSED')`,
        [accountId],
      );
      if ((postedCheck.rows[0]?.cnt ?? 0) > 0) {
        throw new ConflictError(
          'Cannot deactivate account because posted journal lines reference it',
        );
      }

      const updated = await client.query(
        `UPDATE chart_of_accounts
         SET is_active = FALSE
         WHERE id = $1
         RETURNING *`,
        [accountId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'COA_ACCOUNT_DEACTIVATED',
          resourceType: 'chart_of_account',
          resourceId: accountId,
          correlationId: ctx.correlationId,
          beforeState: existing,
          afterState: updated.rows[0],
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async createFiscalPeriod(ctx: RequestContext, dto: CreateFiscalPeriodDto) {
    const res = await this.db.query(
      `INSERT INTO fiscal_periods (period_code, start_date, end_date, status)
       VALUES ($1, $2::date, $3::date, 'OPEN') RETURNING *`,
      [dto.periodCode, dto.startDate, dto.endDate],
    );
    return res.rows[0];
  }

  async closeFiscalPeriod(ctx: RequestContext, periodId: string) {
    const res = await this.db.query(
      `UPDATE fiscal_periods SET status = 'CLOSED', closed_by = $2, closed_at = NOW()
       WHERE id = $1 AND status = 'OPEN' RETURNING *`,
      [periodId, ctx.actor.userId],
    );
    if (res.rows.length === 0) throw new ConflictError('Fiscal period not found or already closed');
    return res.rows[0];
  }

  /**
   * Posts a balanced double-entry journal entry inside a transaction.
   * Enforces:
   * - Open fiscal period covering entryDate
   * - Exact debit == credit balance > 0
   * - Idempotent posting via idempotency_key
   */
  async postJournalEntry(
    actorUserId: string | null,
    dto: PostJournalEntryDto,
    correlationId?: string,
  ) {
    const debits = dto.lines.map((l) => Money.of(l.debitAmount).roundMoney());
    const credits = dto.lines.map((l) => Money.of(l.creditAmount).roundMoney());
    const totalDebit = sumMoney(debits);
    const totalCredit = sumMoney(credits);

    if (!totalDebit.isPositive() || !totalDebit.equals(totalCredit)) {
      throw new LedgerImbalanceError(totalDebit.toFixed2(), totalCredit.toFixed2());
    }

    for (const l of dto.lines) {
      const d = Money.of(l.debitAmount);
      const c = Money.of(l.creditAmount);
      if ((d.isPositive() && c.isPositive()) || (!d.isPositive() && !c.isPositive())) {
        throw new ValidationDomainError(
          'Each journal line must have either a positive debit OR a positive credit',
        );
      }
    }

    return this.db.withTransaction(async (client) => {
      if (dto.idempotencyKey) {
        const existing = await client.query<{ id: string; journal_number: string; status: string }>(
          `SELECT id, journal_number, status FROM journal_entries WHERE idempotency_key = $1`,
          [dto.idempotencyKey],
        );
        if (existing.rows.length > 0) {
          return { ...existing.rows[0], idempotentReplay: true };
        }
      }

      const periodRes = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM fiscal_periods
         WHERE $1::date BETWEEN start_date AND end_date
         LIMIT 1`,
        [dto.entryDate],
      );
      if (periodRes.rows.length === 0) {
        throw new DomainError(
          'FISCAL_PERIOD_CLOSED',
          `No fiscal period defined covering date ${dto.entryDate}`,
          422,
        );
      }
      if (periodRes.rows[0]!.status !== 'OPEN') {
        throw new DomainError(
          'FISCAL_PERIOD_CLOSED',
          `Fiscal period is ${periodRes.rows[0]!.status}; cannot post journal`,
          422,
        );
      }

      const journalNumber = `JE-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const jeRes = await client.query<{ id: string }>(
        `INSERT INTO journal_entries (
           journal_number, fiscal_period_id, entry_date, description,
           source_event_type, source_reference_id, idempotency_key,
           status, created_by, posted_by, posted_at
         ) VALUES ($1, $2, $3::date, $4, $5, $6, $7, 'DRAFT', $8, $8, NOW())
         RETURNING id`,
        [
          journalNumber,
          periodRes.rows[0]!.id,
          dto.entryDate,
          dto.description,
          dto.sourceEventType ?? null,
          dto.sourceReferenceId ?? null,
          dto.idempotencyKey ?? null,
          actorUserId,
        ],
      );
      const journalId = jeRes.rows[0]!.id;

      for (let i = 0; i < dto.lines.length; i++) {
        const line = dto.lines[i]!;
        await client.query(
          `INSERT INTO journal_lines (
             journal_entry_id, line_number, account_id, organization_id, location_id,
             debit_amount, credit_amount, description
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            journalId,
            i + 1,
            line.accountId,
            line.organizationId ?? null,
            line.locationId ?? null,
            Money.of(line.debitAmount).toFixed2(),
            Money.of(line.creditAmount).toFixed2(),
            line.description ?? null,
          ],
        );
      }

      // Transition to POSTED after all lines are inserted (immutable from here onward)
      await client.query(`UPDATE journal_entries SET status = 'POSTED' WHERE id = $1`, [journalId]);

      await this.outbox.enqueue(client, {
        eventType: 'JournalPosted',
        aggregateType: 'journal_entry',
        aggregateId: journalId,
        correlationId,
        payload: { journalId, journalNumber, totalAmount: totalDebit.toFixed2(), currency: 'BDT' },
      });

      await this.audit.record(
        {
          actorUserId: actorUserId ?? undefined,
          action: 'JOURNAL_POSTED',
          resourceType: 'journal_entry',
          resourceId: journalId,
          correlationId,
          afterState: { journalNumber, totalDebit: totalDebit.toFixed2() },
        },
        client,
      );

      return {
        id: journalId,
        journalNumber,
        status: 'POSTED',
        totalDebit: totalDebit.toFixed2(),
        totalCredit: totalCredit.toFixed2(),
      };
    });
  }

  async reverseJournalEntry(ctx: RequestContext, journalId: string, dto: ReverseJournalDto) {
    return this.db.withTransaction(async (client) => {
      const origRes = await client.query<{
        id: string;
        journal_number: string;
        fiscal_period_id: string;
        entry_date: string;
        status: string;
      }>(`SELECT * FROM journal_entries WHERE id = $1 FOR UPDATE`, [journalId]);
      if (origRes.rows.length === 0) throw new NotFoundError('JournalEntry', journalId);
      const orig = origRes.rows[0]!;
      if (orig.status !== 'POSTED') {
        throw new ConflictError(`Only POSTED journals can be reversed (current: ${orig.status})`);
      }

      const linesRes = await client.query<{
        account_id: string;
        organization_id: string | null;
        location_id: string | null;
        debit_amount: string;
        credit_amount: string;
        description: string | null;
      }>(`SELECT * FROM journal_lines WHERE journal_entry_id = $1 ORDER BY line_number ASC`, [
        journalId,
      ]);

      const revNumber = `REV-${orig.journal_number}`;
      const today = new Date().toISOString().slice(0, 10);
      const revJe = await client.query<{ id: string }>(
        `INSERT INTO journal_entries (
           journal_number, fiscal_period_id, entry_date, description,
           source_event_type, source_reference_id, status, created_by, posted_by, posted_at
         ) VALUES ($1, $2, $3::date, $4, 'JOURNAL_REVERSAL', $5, 'DRAFT', $6, $6, NOW())
         RETURNING id`,
        [
          revNumber,
          orig.fiscal_period_id,
          today,
          `Reversal of ${orig.journal_number}: ${dto.reason}`,
          orig.id,
          ctx.actor.userId,
        ],
      );
      const revId = revJe.rows[0]!.id;

      for (let i = 0; i < linesRes.rows.length; i++) {
        const l = linesRes.rows[i]!;
        await client.query(
          `INSERT INTO journal_lines (
             journal_entry_id, line_number, account_id, organization_id, location_id,
             debit_amount, credit_amount, description
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            revId,
            i + 1,
            l.account_id,
            l.organization_id,
            l.location_id,
            l.credit_amount, // swapped
            l.debit_amount, // swapped
            `Reversal: ${l.description ?? ''}`,
          ],
        );
      }

      await client.query(`UPDATE journal_entries SET status = 'POSTED' WHERE id = $1`, [revId]);
      await client.query(
        `UPDATE journal_entries SET status = 'REVERSED', reversed_by_journal_id = $2 WHERE id = $1`,
        [journalId, revId],
      );

      return {
        originalJournalId: journalId,
        reversalJournalId: revId,
        reversalJournalNumber: revNumber,
      };
    });
  }

  async listFiscalPeriods() {
    const res = await this.db.query(
      `SELECT id, period_code, start_date, end_date, status, closed_at, created_at
       FROM fiscal_periods
       ORDER BY start_date DESC
       LIMIT 100`,
    );
    return res.rows;
  }

  async listJournals() {
    const res = await this.db.query(
      `SELECT je.id, je.journal_number, je.entry_date, je.description, je.source_event_type,
              je.status, je.currency, je.posted_at, je.created_at,
              COALESCE(SUM(jl.debit_amount), 0)::numeric(18,2)::text AS total_debit,
              COALESCE(SUM(jl.credit_amount), 0)::numeric(18,2)::text AS total_credit
       FROM journal_entries je
       LEFT JOIN journal_lines jl ON jl.journal_entry_id = je.id
       GROUP BY je.id
       ORDER BY je.created_at DESC
       LIMIT 100`,
    );
    return res.rows;
  }

  async getJournalById(journalId: string) {
    const headerRes = await this.db.query(
      `SELECT je.id, je.journal_number, je.fiscal_period_id, je.entry_date, je.description,
              je.source_event_type, je.source_reference_id, je.status, je.reversed_by_journal_id,
              je.currency, je.posted_at, je.created_at,
              fp.period_code
       FROM journal_entries je
       LEFT JOIN fiscal_periods fp ON fp.id = je.fiscal_period_id
       WHERE je.id = $1`,
      [journalId],
    );
    if (headerRes.rows.length === 0) {
      throw new NotFoundError('JournalEntry', journalId);
    }
    const linesRes = await this.db.query(
      `SELECT jl.id, jl.line_number, jl.account_id, coa.account_code, coa.account_name,
              coa.account_type, jl.organization_id, jl.location_id,
              jl.debit_amount::text, jl.credit_amount::text, jl.currency, jl.description
       FROM journal_lines jl
       JOIN chart_of_accounts coa ON coa.id = jl.account_id
       WHERE jl.journal_entry_id = $1
       ORDER BY jl.line_number ASC`,
      [journalId],
    );
    return { ...headerRes.rows[0], lines: linesRes.rows };
  }

  private assertFinanceOrgScope(
    actor: Pick<ActorPrincipal, 'roles' | 'scopes'>,
    organizationId: string,
  ): void {
    if (isVerifiedSuperAdmin(actor)) return;
    const hasOrg = actor.scopes.some((s) => s.organizationId === organizationId);
    if (!hasOrg) {
      throw new ForbiddenScopeError('Actor does not have finance scope for this organization');
    }
  }

  async listOperationalExpenses(actor: Pick<ActorPrincipal, 'roles' | 'scopes'>) {
    if (isVerifiedSuperAdmin(actor)) {
      const res = await this.db.query(
        `SELECT oe.id, oe.expense_number, oe.organization_id, oe.location_id,
                oe.expense_account_id, coa.account_code, coa.account_name,
                oe.amount::text, oe.currency, oe.expense_date, oe.description,
                oe.status, oe.created_by, oe.approved_by, oe.created_at
         FROM operational_expenses oe
         JOIN chart_of_accounts coa ON coa.id = oe.expense_account_id
         ORDER BY oe.expense_date DESC, oe.created_at DESC
         LIMIT 100`,
      );
      return res.rows;
    }

    const orgIds = Array.from(
      new Set(actor.scopes.map((s) => s.organizationId).filter((v): v is string => Boolean(v))),
    );
    if (orgIds.length === 0) return [];

    const res = await this.db.query(
      `SELECT oe.id, oe.expense_number, oe.organization_id, oe.location_id,
              oe.expense_account_id, coa.account_code, coa.account_name,
              oe.amount::text, oe.currency, oe.expense_date, oe.description,
              oe.status, oe.created_by, oe.approved_by, oe.created_at
       FROM operational_expenses oe
       JOIN chart_of_accounts coa ON coa.id = oe.expense_account_id
       WHERE oe.organization_id = ANY($1::uuid[])
       ORDER BY oe.expense_date DESC, oe.created_at DESC
       LIMIT 100`,
      [orgIds],
    );
    return res.rows;
  }

  async createOperationalExpense(ctx: RequestContext, dto: CreateOperationalExpenseDto) {
    this.assertFinanceOrgScope(ctx.actor, dto.organizationId);
    const amount = Money.of(dto.amount).roundMoney();
    if (!amount.isPositive()) {
      throw new ValidationDomainError('Expense amount must be positive');
    }

    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const expenseNumber = `EXP-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const res = await client.query<{ id: string }>(
        `INSERT INTO operational_expenses (
           expense_number, organization_id, location_id, expense_account_id,
           amount, expense_date, description, status, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6::date, $7, 'DRAFT', $8)
         RETURNING *`,
        [
          expenseNumber,
          dto.organizationId,
          dto.locationId ?? null,
          dto.expenseAccountId,
          amount.toFixed2(),
          dto.expenseDate,
          dto.description,
          ctx.actor.userId,
        ],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'OPERATIONAL_EXPENSE_CREATED',
          resourceType: 'operational_expense',
          resourceId: res.rows[0]!.id,
          organizationId: dto.organizationId,
          correlationId: ctx.correlationId,
          afterState: res.rows[0],
        },
        client,
      );

      return res.rows[0];
    });
  }

  async updateOperationalExpense(
    ctx: RequestContext,
    expenseId: string,
    dto: UpdateOperationalExpenseDto,
  ) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        organization_id: string;
        location_id: string | null;
        expense_account_id: string;
        amount: string;
        expense_date: string;
        description: string;
        status: string;
        created_by: string | null;
        approved_by: string | null;
      }>(`SELECT * FROM operational_expenses WHERE id = $1 FOR UPDATE`, [expenseId]);
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('OperationalExpense', expenseId);
      }
      const existing = existingRes.rows[0]!;
      this.assertFinanceOrgScope(ctx.actor, existing.organization_id);

      if (existing.status === 'POSTED' || existing.status === 'PAID' || existing.status === 'CANCELLED') {
        throw new ConflictError(`Cannot modify operational expense in status ${existing.status}`);
      }

      const nextStatus = dto.status ?? existing.status;
      let nextApprovedBy = existing.approved_by;
      if (nextStatus === 'APPROVED' && existing.status === 'DRAFT') {
        if (existing.created_by && existing.created_by === ctx.actor.userId) {
          throw new ConflictError(
            'Maker-checker violation: expense creator cannot approve their own expense',
          );
        }
        nextApprovedBy = ctx.actor.userId;
      }

      const nextAmount =
        dto.amount !== undefined
          ? Money.of(dto.amount).roundMoney().toFixed2()
          : Money.of(existing.amount).roundMoney().toFixed2();

      const updated = await client.query(
        `UPDATE operational_expenses
         SET location_id = $2,
             expense_account_id = $3,
             amount = $4,
             expense_date = $5::date,
             description = $6,
             status = $7,
             approved_by = $8
         WHERE id = $1
         RETURNING *`,
        [
          expenseId,
          dto.locationId !== undefined ? dto.locationId : existing.location_id,
          dto.expenseAccountId ?? existing.expense_account_id,
          nextAmount,
          dto.expenseDate ?? existing.expense_date,
          dto.description ?? existing.description,
          nextStatus,
          nextApprovedBy,
        ],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'OPERATIONAL_EXPENSE_UPDATED',
          resourceType: 'operational_expense',
          resourceId: expenseId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
          beforeState: existing,
          afterState: updated.rows[0],
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async cancelOperationalExpense(ctx: RequestContext, expenseId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        organization_id: string;
        status: string;
      }>(`SELECT id, organization_id, status FROM operational_expenses WHERE id = $1 FOR UPDATE`, [
        expenseId,
      ]);
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('OperationalExpense', expenseId);
      }
      const existing = existingRes.rows[0]!;
      this.assertFinanceOrgScope(ctx.actor, existing.organization_id);

      if (existing.status === 'POSTED' || existing.status === 'PAID') {
        throw new ConflictError(`Cannot cancel operational expense in status ${existing.status}`);
      }

      const updated = await client.query(
        `UPDATE operational_expenses SET status = 'CANCELLED' WHERE id = $1 RETURNING *`,
        [expenseId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'OPERATIONAL_EXPENSE_CANCELLED',
          resourceType: 'operational_expense',
          resourceId: expenseId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
          beforeState: existing,
          afterState: updated.rows[0],
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async getTrialBalance() {
    const res = await this.db.query<{
      account_code: string;
      account_name: string;
      account_type: string;
      normal_balance: string;
      total_debit: string;
      total_credit: string;
    }>(
      `SELECT coa.account_code, coa.account_name, coa.account_type, coa.normal_balance,
              COALESCE(SUM(jl.debit_amount), 0)::numeric(18,2)::text AS total_debit,
              COALESCE(SUM(jl.credit_amount), 0)::numeric(18,2)::text AS total_credit
       FROM chart_of_accounts coa
       LEFT JOIN journal_lines jl ON jl.account_id = coa.id
       LEFT JOIN journal_entries je ON je.id = jl.journal_entry_id AND je.status IN ('POSTED', 'REVERSED')
       GROUP BY coa.id
       ORDER BY coa.account_code ASC`,
    );

    const sumDebit = sumMoney(res.rows.map((r) => Money.of(r.total_debit)));
    const sumCredit = sumMoney(res.rows.map((r) => Money.of(r.total_credit)));

    return {
      currency: 'BDT',
      isBalanced: sumDebit.equals(sumCredit),
      totalDebits: sumDebit.toFixed2(),
      totalCredits: sumCredit.toFixed2(),
      accounts: res.rows,
    };
  }

  async getProfitAndLoss() {
    const tb = await this.getTrialBalance();
    const revenues = tb.accounts.filter((a) => a.account_type === 'REVENUE');
    const expenses = tb.accounts.filter((a) => a.account_type === 'EXPENSE');

    const totalRevenue = sumMoney(
      revenues.map((r) => Money.of(r.total_credit).subtract(Money.of(r.total_debit))),
    );
    const totalExpense = sumMoney(
      expenses.map((e) => Money.of(e.total_debit).subtract(Money.of(e.total_credit))),
    );

    return {
      currency: 'BDT',
      totalRevenue: totalRevenue.toFixed2(),
      totalExpenses: totalExpense.toFixed2(),
      netProfit: totalRevenue.subtract(totalExpense).toFixed2(),
      revenues,
      expenses,
    };
  }

  async getBalanceSheet() {
    const tb = await this.getTrialBalance();
    const assets = tb.accounts.filter((a) => a.account_type === 'ASSET');
    const liabilities = tb.accounts.filter((a) => a.account_type === 'LIABILITY');
    const equity = tb.accounts.filter((a) => a.account_type === 'EQUITY');

    const totalAssets = sumMoney(
      assets.map((a) => Money.of(a.total_debit).subtract(Money.of(a.total_credit))),
    );
    const totalLiabilities = sumMoney(
      liabilities.map((l) => Money.of(l.total_credit).subtract(Money.of(l.total_debit))),
    );
    const totalEquity = sumMoney(
      equity.map((e) => Money.of(e.total_credit).subtract(Money.of(e.total_debit))),
    );

    return {
      currency: 'BDT',
      totalAssets: totalAssets.toFixed2(),
      totalLiabilities: totalLiabilities.toFixed2(),
      totalEquity: totalEquity.toFixed2(),
      assets,
      liabilities,
      equity,
    };
  }

  private async lookupAccountId(accountCode: string): Promise<string | null> {
    const res = await this.db.query<{ id: string }>(
      `SELECT id FROM chart_of_accounts WHERE account_code = $1`,
      [accountCode],
    );
    return res.rows[0]?.id ?? null;
  }

  private async handlePaymentCaptured(evt: OutboxEventRow): Promise<void> {
    const cashAcc = await this.lookupAccountId('1010');
    const salesAcc = await this.lookupAccountId('4010');
    if (!cashAcc || !salesAcc) return;

    const amount = String(evt.payload.capturedAmount || '0.00');
    if (Money.of(amount).isZero()) return;

    await this.postJournalEntry(
      null,
      {
        entryDate: new Date().toISOString().slice(0, 10),
        description: `Auto-posting: Payment captured for order ${evt.payload.orderId}`,
        sourceEventType: 'PaymentCaptured',
        sourceReferenceId: evt.aggregate_id,
        idempotencyKey: `outbox:PaymentCaptured:${evt.aggregate_id}`,
        lines: [
          {
            accountId: cashAcc,
            debitAmount: amount,
            creditAmount: '0.00',
            description: 'Cash/Bank inflow',
          },
          {
            accountId: salesAcc,
            debitAmount: '0.00',
            creditAmount: amount,
            description: 'Medicine sales revenue',
          },
        ],
      },
      evt.correlation_id ?? undefined,
    ).catch((err) =>
      this.logger.warn(
        `Auto-posting PaymentCaptured skipped: ${err instanceof Error ? err.message : err}`,
      ),
    );
  }

  private async handleGoodsReceived(evt: OutboxEventRow): Promise<void> {
    const ownershipType = String(evt.payload.ownershipType || 'COMPANY_OWNED');
    if (ownershipType !== 'COMPANY_OWNED') {
      // Partner consignment inventory is tracked physically in inventory ledger; not recognized as company asset/AP
      return;
    }
    const invAcc = await this.lookupAccountId('1300');
    const apAcc = await this.lookupAccountId('2010');
    if (!invAcc || !apAcc) return;

    const amount = String(evt.payload.totalAcceptedValue || '0.00');
    if (Money.of(amount).isZero()) return;

    await this.postJournalEntry(
      null,
      {
        entryDate: new Date().toISOString().slice(0, 10),
        description: `Auto-posting: Goods received GRN ${evt.payload.grnNumber}`,
        sourceEventType: 'GoodsReceived',
        sourceReferenceId: evt.aggregate_id,
        idempotencyKey: `outbox:GoodsReceived:${evt.aggregate_id}`,
        lines: [
          {
            accountId: invAcc,
            debitAmount: amount,
            creditAmount: '0.00',
            description: 'Company inventory receipt',
          },
          {
            accountId: apAcc,
            debitAmount: '0.00',
            creditAmount: amount,
            description: 'Accounts payable accrual',
          },
        ],
      },
      evt.correlation_id ?? undefined,
    ).catch((err) =>
      this.logger.warn(
        `Auto-posting GoodsReceived skipped: ${err instanceof Error ? err.message : err}`,
      ),
    );
  }

  private async handlePartnerSettlementApproved(evt: OutboxEventRow): Promise<void> {
    const partnerPayableAcc = await this.lookupAccountId('2020');
    const commissionRevAcc = await this.lookupAccountId('4020');
    const clearingAcc = await this.lookupAccountId('1010');
    if (!partnerPayableAcc || !commissionRevAcc || !clearingAcc) return;

    const netPayable = Money.of(String(evt.payload.netPayableAmount || '0.00'));
    const commission = Money.of(String(evt.payload.commissionAmount || '0.00'));
    const gross = Money.of(String(evt.payload.grossSalesAmount || '0.00'));
    if (!gross.isPositive()) return;

    // Documented baseline treatment: record partner settlement payable & platform commission recognition
    if (netPayable.isPositive() && commission.isPositive()) {
      await this.postJournalEntry(
        null,
        {
          entryDate: new Date().toISOString().slice(0, 10),
          description: `Auto-posting: Partner settlement ${evt.aggregate_id}`,
          sourceEventType: 'PartnerSettlementApproved',
          sourceReferenceId: evt.aggregate_id,
          idempotencyKey: `outbox:PartnerSettlement:${evt.aggregate_id}`,
          lines: [
            {
              accountId: clearingAcc,
              debitAmount: gross.toFixed2(),
              creditAmount: '0.00',
              description: 'Gross partner sales clearing',
            },
            {
              accountId: partnerPayableAcc,
              debitAmount: '0.00',
              creditAmount: netPayable.toFixed2(),
              description: 'Net payable to partner',
            },
            {
              accountId: commissionRevAcc,
              debitAmount: '0.00',
              creditAmount: commission.toFixed2(),
              description: 'Platform commission earned',
            },
          ],
        },
        evt.correlation_id ?? undefined,
      ).catch((err) =>
        this.logger.warn(
          `Auto-posting PartnerSettlement skipped: ${err instanceof Error ? err.message : err}`,
        ),
      );
    }
  }

  async handleRefundIssued(evt: OutboxEventRow): Promise<void> {
    const cashAcc = await this.lookupAccountId('1010');
    const salesAcc = await this.lookupAccountId('4010');
    if (!cashAcc || !salesAcc) return;

    const amount = Money.of(String(evt.payload.amount || '0.00')).roundMoney();
    if (!amount.isPositive()) return;

    await this.postJournalEntry(
      null,
      {
        entryDate: new Date().toISOString().slice(0, 10),
        description: `Auto-posting: Refund issued for order ${evt.payload.orderId}`,
        sourceEventType: 'RefundIssued',
        sourceReferenceId: evt.aggregate_id,
        idempotencyKey: `outbox:RefundIssued:${evt.aggregate_id}`,
        lines: [
          {
            accountId: salesAcc,
            debitAmount: amount.toFixed2(),
            creditAmount: '0.00',
            description: 'Sales revenue reversal for customer refund',
          },
          {
            accountId: cashAcc,
            debitAmount: '0.00',
            creditAmount: amount.toFixed2(),
            description: 'Cash/Bank outflow for refund',
          },
        ],
      },
      evt.correlation_id ?? undefined,
    ).catch((err) =>
      this.logger.warn(
        `Auto-posting RefundIssued skipped: ${err instanceof Error ? err.message : err}`,
      ),
    );
  }

  async handleDeliveryCompleted(evt: OutboxEventRow): Promise<void> {
    const cogsAcc = await this.lookupAccountId('5010');
    const invAcc = await this.lookupAccountId('1300');
    if (!cogsAcc || !invAcc) return;

    let amount = Money.of(
      String(evt.payload.cogsAmount ?? evt.payload.totalCost ?? '0.00'),
    ).roundMoney();

    if (!amount.isPositive() && evt.payload.fulfillmentId) {
      const cogsRes = await this.db.query<{ cogs_total: string }>(
        `SELECT COALESCE(SUM(ofi.qty * pb.unit_cost), 0)::numeric(18,2)::text AS cogs_total
         FROM order_fulfillment_items ofi
         JOIN product_batches pb ON pb.id = ofi.batch_id
         JOIN order_fulfillments ofl ON ofl.id = ofi.fulfillment_id
         WHERE ofi.fulfillment_id = $1 AND ofl.source_type = 'COMPANY_WAREHOUSE'`,
        [String(evt.payload.fulfillmentId)],
      );
      amount = Money.of(cogsRes.rows[0]?.cogs_total || '0.00').roundMoney();
    }
    if (!amount.isPositive()) return;

    await this.postJournalEntry(
      null,
      {
        entryDate: new Date().toISOString().slice(0, 10),
        description: `Auto-posting: COGS for delivered order ${evt.payload.orderId ?? evt.aggregate_id}`,
        sourceEventType: 'DeliveryCompleted',
        sourceReferenceId: evt.aggregate_id,
        idempotencyKey: `outbox:DeliveryCompleted:${evt.aggregate_id}`,
        lines: [
          {
            accountId: cogsAcc,
            debitAmount: amount.toFixed2(),
            creditAmount: '0.00',
            description: 'Cost of goods sold recognition',
          },
          {
            accountId: invAcc,
            debitAmount: '0.00',
            creditAmount: amount.toFixed2(),
            description: 'Inventory asset reduction on delivery',
          },
        ],
      },
      evt.correlation_id ?? undefined,
    ).catch((err) =>
      this.logger.warn(
        `Auto-posting DeliveryCompleted skipped: ${err instanceof Error ? err.message : err}`,
      ),
    );
  }

  async handlePayrollRunApproved(evt: OutboxEventRow): Promise<void> {
    const payrollExpAcc = (await this.lookupAccountId('5100')) ?? (await this.lookupAccountId('5010'));
    const payableAcc = await this.lookupAccountId('2010');
    if (!payrollExpAcc || !payableAcc) return;

    const amount = Money.of(
      String(evt.payload.totalNet ?? evt.payload.totalGross ?? '0.00'),
    ).roundMoney();
    if (!amount.isPositive()) return;

    await this.postJournalEntry(
      null,
      {
        entryDate: new Date().toISOString().slice(0, 10),
        description: `Auto-posting: Payroll run approved ${evt.payload.runNumber ?? evt.aggregate_id}`,
        sourceEventType: 'PayrollRunApproved',
        sourceReferenceId: evt.aggregate_id,
        idempotencyKey: `outbox:PayrollRunApproved:${evt.aggregate_id}`,
        lines: [
          {
            accountId: payrollExpAcc,
            debitAmount: amount.toFixed2(),
            creditAmount: '0.00',
            description: 'Payroll salary expense accrual',
          },
          {
            accountId: payableAcc,
            debitAmount: '0.00',
            creditAmount: amount.toFixed2(),
            description: 'Payroll payable liability',
          },
        ],
      },
      evt.correlation_id ?? undefined,
    ).catch((err) =>
      this.logger.warn(
        `Auto-posting PayrollRunApproved skipped: ${err instanceof Error ? err.message : err}`,
      ),
    );
  }

  async handleSupplierInvoicePaid(evt: OutboxEventRow): Promise<void> {
    const apAcc = await this.lookupAccountId('2010');
    const cashAcc = await this.lookupAccountId('1010');
    if (!apAcc || !cashAcc) return;

    const amount = Money.of(
      String(evt.payload.paymentAmount ?? evt.payload.paidAmount ?? evt.payload.amount ?? '0.00'),
    ).roundMoney();
    if (!amount.isPositive()) return;

    await this.postJournalEntry(
      null,
      {
        entryDate: new Date().toISOString().slice(0, 10),
        description: `Auto-posting: Supplier invoice paid ${evt.payload.invoiceNumber ?? evt.aggregate_id}`,
        sourceEventType: 'SupplierInvoicePaid',
        sourceReferenceId: evt.aggregate_id,
        idempotencyKey: `outbox:SupplierInvoicePaid:${evt.aggregate_id}`,
        lines: [
          {
            accountId: apAcc,
            debitAmount: amount.toFixed2(),
            creditAmount: '0.00',
            description: 'Accounts payable settlement',
          },
          {
            accountId: cashAcc,
            debitAmount: '0.00',
            creditAmount: amount.toFixed2(),
            description: 'Cash/Bank disbursement to supplier',
          },
        ],
      },
      evt.correlation_id ?? undefined,
    ).catch((err) =>
      this.logger.warn(
        `Auto-posting SupplierInvoicePaid skipped: ${err instanceof Error ? err.message : err}`,
      ),
    );
  }

  async handlePartnerSettlementPaid(evt: OutboxEventRow): Promise<void> {
    const partnerPayableAcc = await this.lookupAccountId('2020');
    const cashAcc = await this.lookupAccountId('1010');
    if (!partnerPayableAcc || !cashAcc) return;

    const amount = Money.of(
      String(evt.payload.netPayableAmount ?? evt.payload.amount ?? '0.00'),
    ).roundMoney();
    if (!amount.isPositive()) return;

    await this.postJournalEntry(
      null,
      {
        entryDate: new Date().toISOString().slice(0, 10),
        description: `Auto-posting: Partner settlement paid ${evt.aggregate_id}`,
        sourceEventType: 'PartnerSettlementPaid',
        sourceReferenceId: evt.aggregate_id,
        idempotencyKey: `outbox:PartnerSettlementPaid:${evt.aggregate_id}`,
        lines: [
          {
            accountId: partnerPayableAcc,
            debitAmount: amount.toFixed2(),
            creditAmount: '0.00',
            description: 'Partner payable settlement',
          },
          {
            accountId: cashAcc,
            debitAmount: '0.00',
            creditAmount: amount.toFixed2(),
            description: 'Cash/Bank payout to partner',
          },
        ],
      },
      evt.correlation_id ?? undefined,
    ).catch((err) =>
      this.logger.warn(
        `Auto-posting PartnerSettlementPaid skipped: ${err instanceof Error ? err.message : err}`,
      ),
    );
  }
}
