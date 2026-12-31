import {
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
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
import { IsBoolean, IsDateString, IsIn, IsNumberString, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import {
  CurrentActor,
  isVerifiedSuperAdmin,
  ReqContext,
} from '../../common/context/request-context';
import type { ActorPrincipal, RequestContext } from '../../common/context/request-context';
import { RequirePermissions } from '../../common/decorators/auth.decorators';
import { ConflictError, ForbiddenError, NotFoundError } from '../../common/errors/domain.errors';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { AuditService } from '../audit/audit.service';
import { InventoryModule } from '../inventory/inventory.module';
import { InventoryService } from '../inventory/inventory.service';

export class RegisterLicenseDto {
  @ApiProperty()
  @IsUUID()
  organizationId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  locationId?: string;

  @ApiProperty({
    enum: [
      'DGDA_PHARMACY',
      'DGDA_WAREHOUSE',
      'TRADE_LICENSE',
      'NARCOTICS_PERMIT',
      'COLD_CHAIN_CERT',
    ],
  })
  @IsIn(['DGDA_PHARMACY', 'DGDA_WAREHOUSE', 'TRADE_LICENSE', 'NARCOTICS_PERMIT', 'COLD_CHAIN_CERT'])
  licenseType!: string;

  @ApiProperty()
  @IsString()
  licenseNumber!: string;

  @ApiProperty()
  @IsDateString()
  issuedDate!: string;

  @ApiProperty()
  @IsDateString()
  expiryDate!: string;
}

export class InitiateRecallDto {
  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  batchId?: string;

  @ApiProperty({ enum: ['CLASS_I', 'CLASS_II', 'CLASS_III'] })
  @IsIn(['CLASS_I', 'CLASS_II', 'CLASS_III'])
  severity!: 'CLASS_I' | 'CLASS_II' | 'CLASS_III';

  @ApiProperty()
  @IsString()
  reason!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  regulatoryReference?: string;
}

export class UpsertSettingDto {
  @ApiProperty()
  @IsString()
  key!: string;

  @ApiProperty()
  value!: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  category?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isSensitive?: boolean;
}

export class UpdateLicenseDto {
  @ApiPropertyOptional({
    enum: [
      'DGDA_PHARMACY',
      'DGDA_WAREHOUSE',
      'TRADE_LICENSE',
      'NARCOTICS_PERMIT',
      'COLD_CHAIN_CERT',
    ],
  })
  @IsOptional()
  @IsIn(['DGDA_PHARMACY', 'DGDA_WAREHOUSE', 'TRADE_LICENSE', 'NARCOTICS_PERMIT', 'COLD_CHAIN_CERT'])
  licenseType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  licenseNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  issuedDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expiryDate?: string;

  @ApiPropertyOptional({ enum: ['ACTIVE', 'EXPIRING_SOON', 'EXPIRED', 'SUSPENDED', 'REVOKED'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'EXPIRING_SOON', 'EXPIRED', 'SUSPENDED', 'REVOKED'])
  status?: 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED' | 'SUSPENDED' | 'REVOKED';
}

export class UpdateSettingDto {
  @ApiPropertyOptional()
  @IsOptional()
  value?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  category?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isSensitive?: boolean;
}

export class ResolveRecallDto {
  @ApiProperty({ enum: ['CONTAINED', 'CLOSED'] })
  @IsIn(['CONTAINED', 'CLOSED'])
  status!: 'CONTAINED' | 'CLOSED';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class CreateApprovalPolicyDto {
  @ApiProperty({ example: 'PO_HIGH_VALUE' })
  @IsString()
  @MaxLength(80)
  policyCode!: string;

  @ApiProperty({ example: 'procurement' })
  @IsString()
  @MaxLength(60)
  module!: string;

  @ApiProperty({ example: 'APPROVE_PO' })
  @IsString()
  @MaxLength(80)
  actionType!: string;

  @ApiPropertyOptional({ example: '50000.00' })
  @IsOptional()
  @IsNumberString()
  thresholdAmount?: string;

  @ApiProperty({ example: 'FINANCE_MANAGER' })
  @IsString()
  @MaxLength(80)
  requiredRoleCode!: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  dualApprovalRequired?: boolean;
}

export class UpdateApprovalPolicyDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsNumberString()
  thresholdAmount?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  requiredRoleCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  dualApprovalRequired?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ReplayOutboxDto {
  @ApiProperty({ example: 'Upstream email provider recovered' })
  @IsString()
  @MinLength(3)
  reason!: string;
}

@Injectable()
export class AdministrationService {
  constructor(
    private readonly db: DatabaseService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
  ) {}

  async registerLicense(ctx: RequestContext, dto: RegisterLicenseDto) {
    const res = await this.db.query(
      `INSERT INTO compliance_licenses (
         organization_id, location_id, license_type, license_number, issued_date, expiry_date
       ) VALUES ($1, $2, $3, $4, $5::date, $6::date) RETURNING *`,
      [
        dto.organizationId,
        dto.locationId ?? null,
        dto.licenseType,
        dto.licenseNumber,
        dto.issuedDate,
        dto.expiryDate,
      ],
    );
    await this.audit.record({
      actor: ctx.actor,
      action: 'COMPLIANCE_LICENSE_REGISTERED',
      resourceType: 'compliance_license',
      resourceId: res.rows[0]!.id as string,
      organizationId: dto.organizationId,
      correlationId: ctx.correlationId,
    });
    return res.rows[0];
  }

  async listAllLicenses(status?: string) {
    const params: unknown[] = [];
    const where = status ? (params.push(status), `WHERE cl.status = $1`) : '';
    const res = await this.db.query(
      `SELECT cl.*, o.name AS organization_name, l.name AS location_name
       FROM compliance_licenses cl
       JOIN organizations o ON o.id = cl.organization_id
       LEFT JOIN locations l ON l.id = cl.location_id
       ${where}
       ORDER BY cl.expiry_date ASC`,
      params,
    );
    return res.rows;
  }

  async listExpiringLicenses(withinDays = 60) {
    const res = await this.db.query(
      `SELECT cl.*, o.name AS organization_name, l.name AS location_name
       FROM compliance_licenses cl
       JOIN organizations o ON o.id = cl.organization_id
       LEFT JOIN locations l ON l.id = cl.location_id
       WHERE cl.expiry_date <= CURRENT_DATE + ($1::int)
       ORDER BY cl.expiry_date ASC`,
      [withinDays],
    );
    return res.rows;
  }

  async updateLicense(ctx: RequestContext, licenseId: string, dto: UpdateLicenseDto) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query(`SELECT * FROM compliance_licenses WHERE id = $1`, [
        licenseId,
      ]);
      if (existing.rows.length === 0) {
        throw new NotFoundError('ComplianceLicense', licenseId);
      }
      const res = await client.query(
        `UPDATE compliance_licenses
         SET license_type = COALESCE($2, license_type),
             license_number = COALESCE($3, license_number),
             issued_date = COALESCE($4::date, issued_date),
             expiry_date = COALESCE($5::date, expiry_date),
             status = COALESCE($6, status),
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          licenseId,
          dto.licenseType ?? null,
          dto.licenseNumber ?? null,
          dto.issuedDate ?? null,
          dto.expiryDate ?? null,
          dto.status ?? null,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'COMPLIANCE_LICENSE_UPDATED',
          resourceType: 'compliance_license',
          resourceId: licenseId,
          organizationId: existing.rows[0]!.organization_id as string,
          correlationId: ctx.correlationId,
          beforeState: existing.rows[0],
          afterState: res.rows[0],
        },
        client,
      );
      return res.rows[0];
    });
  }

  async revokeLicense(ctx: RequestContext, licenseId: string) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string; organization_id: string; status: string }>(
        `SELECT id, organization_id, status FROM compliance_licenses WHERE id = $1`,
        [licenseId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('ComplianceLicense', licenseId);
      }
      const res = await client.query(
        `UPDATE compliance_licenses SET status = 'REVOKED', updated_at = NOW() WHERE id = $1 RETURNING *`,
        [licenseId],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'COMPLIANCE_LICENSE_REVOKED',
          resourceType: 'compliance_license',
          resourceId: licenseId,
          organizationId: existing.rows[0]!.organization_id,
          correlationId: ctx.correlationId,
          beforeState: { status: existing.rows[0]!.status },
          afterState: { status: 'REVOKED' },
        },
        client,
      );
      return res.rows[0];
    });
  }

  async initiateProductRecall(ctx: RequestContext, dto: InitiateRecallDto) {
    const recallNumber = `RCL-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const res = await this.db.query(
      `INSERT INTO product_recalls (
         recall_number, product_id, batch_id, severity, reason, regulatory_reference, initiated_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [
        recallNumber,
        dto.productId,
        dto.batchId ?? null,
        dto.severity,
        dto.reason,
        dto.regulatoryReference ?? null,
        ctx.actor.userId,
      ],
    );

    if (dto.batchId) {
      await this.inventory.quarantineOrRecallBatch(ctx, dto.batchId, {
        status: 'RECALLED',
        reason: `Recall ${recallNumber}: ${dto.reason}`,
      });
    }

    await this.audit.record({
      actor: ctx.actor,
      action: 'PRODUCT_RECALL_INITIATED',
      resourceType: 'product_recall',
      resourceId: res.rows[0]!.id as string,
      correlationId: ctx.correlationId,
      afterState: { recallNumber, severity: dto.severity, batchId: dto.batchId ?? null },
    });

    return res.rows[0];
  }

  async listProductRecalls(status?: string) {
    const params: unknown[] = [];
    const where = status ? (params.push(status), `WHERE pr.status = $1`) : '';
    const res = await this.db.query(
      `SELECT pr.*, p.sku AS product_sku, p.brand_name AS product_brand_name
       FROM product_recalls pr
       JOIN catalog_products p ON p.id = pr.product_id
       ${where}
       ORDER BY pr.initiated_at DESC
       LIMIT 100`,
      params,
    );
    return res.rows;
  }

  async resolveProductRecall(ctx: RequestContext, recallId: string, dto: ResolveRecallDto) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string; status: string; recall_number: string }>(
        `SELECT id, status, recall_number FROM product_recalls WHERE id = $1 FOR UPDATE`,
        [recallId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('ProductRecall', recallId);
      }
      const row = existing.rows[0]!;
      if (row.status === 'CLOSED') {
        throw new ConflictError(`Recall ${row.recall_number} is already CLOSED`);
      }
      const res = await client.query(
        `UPDATE product_recalls
         SET status = $2,
             closed_at = CASE WHEN $2 = 'CLOSED' THEN NOW() ELSE closed_at END
         WHERE id = $1
         RETURNING *`,
        [recallId, dto.status],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PRODUCT_RECALL_RESOLVED',
          resourceType: 'product_recall',
          resourceId: recallId,
          correlationId: ctx.correlationId,
          beforeState: { status: row.status },
          afterState: { status: dto.status, notes: dto.notes ?? null },
        },
        client,
      );
      return res.rows[0];
    });
  }

  async listApprovalPolicies() {
    const res = await this.db.query(
      `SELECT * FROM approval_policies ORDER BY is_active DESC, module ASC, policy_code ASC`,
    );
    return res.rows;
  }

  async createApprovalPolicy(ctx: RequestContext, dto: CreateApprovalPolicyDto) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query(
        `SELECT id FROM approval_policies WHERE policy_code = $1`,
        [dto.policyCode.toUpperCase()],
      );
      if (existing.rows.length > 0) {
        throw new ConflictError(`Approval policy ${dto.policyCode} already exists`);
      }
      const res = await client.query(
        `INSERT INTO approval_policies (
           policy_code, module, action_type, threshold_amount, required_role_code, dual_approval_required
         ) VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [
          dto.policyCode.toUpperCase(),
          dto.module,
          dto.actionType,
          dto.thresholdAmount ?? null,
          dto.requiredRoleCode,
          dto.dualApprovalRequired ?? false,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'APPROVAL_POLICY_CREATED',
          resourceType: 'approval_policy',
          resourceId: res.rows[0]!.id as string,
          correlationId: ctx.correlationId,
          afterState: res.rows[0],
        },
        client,
      );
      return res.rows[0];
    });
  }

  async updateApprovalPolicy(ctx: RequestContext, id: string, dto: UpdateApprovalPolicyDto) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query(`SELECT * FROM approval_policies WHERE id = $1`, [id]);
      if (existing.rows.length === 0) {
        throw new NotFoundError('ApprovalPolicy', id);
      }
      const res = await client.query(
        `UPDATE approval_policies
         SET threshold_amount = COALESCE($2, threshold_amount),
             required_role_code = COALESCE($3, required_role_code),
             dual_approval_required = COALESCE($4, dual_approval_required),
             is_active = COALESCE($5, is_active)
         WHERE id = $1
         RETURNING *`,
        [
          id,
          dto.thresholdAmount ?? null,
          dto.requiredRoleCode ?? null,
          dto.dualApprovalRequired ?? null,
          dto.isActive ?? null,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'APPROVAL_POLICY_UPDATED',
          resourceType: 'approval_policy',
          resourceId: id,
          correlationId: ctx.correlationId,
          beforeState: existing.rows[0],
          afterState: res.rows[0],
        },
        client,
      );
      return res.rows[0];
    });
  }

  async deactivateApprovalPolicy(ctx: RequestContext, id: string) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string; is_active: boolean }>(
        `SELECT id, is_active FROM approval_policies WHERE id = $1`,
        [id],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('ApprovalPolicy', id);
      }
      const res = await client.query(
        `UPDATE approval_policies SET is_active = FALSE WHERE id = $1 RETURNING *`,
        [id],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'APPROVAL_POLICY_DEACTIVATED',
          resourceType: 'approval_policy',
          resourceId: id,
          correlationId: ctx.correlationId,
          beforeState: { isActive: existing.rows[0]!.is_active },
          afterState: { isActive: false },
        },
        client,
      );
      return res.rows[0];
    });
  }

  async upsertSystemSetting(ctx: RequestContext, dto: UpsertSettingDto) {
    const res = await this.db.query(
      `INSERT INTO system_settings (key, value, category, is_sensitive, updated_by)
       VALUES ($1, $2::jsonb, $3, $4, $5)
       ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value, category = EXCLUDED.category, is_sensitive = EXCLUDED.is_sensitive,
           updated_by = EXCLUDED.updated_by, updated_at = NOW()
       RETURNING *`,
      [
        dto.key,
        JSON.stringify(dto.value),
        dto.category ?? 'GENERAL',
        dto.isSensitive ?? false,
        ctx.actor.userId,
      ],
    );
    return res.rows[0];
  }

  async listSystemSettings(actor: ActorPrincipal) {
    const where =
      actor.isGlobalAdmin || isVerifiedSuperAdmin(actor) ? '' : 'WHERE is_sensitive = FALSE';
    const res = await this.db.query(
      `SELECT key, value, category, is_sensitive, updated_at FROM system_settings ${where} ORDER BY key ASC`,
    );
    return res.rows;
  }

  async updateSystemSetting(ctx: RequestContext, key: string, dto: UpdateSettingDto) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query(`SELECT * FROM system_settings WHERE key = $1`, [key]);
      if (existing.rows.length === 0) {
        throw new NotFoundError('SystemSetting', key);
      }
      const res = await client.query(
        `UPDATE system_settings
         SET value = COALESCE($2::jsonb, value),
             category = COALESCE($3, category),
             is_sensitive = COALESCE($4, is_sensitive),
             updated_by = $5,
             updated_at = NOW()
         WHERE key = $1
         RETURNING *`,
        [
          key,
          dto.value !== undefined ? JSON.stringify(dto.value) : null,
          dto.category ?? null,
          dto.isSensitive ?? null,
          ctx.actor.userId,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'SYSTEM_SETTING_UPDATED',
          resourceType: 'system_setting',
          resourceId: key,
          correlationId: ctx.correlationId,
          beforeState: existing.rows[0],
          afterState: res.rows[0],
        },
        client,
      );
      return res.rows[0];
    });
  }

  async deleteSystemSetting(ctx: RequestContext, key: string) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query(`SELECT * FROM system_settings WHERE key = $1`, [key]);
      if (existing.rows.length === 0) {
        throw new NotFoundError('SystemSetting', key);
      }
      await client.query(`DELETE FROM system_settings WHERE key = $1`, [key]);
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'SYSTEM_SETTING_DELETED',
          resourceType: 'system_setting',
          resourceId: key,
          correlationId: ctx.correlationId,
          beforeState: existing.rows[0],
        },
        client,
      );
      return { deleted: true, key };
    });
  }

  async listOutboxEvents() {
    const res = await this.db.query(
      `SELECT id, event_type, aggregate_type, aggregate_id, correlation_id,
              status, attempts, next_attempt_at, last_error, processed_at, created_at
       FROM domain_outbox_events
       ORDER BY created_at DESC
       LIMIT 100`,
    );
    return res.rows;
  }

  async replayOutboxEvent(ctx: RequestContext, eventId: string, dto: ReplayOutboxDto) {
    const canReplayOutbox =
      isVerifiedSuperAdmin(ctx.actor) ||
      (ctx.actor.isGlobalAdmin &&
        ctx.actor.scopes.some((s) => s.scopeType === 'GLOBAL' && s.roleCode === 'SYSTEM_ADMIN'));
    if (!canReplayOutbox) {
      throw new ForbiddenError(
        'Only a verified GLOBAL SUPERADMIN or SYSTEM_ADMIN may replay outbox events',
      );
    }

    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string; status: string; event_type: string }>(
        `SELECT id, status, event_type FROM domain_outbox_events WHERE id = $1 FOR UPDATE`,
        [eventId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('OutboxEvent', eventId);
      }
      const ev = existing.rows[0]!;
      if (ev.status === 'PROCESSED' || ev.status === 'PROCESSING') {
        throw new ConflictError(`Outbox event ${eventId} is already ${ev.status}`);
      }

      const updated = await client.query(
        `UPDATE domain_outbox_events
         SET status = 'PENDING', next_attempt_at = NOW(), last_error = NULL
         WHERE id = $1
         RETURNING id, event_type, status, attempts, next_attempt_at`,
        [eventId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'OUTBOX_EVENT_REPLAYED',
          resourceType: 'domain_outbox_event',
          resourceId: eventId,
          correlationId: ctx.correlationId,
          afterState: { eventType: ev.event_type, previousStatus: ev.status, reason: dto.reason },
        },
        client,
      );

      return updated.rows[0];
    });
  }
}

