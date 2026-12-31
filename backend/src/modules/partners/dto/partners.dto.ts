import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumberString,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';

export class OnboardPartnerDto {
  @ApiProperty()
  @IsUUID()
  organizationId!: string;

  @ApiProperty({ example: 'PRT-DHK-001' })
  @IsString()
  partnerCode!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  dgdaPharmacyLicense?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  tradeLicenseNo?: string;
}

export class CreateAgreementDto {
  @ApiProperty()
  @IsUUID()
  partnerId!: string;

  @ApiProperty({ enum: ['PARTNER_DIRECT', 'WAREHOUSE_CONSIGNMENT', 'HYBRID'] })
  @IsIn(['PARTNER_DIRECT', 'WAREHOUSE_CONSIGNMENT', 'HYBRID'])
  fulfillmentMode!: 'PARTNER_DIRECT' | 'WAREHOUSE_CONSIGNMENT' | 'HYBRID';

  @ApiPropertyOptional({ default: 15 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  settlementCycleDays?: number;

  @ApiProperty()
  @IsDateString()
  effectiveFrom!: string;
}

export class CreateCommissionRuleDto {
  @ApiProperty()
  @IsUUID()
  partnerId!: string;

  @ApiProperty({ enum: ['PARTNER_DIRECT', 'WAREHOUSE_CONSIGNMENT'] })
  @IsIn(['PARTNER_DIRECT', 'WAREHOUSE_CONSIGNMENT'])
  fulfillmentMode!: 'PARTNER_DIRECT' | 'WAREHOUSE_CONSIGNMENT';

  @ApiProperty({ example: '8.5000' })
  @IsNumberString()
  commissionRatePct!: string;

  @ApiProperty()
  @IsDateString()
  effectiveFrom!: string;
}

export class GenerateSettlementDto {
  @ApiProperty()
  @IsUUID()
  partnerId!: string;

  @ApiProperty()
  @IsDateString()
  periodStart!: string;

  @ApiProperty()
  @IsDateString()
  periodEnd!: string;
}

export class UpdatePartnerDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  dgdaPharmacyLicense?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  tradeLicenseNo?: string;

  @ApiPropertyOptional({ enum: ['APPLIED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED'] })
  @IsOptional()
  @IsIn(['APPLIED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED'])
  onboardingStatus?: 'APPLIED' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  @IsOptional()
  @IsObject()
  settlementBankAccount?: Record<string, unknown>;
}

export class UpdateAgreementDto {
  @ApiPropertyOptional({ enum: ['PARTNER_DIRECT', 'WAREHOUSE_CONSIGNMENT', 'HYBRID'] })
  @IsOptional()
  @IsIn(['PARTNER_DIRECT', 'WAREHOUSE_CONSIGNMENT', 'HYBRID'])
  fulfillmentMode?: 'PARTNER_DIRECT' | 'WAREHOUSE_CONSIGNMENT' | 'HYBRID';

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  settlementCycleDays?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  effectiveFrom?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  effectiveTo?: string;

  @ApiPropertyOptional({ enum: ['DRAFT', 'ACTIVE', 'EXPIRED', 'TERMINATED'] })
  @IsOptional()
  @IsIn(['DRAFT', 'ACTIVE', 'EXPIRED', 'TERMINATED'])
  status?: 'DRAFT' | 'ACTIVE' | 'EXPIRED' | 'TERMINATED';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  termsSummary?: string;
}

export class UpdateCommissionRuleDto {
  @ApiPropertyOptional({ enum: ['PARTNER_DIRECT', 'WAREHOUSE_CONSIGNMENT'] })
  @IsOptional()
  @IsIn(['PARTNER_DIRECT', 'WAREHOUSE_CONSIGNMENT'])
  fulfillmentMode?: 'PARTNER_DIRECT' | 'WAREHOUSE_CONSIGNMENT';

  @ApiPropertyOptional({ example: '8.5000' })
  @IsOptional()
  @IsNumberString()
  commissionRatePct?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  effectiveFrom?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  effectiveTo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class RejectPartnerDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;
}

export class MarkSettlementPaidDto {
  @ApiPropertyOptional({ example: 'EFT-2026-0092' })
  @IsOptional()
  @IsString()
  paymentReference?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}
