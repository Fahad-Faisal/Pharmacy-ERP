import { Injectable } from '@nestjs/common';
import {
  ActorPrincipal,
  hasLocationScope,
  hasOrganizationScope,
  isVerifiedSuperAdmin,
  RequestContext,
} from '../../common/context/request-context';
import {
  ConflictError,
  ForbiddenScopeError,
  NotFoundError,
} from '../../common/errors/domain.errors';
import { Money } from '../../common/money/money';
import { buildPaginatedResult, PaginationQueryDto } from '../../common/pagination/pagination.dto';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { AuditService } from '../audit/audit.service';
import {
  CreateDeliveryZoneDto,
  CreateLocationDto,
  CreateOperationalRegionDto,
  CreateOrganizationDto,
  ListLocationsQueryDto,
  UpdateDeliveryZoneDto,
  UpdateLocationDto,
  UpdateOperationalRegionDto,
  UpdateOrganizationDto,
} from './dto/organizations.dto';

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async createOrganization(ctx: RequestContext, dto: CreateOrganizationDto) {
    if (!ctx.actor.isGlobalAdmin && !isVerifiedSuperAdmin(ctx.actor)) {
      throw new ForbiddenScopeError(
        'Only global administrators can create top-level organizations',
      );
    }

    return this.db.withTransaction(async (client) => {
      const existing = await client.query(`SELECT id FROM organizations WHERE code = $1`, [
        dto.code,
      ]);
      if (existing.rows.length > 0) {
        throw new ConflictError(`Organization code ${dto.code} already exists`);
      }

      const res = await client.query(
        `INSERT INTO organizations (code, name, org_type, legal_name, registration_no, tax_id, parent_org_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          dto.code,
          dto.name,
          dto.orgType,
          dto.legalName ?? null,
          dto.registrationNo ?? null,
          dto.taxId ?? null,
          dto.parentOrgId ?? null,
        ],
      );
      const org = res.rows[0]!;

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'ORGANIZATION_CREATED',
          resourceType: 'organization',
          resourceId: org.id as string,
          organizationId: org.id as string,
          correlationId: ctx.correlationId,
          afterState: { code: dto.code, name: dto.name, orgType: dto.orgType },
        },
        client,
      );

      return org;
    });
  }

  async listOrganizations(actor: ActorPrincipal, query: PaginationQueryDto) {
    const params: unknown[] = [];
    let where = '';
    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor)) {
      const orgIds = actor.scopes
        .map((s) => s.organizationId)
        .filter((id): id is string => Boolean(id));
      if (orgIds.length === 0) {
        return buildPaginatedResult([], 0, query.page, query.limit);
      }
      params.push(orgIds);
      where = `WHERE id = ANY($1::uuid[])`;
    }

    const countRes = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM organizations ${where}`,
      params,
    );
    const offset = (query.page - 1) * query.limit;
    const rows = await this.db.query(
      `SELECT * FROM organizations ${where} ORDER BY created_at DESC LIMIT $${
        params.length + 1
      } OFFSET $${params.length + 2}`,
      [...params, query.limit, offset],
    );

    return buildPaginatedResult(
      rows.rows,
      Number(countRes.rows[0]?.count || 0),
      query.page,
      query.limit,
    );
  }

  async getOrganization(actor: ActorPrincipal, organizationId: string) {
    if (!hasOrganizationScope(actor, organizationId)) {
      throw new ForbiddenScopeError();
    }
    const res = await this.db.query(`SELECT * FROM organizations WHERE id = $1`, [organizationId]);
    if (res.rows.length === 0) {
      throw new NotFoundError('Organization', organizationId);
    }
    return res.rows[0];
  }

  async updateOrganization(ctx: RequestContext, organizationId: string, dto: UpdateOrganizationDto) {
    if (!hasOrganizationScope(ctx.actor, organizationId)) {
      throw new ForbiddenScopeError();
    }
    return this.db.withTransaction(async (client) => {
      const existing = await client.query(`SELECT * FROM organizations WHERE id = $1`, [
        organizationId,
      ]);
      if (existing.rows.length === 0) {
        throw new NotFoundError('Organization', organizationId);
      }
      const res = await client.query(
        `UPDATE organizations
         SET name = COALESCE($2, name),
             org_type = COALESCE($3, org_type),
             legal_name = COALESCE($4, legal_name),
             registration_no = COALESCE($5, registration_no),
             tax_id = COALESCE($6, tax_id),
             status = COALESCE($7, status)
         WHERE id = $1
         RETURNING *`,
        [
          organizationId,
          dto.name ?? null,
          dto.orgType ?? null,
          dto.legalName ?? null,
          dto.registrationNo ?? null,
          dto.taxId ?? null,
          dto.status ?? null,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'ORGANIZATION_UPDATED',
          resourceType: 'organization',
          resourceId: organizationId,
          organizationId,
          correlationId: ctx.correlationId,
          beforeState: existing.rows[0],
          afterState: res.rows[0],
        },
        client,
      );
      return res.rows[0];
    });
  }

  async deactivateOrganization(ctx: RequestContext, organizationId: string) {
    if (!hasOrganizationScope(ctx.actor, organizationId)) {
      throw new ForbiddenScopeError();
    }
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM organizations WHERE id = $1`,
        [organizationId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('Organization', organizationId);
      }
      const activeLocs = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM locations WHERE organization_id = $1 AND status = 'ACTIVE'`,
        [organizationId],
      );
      if (Number(activeLocs.rows[0]?.count || 0) > 0) {
        throw new ConflictError(
          'Cannot deactivate organization while active locations exist. Deactivate locations first.',
        );
      }
      const res = await client.query(
        `UPDATE organizations SET status = 'INACTIVE' WHERE id = $1 RETURNING *`,
        [organizationId],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'ORGANIZATION_DEACTIVATED',
          resourceType: 'organization',
          resourceId: organizationId,
          organizationId,
          correlationId: ctx.correlationId,
          beforeState: { status: existing.rows[0]!.status },
          afterState: { status: 'INACTIVE' },
        },
        client,
      );
      return res.rows[0];
    });
  }

  async createRegion(ctx: RequestContext, dto: CreateOperationalRegionDto) {
    const res = await this.db.query(
      `INSERT INTO operational_regions (code, name, division, district)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [dto.code, dto.name, dto.division, dto.district],
    );
    await this.audit.record({
      actor: ctx.actor,
      action: 'REGION_CREATED',
      resourceType: 'operational_region',
      resourceId: res.rows[0]!.id as string,
      correlationId: ctx.correlationId,
      afterState: { code: dto.code, name: dto.name },
    });
    return res.rows[0];
  }

  async listRegions() {
    const res = await this.db.query(
      `SELECT * FROM operational_regions WHERE is_active = TRUE ORDER BY division, district, name`,
    );
    return res.rows;
  }

  async updateRegion(ctx: RequestContext, regionId: string, dto: UpdateOperationalRegionDto) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query(`SELECT * FROM operational_regions WHERE id = $1`, [
        regionId,
      ]);
      if (existing.rows.length === 0) {
        throw new NotFoundError('OperationalRegion', regionId);
      }
      const res = await client.query(
        `UPDATE operational_regions
         SET name = COALESCE($2, name),
             division = COALESCE($3, division),
             district = COALESCE($4, district),
             is_active = COALESCE($5, is_active),
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          regionId,
          dto.name ?? null,
          dto.division ?? null,
          dto.district ?? null,
          dto.isActive ?? null,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'REGION_UPDATED',
          resourceType: 'operational_region',
          resourceId: regionId,
          correlationId: ctx.correlationId,
          beforeState: existing.rows[0],
          afterState: res.rows[0],
        },
        client,
      );
      return res.rows[0];
    });
  }

  async deactivateRegion(ctx: RequestContext, regionId: string) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string; is_active: boolean }>(
        `SELECT id, is_active FROM operational_regions WHERE id = $1`,
        [regionId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('OperationalRegion', regionId);
      }
      const activeLocs = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM locations WHERE region_id = $1 AND status = 'ACTIVE'`,
        [regionId],
      );
      if (Number(activeLocs.rows[0]?.count || 0) > 0) {
        throw new ConflictError('Cannot deactivate region while active locations are assigned');
      }
      const res = await client.query(
        `UPDATE operational_regions SET is_active = FALSE, updated_at = NOW() WHERE id = $1 RETURNING *`,
        [regionId],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'REGION_DEACTIVATED',
          resourceType: 'operational_region',
          resourceId: regionId,
          correlationId: ctx.correlationId,
          beforeState: { isActive: existing.rows[0]!.is_active },
          afterState: { isActive: false },
        },
        client,
      );
      return res.rows[0];
    });
  }

  async createLocation(ctx: RequestContext, dto: CreateLocationDto) {
    if (!hasOrganizationScope(ctx.actor, dto.organizationId)) {
      throw new ForbiddenScopeError('Cannot create location outside your organization scope');
    }

    return this.db.withTransaction(async (client) => {
      const existing = await client.query(`SELECT id FROM locations WHERE code = $1`, [dto.code]);
      if (existing.rows.length > 0) {
        throw new ConflictError(`Location code ${dto.code} already exists`);
      }

      const res = await client.query(
        `INSERT INTO locations (
           organization_id, region_id, code, name, location_type, address_line1,
           area, city, district, latitude, longitude, supports_cold_chain, supports_pickup
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING *`,
        [
          dto.organizationId,
          dto.regionId ?? null,
          dto.code,
          dto.name,
          dto.locationType,
          dto.addressLine1,
          dto.area ?? null,
          dto.city,
          dto.district,
          dto.latitude ?? null,
          dto.longitude ?? null,
          dto.supportsColdChain ?? false,
          dto.supportsPickup ?? false,
        ],
      );
      const loc = res.rows[0]!;

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'LOCATION_CREATED',
          resourceType: 'location',
          resourceId: loc.id as string,
          organizationId: dto.organizationId,
          locationId: loc.id as string,
          correlationId: ctx.correlationId,
          afterState: { code: dto.code, locationType: dto.locationType, city: dto.city },
        },
        client,
      );

      return loc;
    });
  }

  async listLocations(actor: ActorPrincipal, query: ListLocationsQueryDto) {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor) && actor.userType !== 'CUSTOMER') {
      const orgIds = actor.scopes
        .map((s) => s.organizationId)
        .filter((id): id is string => Boolean(id));
      const locIds = actor.scopes
        .map((s) => s.locationId)
        .filter((id): id is string => Boolean(id));
      if (orgIds.length > 0 || locIds.length > 0) {
        params.push(orgIds, locIds);
        conditions.push(
          `(organization_id = ANY($${params.length - 1}::uuid[]) OR id = ANY($${params.length}::uuid[]))`,
        );
      } else {
        throw new ForbiddenScopeError();
      }
    }

    if (query.organizationId) {
      if (!hasOrganizationScope(actor, query.organizationId)) {
        throw new ForbiddenScopeError();
      }
      params.push(query.organizationId);
      conditions.push(`organization_id = $${params.length}`);
    }
    if (query.locationType) {
      params.push(query.locationType);
      conditions.push(`location_type = $${params.length}`);
    }
    if (query.city) {
      params.push(query.city);
      conditions.push(`LOWER(city) = LOWER($${params.length})`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (query.page - 1) * query.limit;

    const countRes = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM locations ${whereClause}`,
      params,
    );
    const rows = await this.db.query(
      `SELECT * FROM locations ${whereClause} ORDER BY created_at DESC LIMIT $${
        params.length + 1
      } OFFSET $${params.length + 2}`,
      [...params, query.limit, offset],
    );

    return buildPaginatedResult(
      rows.rows,
      Number(countRes.rows[0]?.count || 0),
      query.page,
      query.limit,
    );
  }

  async getLocation(actor: ActorPrincipal, locationId: string) {
    const res = await this.db.query<{ id: string; organization_id: string }>(
      `SELECT * FROM locations WHERE id = $1`,
      [locationId],
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Location', locationId);
    }
    const loc = res.rows[0]!;
    if (!hasLocationScope(actor, loc.id, loc.organization_id)) {
      throw new ForbiddenScopeError();
    }
    return loc;
  }

  async updateLocation(ctx: RequestContext, locationId: string, dto: UpdateLocationDto) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string; organization_id: string }>(
        `SELECT * FROM locations WHERE id = $1`,
        [locationId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('Location', locationId);
      }
      const loc = existing.rows[0]!;
      if (!hasLocationScope(ctx.actor, loc.id, loc.organization_id)) {
        throw new ForbiddenScopeError('Cannot modify location outside your scope');
      }
      const res = await client.query(
        `UPDATE locations
         SET region_id = COALESCE($2, region_id),
             name = COALESCE($3, name),
             location_type = COALESCE($4, location_type),
             status = COALESCE($5, status),
             address_line1 = COALESCE($6, address_line1),
             area = COALESCE($7, area),
             city = COALESCE($8, city),
             district = COALESCE($9, district),
             latitude = COALESCE($10, latitude),
             longitude = COALESCE($11, longitude),
             supports_cold_chain = COALESCE($12, supports_cold_chain),
             supports_pickup = COALESCE($13, supports_pickup)
         WHERE id = $1
         RETURNING *`,
        [
          locationId,
          dto.regionId ?? null,
          dto.name ?? null,
          dto.locationType ?? null,
          dto.status ?? null,
          dto.addressLine1 ?? null,
          dto.area ?? null,
          dto.city ?? null,
          dto.district ?? null,
          dto.latitude ?? null,
          dto.longitude ?? null,
          dto.supportsColdChain ?? null,
          dto.supportsPickup ?? null,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'LOCATION_UPDATED',
          resourceType: 'location',
          resourceId: locationId,
          organizationId: loc.organization_id,
          locationId,
          correlationId: ctx.correlationId,
          beforeState: loc,
          afterState: res.rows[0],
        },
        client,
      );
      return res.rows[0];
    });
  }

  async deactivateLocation(ctx: RequestContext, locationId: string) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string; organization_id: string; status: string }>(
        `SELECT id, organization_id, status FROM locations WHERE id = $1`,
        [locationId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('Location', locationId);
      }
      const loc = existing.rows[0]!;
      if (!hasLocationScope(ctx.actor, loc.id, loc.organization_id)) {
        throw new ForbiddenScopeError('Cannot deactivate location outside your scope');
      }
      const stockRes = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM inventory_balances WHERE location_id = $1 AND quantity_on_hand > 0`,
        [locationId],
      );
      if (Number(stockRes.rows[0]?.count || 0) > 0) {
        throw new ConflictError(
          'Cannot deactivate location while positive inventory balances exist',
        );
      }
      const res = await client.query(
        `UPDATE locations SET status = 'INACTIVE' WHERE id = $1 RETURNING *`,
        [locationId],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'LOCATION_DEACTIVATED',
          resourceType: 'location',
          resourceId: locationId,
          organizationId: loc.organization_id,
          locationId,
          correlationId: ctx.correlationId,
          beforeState: { status: loc.status },
          afterState: { status: 'INACTIVE' },
        },
        client,
      );
      return res.rows[0];
    });
  }

  async listDeliveryZones() {
    const res = await this.db.query(
      `SELECT dz.*, r.name AS region_name, l.name AS warehouse_name
       FROM delivery_zones dz
       LEFT JOIN operational_regions r ON r.id = dz.region_id
       LEFT JOIN locations l ON l.id = dz.warehouse_location_id
       ORDER BY dz.is_active DESC, dz.name ASC`,
    );
    return res.rows;
  }

  async createDeliveryZone(ctx: RequestContext, dto: CreateDeliveryZoneDto) {
    const baseFee = Money.of(dto.baseDeliveryFee).roundMoney().toFixed2();
    const expressFee = Money.of(dto.expressDeliveryFee).roundMoney().toFixed2();

    const res = await this.db.query(
      `INSERT INTO delivery_zones (
         region_id, warehouse_location_id, code, name,
         center_latitude, center_longitude, radius_km,
         base_delivery_fee, express_delivery_fee
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        dto.regionId ?? null,
        dto.warehouseLocationId ?? null,
        dto.code,
        dto.name,
        dto.centerLatitude,
        dto.centerLongitude,
        dto.radiusKm,
        baseFee,
        expressFee,
      ],
    );
    await this.audit.record({
      actor: ctx.actor,
      action: 'DELIVERY_ZONE_CREATED',
      resourceType: 'delivery_zone',
      resourceId: res.rows[0]!.id as string,
      correlationId: ctx.correlationId,
      afterState: { code: dto.code, name: dto.name },
    });
    return res.rows[0];
  }

  async updateDeliveryZone(ctx: RequestContext, zoneId: string, dto: UpdateDeliveryZoneDto) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query(`SELECT * FROM delivery_zones WHERE id = $1`, [zoneId]);
      if (existing.rows.length === 0) {
        throw new NotFoundError('DeliveryZone', zoneId);
      }
      const baseFee =
        dto.baseDeliveryFee !== undefined
          ? Money.of(dto.baseDeliveryFee).roundMoney().toFixed2()
          : null;
      const expressFee =
        dto.expressDeliveryFee !== undefined
          ? Money.of(dto.expressDeliveryFee).roundMoney().toFixed2()
          : null;

      const res = await client.query(
        `UPDATE delivery_zones
         SET region_id = COALESCE($2, region_id),
             warehouse_location_id = COALESCE($3, warehouse_location_id),
             name = COALESCE($4, name),
             center_latitude = COALESCE($5, center_latitude),
             center_longitude = COALESCE($6, center_longitude),
             radius_km = COALESCE($7, radius_km),
             base_delivery_fee = COALESCE($8, base_delivery_fee),
             express_delivery_fee = COALESCE($9, express_delivery_fee),
             is_active = COALESCE($10, is_active)
         WHERE id = $1
         RETURNING *`,
        [
          zoneId,
          dto.regionId ?? null,
          dto.warehouseLocationId ?? null,
          dto.name ?? null,
          dto.centerLatitude ?? null,
          dto.centerLongitude ?? null,
          dto.radiusKm ?? null,
          baseFee,
          expressFee,
          dto.isActive ?? null,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'DELIVERY_ZONE_UPDATED',
          resourceType: 'delivery_zone',
          resourceId: zoneId,
          correlationId: ctx.correlationId,
          beforeState: existing.rows[0],
          afterState: res.rows[0],
        },
        client,
      );
      return res.rows[0];
    });
  }

  async deactivateDeliveryZone(ctx: RequestContext, zoneId: string) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string; is_active: boolean }>(
        `SELECT id, is_active FROM delivery_zones WHERE id = $1`,
        [zoneId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('DeliveryZone', zoneId);
      }
      const res = await client.query(
        `UPDATE delivery_zones SET is_active = FALSE WHERE id = $1 RETURNING *`,
        [zoneId],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'DELIVERY_ZONE_DEACTIVATED',
          resourceType: 'delivery_zone',
          resourceId: zoneId,
          correlationId: ctx.correlationId,
          beforeState: { isActive: existing.rows[0]!.is_active },
          afterState: { isActive: false },
        },
        client,
      );
      return res.rows[0];
    });
  }

  async findZonesNear(latitude: number, longitude: number) {
    const res = await this.db.query(
      `SELECT *,
              haversine_distance_km(center_latitude::double precision, center_longitude::double precision, $1, $2) AS distance_km
       FROM delivery_zones
       WHERE is_active = TRUE
         AND haversine_distance_km(center_latitude::double precision, center_longitude::double precision, $1, $2) <= radius_km
       ORDER BY distance_km ASC`,
      [latitude, longitude],
    );
    return res.rows;
  }
}
