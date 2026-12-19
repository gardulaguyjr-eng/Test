import type { ErrorCode } from '@boho/validation';

/** Fachlicher API-Fehler: nur Code und optionale Details, nie sichtbare Texte (I18N-003). */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    public readonly details?: unknown,
    public readonly headers?: Record<string, string>,
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

export const unauthenticated = (code: ErrorCode = 'UNAUTHENTICATED') => new ApiError(401, code);
export const forbidden = (code: ErrorCode = 'FORBIDDEN') => new ApiError(403, code);
export const notFound = (code: ErrorCode = 'NOT_FOUND') => new ApiError(404, code);
export const conflict = (code: ErrorCode = 'CONFLICT_VERSION', details?: unknown) => new ApiError(409, code, details);
export const badRequest = (code: ErrorCode, details?: unknown) => new ApiError(400, code, details);
