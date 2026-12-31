import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, ReqContext } from '../../common/context/request-context';
import type { ActorPrincipal, RequestContext } from '../../common/context/request-context';
import { Idempotent, RequirePermissions } from '../../common/decorators/auth.decorators';
import {
  CancelPaymentIntentDto,
  CapturePaymentDto,
  CreatePaymentIntentDto,
  IssueRefundDto,
  RejectRefundDto,
} from './dto/payments.dto';
import { PaymentsService } from './payments.service';

@ApiTags('Payments & Refunds')
@ApiBearerAuth()
@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Get('gateways/status')
  @RequirePermissions('payments:manage')
  @ApiOperation({
    summary: 'Inspect honest configuration status of external payment gateways (bKash/Nagad/SSLCommerz)',
  })
  gatewayStatus() {
    return this.paymentsService.getGatewayConfigStatus();
  }

  @Get('intents')
  @RequirePermissions('payments:manage')
  @ApiOperation({ summary: 'List payment intents within authorized collecting organization scope' })
  listIntents(@CurrentActor() actor: ActorPrincipal) {
    return this.paymentsService.listPaymentIntents(actor);
  }

  @Post('intents')
  @Idempotent()
  @RequirePermissions('payments:create')
  @ApiOperation({ summary: 'Create payment intent for platform or fulfillment-source collection' })
  createIntent(@ReqContext() ctx: RequestContext, @Body() dto: CreatePaymentIntentDto) {
    return this.paymentsService.createIntent(ctx, dto);
  }

  @Post('intents/:id/capture')
  @Idempotent()
  @RequirePermissions('payments:capture')
  @ApiOperation({ summary: 'Idempotently capture a payment intent and emit PaymentCaptured' })
  capture(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CapturePaymentDto,
  ) {
    return this.paymentsService.capturePayment(ctx, id, dto);
  }

  @Post('intents/:id/cancel')
  @RequirePermissions('payments:manage')
  @ApiOperation({ summary: 'Cancel/void a pending payment intent' })
  cancelIntent(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelPaymentIntentDto,
  ) {
    return this.paymentsService.cancelIntent(ctx, id, dto);
  }

  @Get('refunds')
  @RequirePermissions('payments:refund')
  @ApiOperation({ summary: 'List payment refunds within authorized organization scope' })
  listRefunds(@CurrentActor() actor: ActorPrincipal) {
    return this.paymentsService.listRefunds(actor);
  }

  @Post('refunds')
  @Idempotent()
  @RequirePermissions('payments:refund')
  @ApiOperation({
    summary: 'Request a payment refund (enters PENDING status for maker-checker approval)',
  })
  issueRefund(@ReqContext() ctx: RequestContext, @Body() dto: IssueRefundDto) {
    return this.paymentsService.issueRefund(ctx, dto);
  }

  @Post('refunds/:id/approve')
  @Idempotent()
  @RequirePermissions('payments:refund')
  @ApiOperation({
    summary: 'Approve and process a pending refund (enforces maker-checker: requested_by != approved_by)',
  })
  approveRefund(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.paymentsService.approveRefund(ctx, id);
  }

  @Post('refunds/:id/reject')
  @RequirePermissions('payments:refund')
  @ApiOperation({ summary: 'Reject a pending refund request' })
  rejectRefund(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectRefundDto,
  ) {
    return this.paymentsService.rejectRefund(ctx, id, dto);
  }
}
