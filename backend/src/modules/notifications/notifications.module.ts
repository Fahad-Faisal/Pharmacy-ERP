import {
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  Logger,
  Module,
  OnModuleInit,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, IsUUID } from 'class-validator';
import {
  CurrentActor,
  isVerifiedSuperAdmin,
  ReqContext,
} from '../../common/context/request-context';
import type { ActorPrincipal, RequestContext } from '../../common/context/request-context';
import { RequirePermissions } from '../../common/decorators/auth.decorators';
import { NotFoundError } from '../../common/errors/domain.errors';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { EmailService } from '../../infrastructure/email/email.service';
import { OutboxEventRow, OutboxService } from '../../infrastructure/outbox/outbox.service';
import { SmsService } from '../../infrastructure/sms/sms.service';
import { AuditService } from '../audit/audit.service';

export class SendNotificationDto {
  @ApiProperty()
  @IsUUID()
  userId!: string;

  @ApiProperty({ enum: ['IN_APP', 'EMAIL', 'SMS'] })
  @IsIn(['IN_APP', 'EMAIL', 'SMS'])
  channel!: 'IN_APP' | 'EMAIL' | 'SMS';

  @ApiProperty()
  @IsString()
  title!: string;

  @ApiProperty()
  @IsString()
  body!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}

export class UpdatePreferenceDto {
  @ApiProperty({ enum: ['IN_APP', 'EMAIL', 'SMS'] })
  @IsIn(['IN_APP', 'EMAIL', 'SMS'])
  channel!: 'IN_APP' | 'EMAIL' | 'SMS';

  @ApiProperty()
  @IsString()
  eventCategory!: string;

  @ApiProperty()
  @IsBoolean()
  enabled!: boolean;
}

export class CreateNotificationTemplateDto {
  @ApiProperty({ example: 'ORDER_CREATED_IN_APP' })
  @IsString()
  code!: string;

  @ApiProperty({ enum: ['IN_APP', 'EMAIL', 'SMS'] })
  @IsIn(['IN_APP', 'EMAIL', 'SMS'])
  channel!: 'IN_APP' | 'EMAIL' | 'SMS';

  @ApiPropertyOptional({ example: 'Order {{orderNumber}} Confirmed' })
  @IsOptional()
  @IsString()
  subjectTemplate?: string;

  @ApiProperty({ example: 'Your order {{orderNumber}} has been received.' })
  @IsString()
  bodyTemplate!: string;
}

export class UpdateNotificationTemplateDto {
  @ApiPropertyOptional({ enum: ['IN_APP', 'EMAIL', 'SMS'] })
  @IsOptional()
  @IsIn(['IN_APP', 'EMAIL', 'SMS'])
  channel?: 'IN_APP' | 'EMAIL' | 'SMS';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  subjectTemplate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  bodyTemplate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export interface NotificationProviderStatus {
  channel: 'EMAIL' | 'SMS';
  provider: string;
  configured: boolean;
  status: 'CONFIGURED' | 'NOT_CONFIGURED';
  message: string;
}

@Injectable()
export class NotificationsService implements OnModuleInit {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly email: EmailService,
    private readonly sms: SmsService,
    private readonly outbox: OutboxService,
    private readonly audit?: AuditService,
  ) {}

  onModuleInit(): void {
    this.outbox.registerHandler('PrescriptionApproved', (evt) =>
      this.handlePrescriptionApproved(evt),
    );
    this.outbox.registerHandler('OrderCreated', (evt) => this.handleOrderCreated(evt));
    this.outbox.registerHandler('DeliveryCompleted', (evt) => this.handleDeliveryCompleted(evt));
    this.outbox.registerHandler('PaymentCaptured', (evt) => this.handlePaymentCaptured(evt));
    this.outbox.registerHandler('RefundIssued', (evt) => this.handleRefundIssued(evt));
  }

