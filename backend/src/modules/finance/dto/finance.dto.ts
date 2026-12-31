import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';

export class CreateAccountDto {
  @ApiProperty({ example: '1010' })
  @IsString()
  accountCode!: string;

  @ApiProperty({ example: 'Cash & Bank - Dhaka Main' })
  @IsString()
  accountName!: string;

  @ApiProperty({ enum: ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'] })
  @IsIn(['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'])
  accountType!: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';

  @ApiProperty({ enum: ['DEBIT', 'CREDIT'] })
  @IsIn(['DEBIT', 'CREDIT'])
  normalBalance!: 'DEBIT' | 'CREDIT';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  parentAccountId?: string;
}

export class UpdateAccountDto {
  @ApiPropertyOptional({ example: 'Cash & Bank - Dhaka Main' })
  @IsOptional()
  @IsString()
  accountName?: string;

  @ApiPropertyOptional({ enum: ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'] })
  @IsOptional()
  @IsIn(['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'])
  accountType?: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';

  @ApiPropertyOptional({ enum: ['DEBIT', 'CREDIT'] })
  @IsOptional()
  @IsIn(['DEBIT', 'CREDIT'])
  normalBalance?: 'DEBIT' | 'CREDIT';

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  parentAccountId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateFiscalPeriodDto {
  @ApiProperty({ example: 'FY2026-12' })
  @IsString()
  periodCode!: string;

  @ApiProperty({ example: '2026-12-01' })
  @IsDateString()
  startDate!: string;

  @ApiProperty({ example: '2026-12-31' })
  @IsDateString()
  endDate!: string;
}

export class JournalLineInputDto {
  @ApiProperty()
  @IsUUID()
  accountId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  organizationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  locationId?: string;

  @ApiProperty({ example: '500.00' })
  @IsNumberString()
  debitAmount!: string;

  @ApiProperty({ example: '0.00' })
  @IsNumberString()
  creditAmount!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;
}

export class PostJournalEntryDto {
  @ApiProperty({ example: '2026-12-13' })
  @IsDateString()
  entryDate!: string;

  @ApiProperty()
  @IsString()
  description!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sourceEventType?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  sourceReferenceId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  idempotencyKey?: string;

  @ApiProperty({ type: [JournalLineInputDto] })
  @IsArray()
  @ArrayMinSize(2)
  @ValidateNested({ each: true })
  @Type(() => JournalLineInputDto)
  lines!: JournalLineInputDto[];
}

export class ReverseJournalDto {
  @ApiProperty()
  @IsString()
  reason!: string;
}

export class CreateOperationalExpenseDto {
  @ApiProperty()
  @IsUUID()
  organizationId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  locationId?: string;

  @ApiProperty()
  @IsUUID()
  expenseAccountId!: string;

  @ApiProperty({ example: '12500.00' })
  @IsNumberString()
  amount!: string;

  @ApiProperty({ example: '2026-12-26' })
  @IsDateString()
  expenseDate!: string;

  @ApiProperty({ example: 'Cold-chain warehouse electricity bill' })
  @IsString()
  description!: string;
}

export class UpdateOperationalExpenseDto {
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  locationId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  expenseAccountId?: string;

  @ApiPropertyOptional({ example: '13000.00' })
  @IsOptional()
  @IsNumberString()
  amount?: string;

  @ApiPropertyOptional({ example: '2026-12-26' })
  @IsOptional()
  @IsDateString()
  expenseDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ enum: ['DRAFT', 'APPROVED', 'PAID'] })
  @IsOptional()
  @IsIn(['DRAFT', 'APPROVED', 'PAID'])
  status?: 'DRAFT' | 'APPROVED' | 'PAID';
}
