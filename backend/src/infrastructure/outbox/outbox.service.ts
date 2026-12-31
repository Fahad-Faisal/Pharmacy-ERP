import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import type { AppConfig } from '../../config/app.config';

export interface OutboxEventInput {
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
  correlationId?: string;
}

export interface OutboxEventRow {
  id: string;
  event_type: string;
  aggregate_type: string;
  aggregate_id: string;
  payload: Record<string, unknown>;
  correlation_id: string | null;
  attempts: number;
}

export type OutboxHandler = (event: OutboxEventRow) => Promise<void>;

@Injectable()
export class OutboxService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxService.name);
  private readonly handlers = new Map<string, OutboxHandler[]>();
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly db: DatabaseService,
    private readonly configService: ConfigService,
  ) {}

  onModuleInit(): void {
    const cfg = this.configService.get<AppConfig['outbox']>('app.outbox');
    if (cfg?.enabled && process.env.NODE_ENV !== 'test') {
      this.timer = setInterval(() => {
        void this.processPendingBatch(20).catch((err) => {
          this.logger.warn(`Outbox poll cycle error: ${err instanceof Error ? err.message : err}`);
        });
      }, cfg.pollIntervalMs || 5000);
      this.timer.unref();
    }
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  registerHandler(eventType: string, handler: OutboxHandler): void {
    const existing = this.handlers.get(eventType) || [];
    existing.push(handler);
    this.handlers.set(eventType, existing);
  }

  /**
   * Must be called with the active transactional PoolClient so events are never published
   * before the business transaction commits.
   */
  async enqueue(client: PoolClient, input: OutboxEventInput): Promise<string> {
    const res = await client.query<{ id: string }>(
      `INSERT INTO domain_outbox_events (event_type, aggregate_type, aggregate_id, payload, correlation_id)
       VALUES ($1, $2, $3, $4::jsonb, $5)
       RETURNING id`,
      [
        input.eventType,
        input.aggregateType,
        input.aggregateId,
        JSON.stringify(input.payload),
        input.correlationId || null,
      ],
    );
    return res.rows[0]!.id;
  }

  async processPendingBatch(limit = 20): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let processedCount = 0;

    try {
      const events = await this.db.withTransaction(async (client) => {
        const res = await client.query<OutboxEventRow>(
          `SELECT id, event_type, aggregate_type, aggregate_id, payload, correlation_id, attempts
           FROM domain_outbox_events
           WHERE status IN ('PENDING', 'FAILED') AND next_attempt_at <= NOW()
           ORDER BY created_at ASC
           LIMIT $1
           FOR UPDATE SKIP LOCKED`,
          [limit],
        );

        if (res.rows.length > 0) {
          const ids = res.rows.map((r) => r.id);
          await client.query(
            `UPDATE domain_outbox_events SET status = 'PROCESSING' WHERE id = ANY($1::uuid[])`,
            [ids],
          );
        }
        return res.rows;
      });

      for (const evt of events) {
        try {
          const registered = this.handlers.get(evt.event_type) || [];
          for (const handler of registered) {
            await handler(evt);
          }
          await this.db.query(
            `UPDATE domain_outbox_events
             SET status = 'PROCESSED', processed_at = NOW(), last_error = NULL
             WHERE id = $1`,
            [evt.id],
          );
          processedCount++;
        } catch (err) {
          const nextAttempts = evt.attempts + 1;
          const status = nextAttempts >= 5 ? 'DEAD_LETTER' : 'FAILED';
          const backoffSeconds = Math.min(300, Math.pow(2, nextAttempts) * 5);
          await this.db.query(
            `UPDATE domain_outbox_events
             SET status = $2,
                 attempts = $3,
                 last_error = $4,
                 next_attempt_at = NOW() + ($5 || ' seconds')::interval
             WHERE id = $1`,
            [
              evt.id,
              status,
              nextAttempts,
              err instanceof Error ? err.message : String(err),
              String(backoffSeconds),
            ],
          );
        }
      }
      return processedCount;
    } finally {
      this.running = false;
    }
  }
}
