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

  it('[ARC-003] unbekannte Jobs schlagen fehl', async () => {
    await expect(runMaintenanceJob({ name: 'gibt-es-nicht' }, { config: h.config, redis, log: createLogger('silent') })).rejects.toThrow();
  });
});