@ApiTags('Administration & Compliance')
@ApiBearerAuth()
@Controller('administration')
export class AdministrationController {
  constructor(private readonly adminService: AdministrationService) {}

  @Get('compliance/licenses')
  @RequirePermissions('compliance:read')
  @ApiOperation({ summary: 'List all compliance licenses' })
  listAllLicenses(@Query('status') status?: string) {
    return this.adminService.listAllLicenses(status);
  }

  @Post('compliance/licenses')
  @RequirePermissions('compliance:manage')
  @ApiOperation({ summary: 'Register a DGDA or trade compliance license' })
  registerLicense(@ReqContext() ctx: RequestContext, @Body() dto: RegisterLicenseDto) {
    return this.adminService.registerLicense(ctx, dto);
  }

  @Get('compliance/licenses/expiring')
  @RequirePermissions('compliance:read')
  @ApiOperation({ summary: 'Monitor expiring compliance licenses' })
  expiringLicenses(@Query('days') days?: string) {
    return this.adminService.listExpiringLicenses(days ? Number(days) : 60);
  }

  @Patch('compliance/licenses/:id')
  @RequirePermissions('compliance:manage')
  @ApiOperation({ summary: 'Update a compliance license' })
  updateLicense(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLicenseDto,
  ) {
    return this.adminService.updateLicense(ctx, id, dto);
  }

