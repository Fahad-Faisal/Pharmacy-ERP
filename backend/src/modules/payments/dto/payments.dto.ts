import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNumberString, IsOptional, IsString, IsUUID } from 'class-validator';

export class CreatePaymentIntentDto {
  @ApiProperty()
  @IsUUID()
  orderId!: string;

  @ApiProperty({
    enum: ['CASH_ON_DELIVERY', 'BKASH', 'NAGAD', 'SSLCOMMERZ_CARD', 'BANK_TRANSFER', 'WALLET'],
  })
  @IsIn(['CASH_ON_DELIVERY', 'BKASH', 'NAGAD', 'SSLCOMMERZ_CARD', 'BANK_TRANSFER', 'WALLET'])
  paymentMethod!:
    'CASH_ON_DELIVERY' | 'BKASH' | 'NAGAD' | 'SSLCOMMERZ_CARD' | 'BANK_TRANSFER' | 'WALLET';

  @ApiProperty({ enum: ['PLATFORM', 'FULFILLMENT_SOURCE'] })
  @IsIn(['PLATFORM', 'FULFILLMENT_SOURCE'])
  collectionSource!: 'PLATFORM' | 'FULFILLMENT_SOURCE';

  @ApiProperty()
  @IsUUID()
  collectingOrganizationId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  fulfillmentId?: string;

  @ApiProperty({ example: '250.00' })
  @IsNumberString()
  amount!: string;

  @ApiPropertyOptional({ example: 'BKASH' })
  @IsOptional()
  @IsString()
  providerName?: string;
}

export class CapturePaymentDto {
  @ApiProperty({ example: 'TRX-BKASH-998811' })
  @IsString()
  providerReference!: string;

  @ApiProperty({ example: '250.00' })
  @IsNumberString()
  capturedAmount!: string;
}

export class IssueRefundDto {
  @ApiProperty()
  @IsUUID()
  paymentIntentId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  orderReturnId?: string;

  @ApiProperty({ example: '100.00' })
  @IsNumberString()
  amount!: string;

  @ApiProperty()
  @IsString()
  reason!: string;
}

export class CancelPaymentIntentDto {
  @ApiPropertyOptional({ example: 'Customer abandoned checkout' })
  @IsOptional()
  @IsString()
  reason?: string;
}

export class RejectRefundDto {
  @ApiProperty({ example: 'Duplicate refund request' })
  @IsString()
  reason!: string;
}
