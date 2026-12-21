import { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { AppError, ERROR_CODES } from '@bugsnap/shared';
import { logger } from '../logger.js';

export function globalErrorHandler(
  error: FastifyError | AppError | Error,
  request: FastifyRequest,
  reply: FastifyReply
): void {
  const requestId = request.id || 'req_unknown';

  if (error instanceof AppError) {
    if (error.statusCode >= 500) {
      logger.error('Operational server error', {
        requestId,
        code: error.code,
        statusCode: error.statusCode,
        path: request.url,
        message: error.message,
      });
    }
    if (error.code === ERROR_CODES.RATE_LIMITED || error.code === ERROR_CODES.QUEUE_FULL) {
      reply.header('Retry-After', '5');
    }
    reply.status(error.statusCode).send({
      ok: false,
      error: {
        code: error.code,
        message: error.message,
        ...(error.details !== undefined ? { details: error.details } : {}),
      },
      requestId,
    });
    return;
  }

  if (error instanceof ZodError) {
    reply.status(400).send({
      ok: false,
      error: {
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Validation failed',
        details: error.flatten().fieldErrors,
      },
      requestId,
    });
    return;
  }

  const fastifyErr = error as FastifyError;
  if (fastifyErr.statusCode === 413) {
    reply.status(413).send({
      ok: false,
      error: {
        code: ERROR_CODES.PAYLOAD_TOO_LARGE,
        message: 'Request payload exceeds allowed size limit',
      },
      requestId,
    });
    return;
  }

  if (fastifyErr.statusCode && fastifyErr.statusCode >= 400 && fastifyErr.statusCode < 500) {
    reply.status(fastifyErr.statusCode).send({
      ok: false,
      error: {
        code: ERROR_CODES.VALIDATION_ERROR,
        message: fastifyErr.message || 'Bad request',
      },
      requestId,
    });
    return;
  }

  // Never leak stack traces, internal SQL messages, or secrets to clients
  logger.error('Unhandled server exception', {
    requestId,
    method: request.method,
    path: request.url,
    errorName: error.name,
    errorMessage: error.message,
  });

  reply.status(500).send({
    ok: false,
    error: {
      code: ERROR_CODES.INTERNAL_ERROR,
      message: 'An unexpected server error occurred. Please reference the request ID.',
    },
    requestId,
  });
}

export function ok<T>(reply: FastifyReply, data: T, statusCode = 200) {
  return reply.status(statusCode).send({
    ok: true,
    data,
    requestId: reply.request.id,
  });
}
