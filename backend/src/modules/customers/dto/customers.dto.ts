import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

import { PaginationQueryDto } from '../../../common/pagination/pagination.dto';

export class ListCustomersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Search by customer code, name, email, or phone' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ enum: ['ACTIVE', 'SUSPENDED', 'CLOSED'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'SUSPENDED', 'CLOSED'])
  status?: 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
}

export class UpdateCustomerProfileDto {
  @ApiPropertyOptional({ example: 'Ayesha Siddiqua' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  fullName?: string;

  @ApiPropertyOptional({ example: '+8801711000001' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @ApiPropertyOptional({ enum: ['bn', 'en'] })
  @IsOptional()
  @IsIn(['bn', 'en'])
  preferredLanguage?: 'bn' | 'en';

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  marketingOptIn?: boolean;
}

export class UpdateCustomerStatusDto {
  @ApiProperty({ enum: ['ACTIVE', 'SUSPENDED', 'CLOSED'] })
  @IsIn(['ACTIVE', 'SUSPENDED', 'CLOSED'])
  status!: 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
}

export class UpdatePatientDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  fullName?: string;

  @ApiPropertyOptional({ enum: ['SELF', 'SPOUSE', 'CHILD', 'PARENT', 'DEPENDENT', 'OTHER'] })
  @IsOptional()
  @IsIn(['SELF', 'SPOUSE', 'CHILD', 'PARENT', 'DEPENDENT', 'OTHER'])
  relationshipToCustomer?: 'SELF' | 'SPOUSE' | 'CHILD' | 'PARENT' | 'DEPENDENT' | 'OTHER';

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  dateOfBirth?: string;

  @ApiPropertyOptional({ enum: ['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY'] })
  @IsOptional()
  @IsIn(['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY'])
  gender?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  knownAllergiesSummary?: string;
}

export class UpdateAddressDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  label?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  recipientName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  recipientPhone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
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
  latitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  longitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class CreatePatientDto {
  @ApiProperty({ example: 'Rahim Uddin' })
  @IsString()
  @MaxLength(200)
  fullName!: string;

  @ApiProperty({ enum: ['SELF', 'SPOUSE', 'CHILD', 'PARENT', 'DEPENDENT', 'OTHER'] })
  @IsIn(['SELF', 'SPOUSE', 'CHILD', 'PARENT', 'DEPENDENT', 'OTHER'])
  relationshipToCustomer!: 'SELF' | 'SPOUSE' | 'CHILD' | 'PARENT' | 'DEPENDENT' | 'OTHER';

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  dateOfBirth?: string;

  @ApiPropertyOptional({ enum: ['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY'] })
  @IsOptional()
  @IsIn(['MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY'])
  gender?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  knownAllergiesSummary?: string;
}

export class CreateAddressDto {
  @ApiProperty({ example: 'Home' })
  @IsString()
  label!: string;

  @ApiProperty({ example: 'Ayesha Siddiqua' })
  @IsString()
  recipientName!: string;

  @ApiProperty({ example: '+8801711000001' })
  @IsString()
  recipientPhone!: string;

  @ApiProperty({ example: 'House 22, Road 4, Dhanmondi' })
  @IsString()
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

  @ApiPropertyOptional({ example: 23.7461 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  latitude?: number;

  @ApiPropertyOptional({ example: 90.3742 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  longitude?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class RecordConsentDto {
  @ApiProperty({ example: 'PRESCRIPTION_PROCESSING' })
  @IsString()
  consentType!: string;

  @ApiProperty({ example: 'v1.0' })
  @IsString()
  consentVersion!: string;

  @ApiProperty()
  @IsBoolean()
  granted!: boolean;
}
