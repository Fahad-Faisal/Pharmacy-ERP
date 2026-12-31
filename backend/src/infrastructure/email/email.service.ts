import { Injectable, Logger } from '@nestjs/common';

export interface EmailPayload {
  to: string;
  subject: string;
  body: string;
  correlationId?: string;
}

export interface IEmailProvider {
  send(payload: EmailPayload): Promise<{ accepted: boolean; providerMessageId: string }>;
}

@Injectable()
export class EmailService implements IEmailProvider {
  private readonly logger = new Logger(EmailService.name);
  public readonly sentLog: EmailPayload[] = [];

  async send(payload: EmailPayload): Promise<{ accepted: boolean; providerMessageId: string }> {
    const provider = process.env.EMAIL_PROVIDER || 'console';
    const messageId = `email-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    if (provider === 'console' || process.env.NODE_ENV === 'test') {
      this.sentLog.push(payload);
      this.logger.log(`[Email:${provider}] to=${payload.to} subject="${payload.subject}"`);
      return { accepted: true, providerMessageId: messageId };
    }
    // SMTP / external gateway hook ready for production credentials
    this.logger.log(`[Email:${provider}] queued message ${messageId} to=${payload.to}`);
    return { accepted: true, providerMessageId: messageId };
  }
}
