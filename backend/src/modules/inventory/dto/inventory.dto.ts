import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/pagination/pagination.dto';

export class CreateBinDto {
  @ApiProperty()
  @IsUUID()
  locationId!: string;

  @ApiProperty({ example: 'A-01-R2-B3' })
  @IsString()
  @MaxLength(64)
  binCode!: string;

  @ApiProperty({
    enum: ['STANDARD', 'COLD_CHAIN', 'CONTROLLED', 'QUARANTINE', 'DAMAGED', 'DISPATCH_STAGING'],
  })
  @IsIn(['STANDARD', 'COLD_CHAIN', 'CONTROLLED', 'QUARANTINE', 'DAMAGED', 'DISPATCH_STAGING'])
  zoneType!:
    'STANDARD' | 'COLD_CHAIN' | 'CONTROLLED' | 'QUARANTINE' | 'DAMAGED' | 'DISPATCH_STAGING';
}

export class ReceiveStockDto {
  @ApiProperty()
  @IsUUID()
  locationId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  binId?: string;

  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty({ example: 'BATCH-2026-001' })
  @IsString()
  batchNumber!: string;

  @ApiProperty({ example: '2028-06-30' })
  @IsDateString()
  expiryDate!: string;

  @ApiProperty({ example: '7.5000' })
  @IsNumberString()
  unitCost!: string;

  @ApiProperty({ example: '100.0000' })
  @IsNumberString()
  quantity!: string;

  @ApiProperty()
  @IsUUID()
  ownerOrganizationId!: string;

  @ApiProperty({ enum: ['COMPANY_OWNED', 'PARTNER_CONSIGNMENT', 'PARTNER_OWNED'] })
  @IsIn(['COMPANY_OWNED', 'PARTNER_CONSIGNMENT', 'PARTNER_OWNED'])
  ownershipType!: 'COMPANY_OWNED' | 'PARTNER_CONSIGNMENT' | 'PARTNER_OWNED';

  @ApiProperty({ example: 'MANUAL_RECEIPT' })
  @IsString()
  referenceType!: string;

  @ApiProperty()
  @IsUUID()
  referenceId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;
}

export class ReserveStockDto {
  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  locationId?: string;

  @ApiProperty({ example: '5.0000' })
  @IsNumberString()
  quantity!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  orderId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  orderLineId?: string;

  @ApiPropertyOptional({ description: 'Restrict to specific legal owner org if needed' })
  @IsOptional()
  @IsUUID()
  ownerOrganizationId?: string;
}

export class RequestAdjustmentDto {
  @ApiProperty()
  @IsUUID()
  inventoryBalanceId!: string;

  @ApiProperty({ enum: ['CYCLE_COUNT_VARIANCE', 'DAMAGE', 'EXPIRY_WRITE_OFF', 'CORRECTION'] })
  @IsIn(['CYCLE_COUNT_VARIANCE', 'DAMAGE', 'EXPIRY_WRITE_OFF', 'CORRECTION'])
  adjustmentType!: 'CYCLE_COUNT_VARIANCE' | 'DAMAGE' | 'EXPIRY_WRITE_OFF' | 'CORRECTION';

  @ApiProperty({ example: '-2.0000' })
  @IsNumberString()
  qtyDelta!: string;

  @ApiProperty()
  @IsString()
  reason!: string;
}

export class CreateTransferDto {
  @ApiProperty()
  @IsUUID()
  fromLocationId!: string;

  @ApiProperty()
  @IsUUID()
  toLocationId!: string;

  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty()
  @IsUUID()
  batchId!: string;

  @ApiProperty()
  @IsUUID()
  ownerOrganizationId!: string;

  @ApiProperty({ example: '25.0000' })
  @IsNumberString()
  quantity!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class QuarantineBatchDto {
  @ApiProperty({ enum: ['QUARANTINED', 'RECALLED'] })
  @IsIn(['QUARANTINED', 'RECALLED'])
  status!: 'QUARANTINED' | 'RECALLED';

  @ApiProperty()
  @IsString()
  reason!: string;
}

export class ListInventoryQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  locationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  productId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  ownerOrganizationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expiringWithinDays?: number;
}

export class RejectAdjustmentDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;
}

export class ListLedgerQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  locationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  productId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  inventoryBalanceId?: string;
}
