import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { buildDatabaseUrl, createPrismaClient, type DbRole, type PrismaClient } from '../client.js';

const DATABASE_PKG = fileURLToPath(new URL('../..', import.meta.url));

export interface TestDatabase {
  name: string;
  app: PrismaClient;
  system: PrismaClient;
  report: PrismaClient;
  owner: PrismaClient;
  url(role: DbRole): string;
  /** Rohe SQL-Verbindung mit einer bestimmten Rolle (für RLS-/Rechte-Tests). */
  raw(role: DbRole): Promise<pg.Client>;
  close(): Promise<void>;
}

async function ownerAdminClient(): Promise<pg.Client> {
  const url = buildDatabaseUrl('owner', process.env, 'postgres');
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  return c;
}

/** Legt eine leere Datenbank an (nur Namen mit Präfix boho_test_ zulässig – nie Produktionsdaten, TST/OPS-001). */
export async function createEmptyDatabase(name: string): Promise<void> {
  if (!/^boho_test_[a-z0-9_]+$/.test(name)) throw new Error(`test database name must start with boho_test_: ${name}`);
  const admin = await ownerAdminClient();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${name}"`);
    await admin.query(`REVOKE ALL ON DATABASE "${name}" FROM PUBLIC`);
    await admin.query(`GRANT CONNECT ON DATABASE "${name}" TO boho_app, boho_system, boho_report`);
  } finally {
    await admin.end();
  }
}

export async function dropDatabase(name: string): Promise<void> {
  if (!name.startsWith('boho_test_')) throw new Error('refusing to drop non-test database');
  const admin = await ownerAdminClient();
  try {
    await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  } finally {
    await admin.end();
  }
}

export class MigrationError extends Error {
  constructor(public readonly output: string) {
    super('prisma migrate deploy failed');
  }
}

/**
 * Führt `prisma migrate deploy` gegen die angegebene Datenbank aus. Wirft MigrationError bei Fehler.
 * configPath: alternative prisma.config.ts (z. B. für Tests mit einem abweichenden Migrationsordner).
 */
export function migrateDatabase(name: string, configPath?: string): string {
  const url = buildDatabaseUrl('owner', process.env, name);
  const args = ['exec', 'prisma', 'migrate', 'deploy', ...(configPath ? ['--config', configPath] : [])];
  try {
    return execFileSync('pnpm', args, {
      cwd: DATABASE_PKG,
      env: { ...process.env, DATABASE_URL_MIGRATE: url },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string };
    throw new MigrationError(`${err.stdout ?? ''}\n${err.stderr ?? ''}`);
  }
}

/** Absoluter Pfad des Pakets @boho/database (Migrationsordner, Schema). */
export const DATABASE_PACKAGE_DIR = DATABASE_PKG;

export async function createTestDatabase(name: string): Promise<TestDatabase> {
  await createEmptyDatabase(name);
  migrateDatabase(name);
  const url = (role: DbRole) => buildDatabaseUrl(role, process.env, name);
  const clients = {
    app: createPrismaClient(url('app'), { max: 5 }),
    system: createPrismaClient(url('system'), { max: 5 }),
    report: createPrismaClient(url('report'), { max: 2 }),
    owner: createPrismaClient(url('owner'), { max: 2 }),
  };
  const raws: pg.Client[] = [];
  return {
    name,
    ...clients,
    url,
    async raw(role) {
      const c = new pg.Client({ connectionString: url(role) });
      await c.connect();
      raws.push(c);
      return c;
    },
    async close() {
      await Promise.all(raws.map((c) => c.end().catch(() => undefined)));
      await Promise.all(Object.values(clients).map((c) => c.$disconnect()));
      await dropDatabase(name);
    },
  };
}
