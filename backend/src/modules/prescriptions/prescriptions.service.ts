import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Decimal from 'decimal.js';
import type { PoolClient } from 'pg';
import * as crypto from 'crypto';
import {
  isVerifiedSuperAdmin,
  type ActorPrincipal,
  type RequestContext,
} from '../../common/context/request-context';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PrescriptionRequiredError,
  ValidationDomainError,
} from '../../common/errors/domain.errors';
import { buildPaginatedResult, PaginationQueryDto } from '../../common/pagination/pagination.dto';
import type { AppConfig } from '../../config/app.config';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { OutboxService } from '../../infrastructure/outbox/outbox.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { AuditService } from '../audit/audit.service';
import { CustomersService } from '../customers/customers.service';
import {
  ListPrescriptionsQueryDto,
  ResubmitPrescriptionDto,
  ReviewPrescriptionDto,
  UploadPrescriptionDto,
} from './dto/prescriptions.dto';

@Injectable()
export class PrescriptionsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
    private readonly customers: CustomersService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly configService: ConfigService,
  ) {}

  async uploadPrescription(ctx: RequestContext, dto: UploadPrescriptionDto) {
    const customer = await this.customers.getOrEnsureCustomerProfile(ctx.actor);
    const patientOwnerCustomerId = await this.customers.assertCustomerOwnsPatient(
      customer.id,
      dto.patientId,
      ctx.actor,
    );
    const targetCustomerId = isVerifiedSuperAdmin(ctx.actor) ? patientOwnerCustomerId : customer.id;

    const fileBuffer = Buffer.from(dto.fileContentBase64, 'base64');
    const storageCfg = this.configService.get<AppConfig['storage']>('app.storage');
    const bucket = storageCfg?.buckets.prescriptions || 'caregrid-prescriptions-private';
    const ext =
      dto.mimeType === 'application/pdf'
        ? 'pdf'
        : dto.mimeType === 'image/png'
          ? 'png'
          : dto.mimeType === 'image/webp'
            ? 'webp'
            : 'jpg';
    const rxId = crypto.randomUUID();
    const rxNumber = `RX-${Date.now()}-${rxId.slice(0, 6).toUpperCase()}`;
    const objectKey = `${targetCustomerId}/${rxId}/${crypto.randomUUID()}.${ext}`;

    const stored = await this.storage.putPrivateObject({
      bucket,
      key: objectKey,
      content: fileBuffer,
      mimeType: dto.mimeType,
    });

    return this.db.withTransaction(async (client) => {
      const rxRes = await client.query(
        `INSERT INTO prescriptions (
           id, prescription_number, customer_id, patient_id, prescriber_name,
           prescriber_bmdc_no, facility_name, issued_date, valid_until, status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9::date, 'UPLOADED')
         RETURNING *`,
        [
          rxId,
          rxNumber,
          targetCustomerId,
          dto.patientId,
          dto.prescriberName ?? null,
          dto.prescriberBmdcNo ?? null,
          dto.facilityName ?? null,
          dto.issuedDate ?? null,
          dto.validUntil ?? null,
        ],
      );

      await client.query(
        `INSERT INTO prescription_documents (
           prescription_id, storage_bucket, storage_key, mime_type, file_size_bytes, sha256_checksum, uploaded_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          rxId,
          stored.bucket,
          stored.key,
          stored.mimeType,
          stored.sizeBytes,
          stored.sha256,
          ctx.actor.userId,
        ],
      );

      if (dto.items && dto.items.length > 0) {
        for (const item of dto.items) {
          await client.query(
            `INSERT INTO prescription_items (
               prescription_id, product_id, prescribed_name, dosage_instructions, prescribed_qty
             ) VALUES ($1, $2, $3, $4, $5)`,
            [
              rxId,
              item.productId ?? null,
              item.prescribedName,
              item.dosageInstructions ?? null,
              new Decimal(item.prescribedQty).toFixed(4),
            ],
          );
        }
      }

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PRESCRIPTION_UPLOADED',
          resourceType: 'prescription',
          resourceId: rxId,
          correlationId: ctx.correlationId,
          afterState: { prescriptionNumber: rxNumber, status: 'UPLOADED' },
        },
        client,
      );

      return rxRes.rows[0];
    });
  }

  async listMyPrescriptions(actor: ActorPrincipal, query: ListPrescriptionsQueryDto) {
    const offset = (query.page - 1) * query.limit;
    const params: unknown[] = [];
    const conditions: string[] = [];

    const canBrowseAll = isVerifiedSuperAdmin(actor) || actor.permissions.has('prescriptions:review');
    if (!canBrowseAll) {
      const customer = await this.customers.getOrEnsureCustomerProfile(actor);
      params.push(customer.id);
      conditions.push(`p.customer_id = $${params.length}`);
    }

    if (query.status) {
      params.push(query.status);
      conditions.push(`p.status = $${params.length}`);
    }

    if (query.search?.trim()) {
      params.push(`%${query.search.trim()}%`);
      conditions.push(
        `(p.prescription_number ILIKE $${params.length} OR p.prescriber_name ILIKE $${params.length} OR p.facility_name ILIKE $${params.length})`,
      );
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM prescriptions p ${where}`,
      params,
    );
    const rows = await this.db.query(
      `SELECT p.id, p.prescription_number, p.customer_id, p.patient_id, p.status,
              p.prescriber_name, p.prescriber_bmdc_no, p.facility_name,
              p.issued_date, p.valid_until, p.review_notes, p.rejection_reason, p.created_at
       FROM prescriptions p
       ${where}
       ORDER BY p.created_at DESC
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

  async withdrawPrescription(ctx: RequestContext, prescriptionId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const rxRes = await client.query<{
        id: string;
        customer_id: string;
        customer_user_id: string;
        status: string;
      }>(
        `SELECT p.id, p.customer_id, cp.user_id AS customer_user_id, p.status
         FROM prescriptions p
         JOIN customer_profiles cp ON cp.id = p.customer_id
         WHERE p.id = $1
         FOR UPDATE OF p`,
        [prescriptionId],
      );
      if (rxRes.rows.length === 0) {
        throw new NotFoundError('Prescription', prescriptionId);
      }
      const rx = rxRes.rows[0]!;
      if (rx.customer_user_id !== ctx.actor.userId && !isVerifiedSuperAdmin(ctx.actor)) {
        throw new ForbiddenError('Only the owning customer can withdraw this prescription');
      }
      if (!['UPLOADED', 'CLARIFICATION_REQUESTED'].includes(rx.status)) {
        throw new ConflictError(`Cannot withdraw prescription in status ${rx.status}`);
      }

      const updated = await client.query(
        `UPDATE prescriptions
         SET status = 'EXPIRED', rejection_reason = COALESCE(rejection_reason, 'Withdrawn by customer')
         WHERE id = $1
         RETURNING *`,
        [prescriptionId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PRESCRIPTION_WITHDRAWN',
          resourceType: 'prescription',
          resourceId: prescriptionId,
          correlationId: ctx.correlationId,
          beforeState: { status: rx.status },
          afterState: { status: 'EXPIRED' },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async resubmitPrescription(
    ctx: RequestContext,
    prescriptionId: string,
    dto: ResubmitPrescriptionDto,
  ) {
    let storedDoc: { bucket: string; key: string; mimeType: string; sizeBytes: number; sha256: string } | null =
      null;

    if (dto.fileContentBase64 && dto.mimeType) {
      const fileBuffer = Buffer.from(dto.fileContentBase64, 'base64');
      const storageCfg = this.configService.get<AppConfig['storage']>('app.storage');
      const bucket = storageCfg?.buckets.prescriptions || 'caregrid-prescriptions-private';
      const ext =
        dto.mimeType === 'application/pdf'
          ? 'pdf'
          : dto.mimeType === 'image/png'
            ? 'png'
            : dto.mimeType === 'image/webp'
              ? 'webp'
              : 'jpg';
      const objectKey = `resubmit/${prescriptionId}/${crypto.randomUUID()}.${ext}`;
      storedDoc = await this.storage.putPrivateObject({
        bucket,
        key: objectKey,
        content: fileBuffer,
        mimeType: dto.mimeType,
      });
    }

    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const rxRes = await client.query<{
        id: string;
        customer_user_id: string;
        status: string;
      }>(
        `SELECT p.id, cp.user_id AS customer_user_id, p.status
         FROM prescriptions p
         JOIN customer_profiles cp ON cp.id = p.customer_id
         WHERE p.id = $1
         FOR UPDATE OF p`,
        [prescriptionId],
      );
      if (rxRes.rows.length === 0) {
        throw new NotFoundError('Prescription', prescriptionId);
      }
      const rx = rxRes.rows[0]!;
      if (rx.customer_user_id !== ctx.actor.userId && !isVerifiedSuperAdmin(ctx.actor)) {
        throw new ForbiddenError('Only the owning customer can resubmit this prescription');
      }
      if (rx.status !== 'CLARIFICATION_REQUESTED') {
        throw new ConflictError(
          `Only CLARIFICATION_REQUESTED prescriptions can be resubmitted (current: ${rx.status})`,
        );
      }

      if (storedDoc) {
        await client.query(
          `INSERT INTO prescription_documents (
             prescription_id, storage_bucket, storage_key, mime_type, file_size_bytes, sha256_checksum, uploaded_by
           ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            prescriptionId,
            storedDoc.bucket,
            storedDoc.key,
            storedDoc.mimeType,
            storedDoc.sizeBytes,
            storedDoc.sha256,
            ctx.actor.userId,
          ],
        );
      }

      if (dto.items && dto.items.length > 0) {
        await client.query(`DELETE FROM prescription_items WHERE prescription_id = $1`, [
          prescriptionId,
        ]);
        for (const item of dto.items) {
          await client.query(
            `INSERT INTO prescription_items (
               prescription_id, product_id, prescribed_name, dosage_instructions, prescribed_qty
             ) VALUES ($1, $2, $3, $4, $5)`,
            [
              prescriptionId,
              item.productId ?? null,
              item.prescribedName,
              item.dosageInstructions ?? null,
              new Decimal(item.prescribedQty).toFixed(4),
            ],
          );
        }
      }

      const updated = await client.query(
        `UPDATE prescriptions
         SET status = 'UPLOADED',
             prescriber_name = COALESCE($2, prescriber_name),
             prescriber_bmdc_no = COALESCE($3, prescriber_bmdc_no),
             facility_name = COALESCE($4, facility_name),
             issued_date = COALESCE($5::date, issued_date),
             valid_until = COALESCE($6::date, valid_until),
             review_notes = COALESCE($7, review_notes),
             rejection_reason = NULL
         WHERE id = $1
         RETURNING *`,
        [
          prescriptionId,
          dto.prescriberName ?? null,
          dto.prescriberBmdcNo ?? null,
          dto.facilityName ?? null,
          dto.issuedDate ?? null,
          dto.validUntil ?? null,
          dto.notes ?? null,
        ],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PRESCRIPTION_RESUBMITTED',
          resourceType: 'prescription',
          resourceId: prescriptionId,
          correlationId: ctx.correlationId,
          beforeState: { status: rx.status },
          afterState: { status: 'UPLOADED', attachedNewDocument: Boolean(storedDoc) },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async getReviewQueue(query: PaginationQueryDto) {
    const offset = (query.page - 1) * query.limit;
    const countRes = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM prescriptions WHERE status IN ('UPLOADED', 'IN_REVIEW', 'CLARIFICATION_REQUESTED')`,
    );
    const rows = await this.db.query(
      `SELECT p.id, p.prescription_number, p.status, p.prescriber_name, p.facility_name,
              p.issued_date, p.valid_until, p.created_at
       FROM prescriptions p
       WHERE p.status IN ('UPLOADED', 'IN_REVIEW', 'CLARIFICATION_REQUESTED')
       ORDER BY p.created_at ASC
       LIMIT $1 OFFSET $2`,
      [query.limit, offset],
    );
    return buildPaginatedResult(
      rows.rows,
      Number(countRes.rows[0]?.count || 0),
      query.page,
      query.limit,
    );
  }

  async getPrescriptionById(ctx: RequestContext, prescriptionId: string) {
    const rx = await this.loadAndAuthorizePrescription(ctx.actor, prescriptionId);
    await this.db.query(
      `INSERT INTO prescription_access_audits (prescription_id, accessed_by, access_type, correlation_id)
       VALUES ($1, $2, 'VIEW_METADATA', $3)`,
      [prescriptionId, ctx.actor.userId, ctx.correlationId],
    );

    const items = await this.db.query(
      `SELECT * FROM prescription_items WHERE prescription_id = $1`,
      [prescriptionId],
    );
    const docs = await this.db.query(
      `SELECT id, mime_type, file_size_bytes, created_at FROM prescription_documents WHERE prescription_id = $1`,
      [prescriptionId],
    );
    return { ...rx, items: items.rows, documents: docs.rows };
  }

  async getSignedDocumentUrl(ctx: RequestContext, prescriptionId: string, documentId: string) {
    await this.loadAndAuthorizePrescription(ctx.actor, prescriptionId);

    const docRes = await this.db.query<{ storage_bucket: string; storage_key: string }>(
      `SELECT storage_bucket, storage_key
       FROM prescription_documents
       WHERE id = $1 AND prescription_id = $2`,
      [documentId, prescriptionId],
    );
    if (docRes.rows.length === 0) {
      throw new NotFoundError('PrescriptionDocument', documentId);
    }

    await this.db.query(
      `INSERT INTO prescription_access_audits (prescription_id, accessed_by, access_type, correlation_id)
       VALUES ($1, $2, 'SIGN_DOCUMENT_URL', $3)`,
      [prescriptionId, ctx.actor.userId, ctx.correlationId],
    );

    return this.storage.createSignedReadUrl({
      bucket: docRes.rows[0]!.storage_bucket,
      key: docRes.rows[0]!.storage_key,
      ttlSeconds: 300,
    });
  }

  async reviewPrescription(
    ctx: RequestContext,
    prescriptionId: string,
    dto: ReviewPrescriptionDto,
  ) {
    if (!isVerifiedSuperAdmin(ctx.actor) && !ctx.actor.permissions.has('prescriptions:review')) {
      throw new ForbiddenError('Only authorized pharmacists can review prescriptions');
    }
    if (dto.decision === 'REJECTED' && !dto.rejectionReason) {
      throw new ValidationDomainError('rejectionReason is required when rejecting a prescription');
    }

    return this.db.withTransaction(async (client) => {
      const rxRes = await client.query<{ id: string; status: string; customer_id: string }>(
        `SELECT id, status, customer_id FROM prescriptions WHERE id = $1 FOR UPDATE`,
        [prescriptionId],
      );
      if (rxRes.rows.length === 0) {
        throw new NotFoundError('Prescription', prescriptionId);
      }
      const rx = rxRes.rows[0]!;
      if (rx.status === 'DISPENSED' || rx.status === 'EXPIRED') {
        throw new ConflictError(`Cannot review prescription in status ${rx.status}`);
      }

      if (dto.verifiedItems && dto.verifiedItems.length > 0) {
        await client.query(`DELETE FROM prescription_items WHERE prescription_id = $1`, [
          prescriptionId,
        ]);
        for (const item of dto.verifiedItems) {
          await client.query(
            `INSERT INTO prescription_items (
               prescription_id, product_id, prescribed_name, dosage_instructions, prescribed_qty
             ) VALUES ($1, $2, $3, $4, $5)`,
            [
              prescriptionId,
              item.productId ?? null,
              item.prescribedName,
              item.dosageInstructions ?? null,
              new Decimal(item.prescribedQty).toFixed(4),
            ],
          );
        }
      }

      const updated = await client.query(
        `UPDATE prescriptions
         SET status = $2,
             valid_until = COALESCE($3::date, valid_until),
             reviewed_by_pharmacist_id = $4,
             reviewed_at = NOW(),
             review_notes = $5,
             rejection_reason = $6
         WHERE id = $1
         RETURNING *`,
        [
          prescriptionId,
          dto.decision,
          dto.validUntil ?? null,
          ctx.actor.userId,
          dto.reviewNotes ?? null,
          dto.rejectionReason ?? null,
        ],
      );

      await client.query(
        `INSERT INTO prescription_access_audits (prescription_id, accessed_by, access_type, correlation_id)
         VALUES ($1, $2, 'REVIEW', $3)`,
        [prescriptionId, ctx.actor.userId, ctx.correlationId],
      );

      if (dto.decision === 'APPROVED') {
        await this.outbox.enqueue(client, {
          eventType: 'PrescriptionApproved',
          aggregateType: 'prescription',
          aggregateId: prescriptionId,
          correlationId: ctx.correlationId,
          payload: { prescriptionId, pharmacistUserId: ctx.actor.userId },
        });
      }

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PRESCRIPTION_REVIEWED',
          resourceType: 'prescription',
          resourceId: prescriptionId,
          correlationId: ctx.correlationId,
          afterState: { decision: dto.decision },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async validateAndRecordDispensing(
    client: PoolClient,
    actor: ActorPrincipal,
    prescriptionId: string,
    customerId: string,
    items: Array<{ productId: string; quantity: string }>,
  ): Promise<void> {
    const rxRes = await client.query<{
      id: string;
      customer_id: string;
      status: string;
      valid_until: string | null;
    }>(
      `SELECT id, customer_id, status, valid_until::text
       FROM prescriptions WHERE id = $1 FOR UPDATE`,
      [prescriptionId],
    );

    if (rxRes.rows.length === 0) {
      throw new NotFoundError('Prescription', prescriptionId);
    }
    const rx = rxRes.rows[0]!;
    if (rx.customer_id !== customerId && !isVerifiedSuperAdmin(actor)) {
      throw new ForbiddenError('Prescription does not belong to this customer');
    }
    if (rx.status !== 'APPROVED') {
      throw new PrescriptionRequiredError(
        `Prescription status is ${rx.status}; pharmacist approval is required`,
      );
    }
    if (rx.valid_until && new Date(rx.valid_until) < new Date()) {
      throw new PrescriptionRequiredError('Prescription has expired');
    }

    for (const item of items) {
      const rxItemRes = await client.query<{
        id: string;
        prescribed_qty: string;
        dispensed_qty: string;
      }>(
        `SELECT id, prescribed_qty::text, dispensed_qty::text
         FROM prescription_items
         WHERE prescription_id = $1 AND product_id = $2
         FOR UPDATE`,
        [prescriptionId, item.productId],
      );

      if (rxItemRes.rows.length > 0) {
        const rxItem = rxItemRes.rows[0]!;
        const remaining = new Decimal(rxItem.prescribed_qty).minus(rxItem.dispensed_qty);
        if (new Decimal(item.quantity).greaterThan(remaining)) {
          throw new PrescriptionRequiredError(
            `Requested quantity (${item.quantity}) exceeds remaining prescribed quantity (${remaining.toFixed(4)})`,
          );
        }
        await client.query(
          `UPDATE prescription_items SET dispensed_qty = dispensed_qty + $2 WHERE id = $1`,
          [rxItem.id, new Decimal(item.quantity).toFixed(4)],
        );
      }
    }

    await client.query(
      `INSERT INTO prescription_access_audits (prescription_id, accessed_by, access_type)
       VALUES ($1, $2, 'DISPENSE')`,
      [prescriptionId, actor.userId],
    );
  }

  private async loadAndAuthorizePrescription(actor: ActorPrincipal, prescriptionId: string) {
    const res = await this.db.query<{
      id: string;
      customer_id: string;
      customer_user_id: string;
      status: string;
    }>(
      `SELECT p.*, cp.user_id AS customer_user_id
       FROM prescriptions p
       JOIN customer_profiles cp ON cp.id = p.customer_id
       WHERE p.id = $1`,
      [prescriptionId],
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Prescription', prescriptionId);
    }
    const rx = res.rows[0]!;
    const isOwner = rx.customer_user_id === actor.userId;
    const isAuthorizedPharmacist = actor.permissions.has('prescriptions:review');
    const isSuperAdmin = isVerifiedSuperAdmin(actor);

    // Warehouse staff, riders, and partner pharmacy users are explicitly denied
    if (!isOwner && !isAuthorizedPharmacist && !isSuperAdmin) {
      throw new ForbiddenError('Unauthorized access to private prescription records');
    }
    return rx;
  }
}
