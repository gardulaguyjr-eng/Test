import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';
import type { Prisma } from './generated/prisma/client.js';

export type DbRole = 'app' | 'system' | 'report' | 'owner';
export type Tx = Prisma.TransactionClient;

const ROLE_USER: Record<DbRole, string> = {
  app: 'boho_app',
  system: 'boho_system',
  report: 'boho_report',
  owner: 'boho_owner',
};
const ROLE_PASSWORD_ENV: Record<DbRole, string> = {
  app: 'BOHO_APP_PASSWORD',
  system: 'BOHO_SYSTEM_PASSWORD',
  report: 'BOHO_REPORT_PASSWORD',
  owner: 'BOHO_OWNER_PASSWORD',
};

/** Baut die Verbindungs-URL für eine Datenbankrolle aus Umgebungsvariablen (SEC-014). */
export function buildDatabaseUrl(role: DbRole, env: NodeJS.ProcessEnv = process.env, database?: string): string {
  const explicit = env[`DATABASE_URL_${role.toUpperCase()}`];
  if (explicit && !database) return explicit;
  const host = env.POSTGRES_HOST ?? '127.0.0.1';
  const port = env.POSTGRES_PORT ?? '5432';
  const db = database ?? env.BOHO_DB_NAME ?? 'boho';
  const password = env[ROLE_PASSWORD_ENV[role]];
  if (!password) throw new Error(`${ROLE_PASSWORD_ENV[role]} is not set`);
  return `postgresql://${ROLE_USER[role]}:${encodeURIComponent(password)}@${host}:${port}/${db}`;
}

export function createPrismaClient(connectionString: string, options: { max?: number } = {}): PrismaClient {
  const adapter = new PrismaPg({ connectionString, max: options.max ?? 10, options: '-c TimeZone=UTC' });
  return new PrismaClient({ adapter });
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Führt fn in einer Transaktion mit gesetztem Mandantenkontext aus (SEC-024, ARC-016).
 * Row-Level-Security begrenzt dann alle Abfragen der Rolle boho_app auf diesen Mandanten,
 * auch wenn der Code einen Filter vergisst.
 */
export async function withTenant<T>(
  client: PrismaClient,
  tenantId: string,
  fn: (tx: Tx) => Promise<T>,
  options: { timeoutMs?: number } = {},
): Promise<T> {
  if (!UUID_RE.test(tenantId)) throw new Error('invalid tenant id');
  return client.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
      return fn(tx);
    },
    { timeout: options.timeoutMs ?? 10_000, maxWait: 5_000 },
  );
}

export { PrismaClient };
