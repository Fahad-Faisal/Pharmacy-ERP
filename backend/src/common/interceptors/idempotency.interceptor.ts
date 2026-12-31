import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import * as crypto from 'crypto';
import { FastifyReply, FastifyRequest } from 'fastify';
import { Observable, of } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';
import { IDEMPOTENT_KEY } from '../decorators/auth.decorators';
import { IdempotencyConflictError } from '../errors/domain.errors';
import { DatabaseService } from '../../infrastructure/database/database.service';
import type { ActorPrincipal } from '../context/request-context';

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly db: DatabaseService,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const isIdempotent = this.reflector.getAllAndOverride<boolean>(IDEMPOTENT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!isIdempotent) {
      return next.handle();
    }

    const http = context.switchToHttp();
    const req = http.getRequest<FastifyRequest & { actor?: ActorPrincipal }>();
    const reply = http.getResponse<FastifyReply>();
    const rawKey = req.headers['idempotency-key'];
    const idempotencyKey = typeof rawKey === 'string' ? rawKey.trim() : '';

    if (!idempotencyKey) {
      return next.handle();
    }

    const scopeKey = `${req.actor?.userId || 'anon'}:${req.method}:${req.url.split('?')[0]}`;
    const requestHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(req.body ?? {}))
      .digest('hex');

    const existing = await this.db.query<{
      request_hash: string;
      status: string;
      response_status: number | null;
      response_body: unknown;
    }>(
      `SELECT request_hash, status, response_status, response_body
       FROM idempotency_keys
       WHERE scope_key = $1 AND idempotency_key = $2 AND expires_at > NOW()`,
      [scopeKey, idempotencyKey],
    );

    if (existing.rows.length > 0) {
      const row = existing.rows[0]!;
      if (row.request_hash !== requestHash) {
        throw new IdempotencyConflictError();
      }
      if (row.status === 'COMPLETED' && row.response_body) {
        if (row.response_status) {
          void reply.status(row.response_status);
        }
        return of(row.response_body);
      }
      throw new IdempotencyConflictError(
        'A request with this Idempotency-Key is currently in progress',
      );
    }

    await this.db.query(
      `INSERT INTO idempotency_keys (scope_key, idempotency_key, request_hash, status, expires_at)
       VALUES ($1, $2, $3, 'IN_PROGRESS', NOW() + INTERVAL '24 hours')
       ON CONFLICT (scope_key, idempotency_key) DO NOTHING`,
      [scopeKey, idempotencyKey, requestHash],
    );

    return next.handle().pipe(
      switchMap(async (data) => {
        await this.db.query(
          `UPDATE idempotency_keys
           SET status = 'COMPLETED', response_status = $3, response_body = $4::jsonb
           WHERE scope_key = $1 AND idempotency_key = $2`,
          [
            scopeKey,
            idempotencyKey,
            reply.statusCode || 200,
            JSON.stringify({ success: true, data }),
          ],
        );
        return data;
      }),
      catchError(async (err) => {
        await this.db.query(
          `DELETE FROM idempotency_keys WHERE scope_key = $1 AND idempotency_key = $2`,
          [scopeKey, idempotencyKey],
        );
        throw err;
      }),
    );
  }
}
