import { Injectable } from '@nestjs/common';
import {
  hasOrganizationScope,
  isVerifiedSuperAdmin,
  type ActorPrincipal,
  type RequestContext,
} from '../../common/context/request-context';
import { ConflictError, ForbiddenScopeError, NotFoundError } from '../../common/errors/domain.errors';
import { Money } from '../../common/money/money';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { OutboxService } from '../../infrastructure/outbox/outbox.service';
import { AuditService } from '../audit/audit.service';
import {
  CreateAgreementDto,
  CreateCommissionRuleDto,
  GenerateSettlementDto,
  MarkSettlementPaidDto,
  OnboardPartnerDto,
  RejectPartnerDto,
  UpdateAgreementDto,
  UpdateCommissionRuleDto,
  UpdatePartnerDto,
} from './dto/partners.dto';

@Injectable()
export class PartnersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
  ) {}

  async onboardPartner(ctx: RequestContext, dto: OnboardPartnerDto) {
    const res = await this.db.query(
      `INSERT INTO partner_profiles (
         organization_id, partner_code, dgda_pharmacy_license, trade_license_no, onboarding_status
       ) VALUES ($1, $2, $3, $4, 'UNDER_REVIEW') RETURNING *`,
      [
        dto.organizationId,
        dto.partnerCode,
        dto.dgdaPharmacyLicense ?? null,
        dto.tradeLicenseNo ?? null,
      ],
    );
    await this.audit.record({
      actor: ctx.actor,
      action: 'PARTNER_ONBOARDED',
      resourceType: 'partner_profile',
      resourceId: res.rows[0]!.id as string,
      organizationId: dto.organizationId,
      correlationId: ctx.correlationId,
    });
    return res.rows[0];
  }

  async approvePartner(ctx: RequestContext, partnerId: string) {
    const res = await this.db.query(
      `UPDATE partner_profiles
       SET onboarding_status = 'APPROVED', approved_by = $2, approved_at = NOW()
       WHERE id = $1 RETURNING *`,
      [partnerId, ctx.actor.userId],
    );
    if (res.rows.length === 0) throw new NotFoundError('PartnerProfile', partnerId);
    return res.rows[0];
  }

  async createAgreement(ctx: RequestContext, dto: CreateAgreementDto) {
    const num = `AGR-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const res = await this.db.query(
      `INSERT INTO partner_agreements (
         partner_id, agreement_number, fulfillment_mode, settlement_cycle_days, effective_from, status, approved_by
       ) VALUES ($1, $2, $3, $4, $5::date, 'ACTIVE', $6) RETURNING *`,
      [
        dto.partnerId,
        num,
        dto.fulfillmentMode,
        dto.settlementCycleDays ?? 15,
        dto.effectiveFrom,
        ctx.actor.userId,
      ],
    );
    return res.rows[0];
  }

  async createCommissionRule(ctx: RequestContext, dto: CreateCommissionRuleDto) {
    const res = await this.db.query(
      `INSERT INTO partner_commission_rules (
         partner_id, fulfillment_mode, commission_rate_pct, effective_from, created_by
       ) VALUES ($1, $2, $3, $4::date, $5) RETURNING *`,
      [
        dto.partnerId,
        dto.fulfillmentMode,
        Money.of(dto.commissionRatePct).toFixed4(),
        dto.effectiveFrom,
        ctx.actor.userId,
      ],
    );
    return res.rows[0];
  }

  async generateSettlement(ctx: RequestContext, dto: GenerateSettlementDto) {
    return this.db.withTransaction(async (client) => {
      const partnerRes = await client.query<{ id: string; organization_id: string }>(
        `SELECT id, organization_id FROM partner_profiles WHERE id = $1`,
        [dto.partnerId],
      );
      if (partnerRes.rows.length === 0) {
        throw new NotFoundError('PartnerProfile', dto.partnerId);
      }
      const partner = partnerRes.rows[0]!;

      const ruleRes = await client.query<{ commission_rate_pct: string }>(
        `SELECT commission_rate_pct::text
         FROM partner_commission_rules
         WHERE partner_id = $1 AND is_active = TRUE AND effective_from <= $2::date
           AND (effective_to IS NULL OR effective_to >= $2::date)
         ORDER BY effective_from DESC LIMIT 1`,
        [dto.partnerId, dto.periodEnd],
      );
      const ratePct = ruleRes.rows[0]?.commission_rate_pct || '10.0000';

      const fulfillments = await client.query<{
        id: string;
        subtotal_amount: string;
        collection_responsibility: 'PLATFORM' | 'FULFILLMENT_SOURCE';
      }>(
        `SELECT f.id, f.subtotal_amount::text, f.collection_responsibility
         FROM order_fulfillments f
         WHERE f.source_organization_id = $1
           AND f.status IN ('DISPATCHED', 'DELIVERED')
           AND f.created_at::date BETWEEN $2::date AND $3::date
           AND NOT EXISTS (
             SELECT 1 FROM partner_settlement_lines psl WHERE psl.fulfillment_id = f.id
           )`,
        [partner.organization_id, dto.periodStart, dto.periodEnd],
      );

      let grossTotal = Money.zero('BDT');
      let platformCollected = Money.zero('BDT');
      let partnerCollected = Money.zero('BDT');
      let commissionTotal = Money.zero('BDT');
      let netPayable = Money.zero('BDT');

      const settlementNum = `STL-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const stlRes = await client.query<{ id: string }>(
        `INSERT INTO partner_settlements (
           settlement_number, partner_id, period_start, period_end, status
         ) VALUES ($1, $2, $3::date, $4::date, 'PENDING_APPROVAL') RETURNING id`,
        [settlementNum, dto.partnerId, dto.periodStart, dto.periodEnd],
      );
      const settlementId = stlRes.rows[0]!.id;

      for (const ff of fulfillments.rows) {
        const gross = Money.of(ff.subtotal_amount).roundMoney();
        const commission = gross.percentage(ratePct).roundMoney();
        // If platform collected cash, CareGrid owes partner (gross - commission).
        // If partner collected cash, partner owes CareGrid (-commission).
        const netLine =
          ff.collection_responsibility === 'PLATFORM'
            ? gross.subtract(commission).roundMoney()
            : commission.multiply(-1).roundMoney();

        grossTotal = grossTotal.add(gross);
        commissionTotal = commissionTotal.add(commission);
        netPayable = netPayable.add(netLine);
        if (ff.collection_responsibility === 'PLATFORM') {
          platformCollected = platformCollected.add(gross);
        } else {
          partnerCollected = partnerCollected.add(gross);
        }

        await client.query(
          `INSERT INTO partner_settlement_lines (
             settlement_id, fulfillment_id, gross_amount, commission_rate_pct,
             commission_amount, collected_by, net_line_amount, calculation_basis
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
          [
            settlementId,
            ff.id,
            gross.toFixed2(),
            ratePct,
            commission.toFixed2(),
            ff.collection_responsibility,
            netLine.toFixed2(),
            JSON.stringify({ ratePct, collectedBy: ff.collection_responsibility }),
          ],
        );
      }

      const updated = await client.query(
        `UPDATE partner_settlements
         SET gross_sales_amount = $2,
             platform_collected_amount = $3,
             partner_collected_amount = $4,
             commission_amount = $5,
             net_payable_amount = $6
         WHERE id = $1 RETURNING *`,
        [
          settlementId,
          grossTotal.toFixed2(),
          platformCollected.toFixed2(),
          partnerCollected.toFixed2(),
          commissionTotal.toFixed2(),
          netPayable.toFixed2(),
        ],
      );

      return updated.rows[0];
    });
  }

  async approveSettlement(ctx: RequestContext, settlementId: string) {
    return this.db.withTransaction(async (client) => {
      const stlRes = await client.query<{
        id: string;
        partner_id: string;
        status: string;
        gross_sales_amount: string;
        commission_amount: string;
        net_payable_amount: string;
      }>(`SELECT * FROM partner_settlements WHERE id = $1 FOR UPDATE`, [settlementId]);
      if (stlRes.rows.length === 0) throw new NotFoundError('PartnerSettlement', settlementId);
      const stl = stlRes.rows[0]!;
      if (stl.status !== 'PENDING_APPROVAL' && stl.status !== 'DRAFT') {
        throw new ConflictError(`Settlement ${settlementId} is already ${stl.status}`);
      }

      const updated = await client.query(
        `UPDATE partner_settlements
         SET status = 'APPROVED', approved_by = $2, approved_at = NOW()
         WHERE id = $1 RETURNING *`,
        [settlementId, ctx.actor.userId],
      );

      await this.outbox.enqueue(client, {
        eventType: 'PartnerSettlementApproved',
        aggregateType: 'partner_settlement',
        aggregateId: settlementId,
        correlationId: ctx.correlationId,
        payload: {
          settlementId,
          partnerId: stl.partner_id,
          grossSalesAmount: stl.gross_sales_amount,
          commissionAmount: stl.commission_amount,
          netPayableAmount: stl.net_payable_amount,
          currency: 'BDT',
        },
      });

      return updated.rows[0];
    });
  }

  async listPartners(actor: Pick<ActorPrincipal, 'isGlobalAdmin' | 'roles' | 'scopes'>) {
    const orgIds = actor.scopes.map((s) => s.organizationId).filter((v): v is string => Boolean(v));
    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor) && orgIds.length > 0) {
      const res = await this.db.query(
        `SELECT pp.id, pp.organization_id, o.name AS organization_name, pp.partner_code,
                pp.dgda_pharmacy_license, pp.trade_license_no, pp.onboarding_status, pp.created_at
         FROM partner_profiles pp
         LEFT JOIN organizations o ON o.id = pp.organization_id
         WHERE pp.organization_id = ANY($1::uuid[])
         ORDER BY pp.created_at DESC
         LIMIT 100`,
        [orgIds],
      );
      return res.rows;
    }
    const res = await this.db.query(
      `SELECT pp.id, pp.organization_id, o.name AS organization_name, pp.partner_code,
              pp.dgda_pharmacy_license, pp.trade_license_no, pp.onboarding_status, pp.created_at
       FROM partner_profiles pp
       LEFT JOIN organizations o ON o.id = pp.organization_id
       ORDER BY pp.created_at DESC
       LIMIT 100`,
    );
    return res.rows;
  }

  async listSettlements(actor: Pick<ActorPrincipal, 'isGlobalAdmin' | 'roles' | 'scopes'>) {
    const orgIds = actor.scopes.map((s) => s.organizationId).filter((v): v is string => Boolean(v));
    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor) && orgIds.length > 0) {
      const res = await this.db.query(
        `SELECT ps.id, ps.settlement_number, ps.partner_id, pp.partner_code,
                ps.period_start, ps.period_end, ps.gross_sales_amount::text,
                ps.commission_amount::text, ps.net_payable_amount::text,
                ps.currency, ps.status, ps.created_at
         FROM partner_settlements ps
         JOIN partner_profiles pp ON pp.id = ps.partner_id
         WHERE pp.organization_id = ANY($1::uuid[])
         ORDER BY ps.created_at DESC
         LIMIT 100`,
        [orgIds],
      );
      return res.rows;
    }
    const res = await this.db.query(
      `SELECT ps.id, ps.settlement_number, ps.partner_id, pp.partner_code,
              ps.period_start, ps.period_end, ps.gross_sales_amount::text,
              ps.commission_amount::text, ps.net_payable_amount::text,
              ps.currency, ps.status, ps.created_at
       FROM partner_settlements ps
       LEFT JOIN partner_profiles pp ON pp.id = ps.partner_id
       ORDER BY ps.created_at DESC
       LIMIT 100`,
    );
    return res.rows;
  }

  async updatePartner(ctx: RequestContext, partnerId: string, dto: UpdatePartnerDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        organization_id: string;
        dgda_pharmacy_license: string | null;
        trade_license_no: string | null;
        onboarding_status: string;
      }>(`SELECT * FROM partner_profiles WHERE id = $1 FOR UPDATE`, [partnerId]);
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('PartnerProfile', partnerId);
      }
      const existing = existingRes.rows[0]!;
      if (!hasOrganizationScope(ctx.actor, existing.organization_id)) {
        throw new ForbiddenScopeError();
      }

      const updated = await client.query(
        `UPDATE partner_profiles
         SET dgda_pharmacy_license = COALESCE($2, dgda_pharmacy_license),
             trade_license_no = COALESCE($3, trade_license_no),
             onboarding_status = COALESCE($4, onboarding_status),
             settlement_bank_account = COALESCE($5::jsonb, settlement_bank_account),
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          partnerId,
          dto.dgdaPharmacyLicense ?? null,
          dto.tradeLicenseNo ?? null,
          dto.onboardingStatus ?? null,
          dto.settlementBankAccount ? JSON.stringify(dto.settlementBankAccount) : null,
        ],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PARTNER_UPDATED',
          resourceType: 'partner_profile',
          resourceId: partnerId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
          beforeState: {
            dgdaPharmacyLicense: existing.dgda_pharmacy_license,
            tradeLicenseNo: existing.trade_license_no,
            onboardingStatus: existing.onboarding_status,
          },
          afterState: {
            dgdaPharmacyLicense: updated.rows[0]!.dgda_pharmacy_license,
            tradeLicenseNo: updated.rows[0]!.trade_license_no,
            onboardingStatus: updated.rows[0]!.onboarding_status,
          },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async deactivatePartner(ctx: RequestContext, partnerId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        organization_id: string;
        onboarding_status: string;
      }>(
        `SELECT id, organization_id, onboarding_status FROM partner_profiles WHERE id = $1 FOR UPDATE`,
        [partnerId],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('PartnerProfile', partnerId);
      }
      const existing = existingRes.rows[0]!;
      if (!hasOrganizationScope(ctx.actor, existing.organization_id)) {
        throw new ForbiddenScopeError();
      }
      if (existing.onboarding_status === 'SUSPENDED') {
        throw new ConflictError(`Partner ${partnerId} is already suspended`);
      }

      const openSettleRes = await client.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM partner_settlements
         WHERE partner_id = $1 AND status IN ('DRAFT', 'PENDING_APPROVAL')`,
        [partnerId],
      );
      if (Number(openSettleRes.rows[0]?.cnt || 0) > 0) {
        throw new ConflictError(
          `Cannot suspend partner ${partnerId} while draft or pending settlements exist`,
        );
      }

      const activeFfRes = await client.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM order_fulfillments
         WHERE source_organization_id = $1
           AND status IN ('ALLOCATED', 'PICKING', 'PACKED', 'DISPATCHED')`,
        [existing.organization_id],
      );
      if (Number(activeFfRes.rows[0]?.cnt || 0) > 0) {
        throw new ConflictError(
          `Cannot suspend partner ${partnerId} while active order fulfillments are in progress`,
        );
      }

      const updated = await client.query(
        `UPDATE partner_profiles
         SET onboarding_status = 'SUSPENDED', updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [partnerId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PARTNER_DEACTIVATED',
          resourceType: 'partner_profile',
          resourceId: partnerId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
          beforeState: { onboardingStatus: existing.onboarding_status },
          afterState: { onboardingStatus: 'SUSPENDED' },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async listAgreements(actor: Pick<ActorPrincipal, 'isGlobalAdmin' | 'roles' | 'scopes'>) {
    const orgIds = actor.scopes.map((s) => s.organizationId).filter((v): v is string => Boolean(v));
    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor) && orgIds.length > 0) {
      const res = await this.db.query(
        `SELECT pa.id, pa.partner_id, pp.partner_code, pa.agreement_number,
                pa.fulfillment_mode, pa.settlement_cycle_days, pa.effective_from,
                pa.effective_to, pa.status, pa.terms_summary, pa.created_at
         FROM partner_agreements pa
         JOIN partner_profiles pp ON pp.id = pa.partner_id
         WHERE pp.organization_id = ANY($1::uuid[])
         ORDER BY pa.created_at DESC
         LIMIT 100`,
        [orgIds],
      );
      return res.rows;
    }
    const res = await this.db.query(
      `SELECT pa.id, pa.partner_id, pp.partner_code, pa.agreement_number,
              pa.fulfillment_mode, pa.settlement_cycle_days, pa.effective_from,
              pa.effective_to, pa.status, pa.terms_summary, pa.created_at
       FROM partner_agreements pa
       LEFT JOIN partner_profiles pp ON pp.id = pa.partner_id
       ORDER BY pa.created_at DESC
       LIMIT 100`,
    );
    return res.rows;
  }

  async updateAgreement(ctx: RequestContext, agreementId: string, dto: UpdateAgreementDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        partner_id: string;
        organization_id: string;
        fulfillment_mode: string;
        settlement_cycle_days: number;
        status: string;
      }>(
        `SELECT pa.id, pa.partner_id, pp.organization_id, pa.fulfillment_mode,
                pa.settlement_cycle_days, pa.status
         FROM partner_agreements pa
         JOIN partner_profiles pp ON pp.id = pa.partner_id
         WHERE pa.id = $1
         FOR UPDATE OF pa`,
        [agreementId],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('PartnerAgreement', agreementId);
      }
      const existing = existingRes.rows[0]!;
      if (!hasOrganizationScope(ctx.actor, existing.organization_id)) {
        throw new ForbiddenScopeError();
      }

      const updated = await client.query(
        `UPDATE partner_agreements
         SET fulfillment_mode = COALESCE($2, fulfillment_mode),
             settlement_cycle_days = COALESCE($3, settlement_cycle_days),
             effective_from = COALESCE($4::date, effective_from),
             effective_to = COALESCE($5::date, effective_to),
             status = COALESCE($6, status),
             terms_summary = COALESCE($7, terms_summary)
         WHERE id = $1
         RETURNING *`,
        [
          agreementId,
          dto.fulfillmentMode ?? null,
          dto.settlementCycleDays ?? null,
          dto.effectiveFrom ?? null,
          dto.effectiveTo ?? null,
          dto.status ?? null,
          dto.termsSummary ?? null,
        ],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PARTNER_AGREEMENT_UPDATED',
          resourceType: 'partner_agreement',
          resourceId: agreementId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
          beforeState: {
            fulfillmentMode: existing.fulfillment_mode,
            settlementCycleDays: existing.settlement_cycle_days,
            status: existing.status,
          },
          afterState: {
            fulfillmentMode: updated.rows[0]!.fulfillment_mode,
            settlementCycleDays: updated.rows[0]!.settlement_cycle_days,
            status: updated.rows[0]!.status,
          },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async deactivateAgreement(ctx: RequestContext, agreementId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        organization_id: string;
        status: string;
      }>(
        `SELECT pa.id, pp.organization_id, pa.status
         FROM partner_agreements pa
         JOIN partner_profiles pp ON pp.id = pa.partner_id
         WHERE pa.id = $1
         FOR UPDATE OF pa`,
        [agreementId],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('PartnerAgreement', agreementId);
      }
      const existing = existingRes.rows[0]!;
      if (!hasOrganizationScope(ctx.actor, existing.organization_id)) {
        throw new ForbiddenScopeError();
      }
      if (existing.status === 'TERMINATED') {
        throw new ConflictError(`Agreement ${agreementId} is already terminated`);
      }

      const updated = await client.query(
        `UPDATE partner_agreements
         SET status = 'TERMINATED', effective_to = COALESCE(effective_to, CURRENT_DATE)
         WHERE id = $1
         RETURNING *`,
        [agreementId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PARTNER_AGREEMENT_TERMINATED',
          resourceType: 'partner_agreement',
          resourceId: agreementId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
          beforeState: { status: existing.status },
          afterState: { status: 'TERMINATED' },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async listCommissionRules(actor: Pick<ActorPrincipal, 'isGlobalAdmin' | 'roles' | 'scopes'>) {
    const orgIds = actor.scopes.map((s) => s.organizationId).filter((v): v is string => Boolean(v));
    if (!actor.isGlobalAdmin && !isVerifiedSuperAdmin(actor) && orgIds.length > 0) {
      const res = await this.db.query(
        `SELECT pcr.id, pcr.partner_id, pp.partner_code, pcr.fulfillment_mode,
                pcr.commission_rate_pct::text, pcr.effective_from, pcr.effective_to,
                pcr.is_active, pcr.created_at
         FROM partner_commission_rules pcr
         JOIN partner_profiles pp ON pp.id = pcr.partner_id
         WHERE pp.organization_id = ANY($1::uuid[])
         ORDER BY pcr.created_at DESC
         LIMIT 100`,
        [orgIds],
      );
      return res.rows;
    }
    const res = await this.db.query(
      `SELECT pcr.id, pcr.partner_id, pp.partner_code, pcr.fulfillment_mode,
              pcr.commission_rate_pct::text, pcr.effective_from, pcr.effective_to,
              pcr.is_active, pcr.created_at
       FROM partner_commission_rules pcr
       LEFT JOIN partner_profiles pp ON pp.id = pcr.partner_id
       ORDER BY pcr.created_at DESC
       LIMIT 100`,
    );
    return res.rows;
  }

  async updateCommissionRule(
    ctx: RequestContext,
    ruleId: string,
    dto: UpdateCommissionRuleDto,
  ) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        organization_id: string;
        fulfillment_mode: string;
        commission_rate_pct: string;
        is_active: boolean;
      }>(
        `SELECT pcr.id, pp.organization_id, pcr.fulfillment_mode,
                pcr.commission_rate_pct::text, pcr.is_active
         FROM partner_commission_rules pcr
         JOIN partner_profiles pp ON pp.id = pcr.partner_id
         WHERE pcr.id = $1
         FOR UPDATE OF pcr`,
        [ruleId],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('PartnerCommissionRule', ruleId);
      }
      const existing = existingRes.rows[0]!;
      if (!hasOrganizationScope(ctx.actor, existing.organization_id)) {
        throw new ForbiddenScopeError();
      }

      const updated = await client.query(
        `UPDATE partner_commission_rules
         SET fulfillment_mode = COALESCE($2, fulfillment_mode),
             commission_rate_pct = COALESCE($3, commission_rate_pct),
             effective_from = COALESCE($4::date, effective_from),
             effective_to = COALESCE($5::date, effective_to),
             is_active = COALESCE($6, is_active)
         WHERE id = $1
         RETURNING *`,
        [
          ruleId,
          dto.fulfillmentMode ?? null,
          dto.commissionRatePct ? Money.of(dto.commissionRatePct).toFixed4() : null,
          dto.effectiveFrom ?? null,
          dto.effectiveTo ?? null,
          dto.isActive ?? null,
        ],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PARTNER_COMMISSION_RULE_UPDATED',
          resourceType: 'partner_commission_rule',
          resourceId: ruleId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
          beforeState: {
            fulfillmentMode: existing.fulfillment_mode,
            commissionRatePct: existing.commission_rate_pct,
            isActive: existing.is_active,
          },
          afterState: {
            fulfillmentMode: updated.rows[0]!.fulfillment_mode,
            commissionRatePct: updated.rows[0]!.commission_rate_pct,
            isActive: updated.rows[0]!.is_active,
          },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async deactivateCommissionRule(ctx: RequestContext, ruleId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        organization_id: string;
        is_active: boolean;
      }>(
        `SELECT pcr.id, pp.organization_id, pcr.is_active
         FROM partner_commission_rules pcr
         JOIN partner_profiles pp ON pp.id = pcr.partner_id
         WHERE pcr.id = $1
         FOR UPDATE OF pcr`,
        [ruleId],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('PartnerCommissionRule', ruleId);
      }
      const existing = existingRes.rows[0]!;
      if (!hasOrganizationScope(ctx.actor, existing.organization_id)) {
        throw new ForbiddenScopeError();
      }
      if (!existing.is_active) {
        throw new ConflictError(`Commission rule ${ruleId} is already inactive`);
      }

      const updated = await client.query(
        `UPDATE partner_commission_rules
         SET is_active = FALSE, effective_to = COALESCE(effective_to, CURRENT_DATE)
         WHERE id = $1
         RETURNING *`,
        [ruleId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PARTNER_COMMISSION_RULE_DEACTIVATED',
          resourceType: 'partner_commission_rule',
          resourceId: ruleId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
          beforeState: { isActive: existing.is_active },
          afterState: { isActive: false },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async rejectPartner(ctx: RequestContext, partnerId: string, dto: RejectPartnerDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        organization_id: string;
        onboarding_status: string;
      }>(
        `SELECT id, organization_id, onboarding_status FROM partner_profiles WHERE id = $1 FOR UPDATE`,
        [partnerId],
      );
      if (existingRes.rows.length === 0) throw new NotFoundError('PartnerProfile', partnerId);
      const existing = existingRes.rows[0]!;
      if (!hasOrganizationScope(ctx.actor, existing.organization_id)) {
        throw new ForbiddenScopeError();
      }
      if (existing.onboarding_status === 'APPROVED') {
        throw new ConflictError(`Cannot reject already-approved partner ${partnerId}`);
      }

      const updated = await client.query(
        `UPDATE partner_profiles
         SET onboarding_status = 'REJECTED', updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [partnerId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PARTNER_REJECTED',
          resourceType: 'partner_profile',
          resourceId: partnerId,
          organizationId: existing.organization_id,
          correlationId: ctx.correlationId,
          beforeState: { onboardingStatus: existing.onboarding_status },
          afterState: { onboardingStatus: 'REJECTED', reason: dto.reason ?? null },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async getSettlement(actor: ActorPrincipal, settlementId: string) {
    const res = await this.db.query<{
      id: string;
      organization_id: string;
    }>(
      `SELECT ps.*, pp.partner_code, pp.organization_id
       FROM partner_settlements ps
       JOIN partner_profiles pp ON pp.id = ps.partner_id
       WHERE ps.id = $1`,
      [settlementId],
    );
    if (res.rows.length === 0) throw new NotFoundError('PartnerSettlement', settlementId);
    const stl = res.rows[0]!;
    if (!hasOrganizationScope(actor, stl.organization_id)) {
      throw new ForbiddenScopeError();
    }

    const lines = await this.db.query(
      `SELECT psl.*, f.fulfillment_number
       FROM partner_settlement_lines psl
       LEFT JOIN order_fulfillments f ON f.id = psl.fulfillment_id
       WHERE psl.settlement_id = $1`,
      [settlementId],
    );

    return { ...stl, lines: lines.rows };
  }

  async markSettlementPaid(
    ctx: RequestContext,
    settlementId: string,
    dto: MarkSettlementPaidDto,
  ) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const stlRes = await client.query<{
        id: string;
        settlement_number: string;
        partner_id: string;
        organization_id: string;
        status: string;
        net_payable_amount: string;
      }>(
        `SELECT ps.id, ps.settlement_number, ps.partner_id, pp.organization_id,
                ps.status, ps.net_payable_amount::text
         FROM partner_settlements ps
         JOIN partner_profiles pp ON pp.id = ps.partner_id
         WHERE ps.id = $1
         FOR UPDATE OF ps`,
        [settlementId],
      );
      if (stlRes.rows.length === 0) throw new NotFoundError('PartnerSettlement', settlementId);
      const stl = stlRes.rows[0]!;
      if (!hasOrganizationScope(ctx.actor, stl.organization_id)) {
        throw new ForbiddenScopeError();
      }
      if (!['APPROVED', 'POSTED'].includes(stl.status)) {
        throw new ConflictError(
          `Settlement ${settlementId} must be APPROVED or POSTED before marking PAID (current: ${stl.status})`,
        );
      }

      const updated = await client.query(
        `UPDATE partner_settlements SET status = 'PAID' WHERE id = $1 RETURNING *`,
        [settlementId],
      );

      await this.outbox.enqueue(client, {
        eventType: 'PartnerSettlementPaid',
        aggregateType: 'partner_settlement',
        aggregateId: settlementId,
        correlationId: ctx.correlationId,
        payload: {
          settlementId,
          settlementNumber: stl.settlement_number,
          partnerId: stl.partner_id,
          netPayableAmount: stl.net_payable_amount,
          paymentReference: dto.paymentReference ?? null,
          currency: 'BDT',
        },
      });

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PARTNER_SETTLEMENT_PAID',
          resourceType: 'partner_settlement',
          resourceId: settlementId,
          organizationId: stl.organization_id,
          correlationId: ctx.correlationId,
          beforeState: { status: stl.status },
          afterState: {
            status: 'PAID',
            paymentReference: dto.paymentReference ?? null,
            notes: dto.notes ?? null,
          },
        },
        client,
      );

      return updated.rows[0];
    });
  }
}
