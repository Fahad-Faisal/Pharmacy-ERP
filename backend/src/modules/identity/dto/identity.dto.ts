import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/pagination/pagination.dto';

export class RegisterCustomerDto {
  @ApiProperty({ example: 'patient@example.com' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'Ayesha Siddiqua' })
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  fullName!: string;

  @ApiPropertyOptional({ example: '+8801711000001' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @ApiPropertyOptional({ description: 'External Supabase Auth user ID (subject)' })
  @IsOptional()
  @IsString()
  @MaxLength(191)
  externalAuthId?: string;
}

export class CreateUserDto {
  @ApiProperty()
  @IsEmail()
  email!: string;

  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  fullName!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(191)
  externalAuthId?: string;

  @ApiProperty({ enum: ['CUSTOMER', 'STAFF', 'PARTNER_USER', 'RIDER', 'SYSTEM'] })
  @IsIn(['CUSTOMER', 'STAFF', 'PARTNER_USER', 'RIDER', 'SYSTEM'])
  userType!: 'CUSTOMER' | 'STAFF' | 'PARTNER_USER' | 'RIDER' | 'SYSTEM';

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  mfaEnabled?: boolean;
}

export class AssignRoleDto {
  @ApiProperty({ example: 'WAREHOUSE_MANAGER' })
  @IsString()
  @MaxLength(80)
  roleCode!: string;

  @ApiProperty({ enum: ['GLOBAL', 'ORGANIZATION', 'LOCATION', 'PARTNER', 'SELF'] })
  @IsIn(['GLOBAL', 'ORGANIZATION', 'LOCATION', 'PARTNER', 'SELF'])
  scopeType!: 'GLOBAL' | 'ORGANIZATION' | 'LOCATION' | 'PARTNER' | 'SELF';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  organizationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  locationId?: string;
}

export class UpdateUserDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  fullName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(191)
  externalAuthId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  mfaEnabled?: boolean;
}

export class UpdateSelfProfileDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  fullName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;
}

export class UpdateUserStatusDto {
  @ApiProperty({ enum: ['ACTIVE', 'SUSPENDED', 'DEACTIVATED'] })
  @IsIn(['ACTIVE', 'SUSPENDED', 'DEACTIVATED'])
  status!: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
}

export class CreateRoleDto {
  @ApiProperty({ example: 'CLINICAL_REVIEWER' })
  @IsString()
  @MaxLength(80)
  code!: string;

  @ApiProperty({ example: 'Clinical Reviewer' })
  @IsString()
  @MaxLength(150)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  permissionCodes?: string[];
}

export class UpdateRoleDto {
  @ApiPropertyOptional({ example: 'Clinical Reviewer' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  permissionCodes?: string[];
}

export class ListUsersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['CUSTOMER', 'STAFF', 'PARTNER_USER', 'RIDER', 'SYSTEM'])
  userType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsIn(['PENDING', 'ACTIVE', 'SUSPENDED', 'DEACTIVATED'])
  status?: string;

  @ApiPropertyOptional({ description: 'Search by email, full name, or phone' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}