  getProviderConfigStatus(): NotificationProviderStatus[] {
    const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
    const smsConfigured = Boolean(
      process.env.SMS_API_KEY ||
        process.env.SSLWIRELESS_API_TOKEN ||
        process.env.BULKSMSBD_API_KEY,
    );

    return [
      {
        channel: 'EMAIL',
        provider: 'SMTP',
        configured: smtpConfigured,
        status: smtpConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
        message: smtpConfigured
          ? 'SMTP delivery credentials configured'
          : 'Not configured — set SMTP_HOST and SMTP_USER (console-log stub active)',
      },
      {
        channel: 'SMS',
        provider: 'BD_SMS_GATEWAY',
        configured: smsConfigured,
        status: smsConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
        message: smsConfigured
          ? 'Bangladesh SMS gateway credentials configured'
          : 'Not configured — set SSLWIRELESS_API_TOKEN or BULKSMSBD_API_KEY (console-log stub active)',
      },
    ];
  }

  private async lookupOrderCustomerUserId(orderId: string): Promise<{
    user_id: string;
    order_number: string;
  } | null> {
    const res = await this.db.query<{ user_id: string; order_number: string }>(
      `SELECT cp.user_id, o.order_number
       FROM orders o
       JOIN customer_profiles cp ON cp.id = o.customer_id
       WHERE o.id = $1`,
      [orderId],
    );
    return res.rows[0] ?? null;
  }

  private async isChannelEnabledForUser(
    userId: string,
    channel: 'IN_APP' | 'EMAIL' | 'SMS',
    eventCategory: string,
  ): Promise<boolean> {
    const prefRes = await this.db.query<{ enabled: boolean }>(
      `SELECT enabled FROM notification_preferences
       WHERE user_id = $1 AND channel = $2 AND event_category = $3`,
      [userId, channel, eventCategory],
    );
    if (prefRes.rows.length === 0) return true;
    return prefRes.rows[0]!.enabled;
  }

  private async handlePrescriptionApproved(evt: OutboxEventRow): Promise<void> {
    const rxRes = await this.db.query<{ user_id: string; prescription_number: string }>(
      `SELECT cp.user_id, p.prescription_number
       FROM prescriptions p JOIN customer_profiles cp ON cp.id = p.customer_id
       WHERE p.id = $1`,
      [evt.aggregate_id],
    );
    if (rxRes.rows.length > 0) {
      const target = rxRes.rows[0]!;
      if (await this.isChannelEnabledForUser(target.user_id, 'IN_APP', 'PRESCRIPTION')) {
        await this.dispatch({
          userId: target.user_id,
          channel: 'IN_APP',
          title: 'Prescription Approved',
          body: `Your prescription ${target.prescription_number} has been reviewed and approved.`,
          idempotencyKey: `notif:rx-approved:${evt.aggregate_id}`,
        });
      }
    }
  }

  async handleOrderCreated(evt: OutboxEventRow): Promise<void> {
    const orderId = String(evt.payload.orderId || evt.aggregate_id);
    const target = await this.lookupOrderCustomerUserId(orderId);
    if (!target) return;
    if (!(await this.isChannelEnabledForUser(target.user_id, 'IN_APP', 'ORDER'))) return;

    await this.dispatch({
      userId: target.user_id,
      channel: 'IN_APP',
      title: 'Order Placed',
      body: `Your order ${target.order_number} has been placed and is being processed.`,
      idempotencyKey: `notif:order-created:${evt.aggregate_id}`,
    }).catch((err) =>
      this.logger.warn(`OrderCreated notification skipped: ${err instanceof Error ? err.message : err}`),
    );
  }

  async handleDeliveryCompleted(evt: OutboxEventRow): Promise<void> {
    const orderId = String(evt.payload.orderId || '');
    if (!orderId) return;
    const target = await this.lookupOrderCustomerUserId(orderId);
    if (!target) return;
    if (!(await this.isChannelEnabledForUser(target.user_id, 'IN_APP', 'DELIVERY'))) return;

    await this.dispatch({
      userId: target.user_id,
      channel: 'IN_APP',
      title: 'Order Delivered',
      body: `Your order ${target.order_number} has been delivered.`,
      idempotencyKey: `notif:delivery-completed:${evt.aggregate_id}`,
    }).catch((err) =>
      this.logger.warn(
        `DeliveryCompleted notification skipped: ${err instanceof Error ? err.message : err}`,
      ),
    );
  }

