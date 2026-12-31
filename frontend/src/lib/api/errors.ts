export interface ApiSuccessEnvelope<T, M = null> {
  success: true;
  data: T;
  meta: M;
  correlationId: string;
}

export interface ApiErrorEnvelope {
  success: false;
  error: {
    code: string;
    message: string;
    details: Record<string, unknown> | null;
  };
  correlationId: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly correlationId: string;
  public readonly details: Record<string, unknown> | null;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    correlationId: string;
    details?: Record<string, unknown> | null;
  }) {
    super(params.message);
    this.name = 'ApiClientError';
    this.status = params.status;
    this.code = params.code;
    this.correlationId = params.correlationId;
    this.details = params.details ?? null;
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }

  get isForbidden(): boolean {
    return this.status === 403;
  }

  get isRetryable(): boolean {
    return this.status === 502 || this.status === 503 || this.status === 504;
  }
}
