import { Injectable } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNumberString, IsOptional, IsString, IsUUID } from 'class-validator';
import {
  hasLocationScope,
  isVerifiedSuperAdmin,
  type ActorPrincipal,
  type RequestContext,
} from '../../common/context/request-context';
import {
  ConflictError,
  ForbiddenScopeError,
  NotFoundError,
} from '../../common/errors/domain.errors';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { AuditService } from '../audit/audit.service';
import { InventoryService } from '../inventory/inventory.service';

export class CreateWarehouseTaskDto {
  @ApiProperty()
  @IsUUID()
  locationId!: string;

  @ApiProperty({
    enum: [
      'PUT_AWAY',
      'FEFO_PICK',
      'PACK',
      'QUALITY_CHECK',
      'TRANSFER_PREP',
      'CYCLE_COUNT',
      'RECALL_QUARANTINE',
    ],
  })
  @IsIn([
    'PUT_AWAY',
    'FEFO_PICK',
    'PACK',
    'QUALITY_CHECK',
    'TRANSFER_PREP',
    'CYCLE_COUNT',
    'RECALL_QUARANTINE',
  ])
  taskType!: string;

  @ApiProperty()
  @IsString()
  referenceType!: string;

  @ApiProperty()
  @IsUUID()
  referenceId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  assignedToUserId?: string;
}

export class CreateCycleCountDto {
  @ApiProperty()
  @IsUUID()
  locationId!: string;

  @ApiProperty()
  @IsUUID()
  inventoryBalanceId!: string;

  @ApiProperty()
  @IsNumberString()
  countedQty!: string;
}

