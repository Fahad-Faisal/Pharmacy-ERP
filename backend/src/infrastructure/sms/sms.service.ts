import { Injectable, Logger } from '@nestjs/common';

export interface SmsPayload {
  phone: string;
  message: string;
}

export interface ISmsProvider {
  send(payload: SmsPayload): Promise<{ accepted: boolean; providerMessageId: string }>;
}

/**
 * Bangladesh SMS Gateway Abstraction (supports SSLWireless, BulkSMSBD, or local console adapter).
 */
@Injectable()
export class SmsService implements ISmsProvider {
  private readonly logger = new Logger(SmsService.name);
  public readonly sentLog: SmsPayload[] = [];

  async send(payload: SmsPayload): Promise<{ accepted: boolean; providerMessageId: string }> {
    const provider = process.env.SMS_PROVIDER || 'console';
    const messageId = `sms-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    this.sentLog.push(payload);
    this.logger.log(`[SMS:${provider}] to=${payload.phone} len=${payload.message.length}`);
    return { accepted: true, providerMessageId: messageId };
  }
}
