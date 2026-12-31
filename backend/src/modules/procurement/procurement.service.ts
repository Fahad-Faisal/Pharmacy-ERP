import { Injectable } from '@nestjs/common';
import Decimal from 'decimal.js';
import { hasLocationScope, isVerifiedSuperAdmin, RequestContext } from '../../common/context/request-context';
import {
  ConflictError,
  ForbiddenScopeError,
  NotFoundError,
  ValidationDomainError,
} from '../../common/errors/domain.errors';
import { Money, sumMoney } from '../../common/money/money';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { OutboxService } from '../../infrastructure/outbox/outbox.service';
import { AuditService } from '../audit/audit.service';
import { InventoryService } from '../inventory/inventory.service';
import {
  CreateGrnDto,
  CreatePurchaseOrderDto,
  CreatePurchaseRequisitionDto,
  CreateSupplierContactDto,
  CreateSupplierDto,
  CreateSupplierInvoiceDto,
  CreateSupplierProductDto,
  CreateSupplierReturnDto,
  RecordSupplierInvoicePaymentDto,
  RejectPurchaseOrderDto,
  UpdatePurchaseOrderDto,
  UpdateSupplierDto,
} from './dto/procurement.dto';

@Injectable()
export class ProcurementService {
  constructor(
    private readonly db: DatabaseService,
    private readonly inventory: InventoryService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
  ) {}

