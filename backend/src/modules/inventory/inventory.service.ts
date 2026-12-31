import { Injectable } from '@nestjs/common';
import Decimal from 'decimal.js';
import type { PoolClient } from 'pg';
import {
  ActorPrincipal,
  hasLocationScope,
  isVerifiedSuperAdmin,
  RequestContext,
} from '../../common/context/request-context';
import {
  ConflictError,
  ForbiddenScopeError,
  InsufficientStockError,
  NotFoundError,
  ValidationDomainError,
} from '../../common/errors/domain.errors';
import { Money } from '../../common/money/money';
import { buildPaginatedResult } from '../../common/pagination/pagination.dto';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { OutboxService } from '../../infrastructure/outbox/outbox.service';
import { AuditService } from '../audit/audit.service';
import {
  CreateBinDto,
  CreateTransferDto,
  ListInventoryQueryDto,
  ListLedgerQueryDto,
  QuarantineBatchDto,
  ReceiveStockDto,
  RejectAdjustmentDto,
  RequestAdjustmentDto,
  ReserveStockDto,
} from './dto/inventory.dto';

export interface FefoAllocationSlice {
  reservationId: string;
  inventoryBalanceId: string;
  batchId: string;
  locationId: string;
  ownerOrganizationId: string;
  ownershipType: string;
  reservedQty: string;
  unitCost: string;
}

@Injectable()
export class InventoryService {
  constructor(
    private readonly db: DatabaseService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
  ) {}

  async createBin(ctx: RequestContext, dto: CreateBinDto) {
    await this.assertLocationAccess(ctx.actor, dto.locationId);
    const res = await this.db.query(
      `INSERT INTO warehouse_bins (location_id, bin_code, zone_type)
       VALUES ($1, $2, $3) RETURNING *`,
      [dto.locationId, dto.binCode, dto.zoneType],
    );
    return res.rows[0];
  }

  /**
   * Transactional receipt of stock into a physical location with explicit legal ownership.
   */
  async receiveStock(ctx: RequestContext, dto: ReceiveStockDto, existingClient?: PoolClient) {
    await this.assertLocationAccess(ctx.actor, dto.locationId);
    const qty = new Decimal(dto.quantity);
    if (qty.lessThanOrEqualTo(0)) {
      throw new ValidationDomainError('Receipt quantity must be positive');
    }
    const expiry = new Date(dto.expiryDate);
    if (Number.isNaN(expiry.getTime()) || expiry <= new Date()) {
      throw new ValidationDomainError(
        'Cannot receive already-expired batch into available inventory',
      );
    }

    const execute = async (client: PoolClient) => {
      // Upsert or lock batch
      const batchRes = await client.query<{ id: string; recall_status: string }>(
        `SELECT id, recall_status FROM product_batches WHERE product_id = $1 AND batch_number = $2`,
        [dto.productId, dto.batchNumber],
      );
      let batchId: string;
      if (batchRes.rows.length === 0) {
        const insertedBatch = await client.query<{ id: string }>(
          `INSERT INTO product_batches (product_id, batch_number, expiry_date, unit_cost)
           VALUES ($1, $2, $3::date, $4) RETURNING id`,
          [dto.productId, dto.batchNumber, dto.expiryDate, Money.of(dto.unitCost).toFixed4()],
        );
        batchId = insertedBatch.rows[0]!.id;
      } else {
        if (batchRes.rows[0]!.recall_status !== 'CLEAR') {
          throw new ConflictError(`Batch ${dto.batchNumber} is ${batchRes.rows[0]!.recall_status}`);
        }
        batchId = batchRes.rows[0]!.id;
      }

      // Lock or create inventory_balance for (location, bin, product, batch, owner, ownershipType)
      const balFind = await client.query<{ id: string }>(
        `SELECT id FROM inventory_balances
         WHERE location_id = $1
           AND ($2::uuid IS NULL AND bin_id IS NULL OR bin_id = $2::uuid)
           AND product_id = $3
           AND batch_id = $4
           AND owner_organization_id = $5
           AND ownership_type = $6
         FOR UPDATE`,
        [
          dto.locationId,
          dto.binId ?? null,
          dto.productId,
          batchId,
          dto.ownerOrganizationId,
          dto.ownershipType,
        ],
      );

      let balanceId: string;
      if (balFind.rows.length === 0) {
        const balInsert = await client.query<{ id: string }>(
          `INSERT INTO inventory_balances (
             location_id, bin_id, product_id, batch_id, owner_organization_id, ownership_type, available_qty
           ) VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id`,
          [
            dto.locationId,
            dto.binId ?? null,
            dto.productId,
            batchId,
            dto.ownerOrganizationId,
            dto.ownershipType,
            qty.toFixed(4),
          ],
        );
        balanceId = balInsert.rows[0]!.id;
      } else {
        balanceId = balFind.rows[0]!.id;
        await client.query(
          `UPDATE inventory_balances
           SET available_qty = available_qty + $2
           WHERE id = $1`,
          [balanceId, qty.toFixed(4)],
        );
      }

      const ledgerRes = await client.query<{ id: string }>(
        `INSERT INTO stock_ledger_entries (
           inventory_balance_id, location_id, product_id, batch_id, owner_organization_id,
           movement_type, qty_delta_available, unit_cost, reference_type, reference_id, reason, created_by
         ) VALUES ($1, $2, $3, $4, $5, 'RECEIPT', $6, $7, $8, $9, $10, $11)
         RETURNING id`,
        [
          balanceId,
          dto.locationId,
          dto.productId,
          batchId,
          dto.ownerOrganizationId,
          qty.toFixed(4),
          Money.of(dto.unitCost).toFixed4(),
          dto.referenceType,
          dto.referenceId,
          dto.reason ?? 'Stock receipt',
          ctx.actor.userId,
        ],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'STOCK_RECEIVED',
          resourceType: 'inventory_balance',
          resourceId: balanceId,
          locationId: dto.locationId,
          correlationId: ctx.correlationId,
          afterState: {
            productId: dto.productId,
            batchId,
            qty: qty.toFixed(4),
            ownershipType: dto.ownershipType,
          },
        },
        client,
      );

      return { balanceId, batchId, ledgerEntryId: ledgerRes.rows[0]!.id };
    };

