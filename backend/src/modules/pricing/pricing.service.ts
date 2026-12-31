import { Injectable } from '@nestjs/common';
import { isVerifiedSuperAdmin, type RequestContext } from '../../common/context/request-context';
import {
  ForbiddenError,
  NotFoundError,
  ValidationDomainError,
} from '../../common/errors/domain.errors';
import { Money } from '../../common/money/money';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { CacheService } from '../../infrastructure/redis/redis-cache.service';
import { AuditService } from '../audit/audit.service';
import {
  CalculatePriceDto,
  CreatePartnerPricingRuleDto,
  CreatePriceListDto,
  CreatePromotionDto,
  ListPriceRevisionsQueryDto,
  RejectProductPriceDto,
  SubmitProductPriceDto,
  UpdatePartnerPricingRuleDto,
  UpdatePriceListDto,
  UpdatePromotionDto,
} from './dto/pricing.dto';

export interface ResolvedProductPrice {
  priceListId: string;
  productId: string;
  mrpAmount: string;
  unitSellingPrice: string;
  discountAmount: string;
  lineTotal: string;
  currency: string;
}

@Injectable()
export class PricingService {
  constructor(
    private readonly db: DatabaseService,
    private readonly cache: CacheService,
    private readonly audit: AuditService,
  ) {}