  @Delete('compliance/licenses/:id')
  @RequirePermissions('compliance:manage')
  @ApiOperation({ summary: 'Revoke a compliance license' })
  revokeLicense(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.adminService.revokeLicense(ctx, id);
  }

  @Get('compliance/recalls')
  @RequirePermissions('compliance:read')
  @ApiOperation({ summary: 'List product recalls' })
  listRecalls(@Query('status') status?: string) {
    return this.adminService.listProductRecalls(status);
  }

  @Post('compliance/recalls')
  @RequirePermissions('compliance:recall')
  @ApiOperation({ summary: 'Initiate product/batch recall and lock affected stock' })
  recall(@ReqContext() ctx: RequestContext, @Body() dto: InitiateRecallDto) {
    return this.adminService.initiateProductRecall(ctx, dto);
  }

  @Post('compliance/recalls/:id/resolve')
  @RequirePermissions('compliance:recall')
  @ApiOperation({ summary: 'Mark a product recall as CONTAINED or CLOSED' })
  resolveRecall(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResolveRecallDto,
  ) {
    return this.adminService.resolveProductRecall(ctx, id, dto);
  }

  @Get('approval-policies')
  @RequirePermissions('admin:settings:read')
  @ApiOperation({ summary: 'List approval policies' })
  listApprovalPolicies() {
    return this.adminService.listApprovalPolicies();
  }

