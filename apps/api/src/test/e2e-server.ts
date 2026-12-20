/**
 * Startet die API für End-to-End-Tests mit einer frischen, fiktiven Testdatenbank (TST-005).
 * Niemals gegen Entwicklungs- oder Produktionsdaten: Name muss mit boho_test_ beginnen.
 */
import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedDemo } from '@boho/database';
import { createTestDatabase } from '@boho/test-utils';
import { createApp } from '../bootstrap.js';
import { loadConfig } from '../config.js';
import { createLogger } from '../logger.js';
import { PASSWORD, PIN } from './harness.js';

const name = process.env.E2E_DB_NAME ?? 'boho_test_e2e';
const port = Number(process.env.E2E_API_PORT ?? 4100);

const db = await createTestDatabase(name);
await seedDemo(db.system, { app: db.app, password: PASSWORD, pinFor: () => PIN });

const config = loadConfig({
  ...process.env,
  APP_ENV: 'test',
  BOHO_DB_NAME: name,
  API_PORT: String(port),
  COOKIE_SECURE: 'false',
  LOG_LEVEL: process.env.E2E_LOG_LEVEL ?? 'warn',
  REDIS_KEY_PREFIX: `boho:e2e:${randomBytes(4).toString('hex')}:`,
  FILE_SCANNER: 'test',
  FILE_STORAGE_DIR: mkdtempSync(join(tmpdir(), 'boho-files-e2e-')),
});
const logger = createLogger(config.LOG_LEVEL);
const app = await createApp({ config, logger });
await app.listen(port, '127.0.0.1');
logger.warn({ port, db: name }, 'E2E-API bereit');

// Beim Beenden Testdatenbank wieder entfernen (keine Testdaten-Reste)
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.once(sig, () => {
    void app.close().then(() => db.close()).finally(() => process.exit(0));
  });
}
