import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  CurrentActor,
  isVerifiedSuperAdmin,
  type ActorPrincipal,
} from '../../common/context/request-context';
import { RequirePermissions } from '../../common/decorators/auth.decorators';
import { PaginationQueryDto } from '../../common/pagination/pagination.dto';
import { DatabaseService } from '../../infrastructure/database/database.service';

export function hasGlobalReportingAccess(
  actor: Pick<ActorPrincipal, 'isGlobalAdmin' | 'roles' | 'scopes'>,
): boolean {
  if (isVerifiedSuperAdmin(actor)) return true;
  return (
    actor.isGlobalAdmin &&
    actor.roles.includes('SYSTEM_ADMIN') &&
    actor.scopes.some((s) => s.scopeType === 'GLOBAL' && s.roleCode === 'SYSTEM_ADMIN')
  );
}

function getAuthorizedOrganizationIds(
  actor: Pick<ActorPrincipal, 'scopes'>,
): string[] {
  return Array.from(
    new Set(actor.scopes.map((s) => s.organizationId).filter((v): v is string => Boolean(v))),
  );
}

@Injectable()
export class ReportingService {
  constructor(private readonly db: DatabaseService) {}

  async getSalesSummary(actor: Pick<ActorPrincipal, 'isGlobalAdmin' | 'roles' | 'scopes'>) {
    if (hasGlobalReportingAccess(actor)) {
      const res = await this.db.query(
        `SELECT COUNT(*)::int AS total_orders,
                COALESCE(SUM(total_amount), 0)::numeric(18,2)::text AS gross_order_value_bdt,
                COUNT(*) FILTER (WHERE status = 'DELIVERED')::int AS delivered_orders,
                COUNT(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled_orders
         FROM orders`,
      );
      return { currency: 'BDT', ...res.rows[0] };
    }

    const orgIds = getAuthorizedOrganizationIds(actor);
    if (orgIds.length === 0) {
      return {
        currency: 'BDT',
        total_orders: 0,
        gross_order_value_bdt: '0.00',
        delivered_orders: 0,
        cancelled_orders: 0,
      };
    }

    const res = await this.db.query(
      `SELECT COUNT(*)::int AS total_orders,
              COALESCE(SUM(o.total_amount), 0)::numeric(18,2)::text AS gross_order_value_bdt,
              COUNT(*) FILTER (WHERE o.status = 'DELIVERED')::int AS delivered_orders,
              COUNT(*) FILTER (WHERE o.status = 'CANCELLED')::int AS cancelled_orders
       FROM orders o
       WHERE EXISTS (
         SELECT 1 FROM order_fulfillments ofl
         WHERE ofl.order_id = o.id AND ofl.source_organization_id = ANY($1::uuid[])
       ) OR EXISTS (
         SELECT 1 FROM payment_intents pi
         WHERE pi.order_id = o.id AND pi.collecting_organization_id = ANY($1::uuid[])
       )`,
      [orgIds],
    );
    return { currency: 'BDT', ...res.rows[0] };
  }

  async getInventoryValuation(
    actor: Pick<ActorPrincipal, 'isGlobalAdmin' | 'roles' | 'scopes'>,
    query: PaginationQueryDto,
  ) {
    const offset = (query.page - 1) * query.limit;
    if (hasGlobalReportingAccess(actor)) {
      const res = await this.db.query(
        `SELECT loc.code AS location_code, loc.name AS location_name,
                ib.ownership_type, org.name AS owner_name,
                SUM(ib.available_qty)::numeric(18,4)::text AS total_available_qty,
                SUM(ib.available_qty * pb.unit_cost)::numeric(18,2)::text AS valuation_bdt
         FROM inventory_balances ib
         JOIN product_batches pb ON pb.id = ib.batch_id
         JOIN locations loc ON loc.id = ib.location_id
         JOIN organizations org ON org.id = ib.owner_organization_id
         GROUP BY loc.code, loc.name, ib.ownership_type, org.name
         ORDER BY loc.code ASC
         LIMIT $1 OFFSET $2`,
        [query.limit, offset],
      );
      return res.rows;
    }

    const orgIds = getAuthorizedOrganizationIds(actor);
    if (orgIds.length === 0) return [];

    const res = await this.db.query(
      `SELECT loc.code AS location_code, loc.name AS location_name,
              ib.ownership_type, org.name AS owner_name,
              SUM(ib.available_qty)::numeric(18,4)::text AS total_available_qty,
              SUM(ib.available_qty * pb.unit_cost)::numeric(18,2)::text AS valuation_bdt
       FROM inventory_balances ib
       JOIN product_batches pb ON pb.id = ib.batch_id
       JOIN locations loc ON loc.id = ib.location_id
       JOIN organizations org ON org.id = ib.owner_organization_id
       WHERE ib.owner_organization_id = ANY($3::uuid[])
       GROUP BY loc.code, loc.name, ib.ownership_type, org.name
       ORDER BY loc.code ASC
       LIMIT $1 OFFSET $2`,
      [query.limit, offset, orgIds],
    );
    return res.rows;
  }

