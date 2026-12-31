import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/pagination/pagination.dto';

export class CreateGenericDto {
  @ApiProperty({ example: 'Paracetamol' })
  @IsString()
  @MaxLength(200)
  name!: string;

  @ApiPropertyOptional({ example: 'Analgesic & Antipyretic' })
  @IsOptional()
  @IsString()
  therapeuticClass?: string;

  @ApiPropertyOptional({ example: 'N02BE01' })
  @IsOptional()
  @IsString()
  atcCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isControlledSubstance?: boolean;
}

export class CreateManufacturerDto {
  @ApiProperty({ example: 'SQUARE-BD' })
  @IsString()
  @MaxLength(64)
  code!: string;

  @ApiProperty({ example: 'Square Pharmaceuticals PLC' })
  @IsString()
  @MaxLength(200)
  name!: string;

  @ApiPropertyOptional({ example: 'BD' })
  @IsOptional()
  @IsString()
  countryCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  dgdaLicenseNo?: string;
}

export class CreateCategoryDto {
  @ApiProperty({ example: 'ANTIBIOTICS' })
  @IsString()
  @MaxLength(64)
  code!: string;

  @ApiProperty({ example: 'Antibiotics' })
  @IsString()
  @MaxLength(150)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  parentId?: string;
}

export class CreateProductDto {
  @ApiProperty({ example: 'NAPA-500-TAB' })
  @IsString()
  @MaxLength(80)
  sku!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  barcode?: string;

  @ApiProperty({ example: 'Napa 500mg Tablet' })
  @IsString()
  @MaxLength(220)
  brandName!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  genericId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  manufacturerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiProperty({ example: 'Tablet' })
  @IsString()
  dosageForm!: string;

  @ApiPropertyOptional({ example: '500mg' })
  @IsOptional()
  @IsString()
  strength?: string;

  @ApiPropertyOptional({ example: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  packSize?: number;

  @ApiPropertyOptional({ example: 'STRIP' })
  @IsOptional()
  @IsString()
  unitOfMeasure?: string;

  @ApiProperty({ enum: ['OTC', 'RX_REQUIRED', 'CONTROLLED', 'PHARMACIST_ONLY'] })
  @IsIn(['OTC', 'RX_REQUIRED', 'CONTROLLED', 'PHARMACIST_ONLY'])
  prescriptionClassification!: 'OTC' | 'RX_REQUIRED' | 'CONTROLLED' | 'PHARMACIST_ONLY';

  @ApiPropertyOptional({ enum: ['AMBIENT', 'COOL_15_25', 'COLD_2_8', 'FROZEN'] })
  @IsOptional()
  @IsIn(['AMBIENT', 'COOL_15_25', 'COLD_2_8', 'FROZEN'])
  storageRequirement?: 'AMBIENT' | 'COOL_15_25' | 'COLD_2_8' | 'FROZEN';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  dgdaDarNo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowSubstitution?: boolean;
}

export class CreateSubstitutionRuleDto {
  @ApiProperty()
  @IsUUID()
  sourceProductId!: string;

  @ApiProperty()
  @IsUUID()
  substituteProductId!: string;

  @ApiProperty()
  @IsBoolean()
  isClinicallyEquivalent!: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requiresPharmacistApproval?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateGenericDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  therapeuticClass?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  atcCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isControlledSubstance?: boolean;
}

export class UpdateManufacturerDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  countryCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  dgdaLicenseNo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateCategoryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  parentId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateProductDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  barcode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(220)
  brandName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  genericId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  manufacturerId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  dosageForm?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  strength?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  packSize?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  unitOfMeasure?: string;

  @ApiPropertyOptional({ enum: ['OTC', 'RX_REQUIRED', 'CONTROLLED', 'PHARMACIST_ONLY'] })
  @IsOptional()
  @IsIn(['OTC', 'RX_REQUIRED', 'CONTROLLED', 'PHARMACIST_ONLY'])
  prescriptionClassification?: 'OTC' | 'RX_REQUIRED' | 'CONTROLLED' | 'PHARMACIST_ONLY';

  @ApiPropertyOptional({ enum: ['AMBIENT', 'COOL_15_25', 'COLD_2_8', 'FROZEN'] })
  @IsOptional()
  @IsIn(['AMBIENT', 'COOL_15_25', 'COLD_2_8', 'FROZEN'])
  storageRequirement?: 'AMBIENT' | 'COOL_15_25' | 'COLD_2_8' | 'FROZEN';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  dgdaDarNo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowSubstitution?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateSubstitutionRuleDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isClinicallyEquivalent?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requiresPharmacistApproval?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ListProductsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  genericId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['OTC', 'RX_REQUIRED', 'CONTROLLED', 'PHARMACIST_ONLY'])
  prescriptionClassification?: string;
}