  async createSupplier(ctx: RequestContext, dto: CreateSupplierDto) {
    const res = await this.db.query(
      `INSERT INTO suppliers (code, name, supplier_type, payment_terms_days, address)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [dto.code, dto.name, dto.supplierType, dto.paymentTermsDays ?? 30, dto.address ?? null],
    );
    await this.audit.record({
      actor: ctx.actor,
      action: 'SUPPLIER_CREATED',
      resourceType: 'supplier',
      resourceId: res.rows[0]!.id as string,
      correlationId: ctx.correlationId,
      afterState: { code: dto.code, name: dto.name },
    });
    return res.rows[0];
  }

  async listSuppliers() {
    const res = await this.db.query(`SELECT * FROM suppliers ORDER BY name ASC`);
    return res.rows;
  }

  async updateSupplier(ctx: RequestContext, supplierId: string, dto: UpdateSupplierDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{
        id: string;
        name: string;
        supplier_type: string;
        payment_terms_days: number;
        tax_id: string | null;
        address: string | null;
        status: string;
      }>(`SELECT * FROM suppliers WHERE id = $1 FOR UPDATE`, [supplierId]);
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('Supplier', supplierId);
      }
      const existing = existingRes.rows[0]!;

      const updated = await client.query(
        `UPDATE suppliers
         SET name = COALESCE($2, name),
             supplier_type = COALESCE($3, supplier_type),
             payment_terms_days = COALESCE($4, payment_terms_days),
             tax_id = COALESCE($5, tax_id),
             address = COALESCE($6, address),
             status = COALESCE($7, status),
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          supplierId,
          dto.name ?? null,
          dto.supplierType ?? null,
          dto.paymentTermsDays ?? null,
          dto.taxId ?? null,
          dto.address ?? null,
          dto.status ?? null,
        ],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'SUPPLIER_UPDATED',
          resourceType: 'supplier',
          resourceId: supplierId,
          correlationId: ctx.correlationId,
          beforeState: {
            name: existing.name,
            supplierType: existing.supplier_type,
            paymentTermsDays: existing.payment_terms_days,
            status: existing.status,
          },
          afterState: {
            name: updated.rows[0]!.name,
            supplierType: updated.rows[0]!.supplier_type,
            paymentTermsDays: updated.rows[0]!.payment_terms_days,
            status: updated.rows[0]!.status,
          },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async deactivateSupplier(ctx: RequestContext, supplierId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const existingRes = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM suppliers WHERE id = $1 FOR UPDATE`,
        [supplierId],
      );
      if (existingRes.rows.length === 0) {
        throw new NotFoundError('Supplier', supplierId);
      }
      const existing = existingRes.rows[0]!;
      if (existing.status === 'INACTIVE') {
        throw new ConflictError(`Supplier ${supplierId} is already inactive`);
      }

      const openPoRes = await client.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM purchase_orders
         WHERE supplier_id = $1
           AND status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'PARTIALLY_RECEIVED')`,
        [supplierId],
      );
      if (Number(openPoRes.rows[0]?.cnt || 0) > 0) {
        throw new ConflictError(
          `Cannot deactivate supplier ${supplierId} while active purchase orders exist`,
        );
      }

      const updated = await client.query(
        `UPDATE suppliers
         SET status = 'INACTIVE', updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [supplierId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'SUPPLIER_DEACTIVATED',
          resourceType: 'supplier',
          resourceId: supplierId,
          correlationId: ctx.correlationId,
          beforeState: { status: existing.status },
          afterState: { status: 'INACTIVE' },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async updatePurchaseOrder(ctx: RequestContext, poId: string, dto: UpdatePurchaseOrderDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const poRes = await client.query<{
        id: string;
        status: string;
        destination_location_id: string;
        ownership_type: string;
        expected_delivery_date: string | null;
        total_amount: string;
        location_org_id: string;
      }>(
        `SELECT po.id, po.status, po.destination_location_id, po.ownership_type,
                po.expected_delivery_date, po.total_amount::text, l.organization_id AS location_org_id
         FROM purchase_orders po
         JOIN locations l ON l.id = po.destination_location_id
         WHERE po.id = $1
         FOR UPDATE OF po`,
        [poId],
      );
      if (poRes.rows.length === 0) {
        throw new NotFoundError('PurchaseOrder', poId);
      }
      const po = poRes.rows[0]!;
      if (!hasLocationScope(ctx.actor, po.destination_location_id, po.location_org_id)) {
        throw new ForbiddenScopeError();
      }
      if (po.status !== 'DRAFT' && po.status !== 'PENDING_APPROVAL') {
        throw new ConflictError(`Cannot update purchase order in status ${po.status}`);
      }

      let nextTotalAmount = po.total_amount;
      if (dto.lines && dto.lines.length > 0) {
        const lineTotals = dto.lines.map((l) =>
          Money.of(l.unitCost).multiply(l.orderedQty).roundMoney(),
        );
        nextTotalAmount = sumMoney(lineTotals).toFixed2();

        await client.query(`DELETE FROM purchase_order_lines WHERE purchase_order_id = $1`, [poId]);
        for (let i = 0; i < dto.lines.length; i++) {
          const line = dto.lines[i]!;
          await client.query(
            `INSERT INTO purchase_order_lines (
               purchase_order_id, product_id, ordered_qty, unit_cost, line_total
             ) VALUES ($1, $2, $3, $4, $5)`,
            [
              poId,
              line.productId,
              new Decimal(line.orderedQty).toFixed(4),
              Money.of(line.unitCost).toFixed4(),
              lineTotals[i]!.toFixed2(),
            ],
          );
        }
      }

      const updated = await client.query(
        `UPDATE purchase_orders
         SET ownership_type = COALESCE($2, ownership_type),
             expected_delivery_date = COALESCE($3::date, expected_delivery_date),
             total_amount = $4,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [poId, dto.ownershipType ?? null, dto.expectedDeliveryDate ?? null, nextTotalAmount],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PURCHASE_ORDER_UPDATED',
          resourceType: 'purchase_order',
          resourceId: poId,
          locationId: po.destination_location_id,
          correlationId: ctx.correlationId,
          beforeState: {
            ownershipType: po.ownership_type,
            expectedDeliveryDate: po.expected_delivery_date,
            totalAmount: po.total_amount,
          },
          afterState: {
            ownershipType: updated.rows[0]!.ownership_type,
            expectedDeliveryDate: updated.rows[0]!.expected_delivery_date,
            totalAmount: nextTotalAmount,
          },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async cancelPurchaseOrder(ctx: RequestContext, poId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const poRes = await client.query<{
        id: string;
        status: string;
        destination_location_id: string;
        location_org_id: string;
      }>(
        `SELECT po.id, po.status, po.destination_location_id, l.organization_id AS location_org_id
         FROM purchase_orders po
         JOIN locations l ON l.id = po.destination_location_id
         WHERE po.id = $1
         FOR UPDATE OF po`,
        [poId],
      );
      if (poRes.rows.length === 0) {
        throw new NotFoundError('PurchaseOrder', poId);
      }
      const po = poRes.rows[0]!;
      if (!hasLocationScope(ctx.actor, po.destination_location_id, po.location_org_id)) {
        throw new ForbiddenScopeError();
      }
      if (!['DRAFT', 'PENDING_APPROVAL', 'APPROVED'].includes(po.status)) {
        throw new ConflictError(`Cannot cancel purchase order in status ${po.status}`);
      }

      const grnRes = await client.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM goods_receipt_notes WHERE purchase_order_id = $1`,
        [poId],
      );
      if (Number(grnRes.rows[0]?.cnt || 0) > 0) {
        throw new ConflictError(
          `Cannot cancel purchase order ${poId} because goods receipt notes already exist`,
        );
      }

      const updated = await client.query(
        `UPDATE purchase_orders
         SET status = 'CANCELLED', updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [poId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PURCHASE_ORDER_CANCELLED',
          resourceType: 'purchase_order',
          resourceId: poId,
          locationId: po.destination_location_id,
          correlationId: ctx.correlationId,
          beforeState: { status: po.status },
          afterState: { status: 'CANCELLED' },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async createPurchaseOrder(ctx: RequestContext, dto: CreatePurchaseOrderDto) {
    const locRes = await this.db.query<{ organization_id: string }>(
      `SELECT organization_id FROM locations WHERE id = $1`,
      [dto.destinationLocationId],
    );
    if (locRes.rows.length === 0) {
      throw new NotFoundError('Location', dto.destinationLocationId);
    }
    if (!hasLocationScope(ctx.actor, dto.destinationLocationId, locRes.rows[0]!.organization_id)) {
      throw new ForbiddenScopeError();
    }

    return this.db.withTransaction(async (client) => {
      const lineTotals = dto.lines.map((l) =>
        Money.of(l.unitCost).multiply(l.orderedQty).roundMoney(),
      );
      const totalAmount = sumMoney(lineTotals).toFixed2();
      const poNumber = `PO-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

      const poRes = await client.query<{ id: string }>(
        `INSERT INTO purchase_orders (
           po_number, supplier_id, destination_location_id, owner_organization_id,
           ownership_type, status, total_amount, expected_delivery_date, created_by
         ) VALUES ($1, $2, $3, $4, $5, 'PENDING_APPROVAL', $6, $7, $8)
         RETURNING id`,
        [
          poNumber,
          dto.supplierId,
          dto.destinationLocationId,
          dto.ownerOrganizationId,
          dto.ownershipType ?? 'COMPANY_OWNED',
          totalAmount,
          dto.expectedDeliveryDate ?? null,
          ctx.actor.userId,
        ],
      );
      const poId = poRes.rows[0]!.id;

      for (let i = 0; i < dto.lines.length; i++) {
        const line = dto.lines[i]!;
        await client.query(
          `INSERT INTO purchase_order_lines (
             purchase_order_id, product_id, ordered_qty, unit_cost, line_total
           ) VALUES ($1, $2, $3, $4, $5)`,
          [
            poId,
            line.productId,
            new Decimal(line.orderedQty).toFixed(4),
            Money.of(line.unitCost).toFixed4(),
            lineTotals[i]!.toFixed2(),
          ],
        );
      }

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PURCHASE_ORDER_CREATED',
          resourceType: 'purchase_order',
          resourceId: poId,
          locationId: dto.destinationLocationId,
          correlationId: ctx.correlationId,
          afterState: { poNumber, totalAmount },
        },
        client,
      );

      return { id: poId, poNumber, status: 'PENDING_APPROVAL', totalAmount };
    });
  }

  async approvePurchaseOrder(ctx: RequestContext, poId: string) {
    return this.db.withTransaction(async (client) => {
      const poRes = await client.query<{
        id: string;
        status: string;
        destination_location_id: string;
      }>(
        `SELECT id, status, destination_location_id FROM purchase_orders WHERE id = $1 FOR UPDATE`,
        [poId],
      );
      if (poRes.rows.length === 0) {
        throw new NotFoundError('PurchaseOrder', poId);
      }
      if (poRes.rows[0]!.status !== 'PENDING_APPROVAL' && poRes.rows[0]!.status !== 'DRAFT') {
        throw new ConflictError(`PO ${poId} is already ${poRes.rows[0]!.status}`);
      }

      const updated = await client.query(
        `UPDATE purchase_orders
         SET status = 'APPROVED', approved_by = $2, approved_at = NOW()
         WHERE id = $1 RETURNING *`,
        [poId, ctx.actor.userId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PURCHASE_ORDER_APPROVED',
          resourceType: 'purchase_order',
          resourceId: poId,
          locationId: poRes.rows[0]!.destination_location_id,
          correlationId: ctx.correlationId,
        },
        client,
      );

      return updated.rows[0];
    });
  }

  /**
   * Posts a Goods Receipt Note against an approved Purchase Order.
   * Atomically creates batches, updates inventory balances, writes stock ledger entries,
   * updates PO line received quantities, and emits GoodsReceived outbox event.
   */
  async receiveGoods(ctx: RequestContext, dto: CreateGrnDto) {
    return this.db.withTransaction(async (client) => {
      const poRes = await client.query<{
        id: string;
        po_number: string;
        supplier_id: string;
        destination_location_id: string;
        owner_organization_id: string;
        ownership_type: 'COMPANY_OWNED' | 'PARTNER_CONSIGNMENT';
        status: string;
      }>(`SELECT * FROM purchase_orders WHERE id = $1 FOR UPDATE`, [dto.purchaseOrderId]);

      if (poRes.rows.length === 0) {
        throw new NotFoundError('PurchaseOrder', dto.purchaseOrderId);
      }
      const po = poRes.rows[0]!;
      if (po.status !== 'APPROVED' && po.status !== 'PARTIALLY_RECEIVED') {
        throw new ConflictError(`Cannot receive goods for PO in status ${po.status}`);
      }

      const grnNumber = `GRN-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const grnRes = await client.query<{ id: string }>(
        `INSERT INTO goods_receipt_notes (
           grn_number, purchase_order_id, location_id, supplier_id, status, received_by, inspected_by, notes
         ) VALUES ($1, $2, $3, $4, 'POSTED', $5, $5, $6) RETURNING id`,
        [
          grnNumber,
          po.id,
          po.destination_location_id,
          po.supplier_id,
          ctx.actor.userId,
          dto.notes ?? null,
        ],
      );
      const grnId = grnRes.rows[0]!.id;

      let totalAcceptedValue = Money.zero('BDT');

      for (const lineInput of dto.lines) {
        const rec = new Decimal(lineInput.receivedQty);
        const acc = new Decimal(lineInput.acceptedQty);
        const rej = new Decimal(lineInput.rejectedQty);
        if (!acc.plus(rej).equals(rec)) {
          throw new ValidationDomainError('acceptedQty + rejectedQty must equal receivedQty');
        }

        const poLineRes = await client.query<{
          id: string;
          product_id: string;
          ordered_qty: string;
          received_qty: string;
          unit_cost: string;
        }>(
          `SELECT id, product_id, ordered_qty::text, received_qty::text, unit_cost::text
           FROM purchase_order_lines
           WHERE id = $1 AND purchase_order_id = $2
           FOR UPDATE`,
          [lineInput.poLineId, po.id],
        );

        if (poLineRes.rows.length === 0) {
          throw new NotFoundError('PurchaseOrderLine', lineInput.poLineId);
        }
        const poLine = poLineRes.rows[0]!;
        const remainingAllowed = new Decimal(poLine.ordered_qty).minus(poLine.received_qty);
        if (acc.greaterThan(remainingAllowed)) {
          throw new ValidationDomainError(
            `Accepted quantity (${acc.toFixed(4)}) exceeds remaining PO quantity (${remainingAllowed.toFixed(4)})`,
          );
        }

        let batchId: string | null = null;
        if (acc.greaterThan(0) && lineInput.qualityStatus === 'PASSED') {
          const stockResult = await this.inventory.receiveStock(
            ctx,
            {
              locationId: po.destination_location_id,
              productId: poLine.product_id,
              batchNumber: lineInput.batchNumber,
              expiryDate: lineInput.expiryDate,
              unitCost: poLine.unit_cost,
              quantity: acc.toFixed(4),
              ownerOrganizationId: po.owner_organization_id,
              ownershipType: po.ownership_type,
              referenceType: 'GOODS_RECEIPT_NOTE',
              referenceId: grnId,
              reason: `GRN ${grnNumber} against PO ${po.po_number}`,
            },
            client,
          );
          batchId = stockResult.batchId;
          totalAcceptedValue = totalAcceptedValue.add(
            Money.of(poLine.unit_cost).multiply(acc).roundMoney(),
          );
        }

        await client.query(
          `INSERT INTO goods_receipt_lines (
             grn_id, po_line_id, product_id, batch_number, expiry_date,
             received_qty, accepted_qty, rejected_qty, unit_cost, quality_status, batch_id
           ) VALUES ($1, $2, $3, $4, $5::date, $6, $7, $8, $9, $10, $11)`,
          [
            grnId,
            poLine.id,
            poLine.product_id,
            lineInput.batchNumber,
            lineInput.expiryDate,
            rec.toFixed(4),
            acc.toFixed(4),
            rej.toFixed(4),
            poLine.unit_cost,
            lineInput.qualityStatus,
            batchId,
          ],
        );

        await client.query(
          `UPDATE purchase_order_lines
           SET received_qty = received_qty + $2
           WHERE id = $1`,
          [poLine.id, acc.toFixed(4)],
        );
      }

      const checkAll = await client.query<{ open_lines: string }>(
        `SELECT COUNT(*)::text AS open_lines
         FROM purchase_order_lines
         WHERE purchase_order_id = $1 AND received_qty < ordered_qty`,
        [po.id],
      );
      const nextPoStatus =
        Number(checkAll.rows[0]?.open_lines || 0) === 0 ? 'RECEIVED' : 'PARTIALLY_RECEIVED';

      await client.query(`UPDATE purchase_orders SET status = $2 WHERE id = $1`, [
        po.id,
        nextPoStatus,
      ]);

      await this.outbox.enqueue(client, {
        eventType: 'GoodsReceived',
        aggregateType: 'goods_receipt_note',
        aggregateId: grnId,
        correlationId: ctx.correlationId,
        payload: {
          grnId,
          grnNumber,
          purchaseOrderId: po.id,
          ownerOrganizationId: po.owner_organization_id,
          ownershipType: po.ownership_type,
          totalAcceptedValue: totalAcceptedValue.toFixed2(),
          currency: 'BDT',
        },
      });

      return {
        grnId,
        grnNumber,
        purchaseOrderStatus: nextPoStatus,
        totalAcceptedValue: totalAcceptedValue.toFixed2(),
      };
    });
  }

  async listPurchaseOrders() {
    const res = await this.db.query(
      `SELECT po.id, po.po_number, po.supplier_id, s.name AS supplier_name,
              po.destination_location_id, po.owner_organization_id, po.ownership_type,
              po.status, po.currency, po.total_amount::text, po.expected_delivery_date, po.created_at
       FROM purchase_orders po
       LEFT JOIN suppliers s ON s.id = po.supplier_id
       ORDER BY po.created_at DESC
       LIMIT 100`,
    );
    return res.rows;
  }

  async listGrns() {
    const res = await this.db.query(
      `SELECT g.id, g.grn_number, g.purchase_order_id, po.po_number,
              g.location_id, g.supplier_id, s.name AS supplier_name,
              g.status, g.received_at, g.created_at
       FROM goods_receipt_notes g
       LEFT JOIN purchase_orders po ON po.id = g.purchase_order_id
       LEFT JOIN suppliers s ON s.id = g.supplier_id
       ORDER BY g.created_at DESC
       LIMIT 100`,
    );
    return res.rows;
  }

  async listSupplierInvoices() {
    const res = await this.db.query(
      `SELECT si.id, si.invoice_number, si.supplier_id, s.name AS supplier_name,
              si.purchase_order_id, si.grn_id, si.total_amount::text, si.paid_amount::text,
              si.currency, si.status, si.due_date, si.created_at
       FROM supplier_invoices si
       LEFT JOIN suppliers s ON s.id = si.supplier_id
       ORDER BY si.created_at DESC
       LIMIT 100`,
    );
    return res.rows;
  }

  async createSupplierInvoice(ctx: RequestContext, dto: CreateSupplierInvoiceDto) {
    const amount = Money.of(dto.totalAmount).roundMoney().toFixed2();
    const res = await this.db.query(
      `INSERT INTO supplier_invoices (
         invoice_number, supplier_id, purchase_order_id, grn_id, total_amount, due_date
       ) VALUES ($1, $2, $3, $4, $5, $6::date) RETURNING *`,
      [
        dto.invoiceNumber,
        dto.supplierId,
        dto.purchaseOrderId,
        dto.grnId ?? null,
        amount,
        dto.dueDate,
      ],
    );
    await this.audit.record({
      actor: ctx.actor,
      action: 'SUPPLIER_INVOICE_RECORDED',
      resourceType: 'supplier_invoice',
      resourceId: res.rows[0]!.id as string,
      correlationId: ctx.correlationId,
      afterState: { invoiceNumber: dto.invoiceNumber, totalAmount: amount },
    });
    return res.rows[0];
  }

  async getPurchaseOrder(poId: string) {
    const poRes = await this.db.query(
      `SELECT po.*, s.name AS supplier_name, l.name AS destination_location_name
       FROM purchase_orders po
       LEFT JOIN suppliers s ON s.id = po.supplier_id
       LEFT JOIN locations l ON l.id = po.destination_location_id
       WHERE po.id = $1`,
      [poId],
    );
    if (poRes.rows.length === 0) throw new NotFoundError('PurchaseOrder', poId);
    const linesRes = await this.db.query(
      `SELECT pol.*, cp.sku, cp.brand_name
       FROM purchase_order_lines pol
       JOIN catalog_products cp ON cp.id = pol.product_id
       WHERE pol.purchase_order_id = $1
       ORDER BY pol.id ASC`,
      [poId],
    );
    return { ...poRes.rows[0], lines: linesRes.rows };
  }

  async rejectPurchaseOrder(ctx: RequestContext, poId: string, dto: RejectPurchaseOrderDto) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const poRes = await client.query<{
        id: string;
        status: string;
        destination_location_id: string;
      }>(`SELECT id, status, destination_location_id FROM purchase_orders WHERE id = $1 FOR UPDATE`, [
        poId,
      ]);
      if (poRes.rows.length === 0) throw new NotFoundError('PurchaseOrder', poId);
      const po = poRes.rows[0]!;
      if (!['DRAFT', 'PENDING_APPROVAL'].includes(po.status)) {
        throw new ConflictError(`Cannot reject purchase order in status ${po.status}`);
      }

      const updated = await client.query(
        `UPDATE purchase_orders SET status = 'CANCELLED', updated_at = NOW() WHERE id = $1 RETURNING *`,
        [poId],
      );

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PURCHASE_ORDER_REJECTED',
          resourceType: 'purchase_order',
          resourceId: poId,
          locationId: po.destination_location_id,
          correlationId: ctx.correlationId,
          beforeState: { status: po.status },
          afterState: { status: 'CANCELLED', reason: dto.reason ?? null },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async getGrn(grnId: string) {
    const grnRes = await this.db.query(
      `SELECT g.*, po.po_number, s.name AS supplier_name, l.name AS location_name
       FROM goods_receipt_notes g
       LEFT JOIN purchase_orders po ON po.id = g.purchase_order_id
       LEFT JOIN suppliers s ON s.id = g.supplier_id
       LEFT JOIN locations l ON l.id = g.location_id
       WHERE g.id = $1`,
      [grnId],
    );
    if (grnRes.rows.length === 0) throw new NotFoundError('GoodsReceiptNote', grnId);
    const linesRes = await this.db.query(
      `SELECT grl.*, cp.sku, cp.brand_name
       FROM goods_receipt_lines grl
       JOIN catalog_products cp ON cp.id = grl.product_id
       WHERE grl.grn_id = $1
       ORDER BY grl.id ASC`,
      [grnId],
    );
    return { ...grnRes.rows[0], lines: linesRes.rows };
  }

  async recordSupplierInvoicePayment(
    ctx: RequestContext,
    invoiceId: string,
    dto: RecordSupplierInvoicePaymentDto,
  ) {
    const payAmt = Money.of(dto.amount).roundMoney();
    if (payAmt.toDecimal().lessThanOrEqualTo(0)) {
      throw new ValidationDomainError('Payment amount must be positive');
    }

    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const invRes = await client.query<{
        id: string;
        invoice_number: string;
        supplier_id: string;
        total_amount: string;
        paid_amount: string;
        status: string;
      }>(
        `SELECT id, invoice_number, supplier_id, total_amount::text, paid_amount::text, status
         FROM supplier_invoices WHERE id = $1 FOR UPDATE`,
        [invoiceId],
      );
      if (invRes.rows.length === 0) throw new NotFoundError('SupplierInvoice', invoiceId);
      const inv = invRes.rows[0]!;
      if (inv.status === 'PAID' || inv.status === 'CANCELLED') {
        throw new ConflictError(`Supplier invoice ${invoiceId} is already ${inv.status}`);
      }

      const total = Money.of(inv.total_amount);
      const currentPaid = Money.of(inv.paid_amount);
      const nextPaid = currentPaid.add(payAmt).roundMoney();
      if (nextPaid.toDecimal().greaterThan(total.toDecimal())) {
        throw new ValidationDomainError(
          `Payment (${payAmt.toFixed2()}) exceeds remaining balance (${total.subtract(currentPaid).toFixed2()})`,
        );
      }

      const nextStatus = nextPaid.toDecimal().equals(total.toDecimal()) ? 'PAID' : 'PARTIALLY_PAID';

      const updated = await client.query(
        `UPDATE supplier_invoices
         SET paid_amount = $2, status = $3
         WHERE id = $1
         RETURNING *`,
        [invoiceId, nextPaid.toFixed2(), nextStatus],
      );

      await this.outbox.enqueue(client, {
        eventType: 'SupplierInvoicePaid',
        aggregateType: 'supplier_invoice',
        aggregateId: invoiceId,
        correlationId: ctx.correlationId,
        payload: {
          invoiceId,
          invoiceNumber: inv.invoice_number,
          supplierId: inv.supplier_id,
          paymentAmount: payAmt.toFixed2(),
          totalPaidAmount: nextPaid.toFixed2(),
          totalAmount: total.toFixed2(),
          status: nextStatus,
          paymentReference: dto.paymentReference ?? null,
          currency: 'BDT',
        },
      });

      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'SUPPLIER_INVOICE_PAYMENT_RECORDED',
          resourceType: 'supplier_invoice',
          resourceId: invoiceId,
          correlationId: ctx.correlationId,
          beforeState: { paidAmount: inv.paid_amount, status: inv.status },
          afterState: {
            paidAmount: nextPaid.toFixed2(),
            status: nextStatus,
            paymentAmount: payAmt.toFixed2(),
            paymentReference: dto.paymentReference ?? null,
          },
        },
        client,
      );

      return updated.rows[0];
    });
  }

