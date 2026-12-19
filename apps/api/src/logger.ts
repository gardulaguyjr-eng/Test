import pino, { type Logger } from 'pino';

/**
 * Strukturierte JSON-Logs mit Redaktion (ARC-018, SEC-012, MON-012, PRV-016):
 * keine Passwörter, PINs, Tokens, Codes, Cookies; E-Mail-Adressen nur maskiert.
 */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.currentPassword',
  '*.newPassword',
  '*.initialPassword',
  '*.pin',
  '*.currentPin',
  '*.newPin',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.challengeToken',
  '*.code',
  '*.recoveryCode',
  '*.recoveryCodes',
  '*.assertion',
  '*.secret',
  '*.otpauthUri',
  'password',
  'pin',
  'token',
  'code',
];

const EMAIL_RE = /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;

/** a***@example.com */
export function maskEmail(text: string): string {
  return text.replace(EMAIL_RE, (_m, first: string, domain: string) => `${first}***@${domain}`);
}

function maskDeep(value: unknown, depth = 0): unknown {
  if (depth > 6) return value;
  if (typeof value === 'string') return maskEmail(value);
  if (Array.isArray(value)) return value.map((v) => maskDeep(v, depth + 1));
  if (value && typeof value === 'object' && !(value instanceof Error)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = maskDeep(v, depth + 1);
    return out;
  }
  return value;
}

export function createLogger(level: string, destination?: pino.DestinationStream, service = 'boho-api'): Logger {
  return pino(
    {
      level,
      base: { service },
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
      formatters: {
        log: (obj) => maskDeep(obj) as Record<string, unknown>,
      },
      hooks: {
        logMethod(args, method) {
          const masked = args.map((a) => (typeof a === 'string' ? maskEmail(a) : a)) as Parameters<typeof method>;
          method.apply(this, masked);
        },
      },
    },
    destination,
  );
}
