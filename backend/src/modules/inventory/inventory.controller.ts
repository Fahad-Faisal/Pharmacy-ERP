import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, ReqContext } from '../../common/context/request-context';
import type { ActorPrincipal, RequestContext } from '../../common/context/request-context';
import { Idempotent, RequirePermissions } from '../../common/decorators/auth.decorators';
import {
  CreateBinDto,
  CreateTransferDto,
  ListInventoryQueryDto,
  ListLedgerQueryDto,
  QuarantineBatchDto,
  ReceiveStockDto,
  RejectAdjustmentDto,
  RequestAdjustmentDto,
  ReserveStockDto,
} from './dto/inventory.dto';
import { InventoryService } from './inventory.service';

@ApiTags('Inventory')
@ApiBearerAuth()
@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get()
  @RequirePermissions('inventory:read')
  @ApiOperation({ summary: 'List inventory balances with FEFO expiry & ownership details' })
  list(@CurrentActor() actor: ActorPrincipal, @Query() query: ListInventoryQueryDto) {
    return this.inventoryService.listInventory(actor, query);
  }

  @Get('bins')
  @RequirePermissions('inventory:read')
  @ApiOperation({ summary: 'List warehouse bins in authorized scope' })
  listBins(@CurrentActor() actor: ActorPrincipal, @Query('locationId') locationId?: string) {
    return this.inventoryService.listBins(actor, locationId);
  }

  @Post('bins')
  @RequirePermissions('inventory:manage')
  @ApiOperation({ summary: 'Create warehouse bin' })
  createBin(@ReqContext() ctx: RequestContext, @Body() dto: CreateBinDto) {
    return this.inventoryService.createBin(ctx, dto);
  }

  @Get('batches')
  @RequirePermissions('inventory:read')
  @ApiOperation({ summary: 'List product batches with expiry and recall status' })
  listBatches(@Query('recallStatus') recallStatus?: string) {
    return this.inventoryService.listBatches(recallStatus);
  }

  @Post('receipts')
  @Idempotent()
  @RequirePermissions('inventory:receive')
  @ApiOperation({ summary: 'Receive batch stock into location with ownership tracking' })
  receive(@ReqContext() ctx: RequestContext, @Body() dto: ReceiveStockDto) {
    return this.inventoryService.receiveStock(ctx, dto);
  }

  @Get('reservations')
  @RequirePermissions('inventory:read')
  @ApiOperation({ summary: 'List stock reservations in authorized scope' })
  listReservations(@CurrentActor() actor: ActorPrincipal, @Query('status') status?: string) {
    return this.inventoryService.listReservations(actor, status);
  }

  @Post('reservations')
  @RequirePermissions('inventory:reserve')
  @ApiOperation({ summary: 'Reserve stock using concurrency-safe FEFO row locks' })
  reserve(@ReqContext() ctx: RequestContext, @Body() dto: ReserveStockDto) {
    return this.inventoryService.reserveStockFEFO(ctx, dto);
  }

  @Post('reservations/release-expired')
  @RequirePermissions('inventory:reserve')
  @ApiOperation({ summary: 'Release all active stock reservations past their expiry timestamp' })
  releaseExpired(@ReqContext() ctx: RequestContext) {
    return this.inventoryService.releaseExpiredReservations(ctx);
  }

  @Post('reservations/:id/release')
  @RequirePermissions('inventory:reserve')
  @ApiOperation({ summary: 'Release an active stock reservation' })
  release(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.inventoryService.releaseReservation(ctx, id);
  }

  @Get('adjustments')
  @RequirePermissions('inventory:read')
  @ApiOperation({ summary: 'List stock adjustments in authorized scope' })
  listAdjustments(@CurrentActor() actor: ActorPrincipal, @Query('status') status?: string) {
    return this.inventoryService.listAdjustments(actor, status);
  }

  @Post('adjustments')
  @RequirePermissions('inventory:adjust:request')
  @ApiOperation({ summary: 'Request a stock adjustment (requires separate approval)' })
  requestAdj(@ReqContext() ctx: RequestContext, @Body() dto: RequestAdjustmentDto) {
    return this.inventoryService.requestAdjustment(ctx, dto);
  }

  @Post('adjustments/:id/approve')
  @RequirePermissions('inventory:adjust:approve')
  @ApiOperation({ summary: 'Approve and post a compensating stock adjustment (maker-checker)' })
  approveAdj(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.inventoryService.approveAndPostAdjustment(ctx, id);
  }

  @Post('adjustments/:id/reject')
  @RequirePermissions('inventory:adjust:approve')
  @ApiOperation({ summary: 'Reject a pending stock adjustment' })
  rejectAdj(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectAdjustmentDto,
  ) {
    return this.inventoryService.rejectAdjustment(ctx, id, dto);
  }

  @Post('batches/:batchId/quarantine')
  @RequirePermissions('inventory:recall')
  @ApiOperation({ summary: 'Quarantine or recall a product batch across all balances' })
  quarantineBatch(
    @ReqContext() ctx: RequestContext,
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Body() dto: QuarantineBatchDto,
  ) {
    return this.inventoryService.quarantineOrRecallBatch(ctx, batchId, dto);
  }

  @Get('transfers')
  @RequirePermissions('inventory:read')
  @ApiOperation({ summary: 'List inter-location stock transfers in authorized scope' })
  listTransfers(@CurrentActor() actor: ActorPrincipal, @Query('status') status?: string) {
    return this.inventoryService.listTransfers(actor, status);
  }

  @Post('transfers')
  @RequirePermissions('inventory:transfer')
  @ApiOperation({ summary: 'Create and dispatch an inter-location stock transfer' })
  createTransfer(@ReqContext() ctx: RequestContext, @Body() dto: CreateTransferDto) {
    return this.inventoryService.createAndExecuteTransfer(ctx, dto);
  }

  @Post('transfers/:id/receive')
  @RequirePermissions('inventory:transfer')
  @ApiOperation({ summary: 'Receive an in-transit inter-location stock transfer' })
  receiveTransfer(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.inventoryService.receiveTransfer(ctx, id);
  }

  @Get('ledger')
  @RequirePermissions('inventory:read')
  @ApiOperation({ summary: 'List immutable stock ledger entries in authorized scope' })
  listLedger(@CurrentActor() actor: ActorPrincipal, @Query() query: ListLedgerQueryDto) {
    return this.inventoryService.listLedgerEntries(actor, query);
  }

  @Get('balances/:id/reconcile')
  @RequirePermissions('inventory:read')
  @ApiOperation({ summary: 'Reconcile an inventory balance against its immutable stock ledger' })
  reconcile(@Param('id', ParseUUIDPipe) id: string) {
    return this.inventoryService.reconcileBalanceToLedger(id);
  }
}
