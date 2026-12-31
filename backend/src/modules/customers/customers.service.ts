import { Injectable } from '@nestjs/common';
import {
  isVerifiedSuperAdmin,
  type ActorPrincipal,
  type RequestContext,
} from '../../common/context/request-context';
import { ConflictError, ForbiddenScopeError, NotFoundError } from '../../common/errors/domain.errors';
import { buildPaginatedResult } from '../../common/pagination/pagination.dto';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { AuditService } from '../audit/audit.service';
import {
  CreateAddressDto,
  CreatePatientDto,
  ListCustomersQueryDto,
  RecordConsentDto,
  UpdateAddressDto,
  UpdateCustomerProfileDto,
  UpdateCustomerStatusDto,
  UpdatePatientDto,
} from './dto/customers.dto';

@Injectable()
export class CustomersService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async getOrEnsureCustomerProfile(actor: ActorPrincipal) {
    const res = await this.db.query<{
      id: string;
      user_id: string;
      customer_code: string;
      preferred_language: string;
      marketing_opt_in: boolean;
      status: string;
      created_at: string;
      full_name: string;
      email: string;
      phone: string | null;
    }>(
      `SELECT cp.*, u.full_name, u.email, u.phone
       FROM customer_profiles cp
       JOIN users u ON u.id = cp.user_id
       WHERE cp.user_id = $1
       LIMIT 1`,
      [actor.userId],
    );

