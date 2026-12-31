import {
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsNumber, IsOptional, IsString, IsUUID, Min } from 'class-validator';
import * as crypto from 'crypto';
import {
  CurrentActor,
  isVerifiedSuperAdmin,
  ReqContext,
  type ActorPrincipal,
  type RequestContext,
} from '../../common/context/request-context';
import { Public, RequirePermissions } from '../../common/decorators/auth.decorators';
import { ConflictError, ForbiddenError, NotFoundError } from '../../common/errors/domain.errors';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { AuditService } from '../audit/audit.service';

export class ConfigurePickupPointDto {
  @ApiProperty()
  @IsUUID()
  locationId!: string;

  @ApiProperty({ example: 150 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  maxDailyCapacity!: number;

  @ApiPropertyOptional({ default: 72 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pickupExpiryHours?: number;
}

export class DiscoverPickupPointsQueryDto {
  @ApiProperty({ example: 23.7261, description: 'WGS84 latitude' })
  @Type(() => Number)
  @IsNumber()
  latitude!: number;

  @ApiProperty({ example: 90.3976, description: 'WGS84 longitude' })
  @Type(() => Number)
  @IsNumber()
  longitude!: number;

  @ApiPropertyOptional({ default: 15, example: 10, description: 'Search radius in kilometers' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  radiusKm = 15;
}

export class HandoverPickupDto {
  @ApiProperty()
  @IsString()
  verificationCode!: string;
}

@Injectable()
export class PickupPointsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async configurePickupPoint(ctx: RequestContext, dto: ConfigurePickupPointDto) {
    return this.db.withTransaction(async (client) => {
      await client.query(`UPDATE locations SET supports_pickup = TRUE WHERE id = $1`, [
        dto.locationId,
      ]);
      const res = await client.query(
        `INSERT INTO pickup_point_configs (location_id, max_daily_capacity, pickup_expiry_hours)
         VALUES ($1, $2, $3)
         ON CONFLICT (location_id) DO UPDATE
         SET max_daily_capacity = EXCLUDED.max_daily_capacity,
             pickup_expiry_hours = EXCLUDED.pickup_expiry_hours
         RETURNING *`,
        [dto.locationId, dto.maxDailyCapacity, dto.pickupExpiryHours ?? 72],
      );
      return res.rows[0];
    });
  }

  async discoverNearby(query: DiscoverPickupPointsQueryDto) {
    const res = await this.db.query(
      `SELECT l.id, l.code, l.name, l.address_line1, l.area, l.city, l.latitude, l.longitude,
              l.operating_hours, ppc.max_daily_capacity, ppc.current_held_count, ppc.pickup_expiry_hours,
              haversine_distance_km(l.latitude::double precision, l.longitude::double precision, $1, $2) AS distance_km
       FROM locations l
       JOIN pickup_point_configs ppc ON ppc.location_id = l.id
       WHERE l.status = 'ACTIVE' AND l.supports_pickup = TRUE AND ppc.is_accepting_orders = TRUE
         AND haversine_distance_km(l.latitude::double precision, l.longitude::double precision, $1, $2) <= $3
       ORDER BY distance_km ASC`,
      [query.latitude, query.longitude, query.radiusKm],
    );
    return res.rows;
  }

  async arriveAtPickupPoint(ctx: RequestContext, assignmentId: string) {
    return this.db.withTransaction(async (client) => {
      const daRes = await client.query<{
        id: string;
        order_id: string;
        pickup_location_id: string | null;
      }>(
        `SELECT id, order_id, pickup_location_id FROM delivery_assignments WHERE id = $1 FOR UPDATE`,
        [assignmentId],
      );
      if (daRes.rows.length === 0) throw new NotFoundError('DeliveryAssignment', assignmentId);
      const da = daRes.rows[0]!;
      if (!da.pickup_location_id) {
        throw new ConflictError('Delivery assignment is not routed to a pickup point');
      }

      await client.query(
        `UPDATE pickup_point_configs
         SET current_held_count = current_held_count + 1
         WHERE location_id = $1`,
        [da.pickup_location_id],
      );
      await client.query(
        `UPDATE delivery_assignments SET status = 'ARRIVED_AT_PICKUP_POINT' WHERE id = $1`,
        [assignmentId],
      );
      await client.query(`UPDATE orders SET status = 'READY_FOR_PICKUP' WHERE id = $1`, [
        da.order_id,
      ]);

      return { assignmentId, status: 'ARRIVED_AT_PICKUP_POINT' };
    });
  }

  async handoverToCustomer(ctx: RequestContext, assignmentId: string, dto: HandoverPickupDto) {
    return this.db.withTransaction(async (client) => {
      const daRes = await client.query<{
        id: string;
        order_id: string;
        fulfillment_id: string;
        pickup_location_id: string | null;
        status: string;
        verification_code_hash: string | null;
      }>(`SELECT * FROM delivery_assignments WHERE id = $1 FOR UPDATE`, [assignmentId]);
      if (daRes.rows.length === 0) throw new NotFoundError('DeliveryAssignment', assignmentId);
      const da = daRes.rows[0]!;
      if (da.status !== 'ARRIVED_AT_PICKUP_POINT') {
        throw new ConflictError(
          `Assignment is in status ${da.status}, not ready for pickup handover`,
        );
      }

      const providedHash = crypto.createHash('sha256').update(dto.verificationCode).digest('hex');
      if (da.verification_code_hash && da.verification_code_hash !== providedHash) {
        throw new ForbiddenError('Invalid pickup verification code');
      }

      await client.query(
        `UPDATE delivery_assignments
         SET status = 'DELIVERED', proof_type = 'PICKUP_VERIFICATION',
             proof_reference = 'PICKUP_CODE_VERIFIED', delivered_at = NOW()
         WHERE id = $1`,
        [assignmentId],
      );
      await client.query(`UPDATE order_fulfillments SET status = 'DELIVERED' WHERE id = $1`, [
        da.fulfillment_id,
      ]);
      await client.query(`UPDATE orders SET status = 'DELIVERED' WHERE id = $1`, [da.order_id]);

      if (da.pickup_location_id) {
        await client.query(
          `UPDATE pickup_point_configs
           SET current_held_count = GREATEST(0, current_held_count - 1)
           WHERE location_id = $1`,
          [da.pickup_location_id],
        );
      }

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PICKUP_HANDOVER_COMPLETED',
          resourceType: 'delivery_assignment',
          resourceId: assignmentId,
          locationId: da.pickup_location_id,
          correlationId: ctx.correlationId,
        },
        client,
      );

      return { assignmentId, status: 'DELIVERED' };
    });
  }

  async listPickupPoints(actor: ActorPrincipal) {
    const params: unknown[] = [];
    const conditions: string[] = [];
    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor)) {
      const orgIds = actor.scopes.map((s) => s.organizationId).filter((v): v is string => Boolean(v));
      const locIds = actor.scopes.map((s) => s.locationId).filter((v): v is string => Boolean(v));
      if (orgIds.length === 0 && locIds.length === 0) return [];
      params.push(orgIds, locIds);
      conditions.push(`(l.organization_id = ANY($1::uuid[]) OR l.id = ANY($2::uuid[]))`);
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await this.db.query(
      `SELECT ppc.*, l.code AS location_code, l.name AS location_name, l.city, l.area, l.status AS location_status
       FROM pickup_point_configs ppc
       JOIN locations l ON l.id = ppc.location_id
       ${where}
       ORDER BY l.name ASC
       LIMIT 200`,
      params,
    );
    return res.rows;
  }

  async listPickupAssignments(actor: ActorPrincipal, status?: string) {
    const params: unknown[] = [];
    const conditions: string[] = [`da.delivery_mode = 'PICKUP_POINT'`];
    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor)) {
      const orgIds = actor.scopes.map((s) => s.organizationId).filter((v): v is string => Boolean(v));
      const locIds = actor.scopes.map((s) => s.locationId).filter((v): v is string => Boolean(v));
      if (orgIds.length === 0 && locIds.length === 0) return [];
      params.push(orgIds, locIds);
      conditions.push(
        `(l.organization_id = ANY($${params.length - 1}::uuid[]) OR da.pickup_location_id = ANY($${params.length}::uuid[]))`,
      );
    }
    if (status) {
      params.push(status);
      conditions.push(`da.status = $${params.length}`);
    }
    const where = `WHERE ${conditions.join(' AND ')}`;
    const res = await this.db.query(
      `SELECT da.id, da.delivery_number, da.order_id, o.order_number, da.fulfillment_id,
              da.pickup_location_id, l.name AS pickup_location_name, da.status,
              da.dispatched_at, da.delivered_at, da.created_at
       FROM delivery_assignments da
       JOIN orders o ON o.id = da.order_id
       LEFT JOIN locations l ON l.id = da.pickup_location_id
       ${where}
       ORDER BY da.created_at DESC
       LIMIT 150`,
      params,
    );
    return res.rows;
  }

