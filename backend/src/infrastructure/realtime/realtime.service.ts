import { Injectable, Logger } from '@nestjs/common';

export interface RealtimeEvent {
  channel: string;
  event: string;
  payload: Record<string, unknown>;
  publishedAt: string;
}

@Injectable()
export class RealtimeService {
  private readonly logger = new Logger(RealtimeService.name);
  public readonly publishedEvents: RealtimeEvent[] = [];

  async publish(channel: string, event: string, payload: Record<string, unknown>): Promise<void> {
    const record: RealtimeEvent = {
      channel,
      event,
      payload,
      publishedAt: new Date().toISOString(),
    };
    this.publishedEvents.push(record);
    this.logger.debug(`Realtime event [${channel}:${event}]`);
  }
}
