import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { totp, TOTP_PERIOD_SECONDS } from '@boho/auth';
import { seedDemo, type SeedResult } from '@boho/database';
import { InMemoryNotificationProvider, type FileScanner } from '@boho/integrations';
import { createTestDatabase, type TestDatabase } from '@boho/test-utils';
import { createApp } from '../bootstrap.js';
import type { PaymentProviders } from '../modules/payments/providers.js';
import { loadConfig, type AppConfig } from '../config.js';
import { createLogger } from '../logger.js';

export const PASSWORD = 'Testpasswort-nur-fuer-CI-2026';
export const PIN = '583920';

export interface Harness {
  app: NestExpressApplication;
  db: TestDatabase;
  seed: SeedResult;
  config: AppConfig;
  notifications: InMemoryNotificationProvider;
  client(ip?: string): Client;
  /** Meldet einen Benutzer vollständig an (inkl. 2FA-Einrichtung bzw. -Bestätigung). */
  login(email: string, opts?: { tenantSlug?: string; ip?: string }): Promise<Client>;
  totpSecrets: Map<string, string>;
  /** Löscht die Rate-Limit-Zähler (zwischen Testgruppen). */
  resetRateLimits(): Promise<void>;
  close(): Promise<void>;
}

let ipCounter = 1;
export const nextIp = () => `198.51.100.${(ipCounter++ % 250) + 1}`;

/** HTTP-Client mit Cookie-Speicher und automatischem CSRF-Header. */
export class Client {
  readonly agent: ReturnType<typeof request.agent>;
  csrf: string | undefined;
  bearer: string | undefined;

  constructor(app: NestExpressApplication, readonly ip: string) {
    this.agent = request.agent(app.getHttpServer());
  }

  private capture(res: request.Response) {
    const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    for (const c of cookies) {
      const m = /^boho_csrf=([^;]*)/.exec(c);
      if (m) this.csrf = m[1] || undefined;
    }
    return res;
  }

  private prep(r: request.Test, csrf = true) {
    r.set('x-forwarded-for', this.ip);
    if (this.bearer) r.set('authorization', `Bearer ${this.bearer}`);
    if (csrf && this.csrf) r.set('x-csrf-token', this.csrf);
    return r;
  }

  get(path: string, headers: Record<string, string> = {}): Promise<request.Response> {
    return this.prep(this.agent.get(`/api/v1${path}`).set(headers)).then((r) => this.capture(r));
  }
  send(method: 'post' | 'put' | 'patch' | 'delete', path: string, body?: unknown, opts: { csrf?: boolean; headers?: Record<string, string> } = {}): Promise<request.Response> {
    const r = this.prep(this.agent[method](`/api/v1${path}`).set(opts.headers ?? {}), opts.csrf ?? true);
    return (body === undefined ? r : r.send(body as object)).then((res) => this.capture(res));
  }
  post(path: string, body?: unknown, opts?: { csrf?: boolean; headers?: Record<string, string> }): Promise<request.Response> {
    return this.send('post', path, body, opts);
  }
  /** Binärer Upload (SEC-011) */
  upload(path: string, content: Buffer, contentType = 'application/octet-stream'): Promise<request.Response> {
    return this.prep(this.agent.post(`/api/v1${path}`).set('content-type', contentType)).send(content).then((r) => this.capture(r));
  }
  /** Datei herunterladen; der Inhalt steht als Buffer in `body` */
  download(path: string): Promise<request.Response> {
    return this.prep(this.agent.get(`/api/v1${path}`))
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .then((r) => this.capture(r));
  }
}

const lastStep = new Map<string, number>();

/** TOTP-Code für einen noch nicht verwendeten Zeitschritt (Replay-Schutz der API, AUTH-006). */
export async function freshTotp(secret: string): Promise<string> {
  for (;;) {
    const now = Date.now();
    const step = Math.floor(now / 1000 / TOTP_PERIOD_SECONDS);
    const used = lastStep.get(secret) ?? -1;
    for (const s of [step - 1, step, step + 1]) {
      if (s > used) {
        lastStep.set(secret, s);
        return totp(secret, s * TOTP_PERIOD_SECONDS * 1000 + 1000);
      }
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

export async function createHarness(name: string, opts: { fileScanner?: FileScanner; paymentProviders?: PaymentProviders } = {}): Promise<Harness> {
  const db = await createTestDatabase(name);
  const seed = await seedDemo(db.system, { app: db.app, password: PASSWORD, pinFor: () => PIN });
  const config = loadConfig({
    ...process.env,
    APP_ENV: 'test',
    BOHO_DB_NAME: name,
    COOKIE_SECURE: 'false',
    TRUST_PROXY: 'true',
    LOG_LEVEL: 'silent',
    REDIS_KEY_PREFIX: `boho:test:${randomBytes(4).toString('hex')}:`,
    FILE_SCANNER: 'test',
    FILE_STORAGE_DIR: mkdtempSync(join(tmpdir(), `boho-files-${name}-`)),
  });
  const notifications = new InMemoryNotificationProvider();
  const app = await createApp({ config, notifications, fileScanner: opts.fileScanner, paymentProviders: opts.paymentProviders, logger: createLogger(process.env.TEST_LOG_LEVEL ?? 'silent') });
  await app.init();
  const totpSecrets = new Map<string, string>();

  const h: Harness = {
    app, db, seed, config, notifications, totpSecrets,
    client: (ip = nextIp()) => new Client(app, ip),
    async login(email, opts = {}) {
      const c = h.client(opts.ip);
      const res = await c.post('/auth/login', { email, password: PASSWORD, ...(opts.tenantSlug ? { tenantSlug: opts.tenantSlug } : {}) });
      if (res.status !== 200) throw new Error(`login failed ${res.status} ${JSON.stringify(res.body)}`);
      if (res.body.status === 'AUTHENTICATED') return c;
      if (res.body.status === 'MFA_SETUP_REQUIRED') {
        const setup = await c.post('/auth/mfa/setup', { challengeToken: res.body.challengeToken });
        totpSecrets.set(email, setup.body.secret);
        const act = await c.post('/auth/mfa/activate', { challengeToken: res.body.challengeToken, code: await freshTotp(setup.body.secret) });
        if (act.status !== 200) throw new Error(`mfa activate failed ${act.status} ${JSON.stringify(act.body)}`);
        return c;
      }
      if (res.body.status === 'MFA_REQUIRED') {
        const secret = totpSecrets.get(email);
        if (!secret) throw new Error('unknown totp secret');
        const v = await c.post('/auth/mfa/verify', { challengeToken: res.body.challengeToken, code: await freshTotp(secret) });
        if (v.status !== 200) throw new Error(`mfa verify failed ${v.status} ${JSON.stringify(v.body)}`);
        return c;
      }
      throw new Error(`unexpected login status ${res.body.status}`);
    },
    async resetRateLimits() {
      const { Redis } = await import('ioredis');
      const r = new Redis({ host: config.REDIS_HOST, port: config.REDIS_PORT, password: config.REDIS_PASSWORD });
      const keys = await r.keys(`${config.REDIS_KEY_PREFIX}rl:*`);
      if (keys.length > 0) await r.del(...keys);
      r.disconnect();
    },
    async close() {
      await app.close();
      await db.close();
    },
  };
  return h;
}