    if (existingClient) {
      return execute(existingClient);
    }
    return this.db.withTransaction(execute);
  }

  /**
   * Concurrency-safe FEFO reservation using PostgreSQL SELECT ... FOR UPDATE.
   * Guarantees zero overselling under simultaneous requests and excludes expired/recalled batches.
   */
  async reserveStockFEFO(
    ctx: RequestContext,
    dto: ReserveStockDto,
    existingClient?: PoolClient,
  ): Promise<FefoAllocationSlice[]> {
    const requested = new Decimal(dto.quantity);
    if (requested.lessThanOrEqualTo(0)) {
      throw new ValidationDomainError('Reservation quantity must be positive');
    }

    const execute = async (client: PoolClient): Promise<FefoAllocationSlice[]> => {
      // Lock candidate balances deterministically by expiry_date ASC, balance id ASC (FEFO)
      const candidates = await client.query<{
        id: string;
        location_id: string;
        batch_id: string;
        owner_organization_id: string;
        ownership_type: string;
        available_qty: string;
        unit_cost: string;
      }>(
        `SELECT ib.id, ib.location_id, ib.batch_id, ib.owner_organization_id,
                ib.ownership_type, ib.available_qty::text, pb.unit_cost::text
         FROM inventory_balances ib
         JOIN product_batches pb ON pb.id = ib.batch_id
         JOIN locations loc ON loc.id = ib.location_id
         WHERE ib.product_id = $1
           AND ib.available_qty > 0
           AND pb.recall_status = 'CLEAR'
           AND pb.expiry_date > CURRENT_DATE
           AND loc.status = 'ACTIVE'
           AND ($2::uuid IS NULL OR ib.location_id = $2::uuid)
           AND ($3::uuid IS NULL OR ib.owner_organization_id = $3::uuid)
         ORDER BY pb.expiry_date ASC, ib.id ASC
         FOR UPDATE OF ib`,
        [dto.productId, dto.locationId ?? null, dto.ownerOrganizationId ?? null],
      );

      const totalAvailable = candidates.rows.reduce(
        (acc, r) => acc.plus(new Decimal(r.available_qty)),
        new Decimal(0),
      );
      if (totalAvailable.lessThan(requested)) {
        throw new InsufficientStockError(
          dto.productId,
          requested.toFixed(4),
          totalAvailable.toFixed(4),
        );
      }

      let remaining = requested;
      const slices: FefoAllocationSlice[] = [];

      for (const bal of candidates.rows) {
        if (remaining.lessThanOrEqualTo(0)) break;
        const avail = new Decimal(bal.available_qty);
        const take = Decimal.min(avail, remaining);

        await client.query(
          `UPDATE inventory_balances
           SET available_qty = available_qty - $2,
               reserved_qty = reserved_qty + $2
           WHERE id = $1 AND available_qty >= $2`,
          [bal.id, take.toFixed(4)],
        );

        const resRow = await client.query<{ id: string }>(
          `INSERT INTO stock_reservations (
             inventory_balance_id, order_id, order_line_id, product_id, batch_id,
             location_id, owner_organization_id, reserved_qty, status, expires_at, created_by
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'ACTIVE', NOW() + INTERVAL '30 minutes', $9)
           RETURNING id`,
          [
            bal.id,
            dto.orderId ?? null,
            dto.orderLineId ?? null,
            dto.productId,
            bal.batch_id,
            bal.location_id,
            bal.owner_organization_id,
            take.toFixed(4),
            ctx.actor.userId,
          ],
        );
        const reservationId = resRow.rows[0]!.id;

        await client.query(
          `INSERT INTO stock_ledger_entries (
             inventory_balance_id, location_id, product_id, batch_id, owner_organization_id,
             movement_type, qty_delta_available, qty_delta_reserved, unit_cost,
             reference_type, reference_id, reason, created_by
           ) VALUES ($1, $2, $3, $4, $5, 'RESERVE', $6, $7, $8, 'STOCK_RESERVATION', $9, 'FEFO reservation', $10)`,
          [
            bal.id,
            bal.location_id,
            dto.productId,
            bal.batch_id,
            bal.owner_organization_id,
            take.negated().toFixed(4),
            take.toFixed(4),
            bal.unit_cost,
            reservationId,
            ctx.actor.userId,
          ],
        );

        slices.push({
          reservationId,
          inventoryBalanceId: bal.id,
          batchId: bal.batch_id,
          locationId: bal.location_id,
          ownerOrganizationId: bal.owner_organization_id,
          ownershipType: bal.ownership_type,
          reservedQty: take.toFixed(4),
          unitCost: bal.unit_cost,
        });
        remaining = remaining.minus(take);
      }

      await this.outbox.enqueue(client, {
        eventType: 'StockReserved',
        aggregateType: 'product',
        aggregateId: dto.productId,
        correlationId: ctx.correlationId,
        payload: {
          orderId: dto.orderId ?? null,
          productId: dto.productId,
          totalReserved: requested.toFixed(4),
          sliceCount: slices.length,
        },
      });

      return slices;
    };

    if (existingClient) {
      return execute(existingClient);
    }
    return this.db.withTransaction(execute);
  }

  async releaseReservation(
    ctx: RequestContext,
    reservationId: string,
    existingClient?: PoolClient,
  ) {
    const execute = async (client: PoolClient) => {
      const resRow = await client.query<{
        id: string;
        inventory_balance_id: string;
        product_id: string;
        batch_id: string;
        location_id: string;
        owner_organization_id: string;
        reserved_qty: string;
        status: string;
      }>(`SELECT * FROM stock_reservations WHERE id = $1 FOR UPDATE`, [reservationId]);

      if (resRow.rows.length === 0) {
        throw new NotFoundError('StockReservation', reservationId);
      }
      const r = resRow.rows[0]!;
      if (r.status !== 'ACTIVE') {
        throw new ConflictError(`Reservation ${reservationId} is already ${r.status}`);
      }

      await client.query(
        `UPDATE inventory_balances
         SET available_qty = available_qty + $2,
             reserved_qty = reserved_qty - $2
         WHERE id = $1 AND reserved_qty >= $2`,
        [r.inventory_balance_id, r.reserved_qty],
      );

      await client.query(`UPDATE stock_reservations SET status = 'RELEASED' WHERE id = $1`, [
        reservationId,
      ]);

      await client.query(
        `INSERT INTO stock_ledger_entries (
           inventory_balance_id, location_id, product_id, batch_id, owner_organization_id,
           movement_type, qty_delta_available, qty_delta_reserved, reference_type, reference_id, reason, created_by
         ) VALUES ($1, $2, $3, $4, $5, 'RELEASE', $6, $7, 'STOCK_RESERVATION', $8, 'Reservation released', $9)`,
        [
          r.inventory_balance_id,
          r.location_id,
          r.product_id,
          r.batch_id,
          r.owner_organization_id,
          r.reserved_qty,
          new Decimal(r.reserved_qty).negated().toFixed(4),
          reservationId,
          ctx.actor.userId,
        ],
      );

      await this.outbox.enqueue(client, {
        eventType: 'StockReleased',
        aggregateType: 'stock_reservation',
        aggregateId: reservationId,
        correlationId: ctx.correlationId,
        payload: { reservationId, productId: r.product_id, qty: r.reserved_qty },
      });

      return { reservationId, status: 'RELEASED', releasedQty: r.reserved_qty };
    };

    if (existingClient) return execute(existingClient);
    return this.db.withTransaction(execute);
  }

  async fulfillReservationDispatch(
    ctx: RequestContext,
    reservationId: string,
    existingClient?: PoolClient,
  ) {
    const execute = async (client: PoolClient) => {
      const resRow = await client.query<{
        id: string;
        inventory_balance_id: string;
        product_id: string;
        batch_id: string;
        location_id: string;
        owner_organization_id: string;
        reserved_qty: string;
        status: string;
      }>(`SELECT * FROM stock_reservations WHERE id = $1 FOR UPDATE`, [reservationId]);

      if (resRow.rows.length === 0) {
        throw new NotFoundError('StockReservation', reservationId);
      }
      const r = resRow.rows[0]!;
      if (r.status !== 'ACTIVE') {
        throw new ConflictError(
          `Reservation ${reservationId} cannot be fulfilled from ${r.status}`,
        );
      }

      await client.query(
        `UPDATE inventory_balances
         SET reserved_qty = reserved_qty - $2
         WHERE id = $1 AND reserved_qty >= $2`,
        [r.inventory_balance_id, r.reserved_qty],
      );

      await client.query(`UPDATE stock_reservations SET status = 'FULFILLED' WHERE id = $1`, [
        reservationId,
      ]);

      await client.query(
        `INSERT INTO stock_ledger_entries (
           inventory_balance_id, location_id, product_id, batch_id, owner_organization_id,
           movement_type, qty_delta_reserved, reference_type, reference_id, reason, created_by
         ) VALUES ($1, $2, $3, $4, $5, 'DISPATCH', $6, 'STOCK_RESERVATION', $7, 'Dispatched to fulfillment', $8)`,
        [
          r.inventory_balance_id,
          r.location_id,
          r.product_id,
          r.batch_id,
          r.owner_organization_id,
          new Decimal(r.reserved_qty).negated().toFixed(4),
          reservationId,
          ctx.actor.userId,
        ],
      );

      return { reservationId, status: 'FULFILLED', dispatchedQty: r.reserved_qty };
    };

    if (existingClient) return execute(existingClient);
    return this.db.withTransaction(execute);
  }

  async requestAdjustment(ctx: RequestContext, dto: RequestAdjustmentDto) {
    const delta = new Decimal(dto.qtyDelta);
    if (delta.isZero()) {
      throw new ValidationDomainError('Adjustment delta cannot be zero');
    }

    const balRes = await this.db.query<{ location_id: string }>(
      `SELECT location_id FROM inventory_balances WHERE id = $1`,
      [dto.inventoryBalanceId],
    );
    if (balRes.rows.length === 0) {
      throw new NotFoundError('InventoryBalance', dto.inventoryBalanceId);
    }
    await this.assertLocationAccess(ctx.actor, balRes.rows[0]!.location_id);

    const adjNum = `ADJ-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const res = await this.db.query(
      `INSERT INTO stock_adjustments (
         adjustment_number, location_id, inventory_balance_id, adjustment_type,
         qty_delta, reason, status, requested_by
       ) VALUES ($1, $2, $3, $4, $5, $6, 'PENDING_APPROVAL', $7)
       RETURNING *`,
      [
        adjNum,
        balRes.rows[0]!.location_id,
        dto.inventoryBalanceId,
        dto.adjustmentType,
        delta.toFixed(4),
        dto.reason,
        ctx.actor.userId,
      ],
    );
    return res.rows[0];
  }

  async approveAndPostAdjustment(ctx: RequestContext, adjustmentId: string) {
    return this.db.withTransaction(async (client) => {
      const adjRes = await client.query<{
        id: string;
        inventory_balance_id: string;
        location_id: string;
        qty_delta: string;
        reason: string;
        status: string;
        requested_by: string | null;
      }>(`SELECT * FROM stock_adjustments WHERE id = $1 FOR UPDATE`, [adjustmentId]);

      if (adjRes.rows.length === 0) {
        throw new NotFoundError('StockAdjustment', adjustmentId);
      }
      const adj = adjRes.rows[0]!;
      if (adj.status !== 'PENDING_APPROVAL') {
        throw new ConflictError(`Adjustment ${adjustmentId} is already ${adj.status}`);
      }
      if (
        adj.requested_by &&
        adj.requested_by === ctx.actor.userId &&
        !isVerifiedSuperAdmin(ctx.actor)
      ) {
        throw new ForbiddenScopeError(
          'Maker-checker violation: requester cannot approve own stock adjustment',
        );
      }

      const balRes = await client.query<{
        id: string;
        product_id: string;
        batch_id: string;
        owner_organization_id: string;
        available_qty: string;
      }>(`SELECT * FROM inventory_balances WHERE id = $1 FOR UPDATE`, [adj.inventory_balance_id]);

      const bal = balRes.rows[0]!;
      const delta = new Decimal(adj.qty_delta);
      const nextAvail = new Decimal(bal.available_qty).plus(delta);
      if (nextAvail.isNegative()) {
        throw new InsufficientStockError(bal.product_id, delta.abs().toFixed(4), bal.available_qty);
      }

      await client.query(`UPDATE inventory_balances SET available_qty = $2 WHERE id = $1`, [
        bal.id,
        nextAvail.toFixed(4),
      ]);

      await client.query(
        `INSERT INTO stock_ledger_entries (
           inventory_balance_id, location_id, product_id, batch_id, owner_organization_id,
           movement_type, qty_delta_available, reference_type, reference_id, reason, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'STOCK_ADJUSTMENT', $8, $9, $10)`,
        [
          bal.id,
          adj.location_id,
          bal.product_id,
          bal.batch_id,
          bal.owner_organization_id,
          delta.isPositive() ? 'ADJUSTMENT_POSITIVE' : 'ADJUSTMENT_NEGATIVE',
          delta.toFixed(4),
          adj.id,
          adj.reason,
          ctx.actor.userId,
        ],
      );

      const updated = await client.query(
        `UPDATE stock_adjustments
         SET status = 'POSTED', approved_by = $2, approved_at = NOW()
         WHERE id = $1 RETURNING *`,
        [adjustmentId, ctx.actor.userId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'STOCK_ADJUSTMENT_POSTED',
          resourceType: 'stock_adjustment',
          resourceId: adjustmentId,
          locationId: adj.location_id,
          correlationId: ctx.correlationId,
          afterState: { delta: adj.qty_delta, reason: adj.reason },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async quarantineOrRecallBatch(ctx: RequestContext, batchId: string, dto: QuarantineBatchDto) {
    return this.db.withTransaction(async (client) => {
      const batchRes = await client.query<{ id: string; product_id: string }>(
        `SELECT id, product_id FROM product_batches WHERE id = $1 FOR UPDATE`,
        [batchId],
      );
      if (batchRes.rows.length === 0) {
        throw new NotFoundError('ProductBatch', batchId);
      }

      await client.query(
        `UPDATE product_batches
         SET recall_status = $2, recall_reason = $3, recalled_at = NOW()
         WHERE id = $1`,
        [batchId, dto.status, dto.reason],
      );

      const balances = await client.query<{
        id: string;
        location_id: string;
        product_id: string;
        owner_organization_id: string;
        available_qty: string;
      }>(
        `SELECT id, location_id, product_id, owner_organization_id, available_qty::text
         FROM inventory_balances
         WHERE batch_id = $1 AND available_qty > 0
         FOR UPDATE`,
        [batchId],
      );

      for (const bal of balances.rows) {
        await client.query(
          `UPDATE inventory_balances
           SET available_qty = 0,
               quarantined_qty = quarantined_qty + $2
           WHERE id = $1`,
          [bal.id, bal.available_qty],
        );

        await client.query(
          `INSERT INTO stock_ledger_entries (
             inventory_balance_id, location_id, product_id, batch_id, owner_organization_id,
             movement_type, qty_delta_available, qty_delta_quarantined, reference_type, reference_id, reason, created_by
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'BATCH_QUARANTINE', $4, $9, $10)`,
          [
            bal.id,
            bal.location_id,
            bal.product_id,
            batchId,
            bal.owner_organization_id,
            dto.status === 'RECALLED' ? 'RECALL_LOCK' : 'QUARANTINE_IN',
            new Decimal(bal.available_qty).negated().toFixed(4),
            bal.available_qty,
            dto.reason,
            ctx.actor.userId,
          ],
        );
      }

      return { batchId, status: dto.status, affectedBalances: balances.rows.length };
    });
  }

  async createAndExecuteTransfer(ctx: RequestContext, dto: CreateTransferDto) {
    await this.assertLocationAccess(ctx.actor, dto.fromLocationId);
    const qty = new Decimal(dto.quantity);
    if (qty.lessThanOrEqualTo(0)) {
      throw new ValidationDomainError('Transfer quantity must be positive');
    }

    return this.db.withTransaction(async (client) => {
      const srcRes = await client.query<{
        id: string;
        ownership_type: string;
        available_qty: string;
      }>(
        `SELECT id, ownership_type, available_qty::text
         FROM inventory_balances
         WHERE location_id = $1 AND product_id = $2 AND batch_id = $3 AND owner_organization_id = $4
         ORDER BY id ASC
         LIMIT 1
         FOR UPDATE`,
        [dto.fromLocationId, dto.productId, dto.batchId, dto.ownerOrganizationId],
      );
      if (srcRes.rows.length === 0 || new Decimal(srcRes.rows[0]!.available_qty).lessThan(qty)) {
        throw new InsufficientStockError(
          dto.productId,
          qty.toFixed(4),
          srcRes.rows[0]?.available_qty ?? '0',
        );
      }
      const src = srcRes.rows[0]!;

      const transferNum = `TRF-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const trfRes = await client.query<{ id: string }>(
        `INSERT INTO stock_transfers (transfer_number, from_location_id, to_location_id, status, requested_by, notes)
         VALUES ($1, $2, $3, 'IN_TRANSIT', $4, $5) RETURNING id`,
        [transferNum, dto.fromLocationId, dto.toLocationId, ctx.actor.userId, dto.notes ?? null],
      );
      const transferId = trfRes.rows[0]!.id;

      await client.query(
        `INSERT INTO stock_transfer_lines (
           transfer_id, product_id, batch_id, owner_organization_id, requested_qty, dispatched_qty
         ) VALUES ($1, $2, $3, $4, $5, $5)`,
        [transferId, dto.productId, dto.batchId, dto.ownerOrganizationId, qty.toFixed(4)],
      );

      await client.query(
        `UPDATE inventory_balances SET available_qty = available_qty - $2 WHERE id = $1`,
        [src.id, qty.toFixed(4)],
      );

      await client.query(
        `INSERT INTO stock_ledger_entries (
           inventory_balance_id, location_id, product_id, batch_id, owner_organization_id,
           movement_type, qty_delta_available, reference_type, reference_id, reason, created_by
         ) VALUES ($1, $2, $3, $4, $5, 'TRANSFER_OUT', $6, 'STOCK_TRANSFER', $7, 'Transfer dispatched', $8)`,
        [
          src.id,
          dto.fromLocationId,
          dto.productId,
          dto.batchId,
          dto.ownerOrganizationId,
          qty.negated().toFixed(4),
          transferId,
          ctx.actor.userId,
        ],
      );

      return { transferId, transferNumber: transferNum, status: 'IN_TRANSIT' };
    });
  }

  async receiveTransfer(ctx: RequestContext, transferId: string) {
    return this.db.withTransaction(async (client) => {
      const trfRes = await client.query<{
        id: string;
        from_location_id: string;
        to_location_id: string;
        status: string;
      }>(
        `SELECT id, from_location_id, to_location_id, status FROM stock_transfers WHERE id = $1 FOR UPDATE`,
        [transferId],
      );
      if (trfRes.rows.length === 0) {
        throw new NotFoundError('StockTransfer', transferId);
      }
      const trf = trfRes.rows[0]!;
      if (trf.status !== 'IN_TRANSIT') {
        throw new ConflictError(`Transfer ${transferId} is ${trf.status}`);
      }
      await this.assertLocationAccess(ctx.actor, trf.to_location_id);

      const lines = await client.query<{
        id: string;
        product_id: string;
        batch_id: string;
        owner_organization_id: string;
        dispatched_qty: string;
      }>(`SELECT * FROM stock_transfer_lines WHERE transfer_id = $1`, [transferId]);

      for (const line of lines.rows) {
        const srcOwnerRes = await client.query<{ ownership_type: string }>(
          `SELECT ownership_type
           FROM inventory_balances
           WHERE location_id = $1 AND product_id = $2 AND batch_id = $3 AND owner_organization_id = $4
           ORDER BY id ASC LIMIT 1`,
          [trf.from_location_id, line.product_id, line.batch_id, line.owner_organization_id],
        );
        let ownershipType = srcOwnerRes.rows[0]?.ownership_type;
        if (!ownershipType) {
          const orgRes = await client.query<{ org_type: string }>(
            `SELECT org_type FROM organizations WHERE id = $1`,
            [line.owner_organization_id],
          );
          ownershipType =
            orgRes.rows[0]?.org_type === 'PARTNER_PHARMACY' ? 'PARTNER_OWNED' : 'COMPANY_OWNED';
        }

        const balFind = await client.query<{ id: string }>(
          `SELECT id FROM inventory_balances
           WHERE location_id = $1 AND bin_id IS NULL AND product_id = $2 AND batch_id = $3
             AND owner_organization_id = $4 AND ownership_type = $5
           FOR UPDATE`,
          [
            trf.to_location_id,
            line.product_id,
            line.batch_id,
            line.owner_organization_id,
            ownershipType,
          ],
        );

        let destBalanceId: string;
        if (balFind.rows.length === 0) {
          const ins = await client.query<{ id: string }>(
            `INSERT INTO inventory_balances (
               location_id, product_id, batch_id, owner_organization_id, ownership_type, available_qty
             ) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
            [
              trf.to_location_id,
              line.product_id,
              line.batch_id,
              line.owner_organization_id,
              ownershipType,
              line.dispatched_qty,
            ],
          );
          destBalanceId = ins.rows[0]!.id;
        } else {
          destBalanceId = balFind.rows[0]!.id;
          await client.query(
            `UPDATE inventory_balances SET available_qty = available_qty + $2 WHERE id = $1`,
            [destBalanceId, line.dispatched_qty],
          );
        }

        await client.query(
          `INSERT INTO stock_ledger_entries (
             inventory_balance_id, location_id, product_id, batch_id, owner_organization_id,
             movement_type, qty_delta_available, reference_type, reference_id, reason, created_by
           ) VALUES ($1, $2, $3, $4, $5, 'TRANSFER_IN', $6, 'STOCK_TRANSFER', $7, 'Transfer received', $8)`,
          [
            destBalanceId,
            trf.to_location_id,
            line.product_id,
            line.batch_id,
            line.owner_organization_id,
            line.dispatched_qty,
            transferId,
            ctx.actor.userId,
          ],
        );

        await client.query(
          `UPDATE stock_transfer_lines SET received_qty = dispatched_qty WHERE id = $1`,
          [line.id],
        );
      }

      await client.query(
        `UPDATE stock_transfers SET status = 'RECEIVED', received_by = $2 WHERE id = $1`,
        [transferId, ctx.actor.userId],
      );

      return { transferId, status: 'RECEIVED' };
    });
  }

  async reconcileBalanceToLedger(balanceId: string) {
    const res = await this.db.query<{
      available_qty: string;
      reserved_qty: string;
      quarantined_qty: string;
      ledger_available: string;
      ledger_reserved: string;
      ledger_quarantined: string;
    }>(
      `SELECT ib.available_qty::text, ib.reserved_qty::text, ib.quarantined_qty::text,
              COALESCE(SUM(sle.qty_delta_available), 0)::text AS ledger_available,
              COALESCE(SUM(sle.qty_delta_reserved), 0)::text AS ledger_reserved,
              COALESCE(SUM(sle.qty_delta_quarantined), 0)::text AS ledger_quarantined
       FROM inventory_balances ib
       LEFT JOIN stock_ledger_entries sle ON sle.inventory_balance_id = ib.id
       WHERE ib.id = $1
       GROUP BY ib.id`,
      [balanceId],
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('InventoryBalance', balanceId);
    }
    const r = res.rows[0]!;
    const reconciled =
      new Decimal(r.available_qty).equals(r.ledger_available) &&
      new Decimal(r.reserved_qty).equals(r.ledger_reserved) &&
      new Decimal(r.quarantined_qty).equals(r.ledger_quarantined);
    return { balanceId, reconciled, ...r };
  }

  async listInventory(actor: ActorPrincipal, query: ListInventoryQueryDto) {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor)) {
      const orgIds = actor.scopes
        .map((s) => s.organizationId)
        .filter((id): id is string => Boolean(id));
      const locIds = actor.scopes
        .map((s) => s.locationId)
        .filter((id): id is string => Boolean(id));
      if (orgIds.length === 0 && locIds.length === 0) {
        throw new ForbiddenScopeError('Scope required to inspect inventory balances');
      }
      params.push(orgIds, locIds);
      conditions.push(
        `(loc.organization_id = ANY($${params.length - 1}::uuid[]) OR ib.owner_organization_id = ANY($${params.length - 1}::uuid[]) OR ib.location_id = ANY($${params.length}::uuid[]))`,
      );
    }

    if (query.locationId) {
      params.push(query.locationId);
      conditions.push(`ib.location_id = $${params.length}`);
    }
    if (query.productId) {
      params.push(query.productId);
      conditions.push(`ib.product_id = $${params.length}`);
    }
    if (query.ownerOrganizationId) {
      params.push(query.ownerOrganizationId);
      conditions.push(`ib.owner_organization_id = $${params.length}`);
    }
    if (query.expiringWithinDays) {
      params.push(query.expiringWithinDays);
      conditions.push(`pb.expiry_date <= CURRENT_DATE + ($${params.length}::int)`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (query.page - 1) * query.limit;

    const countRes = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM inventory_balances ib
       JOIN product_batches pb ON pb.id = ib.batch_id
       JOIN locations loc ON loc.id = ib.location_id
       ${where}`,
      params,
    );

    const rows = await this.db.query(
      `SELECT ib.*, pb.batch_number, pb.expiry_date, pb.recall_status, pb.unit_cost,
              cp.sku, cp.brand_name, loc.code AS location_code, loc.name AS location_name,
              org.name AS owner_organization_name
       FROM inventory_balances ib
       JOIN product_batches pb ON pb.id = ib.batch_id
       JOIN catalog_products cp ON cp.id = ib.product_id
       JOIN locations loc ON loc.id = ib.location_id
       JOIN organizations org ON org.id = ib.owner_organization_id
       ${where}
       ORDER BY pb.expiry_date ASC, ib.id ASC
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

  private async assertLocationAccess(actor: ActorPrincipal, locationId: string) {
    if (actor.isGlobalAdmin || isVerifiedSuperAdmin(actor)) return;
    const res = await this.db.query<{ organization_id: string }>(
      `SELECT organization_id FROM locations WHERE id = $1`,
      [locationId],
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Location', locationId);
    }
    if (!hasLocationScope(actor, locationId, res.rows[0]!.organization_id)) {
      throw new ForbiddenScopeError(`No access to warehouse/location ${locationId}`);
    }
  }

  async listBins(actor: ActorPrincipal, locationId?: string) {
    const params: unknown[] = [];
    const conditions: string[] = [];
    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor)) {
      const orgIds = actor.scopes.map((s) => s.organizationId).filter((v): v is string => Boolean(v));
      const locIds = actor.scopes.map((s) => s.locationId).filter((v): v is string => Boolean(v));
      if (orgIds.length === 0 && locIds.length === 0) return [];
      params.push(orgIds, locIds);
      conditions.push(`(l.organization_id = ANY($1::uuid[]) OR wb.location_id = ANY($2::uuid[]))`);
    }
    if (locationId) {
      params.push(locationId);
      conditions.push(`wb.location_id = $${params.length}`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await this.db.query(
      `SELECT wb.*, l.name AS location_name, l.code AS location_code
       FROM warehouse_bins wb
       JOIN locations l ON l.id = wb.location_id
       ${where}
       ORDER BY l.name ASC, wb.bin_code ASC
       LIMIT 200`,
      params,
    );
    return res.rows;
  }

  async listBatches(recallStatus?: string) {
    const params: unknown[] = [];
    const where = recallStatus ? `WHERE pb.recall_status = $1` : '';
    if (recallStatus) params.push(recallStatus);
    const res = await this.db.query(
      `SELECT pb.*, cp.sku, cp.brand_name
       FROM product_batches pb
       JOIN catalog_products cp ON cp.id = pb.product_id
       ${where}
       ORDER BY pb.expiry_date ASC
       LIMIT 200`,
      params,
    );
    return res.rows;
  }

  async listReservations(actor: ActorPrincipal, status?: string) {
    const params: unknown[] = [];
    const conditions: string[] = [];
    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor)) {
      const orgIds = actor.scopes.map((s) => s.organizationId).filter((v): v is string => Boolean(v));
      const locIds = actor.scopes.map((s) => s.locationId).filter((v): v is string => Boolean(v));
      if (orgIds.length === 0 && locIds.length === 0) return [];
      params.push(orgIds, locIds);
      conditions.push(
        `(l.organization_id = ANY($1::uuid[]) OR sr.owner_organization_id = ANY($1::uuid[]) OR sr.location_id = ANY($2::uuid[]))`,
      );
    }
    if (status) {
      params.push(status);
      conditions.push(`sr.status = $${params.length}`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await this.db.query(
      `SELECT sr.*, cp.brand_name, pb.batch_number, l.name AS location_name
       FROM stock_reservations sr
       JOIN catalog_products cp ON cp.id = sr.product_id
       JOIN product_batches pb ON pb.id = sr.batch_id
       JOIN locations l ON l.id = sr.location_id
       ${where}
       ORDER BY sr.created_at DESC
       LIMIT 200`,
      params,
    );
    return res.rows;
  }

  async releaseExpiredReservations(ctx: RequestContext) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const expired = await client.query<{ id: string }>(
        `SELECT id FROM stock_reservations
         WHERE status = 'ACTIVE' AND expires_at < NOW()
         FOR UPDATE`,
      );
      let releasedCount = 0;
      for (const row of expired.rows) {
        await this.releaseReservation(ctx, row.id, client);
        releasedCount++;
      }
      return { releasedCount };
    });
  }

  async listTransfers(actor: ActorPrincipal, status?: string) {
    const params: unknown[] = [];
    const conditions: string[] = [];
    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor)) {
      const orgIds = actor.scopes.map((s) => s.organizationId).filter((v): v is string => Boolean(v));
      const locIds = actor.scopes.map((s) => s.locationId).filter((v): v is string => Boolean(v));
      if (orgIds.length === 0 && locIds.length === 0) return [];
      params.push(orgIds, locIds);
      conditions.push(
        `(lf.organization_id = ANY($1::uuid[]) OR lt.organization_id = ANY($1::uuid[]) OR st.from_location_id = ANY($2::uuid[]) OR st.to_location_id = ANY($2::uuid[]))`,
      );
    }
    if (status) {
      params.push(status);
      conditions.push(`st.status = $${params.length}`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await this.db.query(
      `SELECT st.*, lf.name AS from_location_name, lt.name AS to_location_name
       FROM stock_transfers st
       JOIN locations lf ON lf.id = st.from_location_id
       JOIN locations lt ON lt.id = st.to_location_id
       ${where}
       ORDER BY st.created_at DESC
       LIMIT 200`,
      params,
    );
    return res.rows;
  }

  async listAdjustments(actor: ActorPrincipal, status?: string) {
    const params: unknown[] = [];
    const conditions: string[] = [];
    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor)) {
      const orgIds = actor.scopes.map((s) => s.organizationId).filter((v): v is string => Boolean(v));
      const locIds = actor.scopes.map((s) => s.locationId).filter((v): v is string => Boolean(v));
      if (orgIds.length === 0 && locIds.length === 0) return [];
      params.push(orgIds, locIds);
      conditions.push(`(l.organization_id = ANY($1::uuid[]) OR sa.location_id = ANY($2::uuid[]))`);
    }
    if (status) {
      params.push(status);
      conditions.push(`sa.status = $${params.length}`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await this.db.query(
      `SELECT sa.*, l.name AS location_name
       FROM stock_adjustments sa
       JOIN locations l ON l.id = sa.location_id
       ${where}
       ORDER BY sa.created_at DESC
       LIMIT 200`,
      params,
    );
    return res.rows;
  }

  async rejectAdjustment(ctx: RequestContext, adjustmentId: string, dto: RejectAdjustmentDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const adjRes = await client.query<{ id: string; location_id: string; status: string }>(
        `SELECT id, location_id, status FROM stock_adjustments WHERE id = $1 FOR UPDATE`,
        [adjustmentId],
      );
      if (adjRes.rows.length === 0) {
        throw new NotFoundError('StockAdjustment', adjustmentId);
      }
      const adj = adjRes.rows[0]!;
      if (adj.status !== 'PENDING_APPROVAL') {
        throw new ConflictError(`Adjustment ${adjustmentId} is already ${adj.status}`);
      }

      const updated = await client.query(
        `UPDATE stock_adjustments
         SET status = 'REJECTED', approved_by = $2, approved_at = NOW()
         WHERE id = $1 RETURNING *`,
        [adjustmentId, ctx.actor.userId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'STOCK_ADJUSTMENT_REJECTED',
          resourceType: 'stock_adjustment',
          resourceId: adjustmentId,
          locationId: adj.location_id,
          correlationId: ctx.correlationId,
          afterState: { status: 'REJECTED', reason: dto.reason ?? null },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async listLedgerEntries(actor: ActorPrincipal, query: ListLedgerQueryDto) {
    const params: unknown[] = [];
    const conditions: string[] = [];
    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor)) {
      const orgIds = actor.scopes.map((s) => s.organizationId).filter((v): v is string => Boolean(v));
      const locIds = actor.scopes.map((s) => s.locationId).filter((v): v is string => Boolean(v));
      if (orgIds.length === 0 && locIds.length === 0) {
        return buildPaginatedResult([], 0, query.page, query.limit);
      }
      params.push(orgIds, locIds);
      conditions.push(
        `(l.organization_id = ANY($1::uuid[]) OR sle.owner_organization_id = ANY($1::uuid[]) OR sle.location_id = ANY($2::uuid[]))`,
      );
    }
    if (query.locationId) {
      params.push(query.locationId);
      conditions.push(`sle.location_id = $${params.length}`);
    }
    if (query.productId) {
      params.push(query.productId);
      conditions.push(`sle.product_id = $${params.length}`);
    }
    if (query.inventoryBalanceId) {
      params.push(query.inventoryBalanceId);
      conditions.push(`sle.inventory_balance_id = $${params.length}`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (query.page - 1) * query.limit;

    const countRes = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM stock_ledger_entries sle
       JOIN locations l ON l.id = sle.location_id
       ${where}`,
      params,
    );
    const rows = await this.db.query(
      `SELECT sle.*, cp.brand_name, pb.batch_number, l.name AS location_name
       FROM stock_ledger_entries sle
       JOIN catalog_products cp ON cp.id = sle.product_id
       JOIN product_batches pb ON pb.id = sle.batch_id
       JOIN locations l ON l.id = sle.location_id
       ${where}
       ORDER BY sle.created_at DESC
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
}
