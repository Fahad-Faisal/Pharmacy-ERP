import { Injectable } from '@nestjs/common';
import Decimal from 'decimal.js';
import type { PoolClient } from 'pg';
import {
  isVerifiedSuperAdmin,
  type ActorPrincipal,
  type RequestContext,
} from '../../common/context/request-context';
import {
  ConflictError,
  ForbiddenScopeError,
  NotFoundError,
  PrescriptionRequiredError,
  ValidationDomainError,
} from '../../common/errors/domain.errors';
import { Money, sumMoney } from '../../common/money/money';
import { buildPaginatedResult } from '../../common/pagination/pagination.dto';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { OutboxService } from '../../infrastructure/outbox/outbox.service';
import { AuditService } from '../audit/audit.service';
import { CustomersService } from '../customers/customers.service';
import { FefoAllocationSlice, InventoryService } from '../inventory/inventory.service';
import { OrganizationsService } from '../organizations/organizations.service';
import { PrescriptionsService } from '../prescriptions/prescriptions.service';
import { PricingService } from '../pricing/pricing.service';
import {
  AttachPrescriptionDto,
  AvailabilityDecisionDto,
  CancelOrderDto,
  CreateOrderDto,
  ListOrderReturnsQueryDto,
  ListOrdersQueryDto,
  ReceiveReturnRestockDto,
  RequestReturnDto,
  ReturnDecisionDto,
} from './dto/orders.dto';

