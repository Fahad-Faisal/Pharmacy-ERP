import { Injectable } from '@nestjs/common';
import type { RequestContext } from '../../common/context/request-context';
import {
  ConflictError,
  NotFoundError,
  ValidationDomainError,
} from '../../common/errors/domain.errors';
import { buildPaginatedResult } from '../../common/pagination/pagination.dto';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { AuditService } from '../audit/audit.service';
import {
  CreateCategoryDto,
  CreateGenericDto,
  CreateManufacturerDto,
  CreateProductDto,
  CreateSubstitutionRuleDto,
  ListProductsQueryDto,
  UpdateCategoryDto,
  UpdateGenericDto,
  UpdateManufacturerDto,
  UpdateProductDto,
  UpdateSubstitutionRuleDto,
} from './dto/catalog.dto';

@Injectable()
export class CatalogService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async createGeneric(ctx: RequestContext, dto: CreateGenericDto) {
    const res = await this.db.query(
      `INSERT INTO catalog_generics (name, therapeutic_class, atc_code, is_controlled_substance)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [
        dto.name,
        dto.therapeuticClass ?? null,
        dto.atcCode ?? null,
        dto.isControlledSubstance ?? false,
      ],
    );
    await this.audit.record({
      actor: ctx.actor,
      action: 'GENERIC_CREATED',
      resourceType: 'catalog_generic',
      resourceId: res.rows[0]!.id as string,
      correlationId: ctx.correlationId,
      afterState: { name: dto.name },
    });
    return res.rows[0];
  }

  async createManufacturer(ctx: RequestContext, dto: CreateManufacturerDto) {
    const res = await this.db.query(
      `INSERT INTO catalog_manufacturers (code, name, country_code, dgda_license_no)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [dto.code, dto.name, dto.countryCode ?? 'BD', dto.dgdaLicenseNo ?? null],
    );
    return res.rows[0];
  }

  async listCategories() {
    const res = await this.db.query(
      `SELECT id, parent_id, code, name, description, created_at
       FROM catalog_categories
       WHERE is_active = TRUE
       ORDER BY name ASC`,
    );
    return res.rows;
  }

  async listGenerics() {
    const res = await this.db.query(
      `SELECT id, name, therapeutic_class, atc_code, is_controlled_substance, created_at
       FROM catalog_generics
       ORDER BY name ASC`,
    );
    return res.rows;
  }

  async listManufacturers() {
    const res = await this.db.query(
      `SELECT id, code, name, country_code, dgda_license_no, created_at
       FROM catalog_manufacturers
       WHERE is_active = TRUE
       ORDER BY name ASC`,
    );
    return res.rows;
  }

  async createCategory(ctx: RequestContext, dto: CreateCategoryDto) {
    const res = await this.db.query(
      `INSERT INTO catalog_categories (code, name, parent_id) VALUES ($1, $2, $3) RETURNING *`,
      [dto.code, dto.name, dto.parentId ?? null],
    );
    return res.rows[0];
  }

  async createProduct(ctx: RequestContext, dto: CreateProductDto) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query(`SELECT id FROM catalog_products WHERE sku = $1`, [
        dto.sku,
      ]);
      if (existing.rows.length > 0) {
        throw new ConflictError(`Product SKU ${dto.sku} already exists`);
      }

      // Prescription-required/controlled medicines must ALWAYS require pharmacist approval for substitution
      const requiresPharmacistSub = dto.prescriptionClassification !== 'OTC' ? true : true;

      const res = await client.query(
        `INSERT INTO catalog_products (
           sku, barcode, brand_name, generic_id, manufacturer_id, category_id,
           dosage_form, strength, pack_size, unit_of_measure,
           prescription_classification, storage_requirement, dgda_dar_no,
           allow_substitution, substitution_requires_pharmacist
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         RETURNING *`,
        [
          dto.sku,
          dto.barcode ?? null,
          dto.brandName,
          dto.genericId ?? null,
          dto.manufacturerId ?? null,
          dto.categoryId ?? null,
          dto.dosageForm,
          dto.strength ?? null,
          dto.packSize ?? 1,
          dto.unitOfMeasure ?? 'UNIT',
          dto.prescriptionClassification,
          dto.storageRequirement ?? 'AMBIENT',
          dto.dgdaDarNo ?? null,
          dto.allowSubstitution ?? false,
          requiresPharmacistSub,
        ],
      );
      const product = res.rows[0]!;

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PRODUCT_CREATED',
          resourceType: 'catalog_product',
          resourceId: product.id as string,
          correlationId: ctx.correlationId,
          afterState: {
            sku: dto.sku,
            brandName: dto.brandName,
            rx: dto.prescriptionClassification,
          },
        },
        client,
      );

      return product;
    });
  }

  async listProducts(query: ListProductsQueryDto) {
    const conditions: string[] = [`p.is_active = TRUE`];
    const params: unknown[] = [];

    if (query.search) {
      params.push(`%${query.search.trim()}%`);
      conditions.push(
        `(p.brand_name ILIKE $${params.length} OR p.sku ILIKE $${params.length} OR COALESCE(g.name, '') ILIKE $${params.length})`,
      );
    }
    if (query.genericId) {
      params.push(query.genericId);
      conditions.push(`p.generic_id = $${params.length}`);
    }
    if (query.categoryId) {
      params.push(query.categoryId);
      conditions.push(`p.category_id = $${params.length}`);
    }
    if (query.prescriptionClassification) {
      params.push(query.prescriptionClassification);
      conditions.push(`p.prescription_classification = $${params.length}`);
    }

    const where = `WHERE ${conditions.join(' AND ')}`;
    const offset = (query.page - 1) * query.limit;

    const countRes = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM catalog_products p
       LEFT JOIN catalog_generics g ON g.id = p.generic_id
       ${where}`,
      params,
    );
    const rows = await this.db.query(
      `SELECT p.*, g.name AS generic_name, m.name AS manufacturer_name, c.name AS category_name,
              ap.selling_price AS unit_selling_price, ap.mrp_amount, ap.currency AS price_currency
       FROM catalog_products p
       LEFT JOIN catalog_generics g ON g.id = p.generic_id
       LEFT JOIN catalog_manufacturers m ON m.id = p.manufacturer_id
       LEFT JOIN catalog_categories c ON c.id = p.category_id
       LEFT JOIN LATERAL (
         SELECT pp.selling_price::text AS selling_price, pp.mrp_amount::text AS mrp_amount, pp.currency
         FROM product_prices pp
         JOIN price_lists pl ON pl.id = pp.price_list_id
         WHERE pp.product_id = p.id
           AND pp.status = 'APPROVED'
           AND pp.effective_from <= NOW()
           AND (pp.effective_to IS NULL OR pp.effective_to > NOW())
           AND pl.is_active = TRUE
           AND pl.is_default = TRUE
         ORDER BY pp.effective_from DESC
         LIMIT 1
       ) ap ON TRUE
       ${where}
       ORDER BY p.brand_name ASC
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

  async getProductById(productId: string) {
    const res = await this.db.query(
      `SELECT p.*, g.name AS generic_name, m.name AS manufacturer_name, c.name AS category_name,
              ap.selling_price AS unit_selling_price, ap.mrp_amount, ap.currency AS price_currency
       FROM catalog_products p
       LEFT JOIN catalog_generics g ON g.id = p.generic_id
       LEFT JOIN catalog_manufacturers m ON m.id = p.manufacturer_id
       LEFT JOIN catalog_categories c ON c.id = p.category_id
       LEFT JOIN LATERAL (
         SELECT pp.selling_price::text AS selling_price, pp.mrp_amount::text AS mrp_amount, pp.currency
         FROM product_prices pp
         JOIN price_lists pl ON pl.id = pp.price_list_id
         WHERE pp.product_id = p.id
           AND pp.status = 'APPROVED'
           AND pp.effective_from <= NOW()
           AND (pp.effective_to IS NULL OR pp.effective_to > NOW())
           AND pl.is_active = TRUE
           AND pl.is_default = TRUE
         ORDER BY pp.effective_from DESC
         LIMIT 1
       ) ap ON TRUE
       WHERE p.id = $1`,
      [productId],
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('CatalogProduct', productId);
    }
    return res.rows[0];
  }

  async updateProduct(ctx: RequestContext, productId: string, dto: UpdateProductDto) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query(`SELECT * FROM catalog_products WHERE id = $1`, [
        productId,
      ]);
      if (existing.rows.length === 0) {
        throw new NotFoundError('CatalogProduct', productId);
      }
      const res = await client.query(
        `UPDATE catalog_products
         SET barcode = COALESCE($2, barcode),
             brand_name = COALESCE($3, brand_name),
             generic_id = COALESCE($4, generic_id),
             manufacturer_id = COALESCE($5, manufacturer_id),
             category_id = COALESCE($6, category_id),
             dosage_form = COALESCE($7, dosage_form),
             strength = COALESCE($8, strength),
             pack_size = COALESCE($9, pack_size),
             unit_of_measure = COALESCE($10, unit_of_measure),
             prescription_classification = COALESCE($11, prescription_classification),
             storage_requirement = COALESCE($12, storage_requirement),
             dgda_dar_no = COALESCE($13, dgda_dar_no),
             allow_substitution = COALESCE($14, allow_substitution),
             is_active = COALESCE($15, is_active)
         WHERE id = $1
         RETURNING *`,
        [
          productId,
          dto.barcode ?? null,
          dto.brandName ?? null,
          dto.genericId ?? null,
          dto.manufacturerId ?? null,
          dto.categoryId ?? null,
          dto.dosageForm ?? null,
          dto.strength ?? null,
          dto.packSize ?? null,
          dto.unitOfMeasure ?? null,
          dto.prescriptionClassification ?? null,
          dto.storageRequirement ?? null,
          dto.dgdaDarNo ?? null,
          dto.allowSubstitution ?? null,
          dto.isActive ?? null,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PRODUCT_UPDATED',
          resourceType: 'catalog_product',
          resourceId: productId,
          correlationId: ctx.correlationId,
          beforeState: existing.rows[0],
          afterState: res.rows[0],
        },
        client,
      );
      return res.rows[0];
    });
  }

  async archiveProduct(ctx: RequestContext, productId: string) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string; is_active: boolean }>(
        `SELECT id, is_active FROM catalog_products WHERE id = $1`,
        [productId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('CatalogProduct', productId);
      }
      const res = await client.query(
        `UPDATE catalog_products SET is_active = FALSE WHERE id = $1 RETURNING *`,
        [productId],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PRODUCT_ARCHIVED',
          resourceType: 'catalog_product',
          resourceId: productId,
          correlationId: ctx.correlationId,
          beforeState: { isActive: existing.rows[0]!.is_active },
          afterState: { isActive: false },
        },
        client,
      );
      return res.rows[0];
    });
  }

  async updateGeneric(ctx: RequestContext, genericId: string, dto: UpdateGenericDto) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query(`SELECT * FROM catalog_generics WHERE id = $1`, [
        genericId,
      ]);
      if (existing.rows.length === 0) {
        throw new NotFoundError('CatalogGeneric', genericId);
      }
      const res = await client.query(
        `UPDATE catalog_generics
         SET name = COALESCE($2, name),
             therapeutic_class = COALESCE($3, therapeutic_class),
             atc_code = COALESCE($4, atc_code),
             is_controlled_substance = COALESCE($5, is_controlled_substance)
         WHERE id = $1
         RETURNING *`,
        [
          genericId,
          dto.name ?? null,
          dto.therapeuticClass ?? null,
          dto.atcCode ?? null,
          dto.isControlledSubstance ?? null,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'GENERIC_UPDATED',
          resourceType: 'catalog_generic',
          resourceId: genericId,
          correlationId: ctx.correlationId,
          beforeState: existing.rows[0],
          afterState: res.rows[0],
        },
        client,
      );
      return res.rows[0];
    });
  }

  async deleteGeneric(ctx: RequestContext, genericId: string) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string; name: string }>(
        `SELECT id, name FROM catalog_generics WHERE id = $1`,
        [genericId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('CatalogGeneric', genericId);
      }
      const inUse = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM catalog_products WHERE generic_id = $1 AND is_active = TRUE`,
        [genericId],
      );
      if (Number(inUse.rows[0]?.count || 0) > 0) {
        throw new ConflictError('Cannot delete generic while active products reference it');
      }
      await client.query(`DELETE FROM catalog_generics WHERE id = $1`, [genericId]);
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'GENERIC_DELETED',
          resourceType: 'catalog_generic',
          resourceId: genericId,
          correlationId: ctx.correlationId,
          beforeState: existing.rows[0],
        },
        client,
      );
      return { deleted: true, id: genericId };
    });
  }

  async updateManufacturer(ctx: RequestContext, manufacturerId: string, dto: UpdateManufacturerDto) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query(`SELECT * FROM catalog_manufacturers WHERE id = $1`, [
        manufacturerId,
      ]);
      if (existing.rows.length === 0) {
        throw new NotFoundError('CatalogManufacturer', manufacturerId);
      }
      const res = await client.query(
        `UPDATE catalog_manufacturers
         SET name = COALESCE($2, name),
             country_code = COALESCE($3, country_code),
             dgda_license_no = COALESCE($4, dgda_license_no),
             is_active = COALESCE($5, is_active)
         WHERE id = $1
         RETURNING *`,
        [
          manufacturerId,
          dto.name ?? null,
          dto.countryCode ?? null,
          dto.dgdaLicenseNo ?? null,
          dto.isActive ?? null,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'MANUFACTURER_UPDATED',
          resourceType: 'catalog_manufacturer',
          resourceId: manufacturerId,
          correlationId: ctx.correlationId,
          beforeState: existing.rows[0],
          afterState: res.rows[0],
        },
        client,
      );
      return res.rows[0];
    });
  }

  async deactivateManufacturer(ctx: RequestContext, manufacturerId: string) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string; is_active: boolean }>(
        `SELECT id, is_active FROM catalog_manufacturers WHERE id = $1`,
        [manufacturerId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('CatalogManufacturer', manufacturerId);
      }
      const res = await client.query(
        `UPDATE catalog_manufacturers SET is_active = FALSE WHERE id = $1 RETURNING *`,
        [manufacturerId],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'MANUFACTURER_DEACTIVATED',
          resourceType: 'catalog_manufacturer',
          resourceId: manufacturerId,
          correlationId: ctx.correlationId,
          beforeState: { isActive: existing.rows[0]!.is_active },
          afterState: { isActive: false },
        },
        client,
      );
      return res.rows[0];
    });
  }

  async updateCategory(ctx: RequestContext, categoryId: string, dto: UpdateCategoryDto) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query(`SELECT * FROM catalog_categories WHERE id = $1`, [
        categoryId,
      ]);
      if (existing.rows.length === 0) {
        throw new NotFoundError('CatalogCategory', categoryId);
      }
      const res = await client.query(
        `UPDATE catalog_categories
         SET name = COALESCE($2, name),
             parent_id = COALESCE($3, parent_id),
             description = COALESCE($4, description),
             is_active = COALESCE($5, is_active)
         WHERE id = $1
         RETURNING *`,
        [
          categoryId,
          dto.name ?? null,
          dto.parentId ?? null,
          dto.description ?? null,
          dto.isActive ?? null,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'CATEGORY_UPDATED',
          resourceType: 'catalog_category',
          resourceId: categoryId,
          correlationId: ctx.correlationId,
          beforeState: existing.rows[0],
          afterState: res.rows[0],
        },
        client,
      );
      return res.rows[0];
    });
  }

  async deactivateCategory(ctx: RequestContext, categoryId: string) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string; is_active: boolean }>(
        `SELECT id, is_active FROM catalog_categories WHERE id = $1`,
        [categoryId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('CatalogCategory', categoryId);
      }
      const res = await client.query(
        `UPDATE catalog_categories SET is_active = FALSE WHERE id = $1 RETURNING *`,
        [categoryId],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'CATEGORY_DEACTIVATED',
          resourceType: 'catalog_category',
          resourceId: categoryId,
          correlationId: ctx.correlationId,
          beforeState: { isActive: existing.rows[0]!.is_active },
          afterState: { isActive: false },
        },
        client,
      );
      return res.rows[0];
    });
  }

  async updateSubstitutionRule(
    ctx: RequestContext,
    ruleId: string,
    dto: UpdateSubstitutionRuleDto,
  ) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query(
        `SELECT * FROM catalog_substitution_rules WHERE id = $1`,
        [ruleId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('SubstitutionRule', ruleId);
      }
      const res = await client.query(
        `UPDATE catalog_substitution_rules
         SET is_clinically_equivalent = COALESCE($2, is_clinically_equivalent),
             requires_pharmacist_approval = COALESCE($3, requires_pharmacist_approval),
             notes = COALESCE($4, notes),
             is_active = COALESCE($5, is_active)
         WHERE id = $1
         RETURNING *`,
        [
          ruleId,
          dto.isClinicallyEquivalent ?? null,
          dto.requiresPharmacistApproval ?? null,
          dto.notes ?? null,
          dto.isActive ?? null,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'SUBSTITUTION_RULE_UPDATED',
          resourceType: 'catalog_substitution_rule',
          resourceId: ruleId,
          correlationId: ctx.correlationId,
          beforeState: existing.rows[0],
          afterState: res.rows[0],
        },
        client,
      );
      return res.rows[0];
    });
  }

  async deactivateSubstitutionRule(ctx: RequestContext, ruleId: string) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string; is_active: boolean }>(
        `SELECT id, is_active FROM catalog_substitution_rules WHERE id = $1`,
        [ruleId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('SubstitutionRule', ruleId);
      }
      const res = await client.query(
        `UPDATE catalog_substitution_rules SET is_active = FALSE WHERE id = $1 RETURNING *`,
        [ruleId],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'SUBSTITUTION_RULE_DEACTIVATED',
          resourceType: 'catalog_substitution_rule',
          resourceId: ruleId,
          correlationId: ctx.correlationId,
          beforeState: { isActive: existing.rows[0]!.is_active },
          afterState: { isActive: false },
        },
        client,
      );
      return res.rows[0];
    });
  }

  async createSubstitutionRule(ctx: RequestContext, dto: CreateSubstitutionRuleDto) {
    if (!dto.isClinicallyEquivalent) {
      throw new ValidationDomainError(
        'Cannot register medicine substitution rule without clinical equivalence confirmation',
      );
    }
    const source = await this.getProductById(dto.sourceProductId);
    const requiresPharmacist =
      (source as { prescription_classification: string }).prescription_classification !== 'OTC'
        ? true
        : (dto.requiresPharmacistApproval ?? true);

    const res = await this.db.query(
      `INSERT INTO catalog_substitution_rules (
         source_product_id, substitute_product_id, is_clinically_equivalent,
         requires_pharmacist_approval, notes, approved_by
       ) VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        dto.sourceProductId,
        dto.substituteProductId,
        dto.isClinicallyEquivalent,
        requiresPharmacist,
        dto.notes ?? null,
        ctx.actor.userId,
      ],
    );
    return res.rows[0];
  }

  async getSubstitutes(productId: string) {
    const res = await this.db.query(
      `SELECT r.*, sp.sku AS substitute_sku, sp.brand_name AS substitute_brand_name,
              sp.strength AS substitute_strength, sp.dosage_form AS substitute_dosage_form
       FROM catalog_substitution_rules r
       JOIN catalog_products sp ON sp.id = r.substitute_product_id
       WHERE r.source_product_id = $1 AND r.is_active = TRUE AND sp.is_active = TRUE`,
      [productId],
    );
    return res.rows;
  }
}
