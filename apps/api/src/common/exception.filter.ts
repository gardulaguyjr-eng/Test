import { ArgumentsHost, Catch, HttpException, type ExceptionFilter } from '@nestjs/common';
import type { Logger } from 'pino';
import type { Response } from 'express';
import * as Sentry from '@sentry/node';
import { ZodError } from 'zod';
import { ApiError } from './api-error.js';
import type { ContextRequest } from './context.js';

/** Einheitliches Fehlerformat { error: { code, details }, correlationId } – nur Codes (I18N-003). */
let errorLogger: Pick<Logger, 'error'> = { error: () => undefined } as unknown as Pick<Logger, 'error'>;
export function setErrorLogger(logger: Pick<Logger, 'error'>): void {
  errorLogger = logger;
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<ContextRequest>();
    const res = http.getResponse<Response>();
    const correlationId = req.ctx?.correlationId ?? 'unknown';
    let status = 500;
    let body: { code: string; details?: unknown } = { code: 'INTERNAL_ERROR' };

    if (exception instanceof ApiError) {
      status = exception.status;
      body = { code: exception.code, ...(exception.details !== undefined ? { details: exception.details } : {}) };
      for (const [k, v] of Object.entries(exception.headers ?? {})) res.setHeader(k, v);
    } else if (exception instanceof ZodError) {
      status = 400;
      body = { code: 'VALIDATION_FAILED', details: exception.issues.map((i) => ({ path: i.path.join('.'), code: i.code })) };
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      body = { code: status === 404 ? 'NOT_FOUND' : status === 413 ? 'VALIDATION_FAILED' : status < 500 ? 'VALIDATION_FAILED' : 'INTERNAL_ERROR' };
    } else if (isPrismaKnown(exception) && exception.code === 'P2002') {
      status = 409;
      body = { code: 'CONFLICT_VERSION' };
    } else if (isBodyParserError(exception)) {
      status = exception.status;
      body = { code: 'VALIDATION_FAILED' };
    }

    if (status >= 500) {
      errorLogger.error({ err: exception, correlationId }, 'unhandled error');
      Sentry.captureException(exception, { tags: { correlationId } });
    }
    res.status(status).json({ error: body, correlationId });
  }
}

function isPrismaKnown(e: unknown): e is { code: string } {
  return typeof e === 'object' && e !== null && (e as { name?: string }).name === 'PrismaClientKnownRequestError';
}

function isBodyParserError(e: unknown): e is { status: number } {
  return typeof e === 'object' && e !== null && typeof (e as { status?: unknown }).status === 'number' && (e as { type?: unknown }).type !== undefined;
}
