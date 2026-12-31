import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/pagination/pagination.dto';

export class CreateOrganizationDto {
  @ApiProperty({ example: 'CAREGRID-BD' })
  @IsString()
  @MaxLength(64)
  code!: string;

  @ApiProperty({ example: 'CareGrid Healthcare Bangladesh Ltd.' })
  @IsString()
  @MaxLength(200)
  name!: string;

  @ApiProperty({ enum: ['COMPANY', 'PARTNER_PHARMACY', 'SUPPLIER_ORG', 'LOGISTICS_PARTNER'] })
  @IsIn(['COMPANY', 'PARTNER_PHARMACY', 'SUPPLIER_ORG', 'LOGISTICS_PARTNER'])
  orgType!: 'COMPANY' | 'PARTNER_PHARMACY' | 'SUPPLIER_ORG' | 'LOGISTICS_PARTNER';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  legalName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  registrationNo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  taxId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  parentOrgId?: string;
}

export class CreateOperationalRegionDto {
  @ApiProperty({ example: 'BD-DHK-NORTH' })
  @IsString()
  @MaxLength(64)
  code!: string;

  @ApiProperty({ example: 'Dhaka North & Medical College Belt' })
  @IsString()
  @MaxLength(150)
  name!: string;

  @ApiProperty({ example: 'Dhaka' })
  @IsString()
  division!: string;

  @ApiProperty({ example: 'Dhaka' })
  @IsString()
  district!: string;
}

export class CreateLocationDto {
  @ApiProperty()
  @IsUUID()
  organizationId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  regionId?: string;

  @ApiProperty({ example: 'WH-DHK-01' })
  @IsString()
  @MaxLength(64)
  code!: string;

  @ApiProperty({ example: 'Dhaka Central Hospital Hub Warehouse' })
  @IsString()
  @MaxLength(200)
  name!: string;

  @ApiProperty({ enum: ['WAREHOUSE', 'BRANCH', 'PARTNER_BRANCH', 'PICKUP_POINT', 'HEAD_OFFICE'] })
  @IsIn(['WAREHOUSE', 'BRANCH', 'PARTNER_BRANCH', 'PICKUP_POINT', 'HEAD_OFFICE'])
  locationType!: 'WAREHOUSE' | 'BRANCH' | 'PARTNER_BRANCH' | 'PICKUP_POINT' | 'HEAD_OFFICE';

  @ApiProperty({ example: '14 Bakshibazar Road, Near Dhaka Medical College' })
  @IsString()
  @MaxLength(255)
  addressLine1!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  area?: string;

  @ApiProperty({ example: 'Dhaka' })
  @IsString()
  city!: string;

  @ApiProperty({ example: 'Dhaka' })
  @IsString()
  district!: string;

  @ApiPropertyOptional({ example: 23.7259 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional({ example: 90.3976 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  supportsColdChain?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  supportsPickup?: boolean;
}

export class CreateDeliveryZoneDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  regionId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  warehouseLocationId?: string;

  @ApiProperty({ example: 'ZONE-DHK-DMCH' })
  @IsString()
  @MaxLength(64)
  code!: string;

  @ApiProperty({ example: 'DMCH & Shahbagh Priority Zone' })
  @IsString()
  @MaxLength(150)
  name!: string;

  @ApiProperty({ example: 23.7259 })
  @Type(() => Number)
  @IsNumber()
  centerLatitude!: number;

  @ApiProperty({ example: 90.3976 })
  @Type(() => Number)
  @IsNumber()
  centerLongitude!: number;

  @ApiProperty({ example: 8.5 })
  @Type(() => Number)
  @IsNumber()
  @Min(0.1)
  radiusKm!: number;

  @ApiProperty({ example: '40.00' })
  @IsString()
  baseDeliveryFee!: string;

  @ApiProperty({ example: '80.00' })
  @IsString()
  expressDeliveryFee!: string;
}

export class UpdateOrganizationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional({ enum: ['COMPANY', 'PARTNER_PHARMACY', 'SUPPLIER_ORG', 'LOGISTICS_PARTNER'] })
  @IsOptional()
  @IsIn(['COMPANY', 'PARTNER_PHARMACY', 'SUPPLIER_ORG', 'LOGISTICS_PARTNER'])
  orgType?: 'COMPANY' | 'PARTNER_PHARMACY' | 'SUPPLIER_ORG' | 'LOGISTICS_PARTNER';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  legalName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  registrationNo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  taxId?: string;

  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE', 'SUSPENDED', 'PENDING_APPROVAL'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE', 'SUSPENDED', 'PENDING_APPROVAL'])
  status?: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED' | 'PENDING_APPROVAL';
}

export class UpdateOperationalRegionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  division?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  district?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateLocationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  regionId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional({ enum: ['WAREHOUSE', 'BRANCH', 'PARTNER_BRANCH', 'PICKUP_POINT', 'HEAD_OFFICE'] })
  @IsOptional()
  @IsIn(['WAREHOUSE', 'BRANCH', 'PARTNER_BRANCH', 'PICKUP_POINT', 'HEAD_OFFICE'])
  locationType?: 'WAREHOUSE' | 'BRANCH' | 'PARTNER_BRANCH' | 'PICKUP_POINT' | 'HEAD_OFFICE';

  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE', 'MAINTENANCE', 'CLOSED'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE', 'MAINTENANCE', 'CLOSED'])
  status?: 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE' | 'CLOSED';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  addressLine1?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  area?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  city?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  district?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  supportsColdChain?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  supportsPickup?: boolean;
}

export class UpdateDeliveryZoneDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  regionId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  warehouseLocationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  centerLatitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  centerLongitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.1)
  radiusKm?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  baseDeliveryFee?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  expressDeliveryFee?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ListLocationsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  organizationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['WAREHOUSE', 'BRANCH', 'PARTNER_BRANCH', 'PICKUP_POINT', 'HEAD_OFFICE'])
  locationType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  city?: string;
}
