import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReqContext } from '../../common/context/request-context';
import type { RequestContext } from '../../common/context/request-context';
import { Idempotent, RequirePermissions } from '../../common/decorators/auth.decorators';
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
import { ProcurementService } from './procurement.service';

@ApiTags('Procurement & Suppliers')
@ApiBearerAuth()
@Controller('procurement')
export class ProcurementController {
  constructor(private readonly procurementService: ProcurementService) {}

  @Post('suppliers')
  @RequirePermissions('procurement:manage')
  @ApiOperation({ summary: 'Register a medicine supplier' })
  createSupplier(@ReqContext() ctx: RequestContext, @Body() dto: CreateSupplierDto) {
    return this.procurementService.createSupplier(ctx, dto);
  }

  @Get('suppliers')
  @RequirePermissions('procurement:read')
  @ApiOperation({ summary: 'List registered suppliers' })
  listSuppliers() {
    return this.procurementService.listSuppliers();
  }

  @Patch('suppliers/:id')
  @RequirePermissions('procurement:manage')
  @ApiOperation({ summary: 'Update a medicine supplier' })
  updateSupplier(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSupplierDto,
  ) {
    return this.procurementService.updateSupplier(ctx, id, dto);
  }

  @Delete('suppliers/:id')
  @RequirePermissions('procurement:manage')
  @ApiOperation({ summary: 'Deactivate a medicine supplier (soft-delete)' })
  deactivateSupplier(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.procurementService.deactivateSupplier(ctx, id);
  }

  @Get('suppliers/:id/contacts')
  @RequirePermissions('procurement:read')
  @ApiOperation({ summary: 'List supplier contacts' })
  listSupplierContacts(@Param('id', ParseUUIDPipe) id: string) {
    return this.procurementService.listSupplierContacts(id);
  }

  @Post('suppliers/:id/contacts')
  @RequirePermissions('procurement:manage')
  @ApiOperation({ summary: 'Add a supplier contact' })
  addSupplierContact(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateSupplierContactDto,
  ) {
    return this.procurementService.addSupplierContact(ctx, id, dto);
  }

  @Delete('suppliers/:id/contacts/:contactId')
  @RequirePermissions('procurement:manage')
  @ApiOperation({ summary: 'Remove a supplier contact' })
  removeSupplierContact(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('contactId', ParseUUIDPipe) contactId: string,
  ) {
    return this.procurementService.removeSupplierContact(ctx, id, contactId);
  }

  @Get('suppliers/:id/products')
  @RequirePermissions('procurement:read')
  @ApiOperation({ summary: 'List supplier product catalog mappings' })
  listSupplierProducts(@Param('id', ParseUUIDPipe) id: string) {
    return this.procurementService.listSupplierProducts(id);
  }

  @Post('suppliers/:id/products')
  @RequirePermissions('procurement:manage')
  @ApiOperation({ summary: 'Map a product to a supplier with agreed unit cost' })
  addSupplierProduct(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateSupplierProductDto,
  ) {
    return this.procurementService.addSupplierProduct(ctx, id, dto);
  }

  @Delete('suppliers/:id/products/:productMapId')
  @RequirePermissions('procurement:manage')
  @ApiOperation({ summary: 'Deactivate a supplier product mapping' })
  deactivateSupplierProduct(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('productMapId', ParseUUIDPipe) productMapId: string,
  ) {
    return this.procurementService.deactivateSupplierProduct(ctx, id, productMapId);
  }

  @Get('requisitions')
  @RequirePermissions('procurement:read')
  @ApiOperation({ summary: 'List purchase requisitions' })
  listRequisitions() {
    return this.procurementService.listPurchaseRequisitions();
  }

  @Post('requisitions')
  @RequirePermissions('procurement:po:create')
  @ApiOperation({ summary: 'Create a purchase requisition' })
  createRequisition(
    @ReqContext() ctx: RequestContext,
    @Body() dto: CreatePurchaseRequisitionDto,
  ) {
    return this.procurementService.createPurchaseRequisition(ctx, dto);
  }

  @Post('requisitions/:id/approve')
  @RequirePermissions('procurement:po:approve')
  @ApiOperation({ summary: 'Approve a purchase requisition (maker-checker enforced)' })
  approveRequisition(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.procurementService.approvePurchaseRequisition(ctx, id);
  }

  @Post('requisitions/:id/reject')
  @RequirePermissions('procurement:po:approve')
  @ApiOperation({ summary: 'Reject a purchase requisition' })
  rejectRequisition(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectPurchaseOrderDto,
  ) {
    return this.procurementService.rejectPurchaseRequisition(ctx, id, dto);
  }

