import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';

export class CreatePriceListDto {
  @ApiProperty({ example: 'BD-RETAIL-2026' })
  @IsString()
  @MaxLength(64)
  code!: string;

  @ApiProperty({ example: 'CareGrid Standard Retail Price List' })
  @IsString()
  @MaxLength(150)
  name!: string;

  @ApiProperty({
    enum: ['RETAIL_STANDARD', 'HOSPITAL_AFFORDABLE', 'PARTNER_WHOLESALE', 'CAMPAIGN'],
  })
  @IsIn(['RETAIL_STANDARD', 'HOSPITAL_AFFORDABLE', 'PARTNER_WHOLESALE', 'CAMPAIGN'])
  priceListType!: 'RETAIL_STANDARD' | 'HOSPITAL_AFFORDABLE' | 'PARTNER_WHOLESALE' | 'CAMPAIGN';

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class SubmitProductPriceDto {
  @ApiProperty()
  @IsUUID()
  priceListId!: string;

  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty({ example: '12.00' })
  @IsNumberString()
  mrpAmount!: string;

  @ApiProperty({ example: '10.80' })
  @IsNumberString()
  sellingPrice!: string;

  @ApiPropertyOptional({ example: '8.2000' })
  @IsOptional()
  @IsNumberString()
  costBenchmark?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  effectiveFrom?: string;
}

export class CreatePartnerPricingRuleDto {
  @ApiProperty()
  @IsUUID()
  partnerOrganizationId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  productId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiProperty({ enum: ['MAX_DISCOUNT_PCT', 'FIXED_MARKUP_PCT', 'PLATFORM_PRICE_LOCK'] })
  @IsIn(['MAX_DISCOUNT_PCT', 'FIXED_MARKUP_PCT', 'PLATFORM_PRICE_LOCK'])
  ruleType!: 'MAX_DISCOUNT_PCT' | 'FIXED_MARKUP_PCT' | 'PLATFORM_PRICE_LOCK';

  @ApiProperty({ example: '10.0000' })
  @IsNumberString()
  valueNumeric!: string;
}

export class CreatePromotionDto {
  @ApiProperty({ example: 'DMCHCARE10' })
  @IsString()
  @MaxLength(64)
  code!: string;

  @ApiProperty({ example: 'Hospital Zone 10% Support Discount' })
  @IsString()
  name!: string;

  @ApiProperty({ enum: ['PERCENTAGE', 'FIXED_AMOUNT'] })
  @IsIn(['PERCENTAGE', 'FIXED_AMOUNT'])
  discountType!: 'PERCENTAGE' | 'FIXED_AMOUNT';

  @ApiProperty({ example: '10.00' })
  @IsNumberString()
  discountValue!: string;

  @ApiPropertyOptional({ example: '200.00' })
  @IsOptional()
  @IsNumberString()
  minOrderAmount?: string;

  @ApiPropertyOptional({ example: '150.00' })
  @IsOptional()
  @IsNumberString()
  maxDiscountAmount?: string;

  @ApiProperty()
  @IsDateString()
  startsAt!: string;

  @ApiProperty()
  @IsDateString()
  endsAt!: string;
}

export class UpdatePriceListDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  name?: string;

  @ApiPropertyOptional({
    enum: ['RETAIL_STANDARD', 'HOSPITAL_AFFORDABLE', 'PARTNER_WHOLESALE', 'CAMPAIGN'],
  })
  @IsOptional()
  @IsIn(['RETAIL_STANDARD', 'HOSPITAL_AFFORDABLE', 'PARTNER_WHOLESALE', 'CAMPAIGN'])
  priceListType?: 'RETAIL_STANDARD' | 'HOSPITAL_AFFORDABLE' | 'PARTNER_WHOLESALE' | 'CAMPAIGN';

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdatePartnerPricingRuleDto {
  @ApiPropertyOptional({ enum: ['MAX_DISCOUNT_PCT', 'FIXED_MARKUP_PCT', 'PLATFORM_PRICE_LOCK'] })
  @IsOptional()
  @IsIn(['MAX_DISCOUNT_PCT', 'FIXED_MARKUP_PCT', 'PLATFORM_PRICE_LOCK'])
  ruleType?: 'MAX_DISCOUNT_PCT' | 'FIXED_MARKUP_PCT' | 'PLATFORM_PRICE_LOCK';

  @ApiPropertyOptional({ example: '10.0000' })
  @IsOptional()
  @IsNumberString()
  valueNumeric?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdatePromotionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ enum: ['PERCENTAGE', 'FIXED_AMOUNT'] })
  @IsOptional()
  @IsIn(['PERCENTAGE', 'FIXED_AMOUNT'])
  discountType?: 'PERCENTAGE' | 'FIXED_AMOUNT';

  @ApiPropertyOptional({ example: '10.00' })
  @IsOptional()
  @IsNumberString()
  discountValue?: string;

  @ApiPropertyOptional({ example: '200.00' })
  @IsOptional()
  @IsNumberString()
  minOrderAmount?: string;

  @ApiPropertyOptional({ example: '150.00' })
  @IsOptional()
  @IsNumberString()
  maxDiscountAmount?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ListPriceRevisionsQueryDto {
  @ApiPropertyOptional({ enum: ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'SUPERSEDED', 'REJECTED'] })
  @IsOptional()
  @IsIn(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'SUPERSEDED', 'REJECTED'])
  status?: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'SUPERSEDED' | 'REJECTED';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  productId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  priceListId?: string;
}

export class RejectProductPriceDto {
  @ApiPropertyOptional({ example: 'Selling price exceeds approved margin ceiling' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class CalculatePriceDto {
  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty({ example: 2 })
  @Type(() => Number)
  @Min(1)
  quantity!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  priceListId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  partnerOrganizationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  promoCode?: string;
}
