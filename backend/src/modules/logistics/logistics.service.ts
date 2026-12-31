import { Injectable } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsNumber, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';
import * as crypto from 'crypto';
import {
  hasLocationScope,
  isVerifiedSuperAdmin,
  type ActorPrincipal,
  type RequestContext,
} from '../../common/context/request-context';
import {
  ConflictError,
  ForbiddenError,
  ForbiddenScopeError,
  NotFoundError,
} from '../../common/errors/domain.errors';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { OutboxService } from '../../infrastructure/outbox/outbox.service';
import { RealtimeService } from '../../infrastructure/realtime/realtime.service';
import { AuditService } from '../audit/audit.service';

export class CreateRiderProfileDto {
  @ApiProperty()
  @IsUUID()
  userId!: string;

  @ApiProperty({ example: 'RDR-DHK-01' })
  @IsString()
  riderCode!: string;

  @ApiProperty({ enum: ['BICYCLE', 'MOTORBIKE', 'VAN', 'ON_FOOT'] })
  @IsIn(['BICYCLE', 'MOTORBIKE', 'VAN', 'ON_FOOT'])
  vehicleType!: 'BICYCLE' | 'MOTORBIKE' | 'VAN' | 'ON_FOOT';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  homeLocationId?: string;
}

export class UpdateRiderProfileDto {
  @ApiPropertyOptional({ enum: ['BICYCLE', 'MOTORBIKE', 'VAN', 'ON_FOOT'] })
  @IsOptional()
  @IsIn(['BICYCLE', 'MOTORBIKE', 'VAN', 'ON_FOOT'])
  vehicleType?: 'BICYCLE' | 'MOTORBIKE' | 'VAN' | 'ON_FOOT';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  vehicleRegNo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  homeLocationId?: string;

  @ApiPropertyOptional({ enum: ['OFFLINE', 'AVAILABLE', 'ON_DELIVERY', 'SUSPENDED'] })
  @IsOptional()
  @IsIn(['OFFLINE', 'AVAILABLE', 'ON_DELIVERY', 'SUSPENDED'])
  availabilityStatus?: 'OFFLINE' | 'AVAILABLE' | 'ON_DELIVERY' | 'SUSPENDED';
}

export class AssignDeliveryDto {
  @ApiProperty()
  @IsUUID()
  fulfillmentId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  riderId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  pickupLocationId?: string;

  @ApiProperty({ enum: ['STANDARD', 'EXPRESS', 'PICKUP_POINT'] })
  @IsIn(['STANDARD', 'EXPRESS', 'PICKUP_POINT'])
  deliveryMode!: 'STANDARD' | 'EXPRESS' | 'PICKUP_POINT';
}

export class UpdateRiderLocationDto {
  @ApiProperty({ example: 23.7365 })
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude!: number;

  @ApiProperty({ example: 90.3911 })
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude!: number;
}

export class CompleteDeliveryDto {
  @ApiProperty({ enum: ['OTP', 'SIGNATURE', 'PHOTO', 'PICKUP_VERIFICATION'] })
  @IsIn(['OTP', 'SIGNATURE', 'PHOTO', 'PICKUP_VERIFICATION'])
  proofType!: 'OTP' | 'SIGNATURE' | 'PHOTO' | 'PICKUP_VERIFICATION';

  @ApiProperty()
  @IsString()
  proofReference!: string;
}

export class FailDeliveryDto {
  @ApiProperty()
  @IsString()
  reason!: string;
}

export class ReassignDeliveryDto {
  @ApiProperty()
  @IsUUID()
  riderId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;
}

