import { ERROR_CODES, ErrorCode } from './constants.js';

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  constructor(
    code: ErrorCode,
    message: string,
    statusCode = 400,
    details?: unknown,
    isOperational = true
  ) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
    this.isOperational = isOperational;
    Error.captureStackTrace?.(this, AppError);
  }
}

export const Errors = {
  unauthorized: (msg = 'Authentication required') =>
    new AppError(ERROR_CODES.UNAUTHORIZED, msg, 401),
  forbidden: (msg = 'You do not have permission to perform this action') =>
    new AppError(ERROR_CODES.FORBIDDEN, msg, 403),
  notFound: (msg = 'Resource not found') =>
    new AppError(ERROR_CODES.NOT_FOUND, msg, 404),
  conflict: (msg = 'Resource already exists') =>
    new AppError(ERROR_CODES.CONFLICT, msg, 409),
  validation: (msg = 'Invalid request data', details?: unknown) =>
    new AppError(ERROR_CODES.VALIDATION_ERROR, msg, 400, details),
  rateLimited: (msg = 'Too many requests, please retry shortly') =>
    new AppError(ERROR_CODES.RATE_LIMITED, msg, 429),
  queueFull: (msg = 'Ingestion queue is at capacity, please retry with backoff') =>
    new AppError(ERROR_CODES.QUEUE_FULL, msg, 503),
  payloadTooLarge: (msg = 'Request payload exceeds allowed size limit') =>
    new AppError(ERROR_CODES.PAYLOAD_TOO_LARGE, msg, 413),
  originNotAuthorized: (msg = 'Request origin is not authorized for this project') =>
    new AppError(ERROR_CODES.ORIGIN_NOT_AUTHORIZED, msg, 403),
  serviceUnavailable: (msg = 'Service temporarily unavailable') =>
    new AppError(ERROR_CODES.SERVICE_UNAVAILABLE, msg, 503),
};

export interface ApiSuccessResponse<T> {
  ok: true;
  data: T;
  requestId: string;
}

export interface ApiErrorResponse {
  ok: false;
  error: {
    code: ErrorCode;
    message: string;
    details?: unknown;
  };
  requestId: string;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}
