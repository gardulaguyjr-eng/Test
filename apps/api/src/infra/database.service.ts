import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { buildDatabaseUrl, createPrismaClient, withTenant, type PrismaClient, type Tx } from '@boho/database';
import type { AppConfig } from '../config.js';

/**
 * Datenbankzugriff (SEC-014):
 *  - app: Rolle boho_app, nur über tenant(); RLS erzwingt die Mandantentrennung (SEC-024).
 *  - system: Rolle boho_system (BYPASSRLS) – ausschließlich in Anmeldung, Gerätekopplung,
 *    Prinzipal-Auflösung und Plattformverwaltung (automatischer Test: system-client.test.ts).
 */
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  readonly app: PrismaClient;
  readonly system: PrismaClient;

  constructor(config: AppConfig) {
    const env = {
      ...process.env,
      POSTGRES_HOST: config.POSTGRES_HOST,
      POSTGRES_PORT: String(config.POSTGRES_PORT),
      BOHO_APP_PASSWORD: config.BOHO_APP_PASSWORD,
      BOHO_SYSTEM_PASSWORD: config.BOHO_SYSTEM_PASSWORD,
    };
    this.app = createPrismaClient(buildDatabaseUrl('app', env, config.BOHO_DB_NAME), { max: 10 });
    this.system = createPrismaClient(buildDatabaseUrl('system', env, config.BOHO_DB_NAME), { max: 5 });
  }

  /** Transaktion im Mandantenkontext (ARC-016). */
  tenant<T>(tenantId: string, fn: (tx: Tx) => Promise<T>, options?: { timeoutMs?: number }): Promise<T> {
    return withTenant(this.app, tenantId, fn, options);
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([this.app.$disconnect(), this.system.$disconnect()]);
  }
}
