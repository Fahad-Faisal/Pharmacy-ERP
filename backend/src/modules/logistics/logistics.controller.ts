import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, ReqContext } from '../../common/context/request-context';
import type { ActorPrincipal, RequestContext } from '../../common/context/request-context';
import { RequirePermissions } from '../../common/decorators/auth.decorators';
import {
  AssignDeliveryDto,
  CompleteDeliveryDto,
  CreateRiderProfileDto,
  FailDeliveryDto,
  LogisticsService,
  ReassignDeliveryDto,
  UpdateRiderLocationDto,
  UpdateRiderProfileDto,
} from './logistics.service';

@ApiTags('Logistics & Delivery')
@ApiBearerAuth()
@Controller('logistics')
export class LogisticsController {
  constructor(private readonly logisticsService: LogisticsService) {}

  @Get('riders')
  @RequirePermissions('logistics:dispatch')
  @ApiOperation({ summary: 'List registered delivery riders' })
  listRiders() {
    return this.logisticsService.listRiders();
  }

  @Post('riders')
  @RequirePermissions('logistics:dispatch')
  @ApiOperation({ summary: 'Register a delivery rider profile' })
  createRider(@ReqContext() ctx: RequestContext, @Body() dto: CreateRiderProfileDto) {
    return this.logisticsService.createRiderProfile(ctx, dto);
  }

  @Patch('riders/:id')
  @RequirePermissions('logistics:dispatch')
  @ApiOperation({ summary: 'Update a delivery rider profile' })
  updateRider(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRiderProfileDto,
  ) {
    return this.logisticsService.updateRiderProfile(ctx, id, dto);
  }

  @Delete('riders/:id')
  @RequirePermissions('logistics:dispatch')
  @ApiOperation({ summary: 'Suspend/deactivate a delivery rider profile (soft-delete)' })
  deactivateRider(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.logisticsService.deactivateRiderProfile(ctx, id);
  }

  @Get('assignments')
  @ApiOperation({
    summary: 'List delivery assignments (dispatcher sees all in scope; rider sees strictly own assignments)',
  })
  listAssignments(@CurrentActor() actor: ActorPrincipal) {
    return this.logisticsService.listAssignments(actor);
  }

  @Post('assignments')
  @RequirePermissions('logistics:dispatch')
  @ApiOperation({ summary: 'Assign a rider or dispatch a fulfillment' })
  assign(@ReqContext() ctx: RequestContext, @Body() dto: AssignDeliveryDto) {
    return this.logisticsService.assignDelivery(ctx, dto);
  }

  @Get('assignments/:id')
  @ApiOperation({ summary: 'Get delivery assignment details with delivery events timeline' })
  getAssignment(@CurrentActor() actor: ActorPrincipal, @Param('id', ParseUUIDPipe) id: string) {
    return this.logisticsService.getAssignment(actor, id);
  }

  @Post('assignments/:id/picked-up')
  @RequirePermissions('logistics:deliver')
  @ApiOperation({ summary: 'Mark parcel picked up from warehouse/partner source' })
  pickedUp(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.logisticsService.markPickedUp(ctx, id);
  }

  @Post('assignments/:id/reassign')
  @RequirePermissions('logistics:dispatch')
  @ApiOperation({ summary: 'Reassign delivery assignment to a different rider' })
  reassign(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReassignDeliveryDto,
  ) {
    return this.logisticsService.reassignDelivery(ctx, id, dto);
  }

  @Post('assignments/:id/out-for-delivery')
  @RequirePermissions('logistics:deliver')
  @ApiOperation({ summary: 'Transition delivery assignment to OUT_FOR_DELIVERY' })
  outForDelivery(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.logisticsService.markOutForDelivery(ctx, id);
  }

  @Post('assignments/:id/location')
  @RequirePermissions('logistics:deliver')
  @ApiOperation({ summary: 'Submit authorized rider GPS ping during active delivery' })
  updateLocation(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateRiderLocationDto,
  ) {
    return this.logisticsService.recordRiderLocation(ctx, id, dto);
  }

  @Get('assignments/:id/tracking')
  @RequirePermissions('logistics:track')
  @ApiOperation({
    summary: 'Get latest active delivery location (restricted to dispatcher or order customer)',
  })
  tracking(@CurrentActor() actor: ActorPrincipal, @Param('id', ParseUUIDPipe) id: string) {
    return this.logisticsService.getTracking(actor, id);
  }

  @Post('assignments/:id/complete')
  @RequirePermissions('logistics:deliver')
  @ApiOperation({ summary: 'Complete delivery with proof and emit DeliveryCompleted' })
  complete(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteDeliveryDto,
  ) {
    return this.logisticsService.completeDelivery(ctx, id, dto);
  }

  @Post('assignments/:id/fail')
  @RequirePermissions('logistics:deliver')
  @ApiOperation({ summary: 'Record failed delivery attempt' })
  fail(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: FailDeliveryDto,
  ) {
    return this.logisticsService.failDelivery(ctx, id, dto);
  }
}