@Injectable()
export class LogisticsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly outbox: OutboxService,
    private readonly realtime: RealtimeService,
    private readonly audit: AuditService,
  ) {}

  async createRiderProfile(ctx: RequestContext, dto: CreateRiderProfileDto) {
    const res = await this.db.query(
      `INSERT INTO rider_profiles (user_id, rider_code, vehicle_type, home_location_id, availability_status)
       VALUES ($1, $2, $3, $4, 'AVAILABLE') RETURNING *`,
      [dto.userId, dto.riderCode, dto.vehicleType, dto.homeLocationId ?? null],
    );
    return res.rows[0];
  }

  async updateRiderProfile(ctx: RequestContext, riderId: string, dto: UpdateRiderProfileDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        vehicle_type: string;
        vehicle_reg_no: string | null;
        home_location_id: string | null;
        availability_status: string;
      }>(`SELECT * FROM rider_profiles WHERE id = $1 FOR UPDATE`, [riderId]);
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('RiderProfile', riderId);
      }
      const existing = existingRes.rows[0]!;

      if (dto.homeLocationId) {
        const locRes = await client.query<{ organization_id: string }>(
          `SELECT organization_id FROM locations WHERE id = $1`,
          [dto.homeLocationId],
        );
        if (locRes.rows.length === 0) {
          throw new NotFoundError('Location', dto.homeLocationId);
        }
        if (!hasLocationScope(ctx.actor, dto.homeLocationId, locRes.rows[0]!.organization_id)) {
          throw new ForbiddenScopeError();
        }
      }

      const updated = await client.query(
        `UPDATE rider_profiles
         SET vehicle_type = COALESCE($2, vehicle_type),
             vehicle_reg_no = COALESCE($3, vehicle_reg_no),
             home_location_id = COALESCE($4, home_location_id),
             availability_status = COALESCE($5, availability_status),
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          riderId,
          dto.vehicleType ?? null,
          dto.vehicleRegNo ?? null,
          dto.homeLocationId ?? null,
          dto.availabilityStatus ?? null,
        ],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'RIDER_PROFILE_UPDATED',
          resourceType: 'rider_profile',
          resourceId: riderId,
          correlationId: ctx.correlationId,
          beforeState: {
            vehicleType: existing.vehicle_type,
            vehicleRegNo: existing.vehicle_reg_no,
            homeLocationId: existing.home_location_id,
            availabilityStatus: existing.availability_status,
          },
          afterState: {
            vehicleType: updated.rows[0]!.vehicle_type,
            vehicleRegNo: updated.rows[0]!.vehicle_reg_no,
            homeLocationId: updated.rows[0]!.home_location_id,
            availabilityStatus: updated.rows[0]!.availability_status,
          },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async deactivateRiderProfile(ctx: RequestContext, riderId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        availability_status: string;
      }>(`SELECT id, availability_status FROM rider_profiles WHERE id = $1 FOR UPDATE`, [riderId]);
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('RiderProfile', riderId);
      }
      const existing = existingRes.rows[0]!;
      if (existing.availability_status === 'SUSPENDED') {
        throw new ConflictError(`Rider ${riderId} is already suspended`);
      }

      const activeDelivRes = await client.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM delivery_assignments
         WHERE rider_id = $1
           AND status IN ('ASSIGNED', 'PICKED_UP_FROM_SOURCE', 'OUT_FOR_DELIVERY')`,
        [riderId],
      );
      if (Number(activeDelivRes.rows[0]?.cnt || 0) > 0) {
        throw new ConflictError(
          `Cannot suspend rider ${riderId} while active delivery assignments are in progress`,
        );
      }

      const updated = await client.query(
        `UPDATE rider_profiles
         SET availability_status = 'SUSPENDED', updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [riderId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'RIDER_PROFILE_DEACTIVATED',
          resourceType: 'rider_profile',
          resourceId: riderId,
          correlationId: ctx.correlationId,
          beforeState: { availabilityStatus: existing.availability_status },
          afterState: { availabilityStatus: 'SUSPENDED' },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async assignDelivery(ctx: RequestContext, dto: AssignDeliveryDto) {
    return this.db.withTransaction(async (client) => {
      const ffRes = await client.query<{ id: string; order_id: string }>(
        `SELECT id, order_id FROM order_fulfillments WHERE id = $1`,
        [dto.fulfillmentId],
      );
      if (ffRes.rows.length === 0) throw new NotFoundError('OrderFulfillment', dto.fulfillmentId);
      const ff = ffRes.rows[0]!;

      const deliveryNumber = `DEL-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const otpPlain = String(Math.floor(100000 + Math.random() * 900000));
      const otpHash = crypto.createHash('sha256').update(otpPlain).digest('hex');

      const res = await client.query<{ id: string }>(
        `INSERT INTO delivery_assignments (
           delivery_number, order_id, fulfillment_id, rider_id, pickup_location_id,
           delivery_mode, status, verification_code_hash, assigned_by, dispatched_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
         RETURNING *`,
        [
          deliveryNumber,
          ff.order_id,
          ff.id,
          dto.riderId ?? null,
          dto.pickupLocationId ?? null,
          dto.deliveryMode,
          dto.riderId ? 'ASSIGNED' : 'PENDING_DISPATCH',
          otpHash,
          ctx.actor.userId,
        ],
      );

      if (dto.riderId) {
        await client.query(
          `UPDATE rider_profiles SET availability_status = 'ON_DELIVERY' WHERE id = $1`,
          [dto.riderId],
        );
      }

      await client.query(`UPDATE order_fulfillments SET status = 'DISPATCHED' WHERE id = $1`, [
        ff.id,
      ]);

      await client.query(
        `INSERT INTO delivery_events (delivery_assignment_id, event_type, notes, actor_user_id)
         VALUES ($1, 'ASSIGNED', 'Delivery assignment created', $2)`,
        [res.rows[0]!.id, ctx.actor.userId],
      );

      await this.outbox.enqueue(client, {
        eventType: 'DeliveryAssigned',
        aggregateType: 'delivery_assignment',
        aggregateId: res.rows[0]!.id,
        correlationId: ctx.correlationId,
        payload: {
          deliveryAssignmentId: res.rows[0]!.id,
          orderId: ff.order_id,
          riderId: dto.riderId ?? null,
        },
      });

      return { ...res.rows[0], verificationOtpPreview: otpPlain };
    });
  }

  async markOutForDelivery(ctx: RequestContext, assignmentId: string) {
    return this.db.withTransaction(async (client) => {
      const da = await this.loadAssignmentForRiderOrDispatcher(client, ctx.actor, assignmentId);
      await client.query(
        `UPDATE delivery_assignments SET status = 'OUT_FOR_DELIVERY' WHERE id = $1`,
        [assignmentId],
      );
      await client.query(`UPDATE orders SET status = 'OUT_FOR_DELIVERY' WHERE id = $1`, [
        da.order_id,
      ]);
      await client.query(
        `INSERT INTO delivery_events (delivery_assignment_id, event_type, actor_user_id)
         VALUES ($1, 'OUT_FOR_DELIVERY', $2)`,
        [assignmentId, ctx.actor.userId],
      );
      return { assignmentId, status: 'OUT_FOR_DELIVERY' };
    });
  }

  /**
   * Authorized live GPS tracking:
   * - Requires authenticated rider who owns the active assignment.
   * - Rejects updates when assignment is not actively in transit.
   */
  async recordRiderLocation(
    ctx: RequestContext,
    assignmentId: string,
    dto: UpdateRiderLocationDto,
  ) {
    const res = await this.db.query<{
      id: string;
      rider_id: string;
      rider_user_id: string;
      status: string;
      order_id: string;
    }>(
      `SELECT da.id, da.rider_id, rp.user_id AS rider_user_id, da.status, da.order_id
       FROM delivery_assignments da
       JOIN rider_profiles rp ON rp.id = da.rider_id
       WHERE da.id = $1`,
      [assignmentId],
    );
    if (res.rows.length === 0) throw new NotFoundError('DeliveryAssignment', assignmentId);
    const da = res.rows[0]!;

    if (
      da.rider_user_id !== ctx.actor.userId &&
      !ctx.actor.isGlobalAdmin &&
      !isVerifiedSuperAdmin(ctx.actor)
    ) {
      throw new ForbiddenError(
        'Only the assigned rider may publish GPS coordinates for this delivery',
      );
    }
    if (
      da.status !== 'ASSIGNED' &&
      da.status !== 'PICKED_UP_FROM_SOURCE' &&
      da.status !== 'OUT_FOR_DELIVERY'
    ) {
      throw new ConflictError(`GPS tracking is inactive for assignment status ${da.status}`);
    }

    const inserted = await this.db.query(
      `INSERT INTO rider_location_logs (rider_id, delivery_assignment_id, latitude, longitude)
       VALUES ($1, $2, $3, $4) RETURNING id, recorded_at`,
      [da.rider_id, assignmentId, dto.latitude, dto.longitude],
    );

    await this.realtime.publish(`delivery:${da.order_id}`, 'rider.location', {
      assignmentId,
      latitude: dto.latitude,
      longitude: dto.longitude,
      recordedAt: inserted.rows[0]!.recorded_at,
    });

    return { accepted: true, recordedAt: inserted.rows[0]!.recorded_at };
  }

  /**
   * Restricts tracking visibility to dispatchers OR the customer of an active delivery.
   */
  async getTracking(actor: ActorPrincipal, assignmentId: string) {
    const res = await this.db.query<{
      id: string;
      order_id: string;
      status: string;
      customer_user_id: string;
    }>(
      `SELECT da.id, da.order_id, da.status, cp.user_id AS customer_user_id
       FROM delivery_assignments da
       JOIN orders o ON o.id = da.order_id
       JOIN customer_profiles cp ON cp.id = o.customer_id
       WHERE da.id = $1`,
      [assignmentId],
    );
    if (res.rows.length === 0) throw new NotFoundError('DeliveryAssignment', assignmentId);
    const da = res.rows[0]!;

    const isDispatcher =
      actor.isGlobalAdmin ||
      isVerifiedSuperAdmin(actor) ||
      actor.permissions.has('logistics:dispatch');
    const isOwningActiveCustomer =
      da.customer_user_id === actor.userId &&
      ['ASSIGNED', 'PICKED_UP_FROM_SOURCE', 'OUT_FOR_DELIVERY'].includes(da.status);

    if (!isDispatcher && !isOwningActiveCustomer) {
      throw new ForbiddenError('Unauthorized access to rider location tracking');
    }

    const latestLoc = await this.db.query(
      `SELECT latitude, longitude, recorded_at
       FROM rider_location_logs
       WHERE delivery_assignment_id = $1 AND expires_at > NOW()
       ORDER BY recorded_at DESC LIMIT 1`,
      [assignmentId],
    );

    return {
      assignmentId,
      orderId: da.order_id,
      status: da.status,
      latestLocation: latestLoc.rows[0] ?? null,
    };
  }

  async completeDelivery(ctx: RequestContext, assignmentId: string, dto: CompleteDeliveryDto) {
    return this.db.withTransaction(async (client) => {
      const da = await this.loadAssignmentForRiderOrDispatcher(client, ctx.actor, assignmentId);

      if (dto.proofType === 'OTP' && da.verification_code_hash) {
        const providedHash = crypto
          .createHash('sha256')
          .update(dto.proofReference.trim())
          .digest('hex');
        if (providedHash !== da.verification_code_hash) {
          throw new ForbiddenError('Invalid delivery OTP verification code');
        }
      }

      await client.query(
        `UPDATE delivery_assignments
         SET status = 'DELIVERED', proof_type = $2, proof_reference = $3, delivered_at = NOW()
         WHERE id = $1`,
        [assignmentId, dto.proofType, dto.proofReference],
      );

      await client.query(`UPDATE order_fulfillments SET status = 'DELIVERED' WHERE id = $1`, [
        da.fulfillment_id,
      ]);

      // Mark parent order DELIVERED if all active fulfillments are delivered
      const openFf = await client.query<{ open_count: string }>(
        `SELECT COUNT(*)::text AS open_count
         FROM order_fulfillments
         WHERE order_id = $1 AND status NOT IN ('DELIVERED', 'CANCELLED')`,
        [da.order_id],
      );
      if (Number(openFf.rows[0]?.open_count || 0) === 0) {
        await client.query(`UPDATE orders SET status = 'DELIVERED' WHERE id = $1`, [da.order_id]);
      }

      if (da.rider_id) {
        await client.query(
          `UPDATE rider_profiles SET availability_status = 'AVAILABLE' WHERE id = $1`,
          [da.rider_id],
        );
      }

      await client.query(
        `INSERT INTO delivery_events (delivery_assignment_id, event_type, notes, actor_user_id)
         VALUES ($1, 'DELIVERED', $2, $3)`,
        [assignmentId, `Proof: ${dto.proofType}`, ctx.actor.userId],
      );

      await this.outbox.enqueue(client, {
        eventType: 'DeliveryCompleted',
        aggregateType: 'delivery_assignment',
        aggregateId: assignmentId,
        correlationId: ctx.correlationId,
        payload: { assignmentId, orderId: da.order_id, fulfillmentId: da.fulfillment_id },
      });

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'DELIVERY_COMPLETED',
          resourceType: 'delivery_assignment',
          resourceId: assignmentId,
          correlationId: ctx.correlationId,
        },
        client,
      );

      return { assignmentId, status: 'DELIVERED' };
    });
  }

  async failDelivery(ctx: RequestContext, assignmentId: string, dto: FailDeliveryDto) {
    return this.db.withTransaction(async (client) => {
      const da = await this.loadAssignmentForRiderOrDispatcher(client, ctx.actor, assignmentId);
      await client.query(
        `UPDATE delivery_assignments SET status = 'FAILED_DELIVERY', failure_reason = $2 WHERE id = $1`,
        [assignmentId, dto.reason],
      );
      if (da.rider_id) {
        await client.query(
          `UPDATE rider_profiles SET availability_status = 'AVAILABLE' WHERE id = $1`,
          [da.rider_id],
        );
      }
      await client.query(
        `INSERT INTO delivery_events (delivery_assignment_id, event_type, notes, actor_user_id)
         VALUES ($1, 'FAILED_DELIVERY', $2, $3)`,
        [assignmentId, dto.reason, ctx.actor.userId],
      );
      return { assignmentId, status: 'FAILED_DELIVERY' };
    });
  }

  async listRiders() {
    const res = await this.db.query(
      `SELECT rp.id, rp.user_id, u.full_name, u.phone, rp.rider_code, rp.vehicle_type,
              rp.vehicle_reg_no, rp.home_location_id, rp.availability_status, rp.created_at
       FROM rider_profiles rp
       LEFT JOIN users u ON u.id = rp.user_id
       ORDER BY rp.created_at DESC
       LIMIT 100`,
    );
    return res.rows;
  }

  async listAssignments(actor: ActorPrincipal) {
    const isGlobal = actor.isGlobalAdmin || isVerifiedSuperAdmin(actor);
    const isDispatcher = isGlobal || actor.permissions.has('logistics:dispatch');
    const isRider = actor.permissions.has('logistics:deliver');

    if (!isDispatcher && !isRider) {
      throw new ForbiddenError('Missing required permission: logistics:dispatch or logistics:deliver');
    }

    if (!isDispatcher) {
      // Riders strictly see ONLY their own assigned deliveries
      const res = await this.db.query(
        `SELECT da.id, da.delivery_number, da.order_id, da.fulfillment_id, da.rider_id,
                rp.rider_code, da.delivery_mode, da.status, da.dispatched_at, da.delivered_at, da.created_at
         FROM delivery_assignments da
         JOIN rider_profiles rp ON rp.id = da.rider_id
         WHERE rp.user_id = $1
         ORDER BY da.created_at DESC
         LIMIT 100`,
        [actor.userId],
      );
      return res.rows;
    }

    if (!isGlobal) {
      const orgIds = actor.scopes
        .map((s) => s.organizationId)
        .filter((v): v is string => Boolean(v));
      const locIds = actor.scopes
        .map((s) => s.locationId)
        .filter((v): v is string => Boolean(v));
      if (orgIds.length === 0 && locIds.length === 0) {
        return [];
      }
      const res = await this.db.query(
        `SELECT da.id, da.delivery_number, da.order_id, da.fulfillment_id, da.rider_id,
                rp.rider_code, da.delivery_mode, da.status, da.dispatched_at, da.delivered_at, da.created_at
         FROM delivery_assignments da
         JOIN order_fulfillments f ON f.id = da.fulfillment_id
         LEFT JOIN rider_profiles rp ON rp.id = da.rider_id
         WHERE f.source_organization_id = ANY($1::uuid[])
            OR f.source_location_id = ANY($2::uuid[])
         ORDER BY da.created_at DESC
         LIMIT 100`,
        [orgIds, locIds],
      );
      return res.rows;
    }

    const res = await this.db.query(
      `SELECT da.id, da.delivery_number, da.order_id, da.fulfillment_id, da.rider_id,
              rp.rider_code, da.delivery_mode, da.status, da.dispatched_at, da.delivered_at, da.created_at
       FROM delivery_assignments da
       LEFT JOIN rider_profiles rp ON rp.id = da.rider_id
       ORDER BY da.created_at DESC
       LIMIT 100`,
    );
    return res.rows;
  }

  private async loadAssignmentForRiderOrDispatcher(
    client: { query: DatabaseService['query'] },
    actor: ActorPrincipal,
    assignmentId: string,
  ) {
    const res = await client.query<{
      id: string;
      order_id: string;
      fulfillment_id: string;
      rider_id: string | null;
      rider_user_id: string | null;
      status: string;
      verification_code_hash: string | null;
    }>(
      `SELECT da.id, da.order_id, da.fulfillment_id, da.rider_id, rp.user_id AS rider_user_id,
              da.status, da.verification_code_hash
       FROM delivery_assignments da
       LEFT JOIN rider_profiles rp ON rp.id = da.rider_id
       WHERE da.id = $1`,
      [assignmentId],
    );
    if (res.rows.length === 0) throw new NotFoundError('DeliveryAssignment', assignmentId);
    const da = res.rows[0]!;
    const isDispatcher =
      actor.isGlobalAdmin ||
      isVerifiedSuperAdmin(actor) ||
      actor.permissions.has('logistics:dispatch');
    if (!isDispatcher && da.rider_user_id !== actor.userId) {
      throw new ForbiddenError('Not authorized for this delivery assignment');
    }
    return da;
  }

  async getAssignment(actor: ActorPrincipal, assignmentId: string) {
    const res = await this.db.query<{
      id: string;
      order_id: string;
      fulfillment_id: string;
      rider_id: string | null;
      rider_user_id: string | null;
      customer_user_id: string | null;
    }>(
      `SELECT da.*, rp.rider_code, rp.user_id AS rider_user_id, cp.user_id AS customer_user_id
       FROM delivery_assignments da
       LEFT JOIN rider_profiles rp ON rp.id = da.rider_id
       LEFT JOIN orders o ON o.id = da.order_id
       LEFT JOIN customer_profiles cp ON cp.id = o.customer_id
       WHERE da.id = $1`,
      [assignmentId],
    );
    if (res.rows.length === 0) throw new NotFoundError('DeliveryAssignment', assignmentId);
    const da = res.rows[0]!;
    const isDispatcher =
      actor.isGlobalAdmin ||
      isVerifiedSuperAdmin(actor) ||
      actor.permissions.has('logistics:dispatch');
    const isAssignedRider = da.rider_user_id === actor.userId;
    const isOrderCustomer = da.customer_user_id === actor.userId;

    if (!isDispatcher && !isAssignedRider && !isOrderCustomer) {
      throw new ForbiddenError('Not authorized to view this delivery assignment');
    }

    const events = await this.db.query(
      `SELECT id, event_type, notes, actor_user_id, created_at
       FROM delivery_events
       WHERE delivery_assignment_id = $1
       ORDER BY created_at ASC`,
      [assignmentId],
    );

    return { ...da, events: events.rows };
  }

  async markPickedUp(ctx: RequestContext, assignmentId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const da = await this.loadAssignmentForRiderOrDispatcher(client, ctx.actor, assignmentId);
      if (da.status !== 'ASSIGNED' && da.status !== 'PENDING_DISPATCH') {
        throw new ConflictError(`Cannot mark picked up from status ${da.status}`);
      }

      await client.query(
        `UPDATE delivery_assignments SET status = 'PICKED_UP_FROM_SOURCE', updated_at = NOW() WHERE id = $1`,
        [assignmentId],
      );
      await client.query(
        `INSERT INTO delivery_events (delivery_assignment_id, event_type, notes, actor_user_id)
         VALUES ($1, 'PICKED_UP_FROM_SOURCE', 'Parcel picked up from fulfillment source', $2)`,
        [assignmentId, ctx.actor.userId],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'DELIVERY_PICKED_UP',
          resourceType: 'delivery_assignment',
          resourceId: assignmentId,
          correlationId: ctx.correlationId,
          beforeState: { status: da.status },
          afterState: { status: 'PICKED_UP_FROM_SOURCE' },
        },
        client,
      );
      return { assignmentId, status: 'PICKED_UP_FROM_SOURCE' };
    });
  }

  async reassignDelivery(
    ctx: RequestContext,
    assignmentId: string,
    dto: ReassignDeliveryDto,
  ) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const daRes = await client.query<{
        id: string;
        rider_id: string | null;
        status: string;
      }>(`SELECT id, rider_id, status FROM delivery_assignments WHERE id = $1 FOR UPDATE`, [
        assignmentId,
      ]);
      if (daRes.rows.length === 0) throw new NotFoundError('DeliveryAssignment', assignmentId);
      const da = daRes.rows[0]!;
      if (['DELIVERED', 'CANCELLED', 'RETURNED_TO_WAREHOUSE'].includes(da.status)) {
        throw new ConflictError(`Cannot reassign delivery in status ${da.status}`);
      }

      const riderRes = await client.query<{ id: string; availability_status: string }>(
        `SELECT id, availability_status FROM rider_profiles WHERE id = $1 FOR UPDATE`,
        [dto.riderId],
      );
      if (riderRes.rows.length === 0) throw new NotFoundError('RiderProfile', dto.riderId);
      if (riderRes.rows[0]!.availability_status === 'SUSPENDED') {
        throw new ConflictError(`Rider ${dto.riderId} is suspended`);
      }

      if (da.rider_id && da.rider_id !== dto.riderId) {
        await client.query(
          `UPDATE rider_profiles SET availability_status = 'AVAILABLE', updated_at = NOW() WHERE id = $1`,
          [da.rider_id],
        );
      }

      const nextStatus = da.status === 'PENDING_DISPATCH' ? 'ASSIGNED' : da.status;
      const updated = await client.query(
        `UPDATE delivery_assignments
         SET rider_id = $2, status = $3, assigned_by = $4, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [assignmentId, dto.riderId, nextStatus, ctx.actor.userId],
      );

      await client.query(
        `UPDATE rider_profiles SET availability_status = 'ON_DELIVERY', updated_at = NOW() WHERE id = $1`,
        [dto.riderId],
      );

      await client.query(
        `INSERT INTO delivery_events (delivery_assignment_id, event_type, notes, actor_user_id)
         VALUES ($1, 'REASSIGNED', $2, $3)`,
        [assignmentId, dto.reason ?? `Reassigned to rider ${dto.riderId}`, ctx.actor.userId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'DELIVERY_REASSIGNED',
          resourceType: 'delivery_assignment',
          resourceId: assignmentId,
          correlationId: ctx.correlationId,
          beforeState: { riderId: da.rider_id, status: da.status },
          afterState: { riderId: dto.riderId, status: nextStatus, reason: dto.reason ?? null },
        },
        client,
      );

      return updated.rows[0];
    });
  }
}