export class UpdateWarehouseTaskDto {
  @ApiPropertyOptional({ enum: ['OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] })
  @IsOptional()
  @IsIn(['OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'])
  status?: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  assignedToUserId?: string;
}

@Injectable()
export class WarehouseOpsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
  ) {}

  async createTask(ctx: RequestContext, dto: CreateWarehouseTaskDto) {
    const loc = await this.db.query<{ organization_id: string }>(
      `SELECT organization_id FROM locations WHERE id = $1`,
      [dto.locationId],
    );
    if (loc.rows.length === 0) throw new NotFoundError('Location', dto.locationId);
    if (!hasLocationScope(ctx.actor, dto.locationId, loc.rows[0]!.organization_id)) {
      throw new ForbiddenScopeError();
    }

    const taskNumber = `WT-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const res = await this.db.query(
      `INSERT INTO warehouse_tasks (
         task_number, location_id, task_type, reference_type, reference_id, assigned_to_user_id, status
       ) VALUES ($1, $2, $3, $4, $5, $6, 'OPEN') RETURNING *`,
      [
        taskNumber,
        dto.locationId,
        dto.taskType,
        dto.referenceType,
        dto.referenceId,
        dto.assignedToUserId ?? null,
      ],
    );
    return res.rows[0];
  }

  /**
   * Executes FEFO picking, packing, and stock dispatch from reserved inventory for a fulfillment.
   */
  async pickPackAndReadyForDispatch(ctx: RequestContext, fulfillmentId: string) {
    return this.db.withTransaction(async (client) => {
      const ffRes = await client.query<{
        id: string;
        order_id: string;
        source_location_id: string;
        source_organization_id: string;
        status: string;
      }>(`SELECT * FROM order_fulfillments WHERE id = $1 FOR UPDATE`, [fulfillmentId]);

      if (ffRes.rows.length === 0) throw new NotFoundError('OrderFulfillment', fulfillmentId);
      const ff = ffRes.rows[0]!;
      if (!hasLocationScope(ctx.actor, ff.source_location_id, ff.source_organization_id)) {
        throw new ForbiddenScopeError();
      }
      if (ff.status !== 'ALLOCATED' && ff.status !== 'PICKING') {
        throw new ConflictError(`Fulfillment ${fulfillmentId} is already ${ff.status}`);
      }

      const allocs = await client.query<{
        id: string;
        order_line_id: string;
        reservation_id: string | null;
        allocated_qty: string;
      }>(`SELECT * FROM order_fulfillment_allocations WHERE fulfillment_id = $1`, [fulfillmentId]);

      for (const a of allocs.rows) {
        if (a.reservation_id) {
          await this.inventory.fulfillReservationDispatch(ctx, a.reservation_id, client);
        }
        await client.query(
          `UPDATE order_fulfillment_allocations
           SET picked_qty = allocated_qty, dispatched_qty = allocated_qty
           WHERE id = $1`,
          [a.id],
        );
        await client.query(
          `UPDATE order_lines SET fulfilled_qty = fulfilled_qty + $2 WHERE id = $1`,
          [a.order_line_id, a.allocated_qty],
        );
      }

      const updated = await client.query(
        `UPDATE order_fulfillments SET status = 'READY_FOR_DISPATCH' WHERE id = $1 RETURNING *`,
        [fulfillmentId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'FULFILLMENT_PICKED_AND_PACKED',
          resourceType: 'order_fulfillment',
          resourceId: fulfillmentId,
          locationId: ff.source_location_id,
          correlationId: ctx.correlationId,
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async createCycleCount(ctx: RequestContext, dto: CreateCycleCountDto) {
    return this.db.withTransaction(async (client) => {
      const bal = await client.query<{ available_qty: string; location_id: string }>(
        `SELECT available_qty::text, location_id FROM inventory_balances WHERE id = $1`,
        [dto.inventoryBalanceId],
      );
      if (bal.rows.length === 0)
        throw new NotFoundError('InventoryBalance', dto.inventoryBalanceId);

      const countNumber = `CC-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const sessionRes = await client.query<{ id: string }>(
        `INSERT INTO cycle_count_sessions (count_number, location_id, status, initiated_by)
         VALUES ($1, $2, 'COUNTED', $3) RETURNING id`,
        [countNumber, dto.locationId, ctx.actor.userId],
      );
      const sessionId = sessionRes.rows[0]!.id;

      const sysQty = Number(bal.rows[0]!.available_qty);
      const cntQty = Number(dto.countedQty);
      const variance = (cntQty - sysQty).toFixed(4);

      await client.query(
        `INSERT INTO cycle_count_lines (
           session_id, inventory_balance_id, system_qty, counted_qty, variance_qty, counted_by, counted_at
         ) VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          sessionId,
          dto.inventoryBalanceId,
          sysQty.toFixed(4),
          cntQty.toFixed(4),
          variance,
          ctx.actor.userId,
        ],
      );

      return {
        sessionId,
        countNumber,
        systemQty: sysQty.toFixed(4),
        countedQty: cntQty.toFixed(4),
        variance,
      };
    });
  }

  async listTasks(actor: Pick<ActorPrincipal, 'isGlobalAdmin' | 'roles' | 'scopes'>) {
    const locIds = actor.scopes.map((s) => s.locationId).filter((v): v is string => Boolean(v));
    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor) && locIds.length > 0) {
      const res = await this.db.query(
        `SELECT wt.id, wt.task_number, wt.location_id, l.name AS location_name,
                wt.task_type, wt.reference_type, wt.reference_id, wt.assigned_to_user_id,
                wt.status, wt.priority, wt.created_at
         FROM warehouse_tasks wt
         LEFT JOIN locations l ON l.id = wt.location_id
         WHERE wt.location_id = ANY($1::uuid[])
         ORDER BY wt.created_at DESC
         LIMIT 100`,
        [locIds],
      );
      return res.rows;
    }
    const res = await this.db.query(
      `SELECT wt.id, wt.task_number, wt.location_id, l.name AS location_name,
              wt.task_type, wt.reference_type, wt.reference_id, wt.assigned_to_user_id,
              wt.status, wt.priority, wt.created_at
       FROM warehouse_tasks wt
       LEFT JOIN locations l ON l.id = wt.location_id
       ORDER BY wt.created_at DESC
       LIMIT 100`,
    );
    return res.rows;
  }

  async updateTask(ctx: RequestContext, taskId: string, dto: UpdateWarehouseTaskDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        location_id: string;
        organization_id: string;
        status: string;
        assigned_to_user_id: string | null;
      }>(
        `SELECT wt.id, wt.location_id, l.organization_id, wt.status, wt.assigned_to_user_id
         FROM warehouse_tasks wt
         JOIN locations l ON l.id = wt.location_id
         WHERE wt.id = $1
         FOR UPDATE OF wt`,
        [taskId],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('WarehouseTask', taskId);
      }
      const existing = existingRes.rows[0]!;
      if (!hasLocationScope(ctx.actor, existing.location_id, existing.organization_id)) {
        throw new ForbiddenScopeError();
      }
      if (existing.status === 'COMPLETED' || existing.status === 'CANCELLED') {
        throw new ConflictError(`Task ${taskId} is already ${existing.status}`);
      }

      const updated = await client.query(
        `UPDATE warehouse_tasks
         SET status = COALESCE($2, status),
             assigned_to_user_id = COALESCE($3, assigned_to_user_id),
             started_at = CASE WHEN $2 = 'IN_PROGRESS' AND started_at IS NULL THEN NOW() ELSE started_at END,
             completed_at = CASE WHEN $2 = 'COMPLETED' THEN NOW() ELSE completed_at END
         WHERE id = $1
         RETURNING *`,
        [taskId, dto.status ?? null, dto.assignedToUserId ?? null],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'WAREHOUSE_TASK_UPDATED',
          resourceType: 'warehouse_task',
          resourceId: taskId,
          locationId: existing.location_id,
          correlationId: ctx.correlationId,
          beforeState: { status: existing.status, assignedToUserId: existing.assigned_to_user_id },
          afterState: {
            status: updated.rows[0]!.status,
            assignedToUserId: updated.rows[0]!.assigned_to_user_id,
          },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async listFulfillments(
    actor: Pick<ActorPrincipal, 'isGlobalAdmin' | 'roles' | 'scopes'>,
    status?: string,
  ) {
    const params: unknown[] = [];
    const conditions: string[] = [];
    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor)) {
      const orgIds = actor.scopes.map((s) => s.organizationId).filter((v): v is string => Boolean(v));
      const locIds = actor.scopes.map((s) => s.locationId).filter((v): v is string => Boolean(v));
      if (orgIds.length === 0 && locIds.length === 0) return [];
      params.push(orgIds, locIds);
      conditions.push(
        `(f.source_organization_id = ANY($1::uuid[]) OR f.source_location_id = ANY($2::uuid[]))`,
      );
    }
    if (status) {
      params.push(status);
      conditions.push(`f.status = $${params.length}`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await this.db.query(
      `SELECT f.id, f.fulfillment_number, f.order_id, o.order_number,
              f.source_type, f.source_organization_id, f.source_location_id,
              l.name AS location_name, f.status, f.subtotal_amount::text, f.created_at
       FROM order_fulfillments f
       JOIN orders o ON o.id = f.order_id
       LEFT JOIN locations l ON l.id = f.source_location_id
       ${where}
       ORDER BY f.created_at DESC
       LIMIT 150`,
      params,
    );
    return res.rows;
  }

  async listCycleCounts(actor: Pick<ActorPrincipal, 'isGlobalAdmin' | 'roles' | 'scopes'>) {
    const params: unknown[] = [];
    const conditions: string[] = [];
    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor)) {
      const orgIds = actor.scopes.map((s) => s.organizationId).filter((v): v is string => Boolean(v));
      const locIds = actor.scopes.map((s) => s.locationId).filter((v): v is string => Boolean(v));
      if (orgIds.length === 0 && locIds.length === 0) return [];
      params.push(orgIds, locIds);
      conditions.push(`(l.organization_id = ANY($1::uuid[]) OR cc.location_id = ANY($2::uuid[]))`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await this.db.query(
      `SELECT cc.*, l.name AS location_name,
              (SELECT COUNT(*)::int FROM cycle_count_lines ccl WHERE ccl.session_id = cc.id) AS line_count
       FROM cycle_count_sessions cc
       JOIN locations l ON l.id = cc.location_id
       ${where}
       ORDER BY cc.created_at DESC
       LIMIT 100`,
      params,
    );
    return res.rows;
  }

  async getCycleCount(actor: ActorPrincipal, sessionId: string) {
    const res = await this.db.query<{
      id: string;
      location_id: string;
      organization_id: string;
    }>(
      `SELECT cc.*, l.name AS location_name, l.organization_id
       FROM cycle_count_sessions cc
       JOIN locations l ON l.id = cc.location_id
       WHERE cc.id = $1`,
      [sessionId],
    );
    if (res.rows.length === 0) throw new NotFoundError('CycleCountSession', sessionId);
    const session = res.rows[0]!;
    if (!hasLocationScope(actor, session.location_id, session.organization_id)) {
      throw new ForbiddenScopeError();
    }
    const lines = await this.db.query(
      `SELECT ccl.*, cp.brand_name, pb.batch_number
       FROM cycle_count_lines ccl
       JOIN inventory_balances ib ON ib.id = ccl.inventory_balance_id
       JOIN catalog_products cp ON cp.id = ib.product_id
       JOIN product_batches pb ON pb.id = ib.batch_id
       WHERE ccl.session_id = $1`,
      [sessionId],
    );
    return { ...session, lines: lines.rows };
  }

  async reconcileCycleCount(ctx: RequestContext, sessionId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const sesRes = await client.query<{
        id: string;
        count_number: string;
        location_id: string;
        organization_id: string;
        status: string;
      }>(
        `SELECT cc.id, cc.count_number, cc.location_id, l.organization_id, cc.status
         FROM cycle_count_sessions cc
         JOIN locations l ON l.id = cc.location_id
         WHERE cc.id = $1
         FOR UPDATE OF cc`,
        [sessionId],
      );
      if (sesRes.rows.length === 0) throw new NotFoundError('CycleCountSession', sessionId);
      const session = sesRes.rows[0]!;
      if (!hasLocationScope(ctx.actor, session.location_id, session.organization_id)) {
        throw new ForbiddenScopeError();
      }
      if (session.status !== 'COUNTED') {
        throw new ConflictError(`Cycle count ${sessionId} cannot be reconciled from ${session.status}`);
      }

      const lines = await client.query<{
        id: string;
        inventory_balance_id: string;
        variance_qty: string | null;
      }>(
        `SELECT id, inventory_balance_id, variance_qty::text
         FROM cycle_count_lines
         WHERE session_id = $1`,
        [sessionId],
      );

      const createdAdjustments: string[] = [];
      for (const line of lines.rows) {
        const varianceNum = Number(line.variance_qty || 0);
        if (varianceNum !== 0) {
          const adjNum = `ADJ-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
          const adjRes = await client.query<{ id: string }>(
            `INSERT INTO stock_adjustments (
               adjustment_number, location_id, inventory_balance_id, adjustment_type,
               qty_delta, reason, status, requested_by
             ) VALUES ($1, $2, $3, 'CYCLE_COUNT_VARIANCE', $4, $5, 'PENDING_APPROVAL', $6)
             RETURNING id`,
            [
              adjNum,
              session.location_id,
              line.inventory_balance_id,
              line.variance_qty,
              `Cycle count variance from ${session.count_number}`,
              ctx.actor.userId,
            ],
          );
          createdAdjustments.push(adjRes.rows[0]!.id);
        }
      }

      const updated = await client.query(
        `UPDATE cycle_count_sessions
         SET status = 'RECONCILED', approved_by = $2
         WHERE id = $1
         RETURNING *`,
        [sessionId, ctx.actor.userId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'CYCLE_COUNT_RECONCILED',
          resourceType: 'cycle_count_session',
          resourceId: sessionId,
          locationId: session.location_id,
          correlationId: ctx.correlationId,
          afterState: { status: 'RECONCILED', createdAdjustments },
        },
        client,
      );

      return { ...updated.rows[0], createdAdjustments };
    });
  }
}
