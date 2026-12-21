import { z } from 'zod';

/**
 * Konfiguration aus Umgebungsvariablen, beim Start mit Zod geprüft (ARC-019).
 * Ungültige oder fehlende Werte brechen den Start ab.
 */
const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

export const configSchema = z
  .object({
    APP_ENV: z.enum(['development', 'test', 'staging', 'production']),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    POSTGRES_HOST: z.string().min(1).default('127.0.0.1'),
    POSTGRES_PORT: z.coerce.number().int().default(5432),
    BOHO_DB_NAME: z.string().min(1).default('boho'),
    BOHO_APP_PASSWORD: z.string().min(16),
    BOHO_SYSTEM_PASSWORD: z.string().min(16),
    REDIS_HOST: z.string().min(1).default('127.0.0.1'),
    REDIS_PORT: z.coerce.number().int().default(6379),
    REDIS_PASSWORD: z.string().min(16),
    REDIS_KEY_PREFIX: z.string().default('boho:'),
    JWT_SECRET: z.string().min(32),
    FIELD_ENCRYPTION_KEYS: z.string().min(10),
    /** Schlüssel für den HMAC der Gutscheincodes (Suche ohne Klartext, SEC-022); nicht rotierbar ohne Neuberechnung */
    VOUCHER_CODE_HASH_KEY: z.string().min(32),
    COOKIE_SECURE: bool.default(true),
    TRUST_PROXY: bool.default(false),
    ADMIN_WEB_ORIGIN: z.url().default('http://localhost:3000'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    SENTRY_DSN: z.string().optional().transform((v) => (v ? v : undefined)),
    APP_VERSION: z.string().default('0.1.0'),
    /** Malwareprüfung für Uploads (SEC-011); `test` nur in Entwicklung und Tests */
    FILE_SCANNER: z.enum(['clamav', 'test']).default('test'),
    CLAMAV_HOST: z.string().min(1).default('127.0.0.1'),
    CLAMAV_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
    /** Lokaler Objektspeicher (Entwicklung); S3-kompatibel nach Hosting-Entscheidung (Q-TEC-01) */
    FILE_STORAGE_DIR: z.string().min(1).default('.data/files'),
    /** Zahlungsanbieter-Simulator (DEC-066): nur Entwicklung, Test und Staging; Geheimnis aus dem Secret-Store */
    PAYMENT_SIMULATOR_WEBHOOK_SECRET: z.string().min(16).optional(),
    /** Simulator: so lange „wartet“ das Terminal, bevor die Karte als vorgehalten gilt */
    PAYMENT_SIMULATOR_APPROVE_MS: z.coerce.number().int().min(0).max(120_000).default(3_000),
  })
  .superRefine((c, ctx) => {
    const cloud = c.APP_ENV === 'staging' || c.APP_ENV === 'production';
    if (cloud && !c.COOKIE_SECURE) {
      ctx.addIssue({ code: 'custom', path: ['COOKIE_SECURE'], message: 'must be true in staging/production (SEC-002)' });
    }
    if (cloud && c.FILE_SCANNER !== 'clamav') {
      ctx.addIssue({ code: 'custom', path: ['FILE_SCANNER'], message: 'must be clamav in staging/production (SEC-011)' });
    }
    if (c.APP_ENV === 'production' && c.PAYMENT_SIMULATOR_WEBHOOK_SECRET) {
      ctx.addIssue({ code: 'custom', path: ['PAYMENT_SIMULATOR_WEBHOOK_SECRET'], message: 'simulator not allowed in production (PAY-023)' });
    }
    if (cloud && !c.ADMIN_WEB_ORIGIN.startsWith('https://')) {
      ctx.addIssue({ code: 'custom', path: ['ADMIN_WEB_ORIGIN'], message: 'must use https in staging/production' });
    }
  });

export type AppConfig = z.infer<typeof configSchema>;

export class ConfigError extends Error {
  constructor(public readonly issues: { path: string; message: string }[]) {
    super(`invalid configuration: ${issues.map((i) => `${i.path} (${i.message})`).join(', ')}`);
  }
}

/** Liest und prüft die Konfiguration. Werte selbst erscheinen nie in Fehlermeldungen. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = configSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigError(parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
  }
  return parsed.data;
}
