import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, ReqContext } from '../../common/context/request-context';
import type { ActorPrincipal, RequestContext } from '../../common/context/request-context';
import { Idempotent, RequirePermissions } from '../../common/decorators/auth.decorators';
import {
  CreateAgreementDto,
  CreateCommissionRuleDto,
  GenerateSettlementDto,
  MarkSettlementPaidDto,
  OnboardPartnerDto,
  RejectPartnerDto,
  UpdateAgreementDto,
  UpdateCommissionRuleDto,
  UpdatePartnerDto,
} from './dto/partners.dto';
import { PartnersService } from './partners.service';

@ApiTags('Partner Pharmacies')
@ApiBearerAuth()
@Controller('partners')
export class PartnersController {
  constructor(private readonly partnersService: PartnersService) {}

  @Get()
  @RequirePermissions('partners:manage')
  @ApiOperation({ summary: 'List partner pharmacies within authorized organization scope' })
  listPartners(@CurrentActor() actor: ActorPrincipal) {
    return this.partnersService.listPartners(actor);
  }

  @Post()
  @RequirePermissions('partners:manage')
  @ApiOperation({ summary: 'Onboard a partner pharmacy' })
  onboard(@ReqContext() ctx: RequestContext, @Body() dto: OnboardPartnerDto) {
    return this.partnersService.onboardPartner(ctx, dto);
  }

  @Get('agreements')
  @RequirePermissions('partners:manage')
  @ApiOperation({ summary: 'List partner fulfillment agreements within authorized scope' })
  listAgreements(@CurrentActor() actor: ActorPrincipal) {
    return this.partnersService.listAgreements(actor);
  }

  @Post('agreements')
  @RequirePermissions('partners:manage')
  @ApiOperation({ summary: 'Create a partner fulfillment agreement' })
  createAgreement(@ReqContext() ctx: RequestContext, @Body() dto: CreateAgreementDto) {
    return this.partnersService.createAgreement(ctx, dto);
  }

  @Patch('agreements/:id')
  @RequirePermissions('partners:manage')
  @ApiOperation({ summary: 'Update a partner fulfillment agreement' })
  updateAgreement(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAgreementDto,
  ) {
    return this.partnersService.updateAgreement(ctx, id, dto);
  }

  @Delete('agreements/:id')
  @RequirePermissions('partners:manage')
  @ApiOperation({ summary: 'Terminate a partner fulfillment agreement (soft-delete)' })
  deactivateAgreement(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.partnersService.deactivateAgreement(ctx, id);
  }

  @Get('commission-rules')
  @RequirePermissions('partners:manage')
  @ApiOperation({ summary: 'List partner commission rules within authorized scope' })
  listCommissionRules(@CurrentActor() actor: ActorPrincipal) {
    return this.partnersService.listCommissionRules(actor);
  }

  @Post('commission-rules')
  @RequirePermissions('partners:manage')
  @ApiOperation({ summary: 'Define effective-dated commission rate rule' })
  createCommissionRule(@ReqContext() ctx: RequestContext, @Body() dto: CreateCommissionRuleDto) {
    return this.partnersService.createCommissionRule(ctx, dto);
  }

  @Patch('commission-rules/:id')
  @RequirePermissions('partners:manage')
  @ApiOperation({ summary: 'Update a partner commission rate rule' })
  updateCommissionRule(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCommissionRuleDto,
  ) {
    return this.partnersService.updateCommissionRule(ctx, id, dto);
  }

  @Delete('commission-rules/:id')
  @RequirePermissions('partners:manage')
  @ApiOperation({ summary: 'Deactivate a partner commission rate rule (soft-delete)' })
  deactivateCommissionRule(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.partnersService.deactivateCommissionRule(ctx, id);
  }

  @Get('settlements')
  @RequirePermissions('partners:settle')
  @ApiOperation({ summary: 'List partner settlement statements within authorized scope' })
  listSettlements(@CurrentActor() actor: ActorPrincipal) {
    return this.partnersService.listSettlements(actor);
  }

  @Post('settlements/generate')
  @Idempotent()
  @RequirePermissions('partners:settle')
  @ApiOperation({ summary: 'Calculate partner settlement lines for a period' })
  generateSettlement(@ReqContext() ctx: RequestContext, @Body() dto: GenerateSettlementDto) {
    return this.partnersService.generateSettlement(ctx, dto);
  }

  @Get('settlements/:id')
  @RequirePermissions('partners:settle')
  @ApiOperation({ summary: 'Get partner settlement details with line breakdown' })
  getSettlement(@CurrentActor() actor: ActorPrincipal, @Param('id', ParseUUIDPipe) id: string) {
    return this.partnersService.getSettlement(actor, id);
  }

  @Post('settlements/:id/approve')
  @RequirePermissions('partners:approve')
  @ApiOperation({ summary: 'Approve partner settlement and emit accounting event' })
  approveSettlement(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.partnersService.approveSettlement(ctx, id);
  }

  @Post('settlements/:id/mark-paid')
  @Idempotent()
  @RequirePermissions('partners:settle')
  @ApiOperation({ summary: 'Mark an approved partner settlement as PAID and emit PartnerSettlementPaid' })
  markSettlementPaid(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MarkSettlementPaidDto,
  ) {
    return this.partnersService.markSettlementPaid(ctx, id, dto);
  }

  @Patch(':id')
  @RequirePermissions('partners:manage')
  @ApiOperation({ summary: 'Update a partner pharmacy profile' })
  updatePartner(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePartnerDto,
  ) {
    return this.partnersService.updatePartner(ctx, id, dto);
  }

  @Delete(':id')
  @RequirePermissions('partners:manage')
  @ApiOperation({ summary: 'Suspend/deactivate a partner pharmacy profile (soft-delete)' })
  deactivatePartner(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.partnersService.deactivatePartner(ctx, id);
  }

  @Post(':id/approve')
  @RequirePermissions('partners:approve')
  @ApiOperation({ summary: 'Approve a partner pharmacy onboarding application' })
  approve(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.partnersService.approvePartner(ctx, id);
  }

  @Post(':id/reject')
  @RequirePermissions('partners:approve')
  @ApiOperation({ summary: 'Reject a partner pharmacy onboarding application' })
  reject(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectPartnerDto,
  ) {
    return this.partnersService.rejectPartner(ctx, id, dto);
  }
}
