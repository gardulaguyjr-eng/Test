import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Lokale Entwicklung: .env im Repository-Wurzelverzeichnis laden (in CI/Produktion kommen Werte aus der Umgebung).
if (existsSync('../../.env')) process.loadEnvFile('../../.env');

/**
 * Migrationen laufen ausschließlich mit der Eigentümerrolle boho_owner (SEC-014).
 * DATABASE_URL_MIGRATE hat Vorrang; sonst wird die URL aus den Einzelwerten gebildet.
 */
function migrateUrl(): string {
  if (process.env.DATABASE_URL_MIGRATE) return process.env.DATABASE_URL_MIGRATE;
  const host = process.env.POSTGRES_HOST ?? '127.0.0.1';
  const port = process.env.POSTGRES_PORT ?? '5432';
  const db = process.env.BOHO_DB_NAME ?? 'boho';
  const pw = encodeURIComponent(process.env.BOHO_OWNER_PASSWORD ?? '');
  return `postgresql://boho_owner:${pw}@${host}:${port}/${db}`;
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: migrateUrl() },
});