  async createPriceList(ctx: RequestContext, dto: CreatePriceListDto) {
    if (ctx.actor.userType === 'PARTNER_USER' && !isVerifiedSuperAdmin(ctx.actor)) {
      throw new ForbiddenError('Partners cannot create platform-controlled price lists');
    }

    return this.db.withTransaction(async (client) => {
      if (dto.isDefault) {
        await client.query(`UPDATE price_lists SET is_default = FALSE WHERE is_default = TRUE`);
      }
      const res = await client.query(
        `INSERT INTO price_lists (code, name, price_list_type, is_default, created_by)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [dto.code, dto.name, dto.priceListType, dto.isDefault ?? false, ctx.actor.userId],
      );
      return res.rows[0];
    });
  }

  async listPriceLists() {
    const res = await this.db.query(
      `SELECT * FROM price_lists ORDER BY is_default DESC, is_active DESC, created_at DESC`,
    );
    return res.rows;
  }

  async updatePriceList(ctx: RequestContext, id: string, dto: UpdatePriceListDto) {
    if (ctx.actor.userType === 'PARTNER_USER' && !isVerifiedSuperAdmin(ctx.actor)) {
      throw new ForbiddenError('Partners cannot modify platform-controlled price lists');
    }
    return this.db.withTransaction(async (client) => {
      const existing = await client.query(`SELECT * FROM price_lists WHERE id = $1`, [id]);
      if (existing.rows.length === 0) {
        throw new NotFoundError('PriceList', id);
      }
      if (dto.isDefault) {
        await client.query(
          `UPDATE price_lists SET is_default = FALSE WHERE is_default = TRUE AND id <> $1`,
          [id],
        );
      }
      const res = await client.query(
        `UPDATE price_lists
         SET name = COALESCE($2, name),
             price_list_type = COALESCE($3, price_list_type),
             is_default = COALESCE($4, is_default),
             is_active = COALESCE($5, is_active)
         WHERE id = $1
         RETURNING *`,
        [
          id,
          dto.name ?? null,
          dto.priceListType ?? null,
          dto.isDefault ?? null,
          dto.isActive ?? null,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PRICE_LIST_UPDATED',
          resourceType: 'price_list',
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

  async deactivatePriceList(ctx: RequestContext, id: string) {
    if (ctx.actor.userType === 'PARTNER_USER' && !isVerifiedSuperAdmin(ctx.actor)) {
      throw new ForbiddenError('Partners cannot deactivate platform-controlled price lists');
    }
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string; is_default: boolean; is_active: boolean }>(
        `SELECT id, is_default, is_active FROM price_lists WHERE id = $1`,
        [id],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('PriceList', id);
      }
      if (existing.rows[0]!.is_default) {
        throw new ValidationDomainError(
          'Cannot deactivate the default retail price list. Assign another default first.',
        );
      }
      const res = await client.query(
        `UPDATE price_lists SET is_active = FALSE WHERE id = $1 RETURNING *`,
        [id],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PRICE_LIST_DEACTIVATED',
          resourceType: 'price_list',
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

  async submitProductPrice(ctx: RequestContext, dto: SubmitProductPriceDto) {
    if (ctx.actor.userType === 'PARTNER_USER' && !isVerifiedSuperAdmin(ctx.actor)) {
      throw new ForbiddenError('Partner users cannot modify centrally governed medicine prices');
    }

    const mrp = Money.of(dto.mrpAmount).roundMoney();
    const selling = Money.of(dto.sellingPrice).roundMoney();
    if (selling.isNegative() || mrp.isNegative()) {
      throw new ValidationDomainError('Prices cannot be negative');
    }
    if (mrp.isPositive() && selling.greaterThan(mrp)) {
      throw new ValidationDomainError('Selling price cannot exceed MRP');
    }

    const discountPct = mrp.isPositive()
      ? mrp
          .subtract(selling)
          .toDecimal()
          .dividedBy(mrp.toDecimal())
          .times(100)
          .toDecimalPlaces(2)
          .toFixed(2)
      : '0.00';

    const res = await this.db.query(
      `INSERT INTO product_prices (
         price_list_id, product_id, mrp_amount, selling_price, cost_benchmark,
         discount_percent, status, effective_from, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6, 'PENDING_APPROVAL', COALESCE($7::timestamptz, NOW()), $8)
       RETURNING *`,
      [
        dto.priceListId,
        dto.productId,
        mrp.toFixed2(),
        selling.toFixed2(),
        dto.costBenchmark ? Money.of(dto.costBenchmark).toFixed4() : null,
        discountPct,
        dto.effectiveFrom ?? null,
        ctx.actor.userId,
      ],
    );

    await this.audit.record({
      actor: ctx.actor,
      action: 'PRODUCT_PRICE_SUBMITTED',
      resourceType: 'product_price',
      resourceId: res.rows[0]!.id as string,
      correlationId: ctx.correlationId,
      afterState: {
        productId: dto.productId,
        mrp: mrp.toFixed2(),
        sellingPrice: selling.toFixed2(),
      },
    });

    return res.rows[0];
  }

  async approveProductPrice(ctx: RequestContext, priceId: string) {
    if (ctx.actor.userType === 'PARTNER_USER' && !isVerifiedSuperAdmin(ctx.actor)) {
      throw new ForbiddenError('Partner users cannot approve centralized prices');
    }

    const updated = await this.db.withTransaction(async (client) => {
      const existing = await client.query<{
        id: string;
        price_list_id: string;
        product_id: string;
        status: string;
        selling_price: string;
      }>(
        `SELECT id, price_list_id, product_id, status, selling_price FROM product_prices WHERE id = $1`,
        [priceId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('ProductPrice', priceId);
      }
      const row = existing.rows[0]!;
      if (row.status !== 'PENDING_APPROVAL' && row.status !== 'DRAFT') {
        throw new ValidationDomainError(`Price ${priceId} is already ${row.status}`);
      }

      await client.query(
        `UPDATE product_prices
         SET status = 'SUPERSEDED', effective_to = NOW()
         WHERE price_list_id = $1 AND product_id = $2 AND status = 'APPROVED' AND id <> $3`,
        [row.price_list_id, row.product_id, priceId],
      );

      const res = await client.query(
        `UPDATE product_prices
         SET status = 'APPROVED', approved_by = $2, approved_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [priceId, ctx.actor.userId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PRODUCT_PRICE_APPROVED',
          resourceType: 'product_price',
          resourceId: priceId,
          correlationId: ctx.correlationId,
          afterState: { productId: row.product_id, sellingPrice: row.selling_price },
        },
        client,
      );

      return res.rows[0]!;
    });

    await this.cache.delByPrefix(`price:${(updated as { product_id: string }).product_id}`);
    return updated;
  }