  async handlePaymentCaptured(evt: OutboxEventRow): Promise<void> {
    const orderId = String(evt.payload.orderId || '');
    if (!orderId) return;
    const target = await this.lookupOrderCustomerUserId(orderId);
    if (!target) return;
    if (!(await this.isChannelEnabledForUser(target.user_id, 'IN_APP', 'PAYMENT'))) return;

    await this.dispatch({
      userId: target.user_id,
      channel: 'IN_APP',
      title: 'Payment Received',
      body: `Payment of BDT ${String(evt.payload.capturedAmount || '0.00')} for order ${target.order_number} was confirmed.`,
      idempotencyKey: `notif:payment-captured:${evt.aggregate_id}`,
    }).catch((err) =>
      this.logger.warn(
        `PaymentCaptured notification skipped: ${err instanceof Error ? err.message : err}`,
      ),
    );
  }

  async handleRefundIssued(evt: OutboxEventRow): Promise<void> {
    const orderId = String(evt.payload.orderId || '');
    if (!orderId) return;
    const target = await this.lookupOrderCustomerUserId(orderId);
    if (!target) return;
    if (!(await this.isChannelEnabledForUser(target.user_id, 'IN_APP', 'REFUND'))) return;

    await this.dispatch({
      userId: target.user_id,
      channel: 'IN_APP',
      title: 'Refund Processed',
      body: `A refund of BDT ${String(evt.payload.amount || '0.00')} for order ${target.order_number} has been processed.`,
      idempotencyKey: `notif:refund-issued:${evt.aggregate_id}`,
    }).catch((err) =>
      this.logger.warn(`RefundIssued notification skipped: ${err instanceof Error ? err.message : err}`),
    );
  }

  async dispatch(dto: SendNotificationDto) {
    if (dto.idempotencyKey) {
      const existing = await this.db.query(
        `SELECT * FROM notifications WHERE idempotency_key = $1`,
        [dto.idempotencyKey],
      );
      if (existing.rows.length > 0) {
        return existing.rows[0];
      }
    }

    const res = await this.db.query<{ id: string }>(
      `INSERT INTO notifications (user_id, channel, title, body, status, idempotency_key, sent_at)
       VALUES ($1, $2, $3, $4, 'SENT', $5, NOW()) RETURNING *`,
      [dto.userId, dto.channel, dto.title, dto.body, dto.idempotencyKey ?? null],
    );

    if (dto.channel === 'EMAIL') {
      const u = await this.db.query<{ email: string }>(`SELECT email FROM users WHERE id = $1`, [
        dto.userId,
      ]);
      if (u.rows[0]?.email) {
        await this.email.send({ to: u.rows[0].email, subject: dto.title, body: dto.body });
      }
    } else if (dto.channel === 'SMS') {
      const u = await this.db.query<{ phone: string | null }>(
        `SELECT phone FROM users WHERE id = $1`,
        [dto.userId],
      );
      if (u.rows[0]?.phone) {
        await this.sms.send({ phone: u.rows[0].phone, message: `${dto.title}: ${dto.body}` });
      }
    }

    return res.rows[0];
  }