  async returnExpiredPickup(ctx: RequestContext, assignmentId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const daRes = await client.query<{
        id: string;
        order_id: string;
        pickup_location_id: string | null;
        status: string;
      }>(
        `SELECT id, order_id, pickup_location_id, status FROM delivery_assignments WHERE id = $1 FOR UPDATE`,
        [assignmentId],
      );
      if (daRes.rows.length === 0) throw new NotFoundError('DeliveryAssignment', assignmentId);
      const da = daRes.rows[0]!;
      if (da.status !== 'ARRIVED_AT_PICKUP_POINT') {
        throw new ConflictError(
          `Only ARRIVED_AT_PICKUP_POINT parcels can be returned as expired (current: ${da.status})`,
        );
      }

      await client.query(
        `UPDATE delivery_assignments
         SET status = 'RETURNED_TO_WAREHOUSE', failure_reason = 'Pickup window expired', updated_at = NOW()
         WHERE id = $1`,
        [assignmentId],
      );

      if (da.pickup_location_id) {
        await client.query(
          `UPDATE pickup_point_configs
           SET current_held_count = GREATEST(0, current_held_count - 1)
           WHERE location_id = $1`,
          [da.pickup_location_id],
        );
      }

      await client.query(
        `INSERT INTO delivery_events (delivery_assignment_id, event_type, notes, actor_user_id)
         VALUES ($1, 'RETURNED_TO_WAREHOUSE', 'Expired at pickup point and returned to warehouse', $2)`,
        [assignmentId, ctx.actor.userId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PICKUP_EXPIRED_RETURNED',
          resourceType: 'delivery_assignment',
          resourceId: assignmentId,
          locationId: da.pickup_location_id,
          correlationId: ctx.correlationId,
          beforeState: { status: da.status },
          afterState: { status: 'RETURNED_TO_WAREHOUSE' },
        },
        client,
      );

      return { assignmentId, status: 'RETURNED_TO_WAREHOUSE' };
    });
  }
}

