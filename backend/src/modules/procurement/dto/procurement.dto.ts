import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsIn,
  IsInt,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';

export class CreateSupplierDto {
  @ApiProperty({ example: 'SUP-BEXIMCO-01' })
  @IsString()
  code!: string;

  @ApiProperty({ example: 'Beximco Pharma Distribution Ltd.' })
  @IsString()
  name!: string;

  @ApiProperty({ enum: ['MANUFACTURER', 'DISTRIBUTOR', 'PARTNER_SUPPLIER'] })
  @IsIn(['MANUFACTURER', 'DISTRIBUTOR', 'PARTNER_SUPPLIER'])
  supplierType!: 'MANUFACTURER' | 'DISTRIBUTOR' | 'PARTNER_SUPPLIER';

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  paymentTermsDays?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  address?: string;
}

export class UpdateSupplierDto {
  @ApiPropertyOptional({ example: 'Beximco Pharma Distribution Ltd.' })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional({ enum: ['MANUFACTURER', 'DISTRIBUTOR', 'PARTNER_SUPPLIER'] })
  @IsOptional()
  @IsIn(['MANUFACTURER', 'DISTRIBUTOR', 'PARTNER_SUPPLIER'])
  supplierType?: 'MANUFACTURER' | 'DISTRIBUTOR' | 'PARTNER_SUPPLIER';

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  paymentTermsDays?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  taxId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  address?: string;

  @ApiPropertyOptional({ enum: ['ACTIVE', 'INACTIVE', 'BLACKLISTED'] })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE', 'BLACKLISTED'])
  status?: 'ACTIVE' | 'INACTIVE' | 'BLACKLISTED';
}

export class PurchaseOrderLineInputDto {
  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty({ example: '100.0000' })
  @IsNumberString()
  orderedQty!: string;

  @ApiProperty({ example: '7.5000' })
  @IsNumberString()
  unitCost!: string;
}

export class CreatePurchaseOrderDto {
  @ApiProperty()
  @IsUUID()
  supplierId!: string;

  @ApiProperty()
  @IsUUID()
  destinationLocationId!: string;

  @ApiProperty()
  @IsUUID()
  ownerOrganizationId!: string;

  @ApiPropertyOptional({ enum: ['COMPANY_OWNED', 'PARTNER_CONSIGNMENT'], default: 'COMPANY_OWNED' })
  @IsOptional()
  @IsIn(['COMPANY_OWNED', 'PARTNER_CONSIGNMENT'])
  ownershipType?: 'COMPANY_OWNED' | 'PARTNER_CONSIGNMENT';

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expectedDeliveryDate?: string;

  @ApiProperty({ type: [PurchaseOrderLineInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderLineInputDto)
  lines!: PurchaseOrderLineInputDto[];
}

export class UpdatePurchaseOrderDto {
  @ApiPropertyOptional({ enum: ['COMPANY_OWNED', 'PARTNER_CONSIGNMENT'] })
  @IsOptional()
  @IsIn(['COMPANY_OWNED', 'PARTNER_CONSIGNMENT'])
  ownershipType?: 'COMPANY_OWNED' | 'PARTNER_CONSIGNMENT';

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expectedDeliveryDate?: string;

  @ApiPropertyOptional({ type: [PurchaseOrderLineInputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderLineInputDto)
  lines?: PurchaseOrderLineInputDto[];
}

export class GrnLineInputDto {
  @ApiProperty()
  @IsUUID()
  poLineId!: string;

  @ApiProperty({ example: 'BATCH-2026-99' })
  @IsString()
  batchNumber!: string;

  @ApiProperty({ example: '2028-12-31' })
  @IsDateString()
  expiryDate!: string;

  @ApiProperty({ example: '50.0000' })
  @IsNumberString()
  receivedQty!: string;

  @ApiProperty({ example: '50.0000' })
  @IsNumberString()
  acceptedQty!: string;

  @ApiProperty({ example: '0.0000' })
  @IsNumberString()
  rejectedQty!: string;

  @ApiProperty({ enum: ['PASSED', 'QUARANTINE', 'FAILED'] })
  @IsIn(['PASSED', 'QUARANTINE', 'FAILED'])
  qualityStatus!: 'PASSED' | 'QUARANTINE' | 'FAILED';
}

export class CreateGrnDto {
  @ApiProperty()
  @IsUUID()
  purchaseOrderId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiProperty({ type: [GrnLineInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => GrnLineInputDto)
  lines!: GrnLineInputDto[];
}

export class CreateSupplierInvoiceDto {
  @ApiProperty()
  @IsUUID()
  supplierId!: string;

  @ApiProperty()
  @IsUUID()
  purchaseOrderId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  grnId?: string;

  @ApiProperty()
  @IsString()
  invoiceNumber!: string;

  @ApiProperty({ example: '750.00' })
  @IsNumberString()
  totalAmount!: string;

  @ApiProperty()
  @IsDateString()
  dueDate!: string;
}

export class RejectPurchaseOrderDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;
}

export class RecordSupplierInvoicePaymentDto {
  @ApiProperty({ example: '500.00' })
  @IsNumberString()
  amount!: string;

  @ApiPropertyOptional({ example: 'BANK-TXN-2026-001' })
  @IsOptional()
  @IsString()
  paymentReference?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateSupplierContactDto {
  @ApiProperty()
  @IsString()
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  roleTitle?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

export class CreateSupplierProductDto {
  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  supplierSku?: string;

  @ApiProperty({ example: '7.5000' })
  @IsNumberString()
  agreedUnitCost!: string;

  @ApiPropertyOptional({ default: 2 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  leadTimeDays?: number;

  @ApiPropertyOptional({ example: '10.0000' })
  @IsOptional()
  @IsNumberString()
  minOrderQty?: string;
}

export class PurchaseRequisitionLineInputDto {
  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty({ example: '100.0000' })
  @IsNumberString()
  requestedQty!: string;

  @ApiPropertyOptional({ example: '7.5000' })
  @IsOptional()
  @IsNumberString()
  estimatedUnitCost?: string;
}

export class CreatePurchaseRequisitionDto {
  @ApiProperty()
  @IsUUID()
  locationId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiProperty({ type: [PurchaseRequisitionLineInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PurchaseRequisitionLineInputDto)
  lines!: PurchaseRequisitionLineInputDto[];
}

export class CreateSupplierReturnDto {
  @ApiProperty()
  @IsUUID()
  supplierId!: string;

  @ApiProperty()
  @IsUUID()
  locationId!: string;

  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty()
  @IsUUID()
  batchId!: string;

  @ApiProperty({ example: '10.0000' })
  @IsNumberString()
  qty!: string;

  @ApiProperty()
  @IsString()
  reason!: string;
}
