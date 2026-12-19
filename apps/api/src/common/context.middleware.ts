import { randomUUID } from 'node:crypto';
import type { NextFunction, Response } from 'express';
import { parseCookie } from 'cookie';
import { truncateIp, type ContextRequest } from './context.js';

const CORRELATION_RE = /^[A-Za-z0-9._-]{8,64}$/;

/** Korrelations-ID je Anfrage (ARC-017), Cookies, IP und User-Agent. */
export function contextMiddleware(req: ContextRequest, res: Response, next: NextFunction): void {
  const incoming = req.header('x-correlation-id');
  const correlationId = incoming && CORRELATION_RE.test(incoming) ? incoming : randomUUID();
  res.setHeader('x-correlation-id', correlationId);
  (req as unknown as { cookies: Record<string, string | undefined> }).cookies = parseCookie(req.header('cookie') ?? '');
  const ip = req.ip ?? req.socket.remoteAddress ?? '';
  req.ctx = {
    correlationId,
    ip,
    ipTruncated: truncateIp(ip),
    userAgent: (req.header('user-agent') ?? '').slice(0, 300) || null,
    input: { body: undefined, query: undefined, params: undefined },
    authViaCookie: false,
  };
  next();
}

export function cookiesOf(req: ContextRequest): Record<string, string | undefined> {
  return (req as unknown as { cookies: Record<string, string | undefined> }).cookies ?? {};
}
