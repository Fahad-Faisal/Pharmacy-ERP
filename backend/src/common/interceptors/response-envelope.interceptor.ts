import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<FastifyRequest & { correlationId?: string }>();
    const correlationId = req.correlationId || 'unknown';

    return next.handle().pipe(
      map((payload: unknown) => {
        if (
          payload &&
          typeof payload === 'object' &&
          'success' in payload &&
          typeof (payload as Record<string, unknown>).success === 'boolean'
        ) {
          return payload;
        }
        if (payload && typeof payload === 'object' && 'items' in payload && 'meta' in payload) {
          const paginated = payload as { items: unknown; meta: unknown };
          return {
            success: true,
            data: paginated.items,
            meta: paginated.meta,
            correlationId,
          };
        }
        return {
          success: true,
          data: payload ?? null,
          meta: null,
          correlationId,
        };
      }),
    );
  }
}