  @Get('supplier-returns')
  @RequirePermissions('procurement:read')
  @ApiOperation({ summary: 'List supplier returns' })
  listSupplierReturns() {
    return this.procurementService.listSupplierReturns();
  }

  @Post('supplier-returns')
  @RequirePermissions('procurement:manage')
  @ApiOperation({ summary: 'Create a supplier return request' })
  createSupplierReturn(@ReqContext() ctx: RequestContext, @Body() dto: CreateSupplierReturnDto) {
    return this.procurementService.createSupplierReturn(ctx, dto);
  }

  @Post('supplier-returns/:id/approve')
  @RequirePermissions('procurement:po:approve')
  @ApiOperation({ summary: 'Approve a supplier return' })
  approveSupplierReturn(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.procurementService.approveSupplierReturn(ctx, id);
  }

  @Get('purchase-orders')
  @RequirePermissions('procurement:read')
  @ApiOperation({ summary: 'List purchase orders' })
  listPOs() {
    return this.procurementService.listPurchaseOrders();
  }

  @Get('purchase-orders/:id')
  @RequirePermissions('procurement:read')
  @ApiOperation({ summary: 'Get purchase order details with line items' })
  getPO(@Param('id', ParseUUIDPipe) id: string) {
    return this.procurementService.getPurchaseOrder(id);
  }

  @Post('purchase-orders')
  @Idempotent()
  @RequirePermissions('procurement:po:create')
  @ApiOperation({ summary: 'Create a purchase order' })
  createPO(@ReqContext() ctx: RequestContext, @Body() dto: CreatePurchaseOrderDto) {
    return this.procurementService.createPurchaseOrder(ctx, dto);
  }

  @Patch('purchase-orders/:id')
  @RequirePermissions('procurement:po:create')
  @ApiOperation({ summary: 'Update a draft or pending-approval purchase order' })
  updatePO(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePurchaseOrderDto,
  ) {
    return this.procurementService.updatePurchaseOrder(ctx, id, dto);
  }

  @Delete('purchase-orders/:id')
  @RequirePermissions('procurement:po:create')
  @ApiOperation({ summary: 'Cancel a purchase order (soft-delete)' })
  cancelPO(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.procurementService.cancelPurchaseOrder(ctx, id);
  }

  @Post('purchase-orders/:id/approve')
  @RequirePermissions('procurement:po:approve')
  @ApiOperation({ summary: 'Approve a purchase order for receiving' })
  approvePO(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.procurementService.approvePurchaseOrder(ctx, id);
  }

  @Post('purchase-orders/:id/reject')
  @RequirePermissions('procurement:po:approve')
  @ApiOperation({ summary: 'Reject a draft or pending-approval purchase order' })
  rejectPO(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectPurchaseOrderDto,
  ) {
    return this.procurementService.rejectPurchaseOrder(ctx, id, dto);
  }

  @Get('grns')
  @RequirePermissions('procurement:read')
  @ApiOperation({ summary: 'List goods receipt notes (GRNs)' })
  listGrns() {
    return this.procurementService.listGrns();
  }

  @Get('grns/:id')
  @RequirePermissions('procurement:read')
  @ApiOperation({ summary: 'Get goods receipt note (GRN) details with line items' })
  getGrn(@Param('id', ParseUUIDPipe) id: string) {
    return this.procurementService.getGrn(id);
  }

  @Post('grns')
  @Idempotent()
  @RequirePermissions('procurement:receive')
  @ApiOperation({ summary: 'Receive goods against PO, create batches, and post to stock ledger' })
  receiveGoods(@ReqContext() ctx: RequestContext, @Body() dto: CreateGrnDto) {
    return this.procurementService.receiveGoods(ctx, dto);
  }

  @Get('invoices')
  @RequirePermissions('procurement:read')
  @ApiOperation({ summary: 'List supplier invoices (AP register)' })
  listInvoices() {
    return this.procurementService.listSupplierInvoices();
  }

  @Post('invoices')
  @RequirePermissions('procurement:manage')
  @ApiOperation({ summary: 'Record a supplier invoice for accounts payable' })
  createInvoice(@ReqContext() ctx: RequestContext, @Body() dto: CreateSupplierInvoiceDto) {
    return this.procurementService.createSupplierInvoice(ctx, dto);
  }

  @Post('invoices/:id/payments')
  @Idempotent()
  @RequirePermissions('procurement:manage')
  @ApiOperation({ summary: 'Record a payment against a supplier invoice and emit SupplierInvoicePaid' })
  recordInvoicePayment(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordSupplierInvoicePaymentDto,
  ) {
    return this.procurementService.recordSupplierInvoicePayment(ctx, id, dto);
  }
}