  async getExpiringStock(
    actor: Pick<ActorPrincipal, 'isGlobalAdmin' | 'roles' | 'scopes'>,
    days = 90,
    limit = 50,
  ) {
    const boundedLimit = Math.min(limit, 100);
    if (hasGlobalReportingAccess(actor)) {
      const res = await this.db.query(
        `SELECT cp.sku, cp.brand_name, pb.batch_number, pb.expiry_date,
                loc.code AS location_code, ib.available_qty::text
         FROM inventory_balances ib
         JOIN product_batches pb ON pb.id = ib.batch_id
         JOIN catalog_products cp ON cp.id = ib.product_id
         JOIN locations loc ON loc.id = ib.location_id
         WHERE ib.available_qty > 0 AND pb.expiry_date <= CURRENT_DATE + ($1::int)
         ORDER BY pb.expiry_date ASC
         LIMIT $2`,
        [days, boundedLimit],
      );
      return res.rows;
    }

    const orgIds = getAuthorizedOrganizationIds(actor);
    if (orgIds.length === 0) return [];

    const res = await this.db.query(
      `SELECT cp.sku, cp.brand_name, pb.batch_number, pb.expiry_date,
              loc.code AS location_code, ib.available_qty::text
       FROM inventory_balances ib
       JOIN product_batches pb ON pb.id = ib.batch_id
       JOIN catalog_products cp ON cp.id = ib.product_id
       JOIN locations loc ON loc.id = ib.location_id
       WHERE ib.available_qty > 0
         AND pb.expiry_date <= CURRENT_DATE + ($1::int)
         AND ib.owner_organization_id = ANY($3::uuid[])
       ORDER BY pb.expiry_date ASC
       LIMIT $2`,
      [days, boundedLimit, orgIds],
    );
    return res.rows;
  }

  async getAccountsPayableSummary(
    actor: Pick<ActorPrincipal, 'isGlobalAdmin' | 'roles' | 'scopes'>,
  ) {
    if (hasGlobalReportingAccess(actor)) {
      const res = await this.db.query(
        `SELECT s.name AS supplier_name,
                COUNT(si.id)::int AS invoice_count,
                COALESCE(SUM(si.total_amount - si.paid_amount), 0)::numeric(18,2)::text AS outstanding_bdt
         FROM supplier_invoices si
         JOIN suppliers s ON s.id = si.supplier_id
         WHERE si.status IN ('OPEN', 'PARTIALLY_PAID')
         GROUP BY s.name
         ORDER BY outstanding_bdt DESC
         LIMIT 50`,
      );
      return res.rows;
    }

    const orgIds = getAuthorizedOrganizationIds(actor);
    if (orgIds.length === 0) return [];

    const res = await this.db.query(
      `SELECT s.name AS supplier_name,
              COUNT(si.id)::int AS invoice_count,
              COALESCE(SUM(si.total_amount - si.paid_amount), 0)::numeric(18,2)::text AS outstanding_bdt
       FROM supplier_invoices si
       JOIN suppliers s ON s.id = si.supplier_id
       JOIN purchase_orders po ON po.id = si.purchase_order_id
       WHERE si.status IN ('OPEN', 'PARTIALLY_PAID')
         AND po.owner_organization_id = ANY($1::uuid[])
       GROUP BY s.name
       ORDER BY outstanding_bdt DESC
       LIMIT 50`,
      [orgIds],
    );
    return res.rows;
  }

  async getDeliveryPerformance(
    actor: Pick<ActorPrincipal, 'isGlobalAdmin' | 'roles' | 'scopes'>,
  ) {
    if (hasGlobalReportingAccess(actor)) {
      const res = await this.db.query(
        `SELECT status, COUNT(*)::int AS assignment_count
         FROM delivery_assignments
         GROUP BY status`,
      );
      return res.rows;
    }

    const orgIds = getAuthorizedOrganizationIds(actor);
    if (orgIds.length === 0) return [];

    const res = await this.db.query(
      `SELECT da.status, COUNT(*)::int AS assignment_count
       FROM delivery_assignments da
       JOIN order_fulfillments ofl ON ofl.id = da.fulfillment_id
       WHERE ofl.source_organization_id = ANY($1::uuid[])
       GROUP BY da.status`,
      [orgIds],
    );
    return res.rows;
  }
}

@ApiTags('Reporting & Analytics')
@ApiBearerAuth()
@Controller('reporting')
export class ReportingController {
  constructor(private readonly reportingService: ReportingService) {}

  @Get('sales')
  @RequirePermissions('reporting:read')
  @ApiOperation({ summary: 'Sales & order KPI summary (organization-scoped)' })
  sales(@CurrentActor() actor: ActorPrincipal) {
    return this.reportingService.getSalesSummary(actor);
  }

  @Get('inventory-valuation')
  @RequirePermissions('reporting:read')
  @ApiOperation({ summary: 'Paginated inventory valuation separated by legal ownership' })
  inventoryValuation(@CurrentActor() actor: ActorPrincipal, @Query() query: PaginationQueryDto) {
    return this.reportingService.getInventoryValuation(actor, query);
  }

  @Get('expiring-stock')
  @RequirePermissions('reporting:read')
  @ApiOperation({ summary: 'Monitor near-expiry batches (bounded, organization-scoped query)' })
  expiringStock(@CurrentActor() actor: ActorPrincipal, @Query('days') days?: string) {
    return this.reportingService.getExpiringStock(actor, days ? Number(days) : 90);
  }

  @Get('accounts-payable')
  @RequirePermissions('reporting:finance:read')
  @ApiOperation({ summary: 'Supplier accounts payable summary (organization-scoped)' })
  apSummary(@CurrentActor() actor: ActorPrincipal) {
    return this.reportingService.getAccountsPayableSummary(actor);
  }

  @Get('delivery-performance')
  @RequirePermissions('reporting:read')
  @ApiOperation({ summary: 'Delivery assignment status breakdown (organization-scoped)' })
  deliveryPerf(@CurrentActor() actor: ActorPrincipal) {
    return this.reportingService.getDeliveryPerformance(actor);
  }
}

@Module({
  controllers: [ReportingController],
  providers: [ReportingService],
  exports: [ReportingService],
})
export class ReportingModule {}
