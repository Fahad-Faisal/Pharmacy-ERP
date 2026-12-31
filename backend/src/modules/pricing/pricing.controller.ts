import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReqContext } from '../../common/context/request-context';
import type { RequestContext } from '../../common/context/request-context';
import { Public, RequirePermissions } from '../../common/decorators/auth.decorators';
import {
  CalculatePriceDto,
  CreatePartnerPricingRuleDto,
  CreatePriceListDto,
  CreatePromotionDto,
  ListPriceRevisionsQueryDto,
  RejectProductPriceDto,
  SubmitProductPriceDto,
  UpdatePartnerPricingRuleDto,
  UpdatePriceListDto,
  UpdatePromotionDto,
} from './dto/pricing.dto';
import { PricingService } from './pricing.service';

@ApiTags('Centralized Pricing')
@Controller('pricing')
export class PricingController {
  constructor(private readonly pricingService: PricingService) {}

  @ApiBearerAuth()
  @Get('price-lists')
  @RequirePermissions('pricing:read')
  @ApiOperation({ summary: 'List centralized price lists' })
  listPriceLists() {
    return this.pricingService.listPriceLists();
  }

  @ApiBearerAuth()
  @Post('price-lists')
  @RequirePermissions('pricing:manage')
  @ApiOperation({ summary: 'Create a centralized price list' })
  createPriceList(@ReqContext() ctx: RequestContext, @Body() dto: CreatePriceListDto) {
    return this.pricingService.createPriceList(ctx, dto);
  }

  @ApiBearerAuth()
  @Patch('price-lists/:id')
  @RequirePermissions('pricing:manage')
  @ApiOperation({ summary: 'Update a centralized price list' })
  updatePriceList(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePriceListDto,
  ) {
    return this.pricingService.updatePriceList(ctx, id, dto);
  }

  @ApiBearerAuth()
  @Delete('price-lists/:id')
  @RequirePermissions('pricing:manage')
  @ApiOperation({ summary: 'Deactivate a non-default price list' })
  deactivatePriceList(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.pricingService.deactivatePriceList(ctx, id);
  }

  @ApiBearerAuth()
  @Get('revisions')
  @RequirePermissions('pricing:read')
  @ApiOperation({ summary: 'List product price revisions (filterable by status, product, price list)' })
  listRevisions(@Query() query: ListPriceRevisionsQueryDto) {
    return this.pricingService.listPriceRevisions(query);
  }

  @ApiBearerAuth()
  @Post('revisions/:id/reject')
  @RequirePermissions('pricing:approve')
  @ApiOperation({ summary: 'Reject a pending product price revision (maker-checker)' })
  rejectPrice(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectProductPriceDto,
  ) {
    return this.pricingService.rejectProductPrice(ctx, id, dto);
  }

  @ApiBearerAuth()
  @Post('prices')
  @RequirePermissions('pricing:manage')
  @ApiOperation({ summary: 'Submit a new product price for approval' })
  submitPrice(@ReqContext() ctx: RequestContext, @Body() dto: SubmitProductPriceDto) {
    return this.pricingService.submitProductPrice(ctx, dto);
  }

  @ApiBearerAuth()
  @Post('prices/:id/approve')
  @RequirePermissions('pricing:approve')
  @ApiOperation({ summary: 'Approve a pending product price and supersede previous price' })
  approvePrice(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.pricingService.approveProductPrice(ctx, id);
  }

  @ApiBearerAuth()
  @Get('products/:productId/history')
  @RequirePermissions('pricing:read')
  @ApiOperation({ summary: 'View historical and active prices for a product' })
  getHistory(@Param('productId', ParseUUIDPipe) productId: string) {
    return this.pricingService.getPriceHistory(productId);
  }

  @ApiBearerAuth()
  @Get('partner-rules')
  @RequirePermissions('pricing:read')
  @ApiOperation({ summary: 'List partner pricing guardrails' })
  listPartnerRules() {
    return this.pricingService.listPartnerPricingRules();
  }

  @ApiBearerAuth()
  @Post('partner-rules')
  @RequirePermissions('pricing:manage')
  @ApiOperation({ summary: 'Define centralized partner pricing guardrails' })
  createPartnerRule(@ReqContext() ctx: RequestContext, @Body() dto: CreatePartnerPricingRuleDto) {
    return this.pricingService.createPartnerPricingRule(ctx, dto);
  }

  @ApiBearerAuth()
  @Patch('partner-rules/:id')
  @RequirePermissions('pricing:manage')
  @ApiOperation({ summary: 'Update a partner pricing rule' })
  updatePartnerRule(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePartnerPricingRuleDto,
  ) {
    return this.pricingService.updatePartnerPricingRule(ctx, id, dto);
  }

  @ApiBearerAuth()
  @Delete('partner-rules/:id')
  @RequirePermissions('pricing:manage')
  @ApiOperation({ summary: 'Deactivate a partner pricing rule' })
  deactivatePartnerRule(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.pricingService.deactivatePartnerPricingRule(ctx, id);
  }

  @ApiBearerAuth()
  @Get('promotions')
  @RequirePermissions('pricing:read')
  @ApiOperation({ summary: 'List discount promotions' })
  listPromotions() {
    return this.pricingService.listPromotions();
  }

  @ApiBearerAuth()
  @Post('promotions')
  @RequirePermissions('pricing:manage')
  @ApiOperation({ summary: 'Create a time-bound discount promotion' })
  createPromotion(@ReqContext() ctx: RequestContext, @Body() dto: CreatePromotionDto) {
    return this.pricingService.createPromotion(ctx, dto);
  }

  @ApiBearerAuth()
  @Patch('promotions/:id')
  @RequirePermissions('pricing:manage')
  @ApiOperation({ summary: 'Update a discount promotion' })
  updatePromotion(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePromotionDto,
  ) {
    return this.pricingService.updatePromotion(ctx, id, dto);
  }

  @ApiBearerAuth()
  @Delete('promotions/:id')
  @RequirePermissions('pricing:manage')
  @ApiOperation({ summary: 'Deactivate a discount promotion' })
  deactivatePromotion(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.pricingService.deactivatePromotion(ctx, id);
  }

  @Public()
  @Post('calculate')
  @ApiOperation({ summary: 'Calculate server-authoritative customer price in BDT' })
  calculate(@Body() dto: CalculatePriceDto) {
    return this.pricingService.resolveEffectivePrice(dto);
  }
}