  async listMine(actor: ActorPrincipal) {
    if (isVerifiedSuperAdmin(actor)) {
      const res = await this.db.query(
        `SELECT * FROM notifications ORDER BY created_at DESC LIMIT 100`,
      );
      return res.rows;
    }
    const res = await this.db.query(
      `SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [actor.userId],
    );
    return res.rows;
  }

  async markRead(actor: ActorPrincipal, id: string) {
    if (isVerifiedSuperAdmin(actor)) {
      const res = await this.db.query(
        `UPDATE notifications SET status = 'READ', read_at = NOW()
         WHERE id = $1 RETURNING *`,
        [id],
      );
      return res.rows[0];
    }
    const res = await this.db.query(
      `UPDATE notifications SET status = 'READ', read_at = NOW()
       WHERE id = $1 AND user_id = $2 RETURNING *`,
      [id, actor.userId],
    );
    return res.rows[0];
  }

  async markAllRead(actor: ActorPrincipal) {
    const res = await this.db.query<{ id: string }>(
      `UPDATE notifications
       SET status = 'READ', read_at = NOW()
       WHERE user_id = $1 AND read_at IS NULL
       RETURNING id`,
      [actor.userId],
    );
    return { markedReadCount: res.rows.length };
  }

  async deleteNotification(actor: ActorPrincipal, id: string) {
    const res = isVerifiedSuperAdmin(actor)
      ? await this.db.query(`DELETE FROM notifications WHERE id = $1 RETURNING id`, [id])
      : await this.db.query(
          `DELETE FROM notifications WHERE id = $1 AND user_id = $2 RETURNING id`,
          [id, actor.userId],
        );
    if (res.rows.length === 0) {
      throw new NotFoundError('Notification', id);
    }
    return { deletedId: id };
  }

  async listPreferences(actor: ActorPrincipal) {
    const res = await this.db.query(
      `SELECT id, user_id, channel, event_category, enabled
       FROM notification_preferences
       WHERE user_id = $1
       ORDER BY event_category ASC, channel ASC`,
      [actor.userId],
    );
    return res.rows;
  }

  async setPreference(actor: ActorPrincipal, dto: UpdatePreferenceDto) {
    const res = await this.db.query(
      `INSERT INTO notification_preferences (user_id, channel, event_category, enabled)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, channel, event_category)
       DO UPDATE SET enabled = EXCLUDED.enabled RETURNING *`,
      [actor.userId, dto.channel, dto.eventCategory, dto.enabled],
    );
    return res.rows[0];
  }

  // --- Notification Templates CRUD ---
  async listTemplates() {
    const res = await this.db.query(
      `SELECT id, code, channel, subject_template, body_template, is_active, created_at
       FROM notification_templates
       ORDER BY code ASC
       LIMIT 200`,
    );
    return res.rows;
  }

  async createTemplate(ctx: RequestContext, dto: CreateNotificationTemplateDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const res = await client.query<{ id: string }>(
        `INSERT INTO notification_templates (code, channel, subject_template, body_template)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [dto.code, dto.channel, dto.subjectTemplate ?? null, dto.bodyTemplate],
      );
      if (this.audit) {
        await this.audit.record(
          {
            actor: ctx.actor,
            action: 'NOTIFICATION_TEMPLATE_CREATED',
            resourceType: 'notification_template',
            resourceId: res.rows[0]!.id,
            correlationId: ctx.correlationId,
          },
          client,
        );
      }
      return res.rows[0];
    });
  }

  async updateTemplate(
    ctx: RequestContext,
    templateId: string,
    dto: UpdateNotificationTemplateDto,
  ) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        channel: string;
        subject_template: string | null;
        body_template: string;
        is_active: boolean;
      }>(`SELECT * FROM notification_templates WHERE id = $1 FOR UPDATE`, [templateId]);
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('NotificationTemplate', templateId);
      }
      const existing = existingRes.rows[0]!;

      const updated = await client.query(
        `UPDATE notification_templates
         SET channel = $2,
             subject_template = $3,
             body_template = $4,
             is_active = $5
         WHERE id = $1
         RETURNING *`,
        [
          templateId,
          dto.channel ?? existing.channel,
          dto.subjectTemplate !== undefined ? dto.subjectTemplate : existing.subject_template,
          dto.bodyTemplate ?? existing.body_template,
          dto.isActive !== undefined ? dto.isActive : existing.is_active,
        ],
      );

      if (this.audit) {
        await this.audit.record(
          {
            actor: ctx.actor,
            action: 'NOTIFICATION_TEMPLATE_UPDATED',
            resourceType: 'notification_template',
            resourceId: templateId,
            correlationId: ctx.correlationId,
          },
          client,
        );
      }
      return updated.rows[0];
    });
  }

  async deactivateTemplate(ctx: RequestContext, templateId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{ id: string }>(
        `SELECT id FROM notification_templates WHERE id = $1 FOR UPDATE`,
        [templateId],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('NotificationTemplate', templateId);
      }

      const updated = await client.query(
        `UPDATE notification_templates SET is_active = FALSE WHERE id = $1 RETURNING *`,
        [templateId],
      );
      if (this.audit) {
        await this.audit.record(
          {
            actor: ctx.actor,
            action: 'NOTIFICATION_TEMPLATE_DEACTIVATED',
            resourceType: 'notification_template',
            resourceId: templateId,
            correlationId: ctx.correlationId,
          },
          client,
        );
      }
      return updated.rows[0];
    });
  }
}