  async listSupplierContacts(supplierId: string) {
    const res = await this.db.query(
      `SELECT * FROM supplier_contacts WHERE supplier_id = $1 ORDER BY is_primary DESC, name ASC`,
      [supplierId],
    );
    return res.rows;
  }

  async addSupplierContact(
    ctx: RequestContext,
    supplierId: string,
    dto: CreateSupplierContactDto,
  ) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const sup = await client.query(`SELECT id FROM suppliers WHERE id = $1`, [supplierId]);
      if (sup.rows.length === 0) throw new NotFoundError('Supplier', supplierId);
      const res = await client.query(
        `INSERT INTO supplier_contacts (supplier_id, name, email, phone, role_title, is_primary)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [
          supplierId,
          dto.name,
          dto.email ?? null,
          dto.phone ?? null,
          dto.roleTitle ?? null,
          dto.isPrimary ?? false,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'SUPPLIER_CONTACT_ADDED',
          resourceType: 'supplier_contact',
          resourceId: res.rows[0]!.id as string,
          correlationId: ctx.correlationId,
          afterState: { supplierId, name: dto.name },
        },
        client,
      );
      return res.rows[0];
    });
  }

  async removeSupplierContact(ctx: RequestContext, supplierId: string, contactId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const res = await client.query(
        `DELETE FROM supplier_contacts WHERE id = $1 AND supplier_id = $2 RETURNING id`,
        [contactId, supplierId],
      );
      if (res.rows.length === 0) throw new NotFoundError('SupplierContact', contactId);
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'SUPPLIER_CONTACT_REMOVED',
          resourceType: 'supplier_contact',
          resourceId: contactId,
          correlationId: ctx.correlationId,
        },
        client,
      );
      return { id: contactId, deleted: true };
    });
  }

  async listSupplierProducts(supplierId: string) {
    const res = await this.db.query(
      `SELECT sp.*, cp.sku, cp.brand_name
       FROM supplier_products sp
       JOIN catalog_products cp ON cp.id = sp.product_id
       WHERE sp.supplier_id = $1
       ORDER BY cp.brand_name ASC`,
      [supplierId],
    );
    return res.rows;
  }

  async addSupplierProduct(
    ctx: RequestContext,
    supplierId: string,
    dto: CreateSupplierProductDto,
  ) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const sup = await client.query(`SELECT id FROM suppliers WHERE id = $1`, [supplierId]);
      if (sup.rows.length === 0) throw new NotFoundError('Supplier', supplierId);
      const res = await client.query(
        `INSERT INTO supplier_products (
           supplier_id, product_id, supplier_sku, agreed_unit_cost, lead_time_days, min_order_qty, is_active
         ) VALUES ($1, $2, $3, $4, $5, $6, TRUE)
         ON CONFLICT (supplier_id, product_id) DO UPDATE
         SET supplier_sku = EXCLUDED.supplier_sku,
             agreed_unit_cost = EXCLUDED.agreed_unit_cost,
             lead_time_days = EXCLUDED.lead_time_days,
             min_order_qty = EXCLUDED.min_order_qty,
             is_active = TRUE
         RETURNING *`,
        [
          supplierId,
          dto.productId,
          dto.supplierSku ?? null,
          Money.of(dto.agreedUnitCost).toFixed4(),
          dto.leadTimeDays ?? 2,
          new Decimal(dto.minOrderQty ?? '1').toFixed(4),
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'SUPPLIER_PRODUCT_UPSERTED',
          resourceType: 'supplier_product',
          resourceId: res.rows[0]!.id as string,
          correlationId: ctx.correlationId,
          afterState: { supplierId, productId: dto.productId, agreedUnitCost: dto.agreedUnitCost },
        },
        client,
      );
      return res.rows[0];
    });
  }

  async deactivateSupplierProduct(ctx: RequestContext, supplierId: string, productMapId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const res = await client.query(
        `UPDATE supplier_products SET is_active = FALSE WHERE id = $1 AND supplier_id = $2 RETURNING *`,
        [productMapId, supplierId],
      );
      if (res.rows.length === 0) throw new NotFoundError('SupplierProduct', productMapId);
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'SUPPLIER_PRODUCT_DEACTIVATED',
          resourceType: 'supplier_product',
          resourceId: productMapId,
          correlationId: ctx.correlationId,
        },
        client,
      );
      return res.rows[0];
    });
  }

  async listPurchaseRequisitions() {
    const res = await this.db.query(
      `SELECT pr.*, l.name AS location_name,
              (SELECT COUNT(*)::int FROM purchase_requisition_lines prl WHERE prl.requisition_id = pr.id) AS line_count
       FROM purchase_requisitions pr
       LEFT JOIN locations l ON l.id = pr.location_id
       ORDER BY pr.created_at DESC
       LIMIT 100`,
    );
    return res.rows;
  }

  async createPurchaseRequisition(ctx: RequestContext, dto: CreatePurchaseRequisitionDto) {
    const locRes = await this.db.query<{ organization_id: string }>(
      `SELECT organization_id FROM locations WHERE id = $1`,
      [dto.locationId],
    );
    if (locRes.rows.length === 0) throw new NotFoundError('Location', dto.locationId);
    if (!hasLocationScope(ctx.actor, dto.locationId, locRes.rows[0]!.organization_id)) {
      throw new ForbiddenScopeError();
    }

    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const prNumber = `PR-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const prRes = await client.query<{ id: string }>(
        `INSERT INTO purchase_requisitions (pr_number, location_id, status, requested_by, notes)
         VALUES ($1, $2, 'SUBMITTED', $3, $4) RETURNING id`,
        [prNumber, dto.locationId, ctx.actor.userId, dto.notes ?? null],
      );
      const prId = prRes.rows[0]!.id;
      for (const line of dto.lines) {
        await client.query(
          `INSERT INTO purchase_requisition_lines (requisition_id, product_id, requested_qty, estimated_unit_cost)
           VALUES ($1, $2, $3, $4)`,
          [
            prId,
            line.productId,
            new Decimal(line.requestedQty).toFixed(4),
            Money.of(line.estimatedUnitCost ?? '0').toFixed4(),
          ],
        );
      }
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PURCHASE_REQUISITION_CREATED',
          resourceType: 'purchase_requisition',
          resourceId: prId,
          locationId: dto.locationId,
          correlationId: ctx.correlationId,
          afterState: { prNumber, lineCount: dto.lines.length },
        },
        client,
      );
      return { id: prId, prNumber, status: 'SUBMITTED' };
    });
  }

  async approvePurchaseRequisition(ctx: RequestContext, prId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const prRes = await client.query<{
        id: string;
        location_id: string;
        status: string;
        requested_by: string | null;
      }>(
        `SELECT id, location_id, status, requested_by FROM purchase_requisitions WHERE id = $1 FOR UPDATE`,
        [prId],
      );
      if (prRes.rows.length === 0) throw new NotFoundError('PurchaseRequisition', prId);
      const pr = prRes.rows[0]!;
      if (!['DRAFT', 'SUBMITTED'].includes(pr.status)) {
        throw new ConflictError(`Requisition ${prId} is already ${pr.status}`);
      }
      if (pr.requested_by && pr.requested_by === ctx.actor.userId && !isVerifiedSuperAdmin(ctx.actor)) {
        throw new ForbiddenScopeError('Maker-checker violation: requester cannot approve own requisition');
      }
      const updated = await client.query(
        `UPDATE purchase_requisitions
         SET status = 'APPROVED', approved_by = $2, approved_at = NOW(), updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [prId, ctx.actor.userId],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PURCHASE_REQUISITION_APPROVED',
          resourceType: 'purchase_requisition',
          resourceId: prId,
          locationId: pr.location_id,
          correlationId: ctx.correlationId,
        },
        client,
      );
      return updated.rows[0];
    });
  }

  async rejectPurchaseRequisition(
    ctx: RequestContext,
    prId: string,
    dto: RejectPurchaseOrderDto,
  ) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const prRes = await client.query<{ id: string; location_id: string; status: string }>(
        `SELECT id, location_id, status FROM purchase_requisitions WHERE id = $1 FOR UPDATE`,
        [prId],
      );
      if (prRes.rows.length === 0) throw new NotFoundError('PurchaseRequisition', prId);
      const pr = prRes.rows[0]!;
      if (!['DRAFT', 'SUBMITTED'].includes(pr.status)) {
        throw new ConflictError(`Requisition ${prId} cannot be rejected from ${pr.status}`);
      }
      const updated = await client.query(
        `UPDATE purchase_requisitions SET status = 'REJECTED', updated_at = NOW() WHERE id = $1 RETURNING *`,
        [prId],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'PURCHASE_REQUISITION_REJECTED',
          resourceType: 'purchase_requisition',
          resourceId: prId,
          locationId: pr.location_id,
          correlationId: ctx.correlationId,
          afterState: { status: 'REJECTED', reason: dto.reason ?? null },
        },
        client,
      );
      return updated.rows[0];
    });
  }

  async listSupplierReturns() {
    const res = await this.db.query(
      `SELECT sr.*, s.name AS supplier_name, l.name AS location_name,
              cp.brand_name, pb.batch_number
       FROM supplier_returns sr
       LEFT JOIN suppliers s ON s.id = sr.supplier_id
       LEFT JOIN locations l ON l.id = sr.location_id
       LEFT JOIN catalog_products cp ON cp.id = sr.product_id
       LEFT JOIN product_batches pb ON pb.id = sr.batch_id
       ORDER BY sr.created_at DESC
       LIMIT 100`,
    );
    return res.rows;
  }

  async createSupplierReturn(ctx: RequestContext, dto: CreateSupplierReturnDto) {
    const locRes = await this.db.query<{ organization_id: string }>(
      `SELECT organization_id FROM locations WHERE id = $1`,
      [dto.locationId],
    );
    if (locRes.rows.length === 0) throw new NotFoundError('Location', dto.locationId);
    if (!hasLocationScope(ctx.actor, dto.locationId, locRes.rows[0]!.organization_id)) {
      throw new ForbiddenScopeError();
    }

    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const returnNumber = `SRET-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const res = await client.query(
        `INSERT INTO supplier_returns (
           return_number, supplier_id, location_id, product_id, batch_id, qty, reason, status, created_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'REQUESTED', $8) RETURNING *`,
        [
          returnNumber,
          dto.supplierId,
          dto.locationId,
          dto.productId,
          dto.batchId,
          new Decimal(dto.qty).toFixed(4),
          dto.reason,
          ctx.actor.userId,
        ],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'SUPPLIER_RETURN_CREATED',
          resourceType: 'supplier_return',
          resourceId: res.rows[0]!.id as string,
          locationId: dto.locationId,
          correlationId: ctx.correlationId,
          afterState: { returnNumber, qty: dto.qty },
        },
        client,
      );
      return res.rows[0];
    });
  }

  async approveSupplierReturn(ctx: RequestContext, returnId: string) {
    return this.db.withActorTransaction(ctx.actor, async (client) => {
      const res = await client.query<{
        id: string;
        location_id: string;
        status: string;
        created_by: string | null;
      }>(`SELECT id, location_id, status, created_by FROM supplier_returns WHERE id = $1 FOR UPDATE`, [
        returnId,
      ]);
      if (res.rows.length === 0) throw new NotFoundError('SupplierReturn', returnId);
      const ret = res.rows[0]!;
      if (ret.status !== 'REQUESTED') {
        throw new ConflictError(`Supplier return ${returnId} is already ${ret.status}`);
      }
      if (ret.created_by && ret.created_by === ctx.actor.userId && !isVerifiedSuperAdmin(ctx.actor)) {
        throw new ForbiddenScopeError('Maker-checker violation: requester cannot approve own supplier return');
      }
      const updated = await client.query(
        `UPDATE supplier_returns SET status = 'APPROVED' WHERE id = $1 RETURNING *`,
        [returnId],
      );
      await this.audit.record(
        {
          actor: ctx.actor,
          action: 'SUPPLIER_RETURN_APPROVED',
          resourceType: 'supplier_return',
          resourceId: returnId,
          locationId: ret.location_id,
          correlationId: ctx.correlationId,
        },
        client,
      );
      return updated.rows[0];
    });
  }
}