  @Post('approval-policies')
  @RequirePermissions('admin:settings:manage')
  @ApiOperation({ summary: 'Create an approval policy' })
  createApprovalPolicy(
    @ReqContext() ctx: RequestContext,
    @Body() dto: CreateApprovalPolicyDto,
  ) {
    return this.adminService.createApprovalPolicy(ctx, dto);
  }

  @Patch('approval-policies/:id')
  @RequirePermissions('admin:settings:manage')
  @ApiOperation({ summary: 'Update an approval policy' })
  updateApprovalPolicy(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateApprovalPolicyDto,
  ) {
    return this.adminService.updateApprovalPolicy(ctx, id, dto);
  }

  @Delete('approval-policies/:id')
  @RequirePermissions('admin:settings:manage')
  @ApiOperation({ summary: 'Deactivate an approval policy' })
  deactivateApprovalPolicy(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.adminService.deactivateApprovalPolicy(ctx, id);
  }

  @Post('settings')
  @RequirePermissions('admin:settings:manage')
  @ApiOperation({ summary: 'Upsert system setting' })
  upsertSetting(@ReqContext() ctx: RequestContext, @Body() dto: UpsertSettingDto) {
    return this.adminService.upsertSystemSetting(ctx, dto);
  }

  @Get('settings')
  @RequirePermissions('admin:settings:read')
  @ApiOperation({ summary: 'List system settings' })
  listSettings(@CurrentActor() actor: ActorPrincipal) {
    return this.adminService.listSystemSettings(actor);
  }

