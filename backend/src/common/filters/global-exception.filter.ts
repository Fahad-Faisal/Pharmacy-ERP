import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';
import { DomainError } from '../errors/domain.errors';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const reply = ctx.getResponse<FastifyReply>();
    const request = ctx.getRequest<FastifyRequest & { correlationId?: string }>();
    const correlationId = request.correlationId || 'unknown';
    const isProduction = process.env.NODE_ENV === 'production';

    if (exception instanceof DomainError) {
      void reply.status(exception.httpStatus).send({
        success: false,
        error: {
          code: exception.code,
          message: exception.message,
          details: exception.details ?? null,
        },
        correlationId,
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      const message =
        typeof response === 'string'
          ? response
          : ((response as Record<string, unknown>).message ?? exception.message);

      void reply.status(status).send({
        success: false,
        error: {
          code: `HTTP_${status}`,
          message: Array.isArray(message) ? message.join('; ') : String(message),
          details: typeof response === 'object' && response !== null ? response : null,
        },
        correlationId,
      });
      return;
    }

    // Never expose internal database errors, SQL, or stack traces in API responses
    this.logger.error(
      {
        correlationId,
        path: request.url,
        method: request.method,
        err: exception instanceof Error ? exception.message : String(exception),
        stack: isProduction ? undefined : exception instanceof Error ? exception.stack : undefined,
      },
      'Unhandled exception',
    );

    void reply.status(HttpStatus.INTERNAL_SERVER_ERROR).send({
      success: false,
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected internal error occurred',
        details: null,
      },
      correlationId,
    });
  }
}
