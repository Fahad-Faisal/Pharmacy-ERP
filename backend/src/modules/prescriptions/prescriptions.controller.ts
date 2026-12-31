import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReqContext } from '../../common/context/request-context';
import type { RequestContext } from '../../common/context/request-context';
import { RequirePermissions } from '../../common/decorators/auth.decorators';
import { PaginationQueryDto } from '../../common/pagination/pagination.dto';
import {
  ListPrescriptionsQueryDto,
  ResubmitPrescriptionDto,
  ReviewPrescriptionDto,
  UploadPrescriptionDto,
} from './dto/prescriptions.dto';
import { PrescriptionsService } from './prescriptions.service';

@ApiTags('Prescriptions')
@ApiBearerAuth()
@Controller('prescriptions')
export class PrescriptionsController {
  constructor(private readonly prescriptionsService: PrescriptionsService) {}

  @Post()
  @RequirePermissions('prescriptions:upload')
  @ApiOperation({ summary: 'Upload a private prescription document for pharmacist review' })
  upload(@ReqContext() ctx: RequestContext, @Body() dto: UploadPrescriptionDto) {
    return this.prescriptionsService.uploadPrescription(ctx, dto);
  }

  @Get()
  @RequirePermissions('prescriptions:read')
  @ApiOperation({
    summary:
      'List prescriptions (strictly SELF-scoped for customers; pharmacists with prescriptions:review can browse by status/search)',
  })
  listMine(@ReqContext() ctx: RequestContext, @Query() query: ListPrescriptionsQueryDto) {
    return this.prescriptionsService.listMyPrescriptions(ctx.actor, query);
  }

  @Get('queue')
  @RequirePermissions('prescriptions:review')
  @ApiOperation({ summary: 'List prescriptions awaiting pharmacist review' })
  queue(@Query() query: PaginationQueryDto) {
    return this.prescriptionsService.getReviewQueue(query);
  }

  @Get(':id')
  @RequirePermissions('prescriptions:read')
  @ApiOperation({ summary: 'View prescription metadata (strictly owner or authorized pharmacist)' })
  getOne(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.prescriptionsService.getPrescriptionById(ctx, id);
  }

  @Get(':id/documents/:docId/signed-url')
  @RequirePermissions('prescriptions:read')
  @ApiOperation({ summary: 'Issue short-lived signed URL for prescription document' })
  signedUrl(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('docId', ParseUUIDPipe) docId: string,
  ) {
    return this.prescriptionsService.getSignedDocumentUrl(ctx, id, docId);
  }

  @Post(':id/review')
  @RequirePermissions('prescriptions:review')
  @ApiOperation({
    summary: 'Pharmacist review decision (APPROVE, REJECT, CLARIFICATION_REQUESTED)',
  })
  review(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewPrescriptionDto,
  ) {
    return this.prescriptionsService.reviewPrescription(ctx, id, dto);
  }

  @Delete(':id')
  @RequirePermissions('prescriptions:upload')
  @ApiOperation({ summary: 'Customer withdraws a pending or clarification-requested prescription' })
  withdraw(@ReqContext() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.prescriptionsService.withdrawPrescription(ctx, id);
  }

  @Post(':id/resubmit')
  @RequirePermissions('prescriptions:upload')
  @ApiOperation({ summary: 'Customer resubmits a clarification-requested prescription' })
  resubmit(
    @ReqContext() ctx: RequestContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResubmitPrescriptionDto,
  ) {
    return this.prescriptionsService.resubmitPrescription(ctx, id, dto);
  }
}
