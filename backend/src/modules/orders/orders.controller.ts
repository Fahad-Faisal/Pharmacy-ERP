import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, ReqContext } from '../../common/context/request-context';
import type { ActorPrincipal, RequestContext } from '../../common/context/request-context';
import { Idempotent, RequirePermissions } from '../../common/decorators/auth.decorators';
import {
  AttachPrescriptionDto,
  AvailabilityDecisionDto,
  CancelOrderDto,
  CreateOrderDto,
  ListOrderReturnsQueryDto,
  ListOrdersQueryDto,
  ReceiveReturnRestockDto,
  RequestReturnDto,
  ReturnDecisionDto,
} from './dto/orders.dto';
import { OrdersService } from './orders.service';

@ApiTags('Orders & Split Fulfillment')
@ApiBearerAuth()
@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  @Idempotent()
  @RequirePermissions('orders:create')
  @ApiOperation({ summary: 'Create order with server-authoritative BDT pricing snapshots' })
  create(@ReqContext() ctx: RequestContext, @Body() dto: CreateOrderDto) {
    return this.ordersService.createOrder(ctx, dto);
  }

  @Get()
  @RequirePermissions('orders:read')
  @ApiOperation({ summary: 'List orders (scoped to own orders for customers)' })
  list(@CurrentActor() actor: ActorPrincipal, @Query() query: ListOrdersQueryDto) {
    return this.ordersService.listOrders(actor, query);
  }

  @Get('returns')
  @RequirePermissions('orders:read')
  @ApiOperation({ summary: 'List order returns (scoped to own orders for customers)' })
  listReturns(@CurrentActor() actor: ActorPrincipal, @Query() query: ListOrderReturnsQueryDto) {
    return this.ordersService.listReturns(actor, query);
  }

  @Get('returns/:id')
  @RequirePermissions('orders:read')
  @ApiOperation({ summary: 'Get order return details' })
  getReturn(@CurrentActor() actor: ActorPrincipal, @Param('id', ParseUUIDPipe) id: string) {
    return this.ordersService.getReturn(actor, id);
  }

  @Post('returns/:id/approve')
  @RequirePermissions('orders:manage')
  @ApiOperation({ summary: 'Approve a requested order return (maker-checker enforced)' })
  approveReturn(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.ordersService.approveReturn(ctx, id);
  }

  @Post('returns/:id/reject')
  @RequirePermissions('orders:manage')
  @ApiOperation({ summary: 'Reject a requested order return' })
  rejectReturn(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReturnDecisionDto,
  ) {
    return this.ordersService.rejectReturn(ctx, id, dto);
  }

  @Post('returns/:id/receive-restock')
  @RequirePermissions('orders:manage')
  @ApiOperation({ summary: 'Mark an approved order return received at warehouse for restock' })
  receiveRestock(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReceiveReturnRestockDto,
  ) {
    return this.ordersService.receiveReturnRestock(ctx, id, dto);
  }

  @Get(':id')
  @RequirePermissions('orders:read')
  @ApiOperation({
    summary: 'Get order details, lines, split fulfillments, history, deliveries, and proposals',
  })
  getOne(@CurrentActor() actor: ActorPrincipal, @Param('id', ParseUUIDPipe) id: string) {
    return this.ordersService.getOrder(actor, id);
  }

  @Post(':id/attach-prescription')
  @RequirePermissions('orders:read')
  @ApiOperation({ summary: 'Attach an approved prescription to an order' })
  attachPrescription(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AttachPrescriptionDto,
  ) {
    return this.ordersService.attachPrescription(ctx, id, dto);
  }

  @Post(':id/confirm-availability')
  @Idempotent()
  @RequirePermissions('orders:allocate')
  @ApiOperation({
    summary:
      'Verify Rx, check live stock, allocate FEFO split fulfillments or propose partial plan',
  })
  confirmAvailability(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.ordersService.confirmAvailabilityAndAllocate(ctx, id);
  }

  @Post(':id/availability-decision')
  @RequirePermissions('orders:decide')
  @ApiOperation({ summary: 'Record customer decision on partial order availability proposal' })
  decide(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AvailabilityDecisionDto,
  ) {
    return this.ordersService.submitAvailabilityDecision(ctx, id, dto);
  }

  @Post(':id/cancel')
  @RequirePermissions('orders:cancel')
  @ApiOperation({ summary: 'Cancel order and release active stock reservations' })
  cancel(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelOrderDto,
  ) {
    return this.ordersService.cancelOrder(ctx, id, dto);
  }

  @Post(':id/returns')
  @RequirePermissions('orders:return')
  @ApiOperation({ summary: 'Request an order return' })
  requestReturn(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RequestReturnDto,
  ) {
    return this.ordersService.requestReturn(ctx, id, dto);
  }
}
