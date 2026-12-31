import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/pagination/pagination.dto';

export class ListPrescriptionsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    enum: ['UPLOADED', 'IN_REVIEW', 'CLARIFICATION_REQUESTED', 'APPROVED', 'REJECTED', 'EXPIRED', 'DISPENSED'],
  })
  @IsOptional()
  @IsIn(['UPLOADED', 'IN_REVIEW', 'CLARIFICATION_REQUESTED', 'APPROVED', 'REJECTED', 'EXPIRED', 'DISPENSED'])
  status?: string;

  @ApiPropertyOptional({ description: 'Search by prescription number, prescriber, or facility' })
  @IsOptional()
  @IsString()
  search?: string;
}

export class PrescriptionItemInputDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  productId?: string;

  @ApiProperty({ example: 'Azithromycin 500mg' })
  @IsString()
  prescribedName!: string;

  @ApiPropertyOptional({ example: '1 tablet daily for 5 days' })
  @IsOptional()
  @IsString()
  dosageInstructions?: string;

  @ApiProperty({ example: '5.0000' })
  @IsNumberString()
  prescribedQty!: string;
}

export class UploadPrescriptionDto {
  @ApiProperty()
  @IsUUID()
  patientId!: string;

  @ApiPropertyOptional({ example: 'Dr. Mahmudul Hasan' })
  @IsOptional()
  @IsString()
  prescriberName?: string;

  @ApiPropertyOptional({ example: 'BMDC-A-48219' })
  @IsOptional()
  @IsString()
  prescriberBmdcNo?: string;

  @ApiPropertyOptional({ example: 'Dhaka Medical College Hospital' })
  @IsOptional()
  @IsString()
  facilityName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  issuedDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  validUntil?: string;

  @ApiProperty({ enum: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] })
  @IsIn(['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
  mimeType!: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

  @ApiProperty({ description: 'Base64-encoded prescription scan or PDF' })
  @IsString()
  fileContentBase64!: string;

  @ApiPropertyOptional({ type: [PrescriptionItemInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PrescriptionItemInputDto)
  items?: PrescriptionItemInputDto[];
}

export class ReviewPrescriptionDto {
  @ApiProperty({ enum: ['APPROVED', 'REJECTED', 'CLARIFICATION_REQUESTED'] })
  @IsIn(['APPROVED', 'REJECTED', 'CLARIFICATION_REQUESTED'])
  decision!: 'APPROVED' | 'REJECTED' | 'CLARIFICATION_REQUESTED';

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  validUntil?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reviewNotes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  rejectionReason?: string;

  @ApiPropertyOptional({ type: [PrescriptionItemInputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PrescriptionItemInputDto)
  verifiedItems?: PrescriptionItemInputDto[];
}

export class ResubmitPrescriptionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  prescriberName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  prescriberBmdcNo?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  facilityName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  issuedDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  validUntil?: string;

  @ApiPropertyOptional({ enum: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] })
  @IsOptional()
  @IsIn(['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
  mimeType?: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

  @ApiPropertyOptional({ description: 'Optional replacement base64 prescription scan/PDF' })
  @IsOptional()
  @IsString()
  fileContentBase64?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional({ type: [PrescriptionItemInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PrescriptionItemInputDto)
  items?: PrescriptionItemInputDto[];
}
