import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import { createLogger } from './logger.js';
import { WORKER_HEARTBEAT_KEY } from './modules/health/health.controller.js';
import { createHarness, type Harness } from './test/harness.js';
import { runMaintenanceJob } from './worker.js';

let h: Harness;
let redis: Redis;
beforeAll(async () => {
  h = await createHarness('boho_test_api_worker');
  redis = new Redis({ host: h.config.REDIS_HOST, port: h.config.REDIS_PORT, password: h.config.REDIS_PASSWORD, keyPrefix: h.config.REDIS_KEY_PREFIX });
});
afterAll(async () => {
  redis?.disconnect();
  await h?.close();
});

describe('[ARC-003] [MON-003] Hintergrundprozess', () => {
  it('[MON-003] Heartbeat macht den Worker im Readiness-Check sichtbar', async () => {
    const before = await h.client().get('/health/ready');
    expect(before.body.checks.worker).toBe('fail');
    expect(before.body.status).toBe('degraded');
    await runMaintenanceJob({ name: 'heartbeat' }, { config: h.config, redis, log: createLogger('silent') });
    expect(await redis.get(WORKER_HEARTBEAT_KEY)).not.toBeNull();
    const after = await h.client().get('/health/ready');
    expect(after.body).toMatchObject({ status: 'ok', checks: { database: 'ok', redis: 'ok', worker: 'ok' } });
  });

  it('[AUD-003] [NOT-010] tägliche Prüfung aller Audit-Ketten', async () => {
    const res = await runMaintenanceJob({ name: 'audit-verify' }, { config: h.config, redis, log: createLogger('silent') });
    expect(res).toMatchObject({ ok: true, broken: [] });
    expect((res as { checked: number }).checked).toBe(2);
  });

  it('[PAY-007] [MON-008] stündliche Prüfung meldet hängende Kartenvorgänge, ohne Beträge', async () => {
    const clean = await runMaintenanceJob({ name: 'card-check' }, { config: h.config, redis, log: createLogger('silent') });
    expect(clean).toMatchObject({ ok: true, findings: [] });
    const A = h.seed.tenants['demo-bistro']!;
    const id = '01900000-0000-7000-8000-000000000d01';
    await h.db.owner.cardPaymentAttempt.create({ data: { id, tenantId: A.tenantId, locationId: A.locationId, kind: 'PAYMENT', billId: id, provider: 'SIMULATOR', amountCents: 1_000, status: 'UNKNOWN', createdBy: id, createdAt: new Date(Date.now() - 3_600_000) } });
    const res = await runMaintenanceJob({ name: 'card-check' }, { config: h.config, redis, log: createLogger('silent') });
    expect(res).toMatchObject({ ok: false, findings: [{ tenantId: A.tenantId, stale: [{ id, kind: 'PAYMENT', status: 'UNKNOWN' }], failedRefunds: [] }] });
    expect(JSON.stringify(res)).not.toContain('1000');
  });

  it('[ARC-003] unbekannte Jobs schlagen fehl', async () => {
    await expect(runMaintenanceJob({ name: 'gibt-es-nicht' }, { config: h.config, redis, log: createLogger('silent') })).rejects.toThrow();
  });
});