  @Patch('settings/:key')
  @RequirePermissions('admin:settings:manage')
  @ApiOperation({ summary: 'Update a system setting by key' })
  updateSetting(
    @ReqContext() ctx: RequestContext,
    @Param('key') key: string,
    @Body() dto: UpdateSettingDto,
  ) {
    return this.adminService.updateSystemSetting(ctx, key, dto);
  }

  @Delete('settings/:key')
  @RequirePermissions('admin:settings:manage')
  @ApiOperation({ summary: 'Delete a system setting by key' })
  deleteSetting(@ReqContext() ctx: RequestContext, @Param('key') key: string) {
    return this.adminService.deleteSystemSetting(ctx, key);
  }

  @Get('outbox/deliveries')
  @RequirePermissions('audit:read')
  @ApiOperation({ summary: 'List transactional outbox events and delivery statuses' })
  listOutbox() {
    return this.adminService.listOutboxEvents();
  }

  @Post('outbox/deliveries/:id/replay')
  @RequirePermissions('outbox:replay')
  @ApiOperation({
    summary: 'Re-queue a failed/dead-lettered outbox event (GLOBAL SUPERADMIN or SYSTEM_ADMIN)',
  })
  replayOutbox(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReplayOutboxDto,
  ) {
    return this.adminService.replayOutboxEvent(ctx, id, dto);
  }
}

@Module({
  imports: [InventoryModule],
  controllers: [AdministrationController],
  providers: [AdministrationService],
  exports: [AdministrationService],
})
export class AdministrationModule {}
