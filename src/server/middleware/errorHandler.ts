import type { NextFunction, Request, Response } from 'express';
import type { ApiErrorPayload } from '../../shared/types.ts';
import {
  isDatabaseRecordNotFoundError,
  isDatabaseSchemaMissingError,
  isDatabaseUnavailableError,
  isDatabaseUniqueConstraintError,
} from '../db/prisma.ts';
import { logger } from '../utils/logger.ts';

export class HttpError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly fields?: Record<string, string>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    fields?: Record<string, string>,
  ) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.fields = fields;
    this.name = 'HttpError';
  }
}

export function notFoundApiHandler(req: Request, res: Response) {
  const payload: ApiErrorPayload = {
    error: {
      code: 'NOT_FOUND',
      message: `API endpoint ${req.method} ${req.path} was not found.`,
      requestId: typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined,
    },
  };
  res.status(404).json(payload);
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
) {
  const requestId = typeof res.locals.requestId === 'string' ? res.locals.requestId : undefined;

  if (err instanceof HttpError) {
    const payload: ApiErrorPayload = {
      error: {
        code: err.code,
        message: err.message,
        ...(err.fields ? { fields: err.fields } : {}),
        requestId,
      },
    };
    res.status(err.statusCode).json(payload);
    return;
  }

  // Handle malformed JSON request bodies safely without returning 500.
  if (
    err instanceof SyntaxError &&
    typeof (err as { status?: unknown }).status === 'number' &&
    (err as { status?: number }).status === 400
  ) {
    const payload: ApiErrorPayload = {
      error: {
        code: 'INVALID_JSON',
        message: 'Request body must contain valid JSON.',
        requestId,
      },
    };
    res.status(400).json(payload);
    return;
  }

  if (isDatabaseUnavailableError(err)) {
    const payload: ApiErrorPayload = {
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message:
          'MySQL database is currently unreachable. Start your MySQL server and verify DATABASE_URL.',
        requestId,
      },
    };
    res.status(503).json(payload);
    return;
  }

  if (isDatabaseSchemaMissingError(err)) {
    const payload: ApiErrorPayload = {
      error: {
        code: 'DATABASE_MIGRATION_REQUIRED',
        message:
          'Database tables or columns are missing. Run Prisma migrations (npm run prisma:migrate:deploy).',
        requestId,
      },
    };
    res.status(503).json(payload);
    return;
  }

  if (isDatabaseUniqueConstraintError(err)) {
    const payload: ApiErrorPayload = {
      error: {
        code: 'CONFLICT',
        message: 'A record with that unique value already exists.',
        requestId,
      },
    };
    res.status(409).json(payload);
    return;
  }

  if (isDatabaseRecordNotFoundError(err)) {
    const payload: ApiErrorPayload = {
      error: {
        code: 'NOT_FOUND',
        message: 'The requested record could not be found.',
        requestId,
      },
    };
    res.status(404).json(payload);
    return;
  }

  // Never expose raw stack traces or database details in HTTP responses.
  logger.error('Unhandled server error', {
    requestId,
    message: err instanceof Error ? err.message : 'Unknown error',
    name: err instanceof Error ? err.name : 'UnknownError',
  });

  const payload: ApiErrorPayload = {
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected server error occurred.',
      requestId,
    },
  };
  res.status(500).json(payload);
}