@Injectable()
export class OrdersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly customers: CustomersService,
    private readonly pricing: PricingService,
    private readonly inventory: InventoryService,
    private readonly prescriptions: PrescriptionsService,
    private readonly organizations: OrganizationsService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
  ) {}

  async createOrder(ctx: RequestContext, dto: CreateOrderDto) {
    const customer = await this.customers.getOrEnsureCustomerProfile(ctx.actor);

    if (dto.patientId) {
      await this.customers.assertCustomerOwnsPatient(customer.id, dto.patientId, ctx.actor);
    }

    let addressSnapshot: Record<string, unknown> = {};
    let deliveryFee = Money.zero('BDT');
    let deliveryZoneId: string | null = null;

    if (dto.deliveryAddressId) {
      const addrRes = await this.db.query<{
        id: string;
        customer_id: string;
        recipient_name: string;
        recipient_phone: string;
        address_line1: string;
        city: string;
        district: string;
        latitude: string | null;
        longitude: string | null;
      }>(`SELECT * FROM customer_addresses WHERE id = $1`, [dto.deliveryAddressId]);
      if (addrRes.rows.length === 0) {
        throw new NotFoundError('CustomerAddress', dto.deliveryAddressId);
      }
      const addr = addrRes.rows[0]!;
      if (addr.customer_id !== customer.id && !isVerifiedSuperAdmin(ctx.actor)) {
        throw new ForbiddenScopeError('Address does not belong to customer');
      }
      addressSnapshot = {
        recipientName: addr.recipient_name,
        recipientPhone: addr.recipient_phone,
        addressLine1: addr.address_line1,
        city: addr.city,
        district: addr.district,
      };

      if (dto.deliveryMode !== 'PICKUP_POINT' && addr.latitude && addr.longitude) {
        const zones = await this.organizations.findZonesNear(
          Number(addr.latitude),
          Number(addr.longitude),
        );
        if (zones.length > 0) {
          const z = zones[0] as {
            id: string;
            base_delivery_fee: string;
            express_delivery_fee: string;
          };
          deliveryZoneId = z.id;
          deliveryFee = Money.of(
            dto.deliveryMode === 'EXPRESS' ? z.express_delivery_fee : z.base_delivery_fee,
          );
        }
      }
    }

    // Resolve catalog & server-authoritative centralized pricing
    const resolvedLines: Array<{
      productId: string;
      sku: string;
      brandName: string;
      requiresRx: boolean;
      requestedQty: string;
      priceListId: string;
      mrp: Money;
      unitPrice: Money;
      discount: Money;
      lineTotal: Money;
    }> = [];

    for (const line of dto.lines) {
      const qtyDec = new Decimal(line.quantity);
      if (qtyDec.lessThanOrEqualTo(0)) {
        throw new ValidationDomainError('Order line quantity must be positive');
      }
      const prodRes = await this.db.query<{
        id: string;
        sku: string;
        brand_name: string;
        prescription_classification: string;
        is_active: boolean;
      }>(
        `SELECT id, sku, brand_name, prescription_classification, is_active
         FROM catalog_products WHERE id = $1`,
        [line.productId],
      );
      if (prodRes.rows.length === 0 || !prodRes.rows[0]!.is_active) {
        throw new NotFoundError('CatalogProduct', line.productId);
      }
      const prod = prodRes.rows[0]!;
      const priced = await this.pricing.resolveEffectivePrice({
        productId: prod.id,
        quantity: qtyDec.toNumber(),
        promoCode: dto.promoCode,
      });

      resolvedLines.push({
        productId: prod.id,
        sku: prod.sku,
        brandName: prod.brand_name,
        requiresRx: prod.prescription_classification !== 'OTC',
        requestedQty: qtyDec.toFixed(4),
        priceListId: priced.priceListId,
        mrp: Money.of(priced.mrpAmount),
        unitPrice: Money.of(priced.unitSellingPrice),
        discount: Money.of(priced.discountAmount),
        lineTotal: Money.of(priced.lineTotal),
      });
    }

    const requiresPrescription = resolvedLines.some((l) => l.requiresRx);
    if (requiresPrescription && !dto.prescriptionId) {
      // Allow order creation in PENDING_PRESCRIPTION, but block allocation until approved
    }

    const subtotal = sumMoney(
      resolvedLines.map((l) => l.unitPrice.multiply(l.requestedQty).roundMoney()),
    );
    const totalDiscount = sumMoney(resolvedLines.map((l) => l.discount));
    const totalAmount = subtotal.subtract(totalDiscount).add(deliveryFee).roundMoney();
    const initialStatus = requiresPrescription ? 'PENDING_PRESCRIPTION' : 'DRAFT';

    return this.db.withTransaction(async (client) => {
      const orderNumber = `ORD-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const orderRes = await client.query<{ id: string }>(
        `INSERT INTO orders (
           order_number, customer_id, patient_id, delivery_address_id, delivery_mode,
           pickup_location_id, delivery_zone_id, prescription_id, requires_prescription,
           status, payment_collection_mode, subtotal_amount, discount_amount,
           delivery_fee, total_amount, address_snapshot, notes, placed_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb, $17, NOW())
         RETURNING id`,
        [
          orderNumber,
          customer.id,
          dto.patientId ?? null,
          dto.deliveryAddressId ?? null,
          dto.deliveryMode,
          dto.pickupLocationId ?? null,
          deliveryZoneId,
          dto.prescriptionId ?? null,
          requiresPrescription,
          initialStatus,
          dto.paymentCollectionMode ?? 'PLATFORM',
          subtotal.toFixed2(),
          totalDiscount.toFixed2(),
          deliveryFee.toFixed2(),
          totalAmount.toFixed2(),
          JSON.stringify(addressSnapshot),
          dto.notes ?? null,
        ],
      );
      const orderId = orderRes.rows[0]!.id;

      for (const rl of resolvedLines) {
        await client.query(
          `INSERT INTO order_lines (
             order_id, product_id, sku_snapshot, product_name_snapshot, requires_prescription,
             requested_qty, confirmed_qty, price_list_id, mrp_snapshot,
             unit_price_snapshot, discount_amount, line_total
           ) VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $8, $9, $10, $11)`,
          [
            orderId,
            rl.productId,
            rl.sku,
            rl.brandName,
            rl.requiresRx,
            rl.requestedQty,
            rl.priceListId,
            rl.mrp.toFixed2(),
            rl.unitPrice.toFixed2(),
            rl.discount.toFixed2(),
            rl.lineTotal.toFixed2(),
          ],
        );
      }

      await client.query(
        `INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, reason)
         VALUES ($1, NULL, $2, $3, 'Order created')`,
        [orderId, initialStatus, ctx.actor.userId],
      );

      await this.outbox.enqueue(client, {
        eventType: 'OrderCreated',
        aggregateType: 'order',
        aggregateId: orderId,
        correlationId: ctx.correlationId,
        payload: {
          orderId,
          orderNumber,
          totalAmount: totalAmount.toFixed2(),
          requiresPrescription,
        },
      });

      return {
        id: orderId,
        orderNumber,
        status: initialStatus,
        requiresPrescription,
        subtotalAmount: subtotal.toFixed2(),
        discountAmount: totalDiscount.toFixed2(),
        deliveryFee: deliveryFee.toFixed2(),
        totalAmount: totalAmount.toFixed2(),
        currency: 'BDT',
      };
    });
  }

  /**
   * Checks live stock availability. If all items can be fulfilled (across 1 or more
   * company warehouses / partner pharmacies), locks & allocates them via FEFO.
   * If any item has partial/zero availability, creates a versioned availability proposal (Module J)
   * without silently removing medicines.
   */
  async confirmAvailabilityAndAllocate(ctx: RequestContext, orderId: string) {
    return this.db.withTransaction(async (client) => {
      const order = await this.loadOrderForUpdate(client, orderId, ctx.actor);
      if (order.status === 'CANCELLED' || order.status === 'ALLOCATED') {
        throw new ConflictError(`Order ${orderId} cannot be confirmed in status ${order.status}`);
      }

      const linesRes = await client.query<{
        id: string;
        product_id: string;
        product_name_snapshot: string;
        requires_prescription: boolean;
        requested_qty: string;
        unit_price_snapshot: string;
      }>(`SELECT * FROM order_lines WHERE order_id = $1 ORDER BY id ASC`, [orderId]);

      if (order.requires_prescription) {
        if (!order.prescription_id) {
          throw new PrescriptionRequiredError(
            'Order includes prescription-only medicines; attach an approved prescription first',
          );
        }
        await this.prescriptions.validateAndRecordDispensing(
          client,
          ctx.actor,
          order.prescription_id,
          order.customer_id,
          linesRes.rows
            .filter((l) => l.requires_prescription)
            .map((l) => ({ productId: l.product_id, quantity: l.requested_qty })),
        );
        await client.query(`UPDATE orders SET prescription_verified = TRUE WHERE id = $1`, [
          orderId,
        ]);
      }

      // Inspect live unallocated available stock per product
      const availabilitySummary: Array<{
        orderLineId: string;
        productId: string;
        productName: string;
        requestedQty: string;
        availableQty: string;
        shortageQty: string;
      }> = [];

      let hasShortage = false;

      for (const line of linesRes.rows) {
        const availRes = await client.query<{ total_avail: string }>(
          `SELECT COALESCE(SUM(ib.available_qty), 0)::text AS total_avail
           FROM inventory_balances ib
           JOIN product_batches pb ON pb.id = ib.batch_id
           JOIN locations loc ON loc.id = ib.location_id
           WHERE ib.product_id = $1
             AND ib.available_qty > 0
             AND pb.recall_status = 'CLEAR'
             AND pb.expiry_date > CURRENT_DATE
             AND loc.status = 'ACTIVE'`,
          [line.product_id],
        );
        const avail = new Decimal(availRes.rows[0]?.total_avail || '0');
        const req = new Decimal(line.requested_qty);
        const usable = Decimal.min(avail, req);
        const shortage = req.minus(usable);
        if (shortage.greaterThan(0)) {
          hasShortage = true;
        }
        availabilitySummary.push({
          orderLineId: line.id,
          productId: line.product_id,
          productName: line.product_name_snapshot,
          requestedQty: req.toFixed(4),
          availableQty: usable.toFixed(4),
          shortageQty: shortage.toFixed(4),
        });
      }

      if (hasShortage) {
        const verRes = await client.query<{ max_ver: number }>(
          `SELECT COALESCE(MAX(version_number), 0)::int AS max_ver
           FROM order_availability_proposals WHERE order_id = $1`,
          [orderId],
        );
        const nextVersion = (verRes.rows[0]?.max_ver ?? 0) + 1;

        await client.query(
          `UPDATE order_availability_proposals
           SET status = 'SUPERSEDED'
           WHERE order_id = $1 AND status = 'PENDING_CUSTOMER'`,
          [orderId],
        );

        const propRes = await client.query(
          `INSERT INTO order_availability_proposals (
             order_id, version_number, status, proposal_lines, expires_at
           ) VALUES ($1, $2, 'PENDING_CUSTOMER', $3::jsonb, NOW() + INTERVAL '2 hours')
           RETURNING *`,
          [orderId, nextVersion, JSON.stringify(availabilitySummary)],
        );

        await client.query(
          `UPDATE orders SET status = 'PENDING_AVAILABILITY_DECISION' WHERE id = $1`,
          [orderId],
        );
        await client.query(
          `INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, reason)
           VALUES ($1, $2, 'PENDING_AVAILABILITY_DECISION', $3, 'Partial availability proposal generated')`,
          [orderId, order.status, ctx.actor.userId],
        );

        return {
          orderId,
          status: 'PENDING_AVAILABILITY_DECISION',
          proposal: propRes.rows[0],
        };
      }

      return this.allocateOrderLines(ctx, client, order, linesRes.rows);
    });
  }

  /**
   * Module J: Customer decides on partial availability proposal (PROCEED_WITH_AVAILABLE, WAIT, CANCEL).
   * Always revalidates live stock before confirming fulfillment.
   */
  async submitAvailabilityDecision(
    ctx: RequestContext,
    orderId: string,
    dto: AvailabilityDecisionDto,
  ) {
    return this.db.withTransaction(async (client) => {
      const order = await this.loadOrderForUpdate(client, orderId, ctx.actor);
      if (order.status !== 'PENDING_AVAILABILITY_DECISION') {
        throw new ConflictError(`Order ${orderId} is not awaiting availability decision`);
      }

      const propRes = await client.query<{
        id: string;
        status: string;
        proposal_lines: Array<{
          orderLineId: string;
          productId: string;
          availableQty: string;
        }>;
      }>(
        `SELECT * FROM order_availability_proposals
         WHERE order_id = $1 AND version_number = $2
         FOR UPDATE`,
        [orderId, dto.proposalVersion],
      );
      if (propRes.rows.length === 0) {
        throw new NotFoundError('AvailabilityProposal', `v${dto.proposalVersion}`);
      }
      const prop = propRes.rows[0]!;
      if (prop.status !== 'PENDING_CUSTOMER') {
        throw new ConflictError(`Proposal v${dto.proposalVersion} is ${prop.status}`);
      }

      if (dto.decision === 'CANCEL') {
        await client.query(
          `UPDATE order_availability_proposals
           SET status = 'CANCELLED', customer_decision = 'CANCEL', decided_by_user_id = $2, decided_at = NOW()
           WHERE id = $1`,
          [prop.id, ctx.actor.userId],
        );
        await client.query(
          `UPDATE orders SET status = 'CANCELLED', cancelled_reason = 'Customer declined partial availability' WHERE id = $1`,
          [orderId],
        );
        return { orderId, status: 'CANCELLED', decision: 'CANCEL' };
      }

      if (dto.decision === 'WAIT') {
        await client.query(
          `UPDATE order_availability_proposals
           SET status = 'WAIT_FOR_RESTOCK', customer_decision = 'WAIT', decided_by_user_id = $2, decided_at = NOW()
           WHERE id = $1`,
          [prop.id, ctx.actor.userId],
        );
        return { orderId, status: order.status, decision: 'WAIT' };
      }

      // PROCEED_WITH_AVAILABLE: Revalidate live stock & adjust confirmed_qty atomically
      await client.query(
        `UPDATE order_availability_proposals
         SET status = 'PROCEED_AVAILABLE', customer_decision = 'PROCEED_WITH_AVAILABLE',
             decided_by_user_id = $2, decided_at = NOW()
         WHERE id = $1`,
        [prop.id, ctx.actor.userId],
      );

      const linesToAllocate: Array<{
        id: string;
        product_id: string;
        requested_qty: string;
        unit_price_snapshot: string;
      }> = [];

      let revisedSubtotal = Money.zero('BDT');
      for (const pl of prop.proposal_lines) {
        const lineRes = await client.query<{
          id: string;
          product_id: string;
          unit_price_snapshot: string;
        }>(`SELECT id, product_id, unit_price_snapshot::text FROM order_lines WHERE id = $1`, [
          pl.orderLineId,
        ]);
        const line = lineRes.rows[0]!;
        const confirmedDec = new Decimal(pl.availableQty);
        const lineTotal = Money.of(line.unit_price_snapshot).multiply(confirmedDec).roundMoney();
        revisedSubtotal = revisedSubtotal.add(lineTotal);

        await client.query(
          `UPDATE order_lines SET confirmed_qty = $2, line_total = $3 WHERE id = $1`,
          [line.id, confirmedDec.toFixed(4), lineTotal.toFixed2()],
        );

        if (confirmedDec.greaterThan(0)) {
          linesToAllocate.push({
            id: line.id,
            product_id: line.product_id,
            requested_qty: confirmedDec.toFixed(4),
            unit_price_snapshot: line.unit_price_snapshot,
          });
        }
      }

      if (linesToAllocate.length === 0) {
        throw new ValidationDomainError('No available items remain to allocate');
      }

      const nextTotal = revisedSubtotal.add(Money.of(order.delivery_fee)).roundMoney();
      await client.query(
        `UPDATE orders SET subtotal_amount = $2, total_amount = $3 WHERE id = $1`,
        [orderId, revisedSubtotal.toFixed2(), nextTotal.toFixed2()],
      );

      return this.allocateOrderLines(ctx, client, order, linesToAllocate);
    });
  }

  private async allocateOrderLines(
    ctx: RequestContext,
    client: PoolClient,
    order: { id: string; status: string; payment_collection_mode: string },
    lines: Array<{
      id: string;
      product_id: string;
      requested_qty: string;
      unit_price_snapshot: string;
    }>,
  ) {
    // Group FEFO allocation slices by (source_location_id, source_organization_id) for split fulfillment
    const fulfillmentBuckets = new Map<
      string,
      {
        locationId: string;
        organizationId: string;
        sourceType: 'COMPANY_WAREHOUSE' | 'PARTNER_PHARMACY';
        items: Array<{
          orderLineId: string;
          slice: FefoAllocationSlice;
          unitPrice: string;
        }>;
      }
    >();

    for (const line of lines) {
      const slices = await this.inventory.reserveStockFEFO(
        ctx,
        {
          productId: line.product_id,
          quantity: line.requested_qty,
          orderId: order.id,
          orderLineId: line.id,
        },
        client,
      );

      let lineAllocated = new Decimal(0);
      for (const slice of slices) {
        lineAllocated = lineAllocated.plus(slice.reservedQty);
        const locRes = await client.query<{ org_type: string }>(
          `SELECT o.org_type FROM locations l JOIN organizations o ON o.id = l.organization_id WHERE l.id = $1`,
          [slice.locationId],
        );
        const sourceType =
          locRes.rows[0]?.org_type === 'PARTNER_PHARMACY'
            ? 'PARTNER_PHARMACY'
            : 'COMPANY_WAREHOUSE';

        // Look up the location's custodian organization
        const custOrgRes = await client.query<{ organization_id: string }>(
          `SELECT organization_id FROM locations WHERE id = $1`,
          [slice.locationId],
        );
        const orgId = custOrgRes.rows[0]!.organization_id;

        const bucketKey = `${slice.locationId}:${orgId}`;
        if (!fulfillmentBuckets.has(bucketKey)) {
          fulfillmentBuckets.set(bucketKey, {
            locationId: slice.locationId,
            organizationId: orgId,
            sourceType,
            items: [],
          });
        }
        fulfillmentBuckets.get(bucketKey)!.items.push({
          orderLineId: line.id,
          slice,
          unitPrice: line.unit_price_snapshot,
        });
      }

      await client.query(`UPDATE order_lines SET allocated_qty = $2 WHERE id = $1`, [
        line.id,
        lineAllocated.toFixed(4),
      ]);
    }

    const createdFulfillments: Array<{
      id: string;
      fulfillmentNumber: string;
      sourceType: string;
      locationId: string;
      subtotalAmount: string;
    }> = [];

    for (const bucket of fulfillmentBuckets.values()) {
      const ffNumber = `FF-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const subtotal = sumMoney(
        bucket.items.map((i) => Money.of(i.unitPrice).multiply(i.slice.reservedQty).roundMoney()),
      ).toFixed2();

      const collectionResp =
        order.payment_collection_mode === 'FULFILLMENT_SOURCE' ||
        (order.payment_collection_mode === 'HYBRID' && bucket.sourceType === 'PARTNER_PHARMACY')
          ? 'FULFILLMENT_SOURCE'
          : 'PLATFORM';

      const ffRes = await client.query<{ id: string }>(
        `INSERT INTO order_fulfillments (
           fulfillment_number, order_id, source_type, source_organization_id,
           source_location_id, status, collection_responsibility, subtotal_amount
         ) VALUES ($1, $2, $3, $4, $5, 'ALLOCATED', $6, $7)
         RETURNING id`,
        [
          ffNumber,
          order.id,
          bucket.sourceType,
          bucket.organizationId,
          bucket.locationId,
          collectionResp,
          subtotal,
        ],
      );
      const ffId = ffRes.rows[0]!.id;

      for (const item of bucket.items) {
        await client.query(
          `INSERT INTO order_fulfillment_allocations (
             fulfillment_id, order_line_id, inventory_balance_id, batch_id,
             reservation_id, allocated_qty, unit_price
           ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            ffId,
            item.orderLineId,
            item.slice.inventoryBalanceId,
            item.slice.batchId,
            item.slice.reservationId,
            item.slice.reservedQty,
            item.unitPrice,
          ],
        );
      }

      createdFulfillments.push({
        id: ffId,
        fulfillmentNumber: ffNumber,
        sourceType: bucket.sourceType,
        locationId: bucket.locationId,
        subtotalAmount: subtotal,
      });
    }

    await client.query(`UPDATE orders SET status = 'ALLOCATED' WHERE id = $1`, [order.id]);
    await client.query(
      `INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, reason)
       VALUES ($1, $2, 'ALLOCATED', $3, 'Inventory reserved and split fulfillments allocated')`,
      [order.id, order.status, ctx.actor.userId],
    );

    return {
      orderId: order.id,
      status: 'ALLOCATED',
      fulfillments: createdFulfillments,
    };
  }

  async cancelOrder(ctx: RequestContext, orderId: string, dto: CancelOrderDto) {
    return this.db.withTransaction(async (client) => {
      const order = await this.loadOrderForUpdate(client, orderId, ctx.actor);
      if (
        order.status === 'DELIVERED' ||
        order.status === 'COMPLETED' ||
        order.status === 'CANCELLED'
      ) {
        throw new ConflictError(`Cannot cancel order in status ${order.status}`);
      }

      const activeReservations = await client.query<{ id: string }>(
        `SELECT id FROM stock_reservations WHERE order_id = $1 AND status = 'ACTIVE'`,
        [orderId],
      );
      for (const res of activeReservations.rows) {
        await this.inventory.releaseReservation(ctx, res.id, client);
      }

      await client.query(
        `UPDATE order_fulfillments SET status = 'CANCELLED' WHERE order_id = $1 AND status NOT IN ('DELIVERED', 'CANCELLED')`,
        [orderId],
      );

      await client.query(
        `UPDATE orders SET status = 'CANCELLED', cancelled_reason = $2 WHERE id = $1`,
        [orderId, dto.reason],
      );

      await client.query(
        `INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, reason)
         VALUES ($1, $2, 'CANCELLED', $3, $4)`,
        [orderId, order.status, ctx.actor.userId, dto.reason],
      );

      return { orderId, status: 'CANCELLED', releasedReservations: activeReservations.rows.length };
    });
  }

  async requestReturn(ctx: RequestContext, orderId: string, dto: RequestReturnDto) {
    return this.db.withTransaction(async (client) => {
      const order = await this.loadOrderForUpdate(client, orderId, ctx.actor);
      const returnNumber = `RET-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const res = await client.query(
        `INSERT INTO order_returns (
           return_number, order_id, fulfillment_id, status, reason, refund_amount, requested_by
         ) VALUES ($1, $2, $3, 'REQUESTED', $4, $5, $6) RETURNING *`,
        [
          returnNumber,
          order.id,
          dto.fulfillmentId ?? null,
          dto.reason,
          Money.of(dto.refundAmount).toFixed2(),
          ctx.actor.userId,
        ],
      );
      return res.rows[0];
    });
  }

  async getOrder(actor: ActorPrincipal, orderId: string) {
    const res = await this.db.query<{ id: string; customer_id: string; user_id: string }>(
      `SELECT o.*, cp.user_id
       FROM orders o
       JOIN customer_profiles cp ON cp.id = o.customer_id
       WHERE o.id = $1`,
      [orderId],
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Order', orderId);
    }
    const order = res.rows[0]!;
    if (
      !actor.isGlobalAdmin &&
      !isVerifiedSuperAdmin(actor) &&
      !actor.permissions.has('orders:read:all') &&
      order.user_id !== actor.userId
    ) {
      throw new ForbiddenScopeError('Cannot access another customer order');
    }

    const lines = await this.db.query(`SELECT * FROM order_lines WHERE order_id = $1`, [orderId]);
    const fulfillments = await this.db.query(
      `SELECT * FROM order_fulfillments WHERE order_id = $1`,
      [orderId],
    );
    const proposals = await this.db.query(
      `SELECT * FROM order_availability_proposals WHERE order_id = $1 ORDER BY version_number DESC`,
      [orderId],
    );
    const statusHistory = await this.db.query(
      `SELECT id, from_status, to_status, changed_by, reason, created_at
       FROM order_status_history
       WHERE order_id = $1
       ORDER BY created_at ASC`,
      [orderId],
    );
    const deliveryAssignments = await this.db.query(
      `SELECT da.id, da.delivery_number, da.fulfillment_id, da.rider_id, rp.rider_code,
              da.delivery_mode, da.status, da.dispatched_at, da.delivered_at, da.created_at
       FROM delivery_assignments da
       LEFT JOIN rider_profiles rp ON rp.id = da.rider_id
       WHERE da.order_id = $1
       ORDER BY da.created_at DESC`,
      [orderId],
    );

    return {
      ...order,
      lines: lines.rows,
      fulfillments: fulfillments.rows,
      availabilityProposals: proposals.rows,
      statusHistory: statusHistory.rows,
      deliveryAssignments: deliveryAssignments.rows,
    };
  }

  async attachPrescription(ctx: RequestContext, orderId: string, dto: AttachPrescriptionDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const order = await this.loadOrderForUpdate(client, orderId, ctx.actor);
      if (['CANCELLED', 'DELIVERED', 'COMPLETED'].includes(order.status)) {
        throw new ConflictError(`Cannot attach prescription to order in status ${order.status}`);
      }

      const rxRes = await client.query<{ id: string; customer_id: string; status: string }>(
        `SELECT id, customer_id, status FROM prescriptions WHERE id = $1`,
        [dto.prescriptionId],
      );
      if (rxRes.rows.length === 0) {
        throw new NotFoundError('Prescription', dto.prescriptionId);
      }
      const rx = rxRes.rows[0]!;
      if (rx.customer_id !== order.customer_id && !isVerifiedSuperAdmin(ctx.actor)) {
        throw new ForbiddenScopeError('Prescription does not belong to order customer');
      }

      const updated = await client.query(
        `UPDATE orders SET prescription_id = $2, updated_at = NOW() WHERE id = $1 RETURNING *`,
        [orderId, dto.prescriptionId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'ORDER_PRESCRIPTION_ATTACHED',
          resourceType: 'order',
          resourceId: orderId,
          correlationId: ctx.correlationId,
          afterState: { prescriptionId: dto.prescriptionId },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async listReturns(actor: ActorPrincipal, query: ListOrderReturnsQueryDto) {
    const params: unknown[] = [];
    const conditions: string[] = [];

    if (
      !actor.isGlobalAdmin &&
      !isVerifiedSuperAdmin(actor) &&
      !actor.permissions.has('orders:read:all')
    ) {
      params.push(actor.userId);
      conditions.push(`cp.user_id = $${params.length}`);
    }

    if (query.status) {
      params.push(query.status);
      conditions.push(`r.status = $${params.length}`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM order_returns r
       JOIN orders o ON o.id = r.order_id
       JOIN customer_profiles cp ON cp.id = o.customer_id
       ${where}`,
      params,
    );
    const offset = (query.page - 1) * query.limit;
    const rows = await this.db.query(
      `SELECT r.*, o.order_number
       FROM order_returns r
       JOIN orders o ON o.id = r.order_id
       JOIN customer_profiles cp ON cp.id = o.customer_id
       ${where}
       ORDER BY r.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, query.limit, offset],
    );

    return buildPaginatedResult(
      rows.rows,
      Number(countRes.rows[0]?.count || 0),
      query.page,
      query.limit,
    );
  }

  async getReturn(actor: ActorPrincipal, returnId: string) {
    const res = await this.db.query<{
      id: string;
      order_id: string;
      order_number: string;
      user_id: string;
    }>(
      `SELECT r.*, o.order_number, cp.user_id
       FROM order_returns r
       JOIN orders o ON o.id = r.order_id
       JOIN customer_profiles cp ON cp.id = o.customer_id
       WHERE r.id = $1`,
      [returnId],
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('OrderReturn', returnId);
    }
    const row = res.rows[0]!;
    if (
      !actor.isGlobalAdmin &&
      !isVerifiedSuperAdmin(actor) &&
      !actor.permissions.has('orders:read:all') &&
      row.user_id !== actor.userId
    ) {
      throw new ForbiddenScopeError('Cannot access another customer return');
    }
    return row;
  }

  async approveReturn(ctx: RequestContext, returnId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const res = await client.query<{
        id: string;
        order_id: string;
        status: string;
        requested_by: string | null;
      }>(`SELECT id, order_id, status, requested_by FROM order_returns WHERE id = $1 FOR UPDATE`, [
        returnId,
      ]);
      if (res.rows.length === 0) throw new NotFoundError('OrderReturn', returnId);
      const ret = res.rows[0]!;
      if (ret.status !== 'REQUESTED') {
        throw new ConflictError(`Return ${returnId} cannot be approved from status ${ret.status}`);
      }
      if (ret.requested_by && ret.requested_by === ctx.actor.userId && !isVerifiedSuperAdmin(ctx.actor)) {
        throw new ForbiddenScopeError('Maker-checker violation: requester cannot approve own return');
      }

      const updated = await client.query(
        `UPDATE order_returns SET status = 'APPROVED', approved_by = $2 WHERE id = $1 RETURNING *`,
        [returnId, ctx.actor.userId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'ORDER_RETURN_APPROVED',
          resourceType: 'order_return',
          resourceId: returnId,
          correlationId: ctx.correlationId,
          beforeState: { status: ret.status },
          afterState: { status: 'APPROVED' },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async rejectReturn(ctx: RequestContext, returnId: string, dto: ReturnDecisionDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const res = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM order_returns WHERE id = $1 FOR UPDATE`,
        [returnId],
      );
      if (res.rows.length === 0) throw new NotFoundError('OrderReturn', returnId);
      const ret = res.rows[0]!;
      if (ret.status !== 'REQUESTED') {
        throw new ConflictError(`Return ${returnId} cannot be rejected from status ${ret.status}`);
      }

      const updated = await client.query(
        `UPDATE order_returns SET status = 'REJECTED', approved_by = $2 WHERE id = $1 RETURNING *`,
        [returnId, ctx.actor.userId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'ORDER_RETURN_REJECTED',
          resourceType: 'order_return',
          resourceId: returnId,
          correlationId: ctx.correlationId,
          beforeState: { status: ret.status },
          afterState: { status: 'REJECTED', reason: dto.reason ?? null },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async receiveReturnRestock(
    ctx: RequestContext,
    returnId: string,
    dto: ReceiveReturnRestockDto,
  ) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const res = await client.query<{
        id: string;
        order_id: string;
        fulfillment_id: string | null;
        status: string;
        refund_amount: string;
      }>(
        `SELECT id, order_id, fulfillment_id, status, refund_amount::text
         FROM order_returns WHERE id = $1 FOR UPDATE`,
        [returnId],
      );
      if (res.rows.length === 0) throw new NotFoundError('OrderReturn', returnId);
      const ret = res.rows[0]!;
      if (ret.status !== 'APPROVED') {
        throw new ConflictError(
          `Return ${returnId} must be APPROVED before warehouse receipt (current: ${ret.status})`,
        );
      }

      const updated = await client.query(
        `UPDATE order_returns SET status = 'RECEIVED_AT_WAREHOUSE' WHERE id = $1 RETURNING *`,
        [returnId],
      );

      await this.outbox.enqueue(client, {
        eventType: 'OrderReturnReceived',
        aggregateType: 'order_return',
        aggregateId: returnId,
        correlationId: ctx.correlationId,
        payload: {
          returnId,
          orderId: ret.order_id,
          fulfillmentId: ret.fulfillment_id,
          locationId: dto.locationId ?? null,
          restock: dto.restock ?? true,
          refundAmount: ret.refund_amount,
        },
      });

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'ORDER_RETURN_RECEIVED',
          resourceType: 'order_return',
          resourceId: returnId,
          locationId: dto.locationId ?? null,
          correlationId: ctx.correlationId,
          beforeState: { status: ret.status },
          afterState: {
            status: 'RECEIVED_AT_WAREHOUSE',
            restock: dto.restock ?? true,
            notes: dto.notes ?? null,
          },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async listOrders(actor: ActorPrincipal, query: ListOrdersQueryDto) {
    const params: unknown[] = [];
    const conditions: string[] = [];

    if (
      !actor.isGlobalAdmin &&
      !isVerifiedSuperAdmin(actor) &&
      !actor.permissions.has('orders:read:all')
    ) {
      params.push(actor.userId);
      conditions.push(`cp.user_id = $${params.length}`);
    }

    if (query.status?.trim()) {
      params.push(query.status.trim());
      conditions.push(`o.status = $${params.length}`);
    }

    if (query.search?.trim()) {
      params.push(`%${query.search.trim()}%`);
      conditions.push(
        `(o.order_number ILIKE $${params.length} OR u.full_name ILIKE $${params.length} OR u.phone ILIKE $${params.length})`,
      );
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRes = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM orders o
       JOIN customer_profiles cp ON cp.id = o.customer_id
       LEFT JOIN users u ON u.id = cp.user_id
       ${where}`,
      params,
    );
    const offset = (query.page - 1) * query.limit;
    const rows = await this.db.query(
      `SELECT o.*
       FROM orders o
       JOIN customer_profiles cp ON cp.id = o.customer_id
       LEFT JOIN users u ON u.id = cp.user_id
       ${where}
       ORDER BY o.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, query.limit, offset],
    );

    return buildPaginatedResult(
      rows.rows,
      Number(countRes.rows[0]?.count || 0),
      query.page,
      query.limit,
    );
  }

  private async loadOrderForUpdate(client: PoolClient, orderId: string, actor: ActorPrincipal) {
    const res = await client.query<{
      id: string;
      customer_id: string;
      customer_user_id: string;
      status: string;
      requires_prescription: boolean;
      prescription_id: string | null;
      payment_collection_mode: string;
      delivery_fee: string;
    }>(
      `SELECT o.id, o.customer_id, cp.user_id AS customer_user_id, o.status,
              o.requires_prescription, o.prescription_id, o.payment_collection_mode,
              o.delivery_fee::text
       FROM orders o
       JOIN customer_profiles cp ON cp.id = o.customer_id
       WHERE o.id = $1
       FOR UPDATE OF o`,
      [orderId],
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Order', orderId);
    }
    const order = res.rows[0]!;
    if (
      !actor.isGlobalAdmin &&
      !isVerifiedSuperAdmin(actor) &&
      !actor.permissions.has('orders:manage') &&
      order.customer_user_id !== actor.userId
    ) {
      throw new ForbiddenScopeError('Cannot mutate another customer order');
    }
    return order;
  }
}
