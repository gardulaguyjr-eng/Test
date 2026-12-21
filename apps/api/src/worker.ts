import { Queue, Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import { auditChainKey, buildDatabaseUrl, createPrismaClient, verifyAuditChain, withTenant } from '@boho/database';
import { ConfigError, loadConfig, type AppConfig } from './config.js';
import { createLogger } from './logger.js';
import { WORKER_HEARTBEAT_KEY } from './modules/health/health.controller.js';
import { checkFinanceIntegrity } from './modules/finance/integrity.js';
import { checkCardAttempts } from './modules/payments/stale.js';

/**
 * Hintergrundprozess (ARC-003): gleiche Codebasis, eigener Einstiegspunkt.
 * Phase 1: Heartbeat für das Monitoring (MON-003) und tägliche Prüfung der Audit-Ketten (AUD-003)
 * mit interner Warnung bei Fehlern (NOT-010, technische Alarme).
 * Phase 3: täglicher Lückencheck der Nummernkreise und Prüfwertketten (INV-004, OFF-027);
 * stündlich hängende Kartenvorgänge und gescheiterte Kartenerstattungen (PAY-007, MON-008).
 */
export const MAINTENANCE_QUEUE = 'maintenance';

export async function runMaintenanceJob(job: Pick<Job, 'name'>, deps: { config: AppConfig; redis: Redis; log: ReturnType<typeof createLogger> }) {
  if (job.name === 'heartbeat') {
    await deps.redis.set(WORKER_HEARTBEAT_KEY, String(Date.now()), 'EX', 600);
    return { ok: true };
  }
  if (job.name === 'finance-integrity') {
    const env = { ...process.env, BOHO_APP_PASSWORD: deps.config.BOHO_APP_PASSWORD, BOHO_SYSTEM_PASSWORD: deps.config.BOHO_SYSTEM_PASSWORD, POSTGRES_HOST: deps.config.POSTGRES_HOST, POSTGRES_PORT: String(deps.config.POSTGRES_PORT) };
    const system = createPrismaClient(buildDatabaseUrl('system', env, deps.config.BOHO_DB_NAME), { max: 1 });
    const app = createPrismaClient(buildDatabaseUrl('app', env, deps.config.BOHO_DB_NAME), { max: 1 });
    try {
      const tenants = await system.tenant.findMany({ select: { id: true } });
      const broken: string[] = [];
      for (const t of tenants) {
        const res = await withTenant(app, t.id, (tx) => checkFinanceIntegrity(tx, t.id), { timeoutMs: 300_000 });
        if (!res.ok) broken.push(t.id);
      }
      // nur Mandanten-IDs im Log, keine Beträge oder Belegdaten (SEC-019)
      if (broken.length > 0) deps.log.fatal({ alert: 'finance_integrity_failed', tenants: broken }, 'Finanzarchiv unvollständig oder verändert');
      return { ok: broken.length === 0, checked: tenants.length, broken };
    } finally {
      await Promise.all([system.$disconnect(), app.$disconnect()]);
    }
  }
  if (job.name === 'card-check') {
    const env = { ...process.env, BOHO_APP_PASSWORD: deps.config.BOHO_APP_PASSWORD, BOHO_SYSTEM_PASSWORD: deps.config.BOHO_SYSTEM_PASSWORD, POSTGRES_HOST: deps.config.POSTGRES_HOST, POSTGRES_PORT: String(deps.config.POSTGRES_PORT) };
    const system = createPrismaClient(buildDatabaseUrl('system', env, deps.config.BOHO_DB_NAME), { max: 1 });
    const app = createPrismaClient(buildDatabaseUrl('app', env, deps.config.BOHO_DB_NAME), { max: 1 });
    try {
      const tenants = await system.tenant.findMany({ select: { id: true } });
      const findings: { tenantId: string; stale: { id: string; kind: string; status: string }[]; failedRefunds: string[] }[] = [];
      for (const t of tenants) {
        const res = await withTenant(app, t.id, (tx) => checkCardAttempts(tx));
        if (!res.ok) findings.push({ tenantId: t.id, stale: res.stale, failedRefunds: res.failedRefunds });
      }
      if (findings.length > 0) deps.log.error({ alert: 'card_attempts_need_attention', findings }, 'Kartenvorgänge offen oder Erstattung gescheitert');
      return { ok: findings.length === 0, checked: tenants.length, findings };
    } finally {
      await Promise.all([system.$disconnect(), app.$disconnect()]);
    }
  }
  if (job.name === 'audit-verify') {
    const env = { ...process.env, BOHO_APP_PASSWORD: deps.config.BOHO_APP_PASSWORD, BOHO_SYSTEM_PASSWORD: deps.config.BOHO_SYSTEM_PASSWORD, POSTGRES_HOST: deps.config.POSTGRES_HOST, POSTGRES_PORT: String(deps.config.POSTGRES_PORT) };
    const system = createPrismaClient(buildDatabaseUrl('system', env, deps.config.BOHO_DB_NAME), { max: 1 });
    const app = createPrismaClient(buildDatabaseUrl('app', env, deps.config.BOHO_DB_NAME), { max: 1 });
    try {
      const tenants = await system.tenant.findMany({ select: { id: true } });
      const broken: string[] = [];
      for (const t of tenants) {
        const res = await withTenant(app, t.id, (tx) => verifyAuditChain(tx, auditChainKey(t.id)));
        if (!res.ok) broken.push(t.id);
      }
      if (broken.length > 0) deps.log.fatal({ alert: 'audit_chain_broken', tenants: broken }, 'Audit-Kette beschädigt');
      return { ok: broken.length === 0, checked: tenants.length, broken };
    } finally {
      await Promise.all([system.$disconnect(), app.$disconnect()]);
    }
  }
  throw new Error(`unknown job ${job.name}`);
}

async function main() {
  const config = loadConfig();
  const log = createLogger(config.LOG_LEVEL, undefined, 'boho-worker');
  const connection = { host: config.REDIS_HOST, port: config.REDIS_PORT, password: config.REDIS_PASSWORD, maxRetriesPerRequest: null };
  const redis = new Redis({ ...connection, keyPrefix: config.REDIS_KEY_PREFIX });
  const prefix = `${config.REDIS_KEY_PREFIX}bull`;
  const queue = new Queue(MAINTENANCE_QUEUE, { connection, prefix });
  await queue.upsertJobScheduler('heartbeat', { every: 60_000 }, { name: 'heartbeat', opts: { removeOnComplete: 100, removeOnFail: 500 } });
  await queue.upsertJobScheduler('audit-verify', { pattern: '17 3 * * *', tz: 'Europe/Luxembourg' }, { name: 'audit-verify', opts: { removeOnComplete: 30, removeOnFail: 100 } });
  await queue.upsertJobScheduler('finance-integrity', { pattern: '37 4 * * *', tz: 'Europe/Luxembourg' }, { name: 'finance-integrity', opts: { removeOnComplete: 30, removeOnFail: 100 } });
  await queue.upsertJobScheduler('card-check', { pattern: '7 * * * *', tz: 'Europe/Luxembourg' }, { name: 'card-check', opts: { removeOnComplete: 48, removeOnFail: 100 } });
  await queue.add('heartbeat', {}, { removeOnComplete: 100 });
  const worker = new Worker(MAINTENANCE_QUEUE, (job) => runMaintenanceJob(job, { config, redis, log }), { connection, prefix, concurrency: 1 });
  worker.on('failed', (job, err) => log.error({ job: job?.name, err }, 'Job fehlgeschlagen'));
  log.info('Worker gestartet');
  const stop = async () => {
    await worker.close();
    await queue.close();
    redis.disconnect();
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

if (process.argv[1] && /worker\.(t|j)s$/.test(process.argv[1])) {
  main().catch((e) => {
    console.error(e instanceof ConfigError ? e.message : e);
    process.exit(e instanceof ConfigError ? 78 : 1);
  });
}
