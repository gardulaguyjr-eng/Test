import { Controller, Res, Inject } from '@nestjs/common';
import type { Response } from 'express';
import { healthResponseSchema } from '@boho/validation';
import { Endpoint } from '../../common/endpoint.js';
import { DatabaseService } from '../../infra/database.service.js';
import { RedisService } from '../../infra/redis.service.js';
import { SecurityService } from '../../infra/security.service.js';

export const WORKER_HEARTBEAT_KEY = 'worker:heartbeat';
const WORKER_STALE_MS = 3 * 60_000;

/** Verfügbarkeit für das Monitoring (MON-001…003). Antworten enthalten keine Daten. */
@Controller()
export class HealthController {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(SecurityService) private readonly security: SecurityService,
  ) {}

  @Endpoint({ method: 'get', path: '/health/live', auth: 'public', response: healthResponseSchema, summary: 'Prozess läuft', tags: ['health'], requirements: ['MON-001'] })
  live() {
    return { status: 'ok' as const, checks: {}, version: this.security.config.APP_VERSION };
  }

  @Endpoint({ method: 'get', path: '/health/ready', auth: 'public', response: healthResponseSchema, summary: 'Datenbank, Redis und Worker erreichbar', tags: ['health'], requirements: ['MON-001', 'MON-002', 'MON-003'] })
  async ready(@Res({ passthrough: true }) res: Response) {
    const checks: Record<string, 'ok' | 'fail'> = {};
    checks.database = await this.db.app.$queryRaw`SELECT 1`.then(() => 'ok' as const, () => 'fail' as const);
    checks.redis = await this.redis.client.ping().then((r) => (r === 'PONG' ? 'ok' : 'fail') as 'ok' | 'fail', () => 'fail' as const);
    const hb = await this.redis.client.get(WORKER_HEARTBEAT_KEY).catch(() => null);
    checks.worker = hb && Date.now() - Number(hb) < WORKER_STALE_MS ? 'ok' : 'fail';
    // Datenbank und Redis sind Pflicht; ein fehlender Worker meldet "degraded"
    const critical = checks.database === 'ok' && checks.redis === 'ok';
    if (!critical) res.status(503);
    return { status: critical && checks.worker === 'ok' ? ('ok' as const) : ('degraded' as const), checks, version: this.security.config.APP_VERSION };
  }
}