    if (res.rows.length > 0) {
      const r = res.rows[0]!;
      return {
        ...r,
        fullName: r.full_name,
      };
    }
    await this.db.query(
      `INSERT INTO customer_profiles (user_id, customer_code)
       VALUES ($1, $2)
       ON CONFLICT (user_id) DO NOTHING`,
      [actor.userId, `CUST-${actor.userId.slice(0, 8).toUpperCase()}`],
    );
    const created = await this.db.query<{
      id: string;
      user_id: string;
      customer_code: string;
      preferred_language: string;
      marketing_opt_in: boolean;
      status: string;
      created_at: string;
      full_name: string;
      email: string;
      phone: string | null;
    }>(
      `SELECT cp.*, u.full_name, u.email, u.phone
       FROM customer_profiles cp
       JOIN users u ON u.id = cp.user_id
       WHERE cp.user_id = $1
       LIMIT 1`,
      [actor.userId],
    );
    const r = created.rows[0]!;
    return {
      ...r,
      fullName: r.full_name,
    };
  }

  async updateMyProfile(ctx: RequestContext, dto: UpdateCustomerProfileDto) {
    const customer = await this.getOrEnsureCustomerProfile(ctx.actor);
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      if (dto.fullName !== undefined || dto.phone !== undefined) {
        await client.query(
          `UPDATE users
           SET full_name = COALESCE($2, full_name),
               phone = COALESCE($3, phone)
           WHERE id = $1`,
          [ctx.actor.userId, dto.fullName ?? null, dto.phone ?? null],
        );
      }
      if (dto.preferredLanguage !== undefined || dto.marketingOptIn !== undefined) {
        await client.query(
          `UPDATE customer_profiles
           SET preferred_language = COALESCE($2, preferred_language),
               marketing_opt_in = COALESCE($3, marketing_opt_in)
           WHERE id = $1`,
          [customer.id, dto.preferredLanguage ?? null, dto.marketingOptIn ?? null],
        );
      }
      const res = await client.query<{
        id: string;
        user_id: string;
        customer_code: string;
        preferred_language: string;
        marketing_opt_in: boolean;
        status: string;
        full_name: string;
        email: string;
        phone: string | null;
      }>(
        `SELECT cp.*, u.full_name, u.email, u.phone
         FROM customer_profiles cp
         JOIN users u ON u.id = cp.user_id
         WHERE cp.id = $1`,
        [customer.id],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'CUSTOMER_PROFILE_UPDATED',
          resourceType: 'customer_profile',
          resourceId: customer.id,
          correlationId: ctx.correlationId,
          afterState: {
            fullName: dto.fullName,
            preferredLanguage: dto.preferredLanguage,
            marketingOptIn: dto.marketingOptIn,
          },
        },
        client,
      );
      const r = res.rows[0]!;
      return { ...r, fullName: r.full_name };
    });
  }

  async addPatient(ctx: RequestContext, dto: CreatePatientDto) {
    const customer = await this.getOrEnsureCustomerProfile(ctx.actor);
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const res = await client.query(
        `INSERT INTO patient_profiles (
           customer_id, full_name, relationship_to_customer, date_of_birth, gender, known_allergies_summary
         ) VALUES ($1, $2, $3, $4::date, $5, $6) RETURNING *`,
        [
          customer.id,
          dto.fullName,
          dto.relationshipToCustomer,
          dto.dateOfBirth ?? null,
          dto.gender ?? null,
          dto.knownAllergiesSummary ?? null,
        ],
      );
      return res.rows[0];
    });
  }

  async listMyPatients(actor: ActorPrincipal) {
    const customer = await this.getOrEnsureCustomerProfile(actor);
    return this.db.withActorTransaction(actor, async (client) => {
      const res = await client.query(
        `SELECT * FROM patient_profiles WHERE customer_id = $1 AND is_active = TRUE ORDER BY created_at DESC`,
        [customer.id],
      );
      return res.rows;
    });
  }

  async addAddress(ctx: RequestContext, dto: CreateAddressDto) {
    const customer = await this.getOrEnsureCustomerProfile(ctx.actor);
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      if (dto.isDefault) {
        await client.query(
          `UPDATE customer_addresses SET is_default = FALSE WHERE customer_id = $1`,
          [customer.id],
        );
      }
      const res = await client.query(
        `INSERT INTO customer_addresses (
           customer_id, label, recipient_name, recipient_phone,
           address_line1, area, city, district, latitude, longitude, is_default
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
        [
          customer.id,
          dto.label,
          dto.recipientName,
          dto.recipientPhone,
          dto.addressLine1,
          dto.area ?? null,
          dto.city,
          dto.district,
          dto.latitude ?? null,
          dto.longitude ?? null,
          dto.isDefault ?? false,
        ],
      );
      return res.rows[0];
    });
  }

  async listMyAddresses(actor: ActorPrincipal) {
    const customer = await this.getOrEnsureCustomerProfile(actor);
    return this.db.withActorTransaction(actor, async (client) => {
      const res = await client.query(
        `SELECT * FROM customer_addresses WHERE customer_id = $1 ORDER BY is_default DESC, created_at DESC`,
        [customer.id],
      );
      return res.rows;
    });
  }

  async updateMyPatient(ctx: RequestContext, patientId: string, dto: UpdatePatientDto) {
    const customer = await this.getOrEnsureCustomerProfile(ctx.actor);
    await this.assertCustomerOwnsPatient(customer.id, patientId, ctx.actor);
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const res = await client.query(
        `UPDATE patient_profiles
         SET full_name = COALESCE($2, full_name),
             relationship_to_customer = COALESCE($3, relationship_to_customer),
             date_of_birth = COALESCE($4::date, date_of_birth),
             gender = COALESCE($5, gender),
             known_allergies_summary = COALESCE($6, known_allergies_summary)
         WHERE id = $1 AND customer_id = $7
         RETURNING *`,
        [
          patientId,
          dto.fullName ?? null,
          dto.relationshipToCustomer ?? null,
          dto.dateOfBirth ?? null,
          dto.gender ?? null,
          dto.knownAllergiesSummary ?? null,
          customer.id,
        ],
      );
      if (res.rows.length === 0) {
        throw new NotFoundError('PatientProfile', patientId);
      }
      return res.rows[0];
    });
  }

  async deleteMyPatient(ctx: RequestContext, patientId: string) {
    const customer = await this.getOrEnsureCustomerProfile(ctx.actor);
    await this.assertCustomerOwnsPatient(customer.id, patientId, ctx.actor);
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const res = await client.query(
        `UPDATE patient_profiles SET is_active = FALSE WHERE id = $1 AND customer_id = $2 RETURNING id, is_active`,
        [patientId, customer.id],
      );
      if (res.rows.length === 0) {
        throw new NotFoundError('PatientProfile', patientId);
      }
      return { deactivated: true, id: patientId };
    });
  }

  async updateMyAddress(ctx: RequestContext, addressId: string, dto: UpdateAddressDto) {
    const customer = await this.getOrEnsureCustomerProfile(ctx.actor);
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existing = await client.query<{ id: string; customer_id: string }>(
        `SELECT id, customer_id FROM customer_addresses WHERE id = $1`,
        [addressId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('CustomerAddress', addressId);
      }
      if (existing.rows[0]!.customer_id !== customer.id && !isVerifiedSuperAdmin(ctx.actor)) {
        throw new ForbiddenScopeError('Address does not belong to the authenticated customer');
      }
      if (dto.isDefault) {
        await client.query(
          `UPDATE customer_addresses SET is_default = FALSE WHERE customer_id = $1`,
          [customer.id],
        );
      }
      const res = await client.query(
        `UPDATE customer_addresses
         SET label = COALESCE($2, label),
             recipient_name = COALESCE($3, recipient_name),
             recipient_phone = COALESCE($4, recipient_phone),
             address_line1 = COALESCE($5, address_line1),
             area = COALESCE($6, area),
             city = COALESCE($7, city),
             district = COALESCE($8, district),
             latitude = COALESCE($9, latitude),
             longitude = COALESCE($10, longitude),
             is_default = COALESCE($11, is_default)
         WHERE id = $1
         RETURNING *`,
        [
          addressId,
          dto.label ?? null,
          dto.recipientName ?? null,
          dto.recipientPhone ?? null,
          dto.addressLine1 ?? null,
          dto.area ?? null,
          dto.city ?? null,
          dto.district ?? null,
          dto.latitude ?? null,
          dto.longitude ?? null,
          dto.isDefault ?? null,
        ],
      );
      return res.rows[0];
    });
  }

  async deleteMyAddress(ctx: RequestContext, addressId: string) {
    const customer = await this.getOrEnsureCustomerProfile(ctx.actor);
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existing = await client.query<{ id: string; customer_id: string }>(
        `SELECT id, customer_id FROM customer_addresses WHERE id = $1`,
        [addressId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('CustomerAddress', addressId);
      }
      if (existing.rows[0]!.customer_id !== customer.id && !isVerifiedSuperAdmin(ctx.actor)) {
        throw new ForbiddenScopeError('Address does not belong to the authenticated customer');
      }
      const inUse = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM orders WHERE delivery_address_id = $1`,
        [addressId],
      );
      if (Number(inUse.rows[0]?.count || 0) > 0) {
        throw new ConflictError(
          'Cannot delete an address that is referenced by existing order records',
        );
      }
      await client.query(`DELETE FROM customer_addresses WHERE id = $1`, [addressId]);
      return { deleted: true, id: addressId };
    });
  }

  async listMyConsents(actor: ActorPrincipal) {
    const customer = await this.getOrEnsureCustomerProfile(actor);
    const res = await this.db.query(
      `SELECT * FROM customer_consents WHERE customer_id = $1 ORDER BY granted_at DESC`,
      [customer.id],
    );
    return res.rows;
  }

  async recordConsent(ctx: RequestContext, dto: RecordConsentDto) {
    const customer = await this.getOrEnsureCustomerProfile(ctx.actor);
    const res = await this.db.query(
      `INSERT INTO customer_consents (customer_id, consent_type, consent_version, granted, ip_address)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [customer.id, dto.consentType, dto.consentVersion, dto.granted, ctx.ipAddress ?? null],
    );
    return res.rows[0];
  }

  async listCustomersForSupport(query: ListCustomersQueryDto) {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (query.status) {
      params.push(query.status);
      conditions.push(`cp.status = $${params.length}`);
    }
    if (query.search) {
      params.push(`%${query.search.trim()}%`);
      conditions.push(
        `(cp.customer_code ILIKE $${params.length} OR u.full_name ILIKE $${params.length} OR u.email ILIKE $${params.length} OR COALESCE(u.phone, '') ILIKE $${params.length})`,
      );
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (query.page - 1) * query.limit;

    const countRes = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM customer_profiles cp
       JOIN users u ON u.id = cp.user_id
       ${where}`,
      params,
    );
    const rows = await this.db.query(
      `SELECT cp.id, cp.customer_code, cp.status, cp.preferred_language, cp.created_at,
              u.email, u.full_name, u.phone,
              (SELECT COUNT(*)::int FROM orders o WHERE o.customer_id = cp.id) AS order_count
       FROM customer_profiles cp
       JOIN users u ON u.id = cp.user_id
       ${where}
       ORDER BY cp.created_at DESC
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

  async getCustomerForSupport(customerId: string) {
    const res = await this.db.query(
      `SELECT cp.id, cp.user_id, cp.customer_code, cp.status, cp.preferred_language,
              cp.marketing_opt_in, cp.created_at, cp.updated_at,
              u.email, u.full_name, u.phone, u.status AS user_status,
              (SELECT COUNT(*)::int FROM orders o WHERE o.customer_id = cp.id) AS order_count
       FROM customer_profiles cp
       JOIN users u ON u.id = cp.user_id
       WHERE cp.id = $1`,
      [customerId],
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('CustomerProfile', customerId);
    }
    return res.rows[0];
  }

  async updateCustomerStatus(
    ctx: RequestContext,
    customerId: string,
    dto: UpdateCustomerStatusDto,
  ) {
    return this.db.withTransaction(async (client) => {
      const existing = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM customer_profiles WHERE id = $1`,
        [customerId],
      );
      if (existing.rows.length === 0) {
        throw new NotFoundError('CustomerProfile', customerId);
      }
      const res = await client.query(
        `UPDATE customer_profiles SET status = $2 WHERE id = $1 RETURNING *`,
        [customerId, dto.status],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'CUSTOMER_STATUS_UPDATED',
          resourceType: 'customer_profile',
          resourceId: customerId,
          correlationId: ctx.correlationId,
          beforeState: { status: existing.rows[0]!.status },
          afterState: { status: dto.status },
        },
        client,
      );
      return res.rows[0];
    });
  }

  async assertCustomerOwnsPatient(
    customerId: string,
    patientId: string,
    actor?: ActorPrincipal,
  ): Promise<string> {
    const res = await this.db.query<{ customer_id: string }>(
      `SELECT customer_id FROM patient_profiles WHERE id = $1`,
      [patientId],
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('PatientProfile', patientId);
    }
    const ownerCustomerId = res.rows[0]!.customer_id;
    if (ownerCustomerId !== customerId && !isVerifiedSuperAdmin(actor)) {
      throw new ForbiddenScopeError('Patient does not belong to the authenticated customer');
    }
    return ownerCustomerId;
  }
}
