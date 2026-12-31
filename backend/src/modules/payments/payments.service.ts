import { Injectable } from '@nestjs/common';
import {
  isVerifiedSuperAdmin,
  type ActorPrincipal,
  type RequestContext,
} from '../../common/context/request-context';
import {
  ConflictError,
  ForbiddenScopeError,
  NotFoundError,
  ValidationDomainError,
} from '../../common/errors/domain.errors';
import { Money } from '../../common/money/money';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { OutboxService } from '../../infrastructure/outbox/outbox.service';
import { AuditService } from '../audit/audit.service';
import {
  CancelPaymentIntentDto,
  CapturePaymentDto,
  CreatePaymentIntentDto,
  IssueRefundDto,
  RejectRefundDto,
} from './dto/payments.dto';

export interface PaymentGatewayStatus {
  provider: 'BKASH' | 'NAGAD' | 'SSLCOMMERZ_CARD';
  configured: boolean;
  status: 'CONFIGURED' | 'NOT_CONFIGURED';
  message: string;
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
  ) {}

  getGatewayConfigStatus(): PaymentGatewayStatus[] {
    const bkashConfigured = Boolean(
      process.env.BKASH_APP_KEY &&
        process.env.BKASH_APP_SECRET &&
        process.env.BKASH_USERNAME &&
        process.env.BKASH_PASSWORD,
    );
    const nagadConfigured = Boolean(
      process.env.NAGAD_MERCHANT_ID && process.env.NAGAD_PRIVATE_KEY,
    );
    const sslConfigured = Boolean(
      process.env.SSLCOMMERZ_STORE_ID && process.env.SSLCOMMERZ_STORE_PASSWORD,
    );

    return [
      {
        provider: 'BKASH',
        configured: bkashConfigured,
        status: bkashConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
        message: bkashConfigured
          ? 'bKash credentials configured'
          : 'Not configured — set BKASH_APP_KEY, BKASH_APP_SECRET, BKASH_USERNAME, BKASH_PASSWORD',
      },
      {
        provider: 'NAGAD',
        configured: nagadConfigured,
        status: nagadConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
        message: nagadConfigured
          ? 'Nagad credentials configured'
          : 'Not configured — set NAGAD_MERCHANT_ID, NAGAD_PRIVATE_KEY',
      },
      {
        provider: 'SSLCOMMERZ_CARD',
        configured: sslConfigured,
        status: sslConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
        message: sslConfigured
          ? 'SSLCommerz credentials configured'
          : 'Not configured — set SSLCOMMERZ_STORE_ID, SSLCOMMERZ_STORE_PASSWORD',
      },
    ];
  }

  private assertPaymentOrgScope(
    actor: Pick<ActorPrincipal, 'isGlobalAdmin' | 'roles' | 'scopes'>,
    organizationId: string,
  ): void {
    if (isVerifiedSuperAdmin(actor)) return;
    const hasOrg = actor.scopes.some((s) => s.organizationId === organizationId);
    if (!hasOrg) {
      throw new ForbiddenScopeError('Actor does not have payment scope for this organization');
    }
  }

  async cancelIntent(ctx: RequestContext, intentId: string, dto: CancelPaymentIntentDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const intentRes = await client.query<{
        id: string;
        status: string;
        collecting_organization_id: string;
        metadata: Record<string, unknown>;
      }>(`SELECT id, status, collecting_organization_id, metadata FROM payment_intents WHERE id = $1 FOR UPDATE`, [
        intentId,
      ]);
      if (intentRes.rows.length === 0) {
        throw new NotFoundError('PaymentIntent', intentId);
      }
      const intent = intentRes.rows[0]!;
      this.assertPaymentOrgScope(ctx.actor, intent.collecting_organization_id);

      if (intent.status !== 'PENDING' && intent.status !== 'AUTHORIZED') {
        throw new ConflictError(`Only PENDING or AUTHORIZED intents can be cancelled (current: ${intent.status})`);
      }

      const nextMeta = {
        ...(intent.metadata ?? {}),
        cancelReason: dto.reason ?? 'Cancelled by operator',
        cancelledBy: ctx.actor.userId,
        cancelledAt: new Date().toISOString(),
      };

      const updated = await client.query(
        `UPDATE payment_intents
         SET status = 'CANCELLED', metadata = $2::jsonb, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [intentId, JSON.stringify(nextMeta)],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PAYMENT_INTENT_CANCELLED',
          resourceType: 'payment_intent',
          resourceId: intentId,
          organizationId: intent.collecting_organization_id,
          correlationId: ctx.correlationId,
          beforeState: { status: intent.status },
          afterState: { status: 'CANCELLED', reason: dto.reason ?? null },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async createIntent(ctx: RequestContext, dto: CreatePaymentIntentDto) {
    const amount = Money.of(dto.amount).roundMoney();
    if (!amount.isPositive()) {
      throw new ValidationDomainError('Payment amount must be positive');
    }

    return this.db.withTransaction(async (client) => {
      const orderRes = await client.query<{
        id: string;
        total_amount: string;
        user_id: string;
      }>(
        `SELECT o.id, o.total_amount::text, cp.user_id
         FROM orders o
         JOIN customer_profiles cp ON cp.id = o.customer_id
         WHERE o.id = $1`,
        [dto.orderId],
      );
      if (orderRes.rows.length === 0) {
        throw new NotFoundError('Order', dto.orderId);
      }
      const order = orderRes.rows[0]!;
      if (
        !ctx.actor.isGlobalAdmin &&
        !isVerifiedSuperAdmin(ctx.actor) &&
        !ctx.actor.permissions.has('payments:manage') &&
        order.user_id !== ctx.actor.userId
      ) {
        throw new ForbiddenScopeError('Cannot create payment intent for another customer order');
      }

      if (amount.greaterThan(Money.of(order.total_amount))) {
        throw new ValidationDomainError('Payment intent amount cannot exceed order total');
      }

      const intentNumber = `PAY-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const res = await client.query<{ id: string }>(
        `INSERT INTO payment_intents (
           intent_number, order_id, payment_method, collection_source,
           collecting_organization_id, fulfillment_id, provider_name, amount, status, idempotency_key
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'PENDING', $9)
         RETURNING *`,
        [
          intentNumber,
          dto.orderId,
          dto.paymentMethod,
          dto.collectionSource,
          dto.collectingOrganizationId,
          dto.fulfillmentId ?? null,
          dto.providerName ?? 'INTERNAL',
          amount.toFixed2(),
          ctx.idempotencyKey ?? null,
        ],
      );

      const intent = res.rows[0]!;
      if (dto.fulfillmentId) {
        await client.query(
          `INSERT INTO payment_allocations (payment_intent_id, fulfillment_id, allocated_amount)
           VALUES ($1, $2, $3)`,
          [intent.id, dto.fulfillmentId, amount.toFixed2()],
        );
      }

      return intent;
    });
  }

  /**
   * Idempotent payment capture callback / confirmation.
   * Prevents duplicate capture postings and updates order payment_status atomically.
   */
  async capturePayment(ctx: RequestContext, intentId: string, dto: CapturePaymentDto) {
    return this.db.withTransaction(async (client) => {
      const intentRes = await client.query<{
        id: string;
        order_id: string;
        amount: string;
        captured_amount: string;
        status: string;
        collection_source: string;
        collecting_organization_id: string;
        provider_reference: string | null;
      }>(`SELECT * FROM payment_intents WHERE id = $1 FOR UPDATE`, [intentId]);

      if (intentRes.rows.length === 0) {
        throw new NotFoundError('PaymentIntent', intentId);
      }
      const intent = intentRes.rows[0]!;

      // Idempotent repeat callback check
      if (intent.status === 'CAPTURED' && intent.provider_reference === dto.providerReference) {
        return { id: intent.id, status: 'CAPTURED', idempotentReplay: true };
      }

      if (intent.status === 'CAPTURED' || intent.status === 'REFUNDED') {
        throw new ConflictError(`Payment intent ${intentId} is already ${intent.status}`);
      }

      const capAmount = Money.of(dto.capturedAmount).roundMoney();
      if (!capAmount.equals(Money.of(intent.amount))) {
        throw new ValidationDomainError(
          `Captured amount (${capAmount.toFixed2()}) must match intent amount (${intent.amount})`,
        );
      }

      const updated = await client.query(
        `UPDATE payment_intents
         SET status = 'CAPTURED',
             captured_amount = $2,
             provider_reference = $3,
             captured_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [intentId, capAmount.toFixed2(), dto.providerReference],
      );

      // Recompute total captured for order
      const sumRes = await client.query<{ total_captured: string }>(
        `SELECT COALESCE(SUM(captured_amount), 0)::text AS total_captured
         FROM payment_intents WHERE order_id = $1 AND status IN ('CAPTURED', 'PARTIALLY_REFUNDED')`,
        [intent.order_id],
      );
      const orderRes = await client.query<{ total_amount: string }>(
        `SELECT total_amount::text FROM orders WHERE id = $1`,
        [intent.order_id],
      );
      const totalCaptured = Money.of(sumRes.rows[0]?.total_captured || '0');
      const orderTotal = Money.of(orderRes.rows[0]!.total_amount);
      const nextOrderPayStatus = totalCaptured.greaterThanOrEqual(orderTotal)
        ? 'PAID'
        : totalCaptured.isPositive()
          ? 'PARTIALLY_PAID'
          : 'UNPAID';

      await client.query(`UPDATE orders SET payment_status = $2 WHERE id = $1`, [
        intent.order_id,
        nextOrderPayStatus,
      ]);

      await this.outbox.enqueue(client, {
        eventType: 'PaymentCaptured',
        aggregateType: 'payment_intent',
        aggregateId: intentId,
        correlationId: ctx.correlationId,
        payload: {
          paymentIntentId: intentId,
          orderId: intent.order_id,
          capturedAmount: capAmount.toFixed2(),
          collectionSource: intent.collection_source,
          collectingOrganizationId: intent.collecting_organization_id,
          providerReference: dto.providerReference,
          currency: 'BDT',
        },
      });

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PAYMENT_CAPTURED',
          resourceType: 'payment_intent',
          resourceId: intentId,
          organizationId: intent.collecting_organization_id,
          correlationId: ctx.correlationId,
          afterState: {
            capturedAmount: capAmount.toFixed2(),
            providerReference: dto.providerReference,
          },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async issueRefund(ctx: RequestContext, dto: IssueRefundDto) {
    const reqAmount = Money.of(dto.amount).roundMoney();
    if (!reqAmount.isPositive()) {
      throw new ValidationDomainError('Refund amount must be positive');
    }

    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const intentRes = await client.query<{
        id: string;
        order_id: string;
        captured_amount: string;
        refunded_amount: string;
        status: string;
        collecting_organization_id: string;
      }>(`SELECT * FROM payment_intents WHERE id = $1 FOR UPDATE`, [dto.paymentIntentId]);

      if (intentRes.rows.length === 0) {
        throw new NotFoundError('PaymentIntent', dto.paymentIntentId);
      }
      const intent = intentRes.rows[0]!;
      this.assertPaymentOrgScope(ctx.actor, intent.collecting_organization_id);

      if (intent.status !== 'CAPTURED' && intent.status !== 'PARTIALLY_REFUNDED') {
        throw new ConflictError(`Cannot refund payment in status ${intent.status}`);
      }

      const pendingRes = await client.query<{ pending_total: string }>(
        `SELECT COALESCE(SUM(amount), 0)::text AS pending_total
         FROM refunds
         WHERE payment_intent_id = $1 AND status = 'PENDING'`,
        [intent.id],
      );
      const pendingAmount = Money.of(pendingRes.rows[0]?.pending_total || '0');
      const maxRefundable = Money.of(intent.captured_amount)
        .subtract(Money.of(intent.refunded_amount))
        .subtract(pendingAmount);

      if (reqAmount.greaterThan(maxRefundable)) {
        throw new ValidationDomainError(
          `Refund (${reqAmount.toFixed2()}) exceeds remaining refundable amount (${maxRefundable.toFixed2()})`,
        );
      }

      const refundNumber = `REF-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const refundRes = await client.query<{ id: string }>(
        `INSERT INTO refunds (
           refund_number, payment_intent_id, order_id, order_return_id, amount,
           reason, status, requested_by
         ) VALUES ($1, $2, $3, $4, $5, $6, 'PENDING', $7)
         RETURNING *`,
        [
          refundNumber,
          intent.id,
          intent.order_id,
          dto.orderReturnId ?? null,
          reqAmount.toFixed2(),
          dto.reason,
          ctx.actor.userId,
        ],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'REFUND_REQUESTED',
          resourceType: 'refund',
          resourceId: refundRes.rows[0]!.id,
          organizationId: intent.collecting_organization_id,
          correlationId: ctx.correlationId,
          afterState: {
            refundNumber,
            paymentIntentId: intent.id,
            amount: reqAmount.toFixed2(),
            status: 'PENDING',
          },
        },
        client,
      );

      return refundRes.rows[0];
    });
  }

  async approveRefund(ctx: RequestContext, refundId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const refundRes = await client.query<{
        id: string;
        refund_number: string;
        payment_intent_id: string;
        order_id: string;
        amount: string;
        status: string;
        requested_by: string | null;
      }>(`SELECT * FROM refunds WHERE id = $1 FOR UPDATE`, [refundId]);
      if (refundRes.rows.length === 0) {
        throw new NotFoundError('Refund', refundId);
      }
      const refund = refundRes.rows[0]!;
      if (refund.status !== 'PENDING') {
        throw new ConflictError(`Only PENDING refunds can be approved (current: ${refund.status})`);
      }
      if (refund.requested_by && refund.requested_by === ctx.actor.userId) {
        throw new ConflictError(
          'Maker-checker violation: refund requester cannot approve their own refund',
        );
      }

      const intentRes = await client.query<{
        id: string;
        order_id: string;
        captured_amount: string;
        refunded_amount: string;
        status: string;
        collecting_organization_id: string;
      }>(`SELECT * FROM payment_intents WHERE id = $1 FOR UPDATE`, [refund.payment_intent_id]);
      if (intentRes.rows.length === 0) {
        throw new NotFoundError('PaymentIntent', refund.payment_intent_id);
      }
      const intent = intentRes.rows[0]!;
      this.assertPaymentOrgScope(ctx.actor, intent.collecting_organization_id);

      const reqAmount = Money.of(refund.amount).roundMoney();
      const maxRefundable = Money.of(intent.captured_amount).subtract(
        Money.of(intent.refunded_amount),
      );
      if (reqAmount.greaterThan(maxRefundable)) {
        throw new ValidationDomainError(
          `Refund (${reqAmount.toFixed2()}) exceeds remaining refundable amount (${maxRefundable.toFixed2()})`,
        );
      }

      const updatedRefund = await client.query(
        `UPDATE refunds
         SET status = 'PROCESSED', approved_by = $2, processed_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [refundId, ctx.actor.userId],
      );

      const newRefunded = Money.of(intent.refunded_amount).add(reqAmount).roundMoney();
      const nextIntentStatus = newRefunded.equals(Money.of(intent.captured_amount))
        ? 'REFUNDED'
        : 'PARTIALLY_REFUNDED';

      await client.query(
        `UPDATE payment_intents SET refunded_amount = $2, status = $3, updated_at = NOW() WHERE id = $1`,
        [intent.id, newRefunded.toFixed2(), nextIntentStatus],
      );

      await client.query(`UPDATE orders SET payment_status = $2 WHERE id = $1`, [
        intent.order_id,
        nextIntentStatus === 'REFUNDED' ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
      ]);

      await this.outbox.enqueue(client, {
        eventType: 'RefundIssued',
        aggregateType: 'refund',
        aggregateId: refund.id,
        correlationId: ctx.correlationId,
        payload: {
          refundId: refund.id,
          orderId: intent.order_id,
          amount: reqAmount.toFixed2(),
          currency: 'BDT',
        },
      });

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'REFUND_APPROVED',
          resourceType: 'refund',
          resourceId: refund.id,
          organizationId: intent.collecting_organization_id,
          correlationId: ctx.correlationId,
          beforeState: { status: 'PENDING' },
          afterState: { status: 'PROCESSED', amount: reqAmount.toFixed2() },
        },
        client,
      );

      return updatedRefund.rows[0];
    });
  }

  async rejectRefund(ctx: RequestContext, refundId: string, dto: RejectRefundDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const refundRes = await client.query<{
        id: string;
        payment_intent_id: string;
        status: string;
        reason: string;
      }>(`SELECT id, payment_intent_id, status, reason FROM refunds WHERE id = $1 FOR UPDATE`, [
        refundId,
      ]);
      if (refundRes.rows.length === 0) {
        throw new NotFoundError('Refund', refundId);
      }
      const refund = refundRes.rows[0]!;
      if (refund.status !== 'PENDING') {
        throw new ConflictError(`Only PENDING refunds can be rejected (current: ${refund.status})`);
      }

      const intentRes = await client.query<{ collecting_organization_id: string }>(
        `SELECT collecting_organization_id FROM payment_intents WHERE id = $1`,
        [refund.payment_intent_id],
      );
      if (intentRes.rows.length > 0) {
        this.assertPaymentOrgScope(ctx.actor, intentRes.rows[0]!.collecting_organization_id);
      }

      const updated = await client.query(
        `UPDATE refunds
         SET status = 'REJECTED', approved_by = $2, reason = $3
         WHERE id = $1
         RETURNING *`,
        [refundId, ctx.actor.userId, `${refund.reason} | Rejected: ${dto.reason}`],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'REFUND_REJECTED',
          resourceType: 'refund',
          resourceId: refundId,
          organizationId: intentRes.rows[0]?.collecting_organization_id,
          correlationId: ctx.correlationId,
          beforeState: { status: 'PENDING' },
          afterState: { status: 'REJECTED', rejectionReason: dto.reason },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async listPaymentIntents(actor: Pick<ActorPrincipal, 'isGlobalAdmin' | 'roles' | 'scopes'>) {
    const orgIds = actor.scopes.map((s) => s.organizationId).filter((v): v is string => Boolean(v));
    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor) && orgIds.length > 0) {
      const res = await this.db.query(
        `SELECT id, intent_number, order_id, payment_method, collection_source,
                collecting_organization_id, amount::text, captured_amount::text,
                refunded_amount::text, currency, status, provider_reference, created_at
         FROM payment_intents
         WHERE collecting_organization_id = ANY($1::uuid[])
         ORDER BY created_at DESC
         LIMIT 100`,
        [orgIds],
      );
      return res.rows;
    }
    const res = await this.db.query(
      `SELECT id, intent_number, order_id, payment_method, collection_source,
              collecting_organization_id, amount::text, captured_amount::text,
              refunded_amount::text, currency, status, provider_reference, created_at
       FROM payment_intents
       ORDER BY created_at DESC
       LIMIT 100`,
    );
    return res.rows;
  }

  async listRefunds(actor: Pick<ActorPrincipal, 'isGlobalAdmin' | 'roles' | 'scopes'>) {
    if (isVerifiedSuperAdmin(actor)) {
      const res = await this.db.query(
        `SELECT r.id, r.refund_number, r.payment_intent_id, r.order_id, r.amount::text, r.currency,
                r.reason, r.status, r.requested_by, r.approved_by, r.processed_at, r.created_at,
                pi.collecting_organization_id
         FROM refunds r
         JOIN payment_intents pi ON pi.id = r.payment_intent_id
         ORDER BY r.created_at DESC
         LIMIT 100`,
      );
      return res.rows;
    }

    const orgIds = Array.from(
      new Set(actor.scopes.map((s) => s.organizationId).filter((v): v is string => Boolean(v))),
    );
    if (orgIds.length === 0) {
      return [];
    }

    const res = await this.db.query(
      `SELECT r.id, r.refund_number, r.payment_intent_id, r.order_id, r.amount::text, r.currency,
              r.reason, r.status, r.requested_by, r.approved_by, r.processed_at, r.created_at,
              pi.collecting_organization_id
       FROM refunds r
       JOIN payment_intents pi ON pi.id = r.payment_intent_id
       WHERE pi.collecting_organization_id = ANY($1::uuid[])
       ORDER BY r.created_at DESC
       LIMIT 100`,
      [orgIds],
    );
    return res.rows;
  }
}
