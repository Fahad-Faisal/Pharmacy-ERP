import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/pagination/pagination.dto';

export class ListOrdersQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Search by order number, customer name, or phone' })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiPropertyOptional({ description: 'Filter by order status' })
  @IsOptional()
  @IsString()
  status?: string;
}

export class OrderLineInputDto {
  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty({ example: '10.0000' })
  @IsNumberString()
  quantity!: string;
}

export class CreateOrderDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  patientId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  deliveryAddressId?: string;

  @ApiProperty({ enum: ['STANDARD', 'EXPRESS', 'PICKUP_POINT'], default: 'STANDARD' })
  @IsIn(['STANDARD', 'EXPRESS', 'PICKUP_POINT'])
  deliveryMode!: 'STANDARD' | 'EXPRESS' | 'PICKUP_POINT';

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  pickupLocationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  prescriptionId?: string;

  @ApiPropertyOptional({ enum: ['PLATFORM', 'FULFILLMENT_SOURCE', 'HYBRID'], default: 'PLATFORM' })
  @IsOptional()
  @IsIn(['PLATFORM', 'FULFILLMENT_SOURCE', 'HYBRID'])
  paymentCollectionMode?: 'PLATFORM' | 'FULFILLMENT_SOURCE' | 'HYBRID';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  promoCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiProperty({ type: [OrderLineInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => OrderLineInputDto)
  lines!: OrderLineInputDto[];
}

export class AvailabilityDecisionDto {
  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  proposalVersion!: number;

  @ApiProperty({ enum: ['PROCEED_WITH_AVAILABLE', 'WAIT', 'CANCEL'] })
  @IsIn(['PROCEED_WITH_AVAILABLE', 'WAIT', 'CANCEL'])
  decision!: 'PROCEED_WITH_AVAILABLE' | 'WAIT' | 'CANCEL';
}

export class CancelOrderDto {
  @ApiProperty()
  @IsString()
  reason!: string;
}

export class RequestReturnDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  fulfillmentId?: string;

  @ApiProperty()
  @IsString()
  reason!: string;

  @ApiProperty({ example: '150.00' })
  @IsNumberString()
  refundAmount!: string;
}

export class AttachPrescriptionDto {
  @ApiProperty()
  @IsUUID()
  prescriptionId!: string;
}

export class ListOrderReturnsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    enum: ['REQUESTED', 'APPROVED', 'RECEIVED_AT_WAREHOUSE', 'REFUNDED', 'REJECTED'],
  })
  @IsOptional()
  @IsIn(['REQUESTED', 'APPROVED', 'RECEIVED_AT_WAREHOUSE', 'REFUNDED', 'REJECTED'])
  status?: string;
}

export class ReturnDecisionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;
}

export class ReceiveReturnRestockDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  locationId?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  restock?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}