@ApiTags('Pickup Points')
@Controller('pickup-points')
export class PickupPointsController {
  constructor(private readonly pickupService: PickupPointsService) {}

  @ApiBearerAuth()
  @Get()
  @RequirePermissions('pickup:manage')
  @ApiOperation({ summary: 'List configured pickup points in authorized scope' })
  listPoints(@CurrentActor() actor: ActorPrincipal) {
    return this.pickupService.listPickupPoints(actor);
  }

  @ApiBearerAuth()
  @Get('assignments')
  @RequirePermissions('pickup:manage')
  @ApiOperation({ summary: 'List pickup-point delivery assignments in authorized scope' })
  listAssignments(@CurrentActor() actor: ActorPrincipal, @Query('status') status?: string) {
    return this.pickupService.listPickupAssignments(actor, status);
  }

  @ApiBearerAuth()
  @Post('configure')
  @RequirePermissions('locations:manage')
  @ApiOperation({ summary: 'Configure pickup point capacity and expiry window' })
  configure(@ReqContext() ctx: RequestContext, @Body() dto: ConfigurePickupPointDto) {
    return this.pickupService.configurePickupPoint(ctx, dto);
  }

  @Public()
  @Get('nearby')
  @ApiOperation({ summary: 'Discover active pickup points near customer coordinates' })
  nearby(@Query() query: DiscoverPickupPointsQueryDto) {
    return this.pickupService.discoverNearby(query);
  }

  @ApiBearerAuth()
  @Post('assignments/:id/arrive')
  @RequirePermissions('pickup:manage')
  @ApiOperation({ summary: 'Check parcel into pickup point' })
  arrive(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.pickupService.arriveAtPickupPoint(ctx, id);
  }

  @ApiBearerAuth()
  @Post('assignments/:id/handover')
  @RequirePermissions('pickup:manage')
  @ApiOperation({ summary: 'Verify customer code and complete pickup handover' })
  handover(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: HandoverPickupDto,
  ) {
    return this.pickupService.handoverToCustomer(ctx, id, dto);
  }

  @ApiBearerAuth()
  @Post('assignments/:id/return-expired')
  @RequirePermissions('pickup:manage')
  @ApiOperation({ summary: 'Return an expired unclaimed pickup parcel to warehouse' })
  returnExpired(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.pickupService.returnExpiredPickup(ctx, id);
  }
}

@Module({
  controllers: [PickupPointsController],
  providers: [PickupPointsService],
  exports: [PickupPointsService],
})
export class PickupPointsModule {}
