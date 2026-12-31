import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, ReqContext } from '../../common/context/request-context';
import type { ActorPrincipal, RequestContext } from '../../common/context/request-context';
import { RequirePermissions } from '../../common/decorators/auth.decorators';
import {
  CreateCycleCountDto,
  CreateWarehouseTaskDto,
  UpdateWarehouseTaskDto,
  WarehouseOpsService,
} from './warehouse-ops.service';

@ApiTags('Warehouse Operations')
@ApiBearerAuth()
@Controller('warehouse-ops')
export class WarehouseOpsController {
  constructor(private readonly warehouseOpsService: WarehouseOpsService) {}

  @Get('tasks')
  @RequirePermissions('warehouse:pick')
  @ApiOperation({ summary: 'List warehouse operational tasks within actor location scope' })
  listTasks(@CurrentActor() actor: ActorPrincipal) {
    return this.warehouseOpsService.listTasks(actor);
  }

  @Post('tasks')
  @RequirePermissions('warehouse:manage')
  @ApiOperation({ summary: 'Create a warehouse operational task' })
  createTask(@ReqContext() ctx: RequestContext, @Body() dto: CreateWarehouseTaskDto) {
    return this.warehouseOpsService.createTask(ctx, dto);
  }

  @Patch('tasks/:id')
  @RequirePermissions('warehouse:pick')
  @ApiOperation({ summary: 'Assign, start, complete, or cancel a warehouse task' })
  updateTask(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateWarehouseTaskDto,
  ) {
    return this.warehouseOpsService.updateTask(ctx, id, dto);
  }

  @Get('fulfillments')
  @RequirePermissions('warehouse:pick')
  @ApiOperation({ summary: 'List split fulfillments queue in actor location/org scope' })
  listFulfillments(@CurrentActor() actor: ActorPrincipal, @Query('status') status?: string) {
    return this.warehouseOpsService.listFulfillments(actor, status);
  }

  @Post('fulfillments/:id/pick-and-pack')
  @RequirePermissions('warehouse:pick')
  @ApiOperation({
    summary: 'Execute FEFO picking, packing, and mark fulfillment ready for dispatch',
  })
  pickAndPack(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.warehouseOpsService.pickPackAndReadyForDispatch(ctx, id);
  }

  @Get('cycle-counts')
  @RequirePermissions('warehouse:count')
  @ApiOperation({ summary: 'List warehouse cycle count sessions in actor scope' })
  listCycleCounts(@CurrentActor() actor: ActorPrincipal) {
    return this.warehouseOpsService.listCycleCounts(actor);
  }

  @Get('cycle-counts/:id')
  @RequirePermissions('warehouse:count')
  @ApiOperation({ summary: 'Get cycle count session with counted lines and variances' })
  getCycleCount(@CurrentActor() actor: ActorPrincipal, @Param('id', ParseUUIDPipe) id: string) {
    return this.warehouseOpsService.getCycleCount(actor, id);
  }

  @Post('cycle-counts')
  @RequirePermissions('warehouse:count')
  @ApiOperation({ summary: 'Record a warehouse cycle count session' })
  cycleCount(@ReqContext() ctx: RequestContext, @Body() dto: CreateCycleCountDto) {
    return this.warehouseOpsService.createCycleCount(ctx, dto);
  }

  @Post('cycle-counts/:id/reconcile')
  @RequirePermissions('warehouse:manage')
  @ApiOperation({ summary: 'Reconcile cycle count variances into pending stock adjustments' })
  reconcileCycleCount(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.warehouseOpsService.reconcileCycleCount(ctx, id);
  }
}