@ApiTags('Notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get('providers/status')
  @RequirePermissions('notifications:send')
  @ApiOperation({ summary: 'Inspect honest SMTP and Bangladesh SMS provider configuration status' })
  providerStatus() {
    return this.notificationsService.getProviderConfigStatus();
  }

  @Post('dispatch')
  @RequirePermissions('notifications:send')
  @ApiOperation({ summary: 'Send an idempotent notification via In-App, Email, or SMS' })
  dispatch(@Body() dto: SendNotificationDto) {
    return this.notificationsService.dispatch(dto);
  }

  @Get('me')
  @ApiOperation({ summary: 'List authenticated user notifications' })
  mine(@CurrentActor() actor: ActorPrincipal) {
    return this.notificationsService.listMine(actor);
  }

  @Post('read-all')
  @ApiOperation({ summary: 'Mark all unread notifications as read for the authenticated user' })
  markAllRead(@CurrentActor() actor: ActorPrincipal) {
    return this.notificationsService.markAllRead(actor);
  }

  @Post(':id/read')
  @ApiOperation({ summary: 'Mark notification as read' })
  markRead(@CurrentActor() actor: ActorPrincipal, @Param('id', ParseUUIDPipe) id: string) {
    return this.notificationsService.markRead(actor, id);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a notification from the authenticated user inbox' })
  deleteNotification(@CurrentActor() actor: ActorPrincipal, @Param('id', ParseUUIDPipe) id: string) {
    return this.notificationsService.deleteNotification(actor, id);
  }

  @Get('preferences')
  @ApiOperation({ summary: 'List authenticated user notification channel preferences' })
  listPreferences(@CurrentActor() actor: ActorPrincipal) {
    return this.notificationsService.listPreferences(actor);
  }

  @Post('preferences')
  @ApiOperation({ summary: 'Update notification channel preference' })
  setPreference(@CurrentActor() actor: ActorPrincipal, @Body() dto: UpdatePreferenceDto) {
    return this.notificationsService.setPreference(actor, dto);
  }

  @Get('templates')
  @RequirePermissions('notifications:send')
  @ApiOperation({ summary: 'List notification templates' })
  listTemplates() {
    return this.notificationsService.listTemplates();
  }

  @Post('templates')
  @RequirePermissions('notifications:send')
  @ApiOperation({ summary: 'Create a notification template' })
  createTemplate(@ReqContext() ctx: RequestContext, @Body() dto: CreateNotificationTemplateDto) {
    return this.notificationsService.createTemplate(ctx, dto);
  }

  @Patch('templates/:id')
  @RequirePermissions('notifications:send')
  @ApiOperation({ summary: 'Update a notification template' })
  updateTemplate(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateNotificationTemplateDto,
  ) {
    return this.notificationsService.updateTemplate(ctx, id, dto);
  }

  @Delete('templates/:id')
  @RequirePermissions('notifications:send')
  @ApiOperation({ summary: 'Soft-deactivate a notification template' })
  deactivateTemplate(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.notificationsService.deactivateTemplate(ctx, id);
  }
}

@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
