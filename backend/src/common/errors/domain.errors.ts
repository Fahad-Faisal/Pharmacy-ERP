export type DomainErrorCode =
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'FORBIDDEN_SCOPE'
  | 'INSUFFICIENT_STOCK'
  | 'BATCH_RESTRICTED'
  | 'PRESCRIPTION_REQUIRED'
  | 'LEDGER_IMBALANCE'
  | 'FISCAL_PERIOD_CLOSED'
  | 'IDEMPOTENCY_CONFLICT'
  | 'INVALID_STATE_TRANSITION';

export class DomainError extends Error {
  public readonly code: DomainErrorCode;
  public readonly httpStatus: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: DomainErrorCode,
    message: string,
    httpStatus = 400,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

export class NotFoundError extends DomainError {
  constructor(resource: string, identifier?: string) {
    super(
      'NOT_FOUND',
      identifier ? `${resource} (${identifier}) was not found` : `${resource} was not found`,
      404,
      { resource, identifier },
    );
  }
}

export class ConflictError extends DomainError {
  constructor(message: string, details?: Record<string, unknown>) {
    super('CONFLICT', message, 409, details);
  }
}

export class ValidationDomainError extends DomainError {
  constructor(message: string, details?: Record<string, unknown>) {
    super('VALIDATION_ERROR', message, 400, details);
  }
}

export class UnauthorizedError extends DomainError {
  constructor(message = 'Authentication is required') {
    super('UNAUTHORIZED', message, 401);
  }
}

export class ForbiddenError extends DomainError {
  constructor(message = 'You do not have permission to perform this action') {
    super('FORBIDDEN', message, 403);
  }
}

export class ForbiddenScopeError extends DomainError {
  constructor(message = 'Access denied outside your assigned organization or location scope') {
    super('FORBIDDEN_SCOPE', message, 403);
  }
}

export class InsufficientStockError extends DomainError {
  constructor(productId: string, requested: string, available: string) {
    super(
      'INSUFFICIENT_STOCK',
      `Insufficient available stock for product ${productId}: requested ${requested}, available ${available}`,
      409,
      { productId, requested, available },
    );
  }
}

export class BatchRestrictedError extends DomainError {
  constructor(batchId: string, reason: string) {
    super('BATCH_RESTRICTED', `Batch ${batchId} cannot be allocated: ${reason}`, 409, {
      batchId,
      reason,
    });
  }
}

export class PrescriptionRequiredError extends DomainError {
  constructor(message = 'Approved prescription is required before dispensing RX medicines') {
    super('PRESCRIPTION_REQUIRED', message, 422);
  }
}

export class LedgerImbalanceError extends DomainError {
  constructor(debitTotal: string, creditTotal: string) {
    super(
      'LEDGER_IMBALANCE',
      `Journal entry does not balance: debit=${debitTotal}, credit=${creditTotal}`,
      422,
      { debitTotal, creditTotal },
    );
  }
}

export class IdempotencyConflictError extends DomainError {
  constructor(message = 'Idempotency key reused with a different request payload') {
    super('IDEMPOTENCY_CONFLICT', message, 409);
  }
}

export class InvalidStateTransitionError extends DomainError {
  constructor(entity: string, fromState: string, toState: string) {
    super(
      'INVALID_STATE_TRANSITION',
      `Cannot transition ${entity} from ${fromState} to ${toState}`,
      422,
      { entity, fromState, toState },
    );
  }
}