  async listPriceRevisions(query: ListPriceRevisionsQueryDto) {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (query.status) {
      params.push(query.status);
      conditions.push(`pp.status = $${params.length}`);
    }
    if (query.productId) {
      params.push(query.productId);
      conditions.push(`pp.product_id = $${params.length}`);
    }
    if (query.priceListId) {
      params.push(query.priceListId);
      conditions.push(`pp.price_list_id = $${params.length}`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await this.db.query(
      `SELECT pp.*, pl.code AS price_list_code, pl.name AS price_list_name,
              p.sku AS product_sku, p.brand_name AS product_brand_name
       FROM product_prices pp
       JOIN price_lists pl ON pl.id = pp.price_list_id
       JOIN catalog_products p ON p.id = pp.product_id
       ${where}
       ORDER BY pp.created_at DESC
       LIMIT 100`,
      params,
    );
    return res.rows;
  }

  async rejectProductPrice(ctx: RequestContext, priceId: string, dto: RejectProductPriceDto) {
    if (ctx.actor.userType === 'PARTNER_USER' && !isVerifiedSuperAdmin(ctx.actor)) {
      throw new ForbiddenError('Partner users cannot reject centralized prices');
    }

    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{
        id: string;
        product_id: string;
        status: string;
        created_by: string | null;
      }>(`SELECT id, product_id, status, created_by FROM product_prices WHERE id = $1 FOR UPDATE`, [
        priceId,
      ]);
      if (existing.rows.length === 0) {
        throw new NotFoundError('ProductPrice', priceId);
      }
      const row = existing.rows[0]!;
      if (row.status !== 'PENDING_APPROVAL' && row.status !== 'DRAFT') {
        throw new ValidationDomainError(`Price ${priceId} is already ${row.status}`);
      }
      if (row.created_by && row.created_by === ctx.actor.userId && !isVerifiedSuperAdmin(ctx.actor)) {
        throw new ForbiddenError('Maker-checker: submitter cannot reject their own price revision');
      }

      const res = await client.query(
        `UPDATE product_prices
         SET status = 'REJECTED', approved_by = $2, approved_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [priceId, ctx.actor.userId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PRODUCT_PRICE_REJECTED',
          resourceType: 'product_price',
          resourceId: priceId,
          correlationId: ctx.correlationId,
          beforeState: { status: row.status },
          afterState: { status: 'REJECTED', reason: dto.reason ?? null },
        },
        client,
      );

      return res.rows[0];
    });
  }

  async getPriceHistory(productId: string) {
    const res = await this.db.query(
      `SELECT pp.*, pl.code AS price_list_code, pl.name AS price_list_name
       FROM product_prices pp
       JOIN price_lists pl ON pl.id = pp.price_list_id
       WHERE pp.product_id = $1
       ORDER BY pp.effective_from DESC, pp.created_at DESC`,
      [productId],
    );
    return res.rows;
  }

  async listPartnerPricingRules() {
    const res = await this.db.query(
      `SELECT r.*, o.name AS partner_organization_name, p.brand_name AS product_name, c.name AS category_name
       FROM partner_pricing_rules r
       LEFT JOIN organizations o ON o.id = r.partner_organization_id
       LEFT JOIN catalog_products p ON p.id = r.product_id
       LEFT JOIN catalog_categories c ON c.id = r.category_id
       ORDER BY r.is_active DESC, r.created_at DESC`,
    );
    return res.rows;
  }

  async createPartnerPricingRule(ctx: RequestContext, dto: CreatePartnerPricingRuleDto) {
    const res = await this.db.query(
      `INSERT INTO partner_pricing_rules (
         partner_organization_id, product_id, category_id, rule_type, value_numeric, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [
        dto.partnerOrganizationId,
        dto.productId ?? null,
        dto.categoryId ?? null,
        dto.ruleType,
        Money.of(dto.valueNumeric).toFixed4(),
        ctx.actor.userId,
      ],
    );
    return res.rows[0];
  }

  async updatePartnerPricingRule(
    ctx: RequestContext,
    id: string,
    dto: UpdatePartnerPricingRuleDto,
  ) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query(`SELECT * FROM partner_pricing_rules WHERE id = $1`, [
        id,
      ]);
      if (existing.rows.length === 0) {
        throw new NotFoundError('PartnerPricingRule', id);
      }
      const res = await client.query(
        `UPDATE partner_pricing_rules
         SET rule_type = COALESCE($2, rule_type),
             value_numeric = COALESCE($3, value_numeric),
             is_active = COALESCE($4, is_active)
         WHERE id = $1
         RETURNING *`,
        [
          id,
          dto.ruleType ?? null,
          dto.valueNumeric !== undefined ? Money.of(dto.valueNumeric).toFixed4() : null,
          dto.isActive ?? null,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PARTNER_PRICING_RULE_UPDATED',
          resourceType: 'partner_pricing_rule',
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

  async deactivatePartnerPricingRule(ctx: RequestContext, id: string) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string; is_active: boolean }>(
        `SELECT id, is_active FROM partner_pricing_rules WHERE id = $1`,
        [id],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('PartnerPricingRule', id);
      }
      const res = await client.query(
        `UPDATE partner_pricing_rules SET is_active = FALSE WHERE id = $1 RETURNING *`,
        [id],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PARTNER_PRICING_RULE_DEACTIVATED',
          resourceType: 'partner_pricing_rule',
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

  async listPromotions() {
    const res = await this.db.query(
      `SELECT * FROM discount_promotions ORDER BY is_active DESC, starts_at DESC`,
    );
    return res.rows;
  }

  async createPromotion(ctx: RequestContext, dto: CreatePromotionDto) {
    const res = await this.db.query(
      `INSERT INTO discount_promotions (
         code, name, discount_type, discount_value, min_order_amount, max_discount_amount,
         starts_at, ends_at, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [
        dto.code.toUpperCase(),
        dto.name,
        dto.discountType,
        Money.of(dto.discountValue).toFixed2(),
        Money.of(dto.minOrderAmount ?? '0').toFixed2(),
        dto.maxDiscountAmount ? Money.of(dto.maxDiscountAmount).toFixed2() : null,
        dto.startsAt,
        dto.endsAt,
        ctx.actor.userId,
      ],
    );
    return res.rows[0];
  }

  async updatePromotion(ctx: RequestContext, id: string, dto: UpdatePromotionDto) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query(`SELECT * FROM discount_promotions WHERE id = $1`, [id]);
      if (existing.rows.length === 0) {
        throw new NotFoundError('DiscountPromotion', id);
      }
      const res = await client.query(
        `UPDATE discount_promotions
         SET name = COALESCE($2, name),
             discount_type = COALESCE($3, discount_type),
             discount_value = COALESCE($4, discount_value),
             min_order_amount = COALESCE($5, min_order_amount),
             max_discount_amount = COALESCE($6, max_discount_amount),
             starts_at = COALESCE($7::timestamptz, starts_at),
             ends_at = COALESCE($8::timestamptz, ends_at),
             is_active = COALESCE($9, is_active)
         WHERE id = $1
         RETURNING *`,
        [
          id,
          dto.name ?? null,
          dto.discountType ?? null,
          dto.discountValue !== undefined ? Money.of(dto.discountValue).toFixed2() : null,
          dto.minOrderAmount !== undefined ? Money.of(dto.minOrderAmount).toFixed2() : null,
          dto.maxDiscountAmount !== undefined ? Money.of(dto.maxDiscountAmount).toFixed2() : null,
          dto.startsAt ?? null,
          dto.endsAt ?? null,
          dto.isActive ?? null,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PROMOTION_UPDATED',
          resourceType: 'discount_promotion',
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

  async deactivatePromotion(ctx: RequestContext, id: string) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string; is_active: boolean }>(
        `SELECT id, is_active FROM discount_promotions WHERE id = $1`,
        [id],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('DiscountPromotion', id);
      }
      const res = await client.query(
        `UPDATE discount_promotions SET is_active = FALSE WHERE id = $1 RETURNING *`,
        [id],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PROMOTION_DEACTIVATED',
          resourceType: 'discount_promotion',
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

  async resolveEffectivePrice(dto: CalculatePriceDto): Promise<ResolvedProductPrice> {
    const cacheKey = `price:${dto.productId}:${dto.priceListId || 'default'}`;
    let basePrice = await this.cache.get<{
      price_list_id: string;
      mrp_amount: string;
      selling_price: string;
      currency: string;
    }>(cacheKey);

    if (!basePrice) {
      const priceRes = await this.db.query<{
        price_list_id: string;
        mrp_amount: string;
        selling_price: string;
        currency: string;
      }>(
        `SELECT pp.price_list_id, pp.mrp_amount::text, pp.selling_price::text, pp.currency
         FROM product_prices pp
         JOIN price_lists pl ON pl.id = pp.price_list_id
         WHERE pp.product_id = $1
           AND pp.status = 'APPROVED'
           AND pp.effective_from <= NOW()
           AND (pp.effective_to IS NULL OR pp.effective_to > NOW())
           AND pl.is_active = TRUE
           AND ($2::uuid IS NULL AND pl.is_default = TRUE OR pp.price_list_id = $2::uuid)
         ORDER BY pp.effective_from DESC
         LIMIT 1`,
        [dto.productId, dto.priceListId ?? null],
      );

      if (priceRes.rows.length === 0) {
        throw new NotFoundError('Approved product price', dto.productId);
      }
      basePrice = priceRes.rows[0]!;
      await this.cache.set(cacheKey, basePrice, 120);
    }

    const mrp = Money.of(basePrice.mrp_amount, basePrice.currency);
    let unitSelling = Money.of(basePrice.selling_price, basePrice.currency);
    let platformLocked = false;

    // Apply centralized partner pricing guardrails when partnerOrganizationId is provided
    if (dto.partnerOrganizationId) {
      const rulesRes = await this.db.query<{
        rule_type: 'MAX_DISCOUNT_PCT' | 'FIXED_MARKUP_PCT' | 'PLATFORM_PRICE_LOCK';
        value_numeric: string;
      }>(
        `SELECT r.rule_type, r.value_numeric::text
         FROM partner_pricing_rules r
         LEFT JOIN catalog_products p ON p.id = $2
         WHERE r.partner_organization_id = $1
           AND r.is_active = TRUE
           AND r.effective_from <= NOW()
           AND (r.effective_to IS NULL OR r.effective_to > NOW())
           AND (r.product_id = $2 OR (r.product_id IS NULL AND (r.category_id IS NULL OR r.category_id = p.category_id)))
         ORDER BY (CASE WHEN r.product_id IS NOT NULL THEN 0 WHEN r.category_id IS NOT NULL THEN 1 ELSE 2 END) ASC`,
        [dto.partnerOrganizationId, dto.productId],
      );

      for (const rule of rulesRes.rows) {
        if (rule.rule_type === 'PLATFORM_PRICE_LOCK') {
          platformLocked = true;
          unitSelling = Money.of(basePrice.selling_price, basePrice.currency);
          break;
        }
        if (rule.rule_type === 'FIXED_MARKUP_PCT') {
          const markup = unitSelling.percentage(rule.value_numeric).roundMoney();
          const adjusted = unitSelling.add(markup).roundMoney();
          unitSelling = mrp.isPositive() && adjusted.greaterThan(mrp) ? mrp : adjusted;
        }
      }
    }

    const grossLine = unitSelling.multiply(dto.quantity).roundMoney();
    let promoDiscount = Money.zero(basePrice.currency);

    if (dto.promoCode && !platformLocked) {
      const promoRes = await this.db.query<{
        discount_type: 'PERCENTAGE' | 'FIXED_AMOUNT';
        discount_value: string;
        min_order_amount: string;
        max_discount_amount: string | null;
      }>(
        `SELECT discount_type, discount_value::text, min_order_amount::text, max_discount_amount::text
         FROM discount_promotions
         WHERE code = $1 AND is_active = TRUE AND starts_at <= NOW() AND ends_at >= NOW()
         LIMIT 1`,
        [dto.promoCode.toUpperCase()],
      );

      if (promoRes.rows.length > 0) {
        const promo = promoRes.rows[0]!;
        const minOrder = Money.of(promo.min_order_amount, basePrice.currency);
        if (grossLine.greaterThanOrEqual(minOrder)) {
          promoDiscount =
            promo.discount_type === 'PERCENTAGE'
              ? grossLine.percentage(promo.discount_value).roundMoney()
              : Money.of(promo.discount_value, basePrice.currency).roundMoney();
          if (promo.max_discount_amount) {
            const cap = Money.of(promo.max_discount_amount, basePrice.currency);
            if (promoDiscount.greaterThan(cap)) promoDiscount = cap;
          }
          if (promoDiscount.greaterThan(grossLine)) {
            promoDiscount = grossLine;
          }
        }
      }
    }

    // Enforce MAX_DISCOUNT_PCT partner guardrail cap on promo discounts
    if (dto.partnerOrganizationId && !platformLocked && promoDiscount.isPositive()) {
      const capRes = await this.db.query<{ value_numeric: string }>(
        `SELECT r.value_numeric::text
         FROM partner_pricing_rules r
         WHERE r.partner_organization_id = $1
           AND r.rule_type = 'MAX_DISCOUNT_PCT'
           AND r.is_active = TRUE
           AND (r.product_id = $2 OR r.product_id IS NULL)
         ORDER BY (CASE WHEN r.product_id IS NOT NULL THEN 0 ELSE 1 END) ASC
         LIMIT 1`,
        [dto.partnerOrganizationId, dto.productId],
      );
      if (capRes.rows.length > 0) {
        const maxDiscount = grossLine.percentage(capRes.rows[0]!.value_numeric).roundMoney();
        if (promoDiscount.greaterThan(maxDiscount)) {
          promoDiscount = maxDiscount;
        }
      }
    }

    const netLine = grossLine.subtract(promoDiscount).roundMoney();

    return {
      priceListId: basePrice.price_list_id,
      productId: dto.productId,
      mrpAmount: mrp.toFixed2(),
      unitSellingPrice: unitSelling.toFixed2(),
      discountAmount: promoDiscount.toFixed2(),
      lineTotal: netLine.toFixed2(),
      currency: basePrice.currency,
    };
  }
}
