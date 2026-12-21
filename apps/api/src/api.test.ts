import 'reflect-metadata';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '@boho/validation';
import './app.module.js';
import { PUBLIC_ROUTES, ROUTES, routeKey } from './common/endpoint.js';
import { truncateIp } from './common/context.js';
import { ConfigError, loadConfig } from './config.js';
import { createLogger, maskEmail } from './logger.js';
import { buildOpenApiDocument } from './openapi/document.js';

const SRC = fileURLToPath(new URL('.', import.meta.url));
const validEnv = {
  APP_ENV: 'development', BOHO_APP_PASSWORD: 'a'.repeat(20), BOHO_SYSTEM_PASSWORD: 'b'.repeat(20),
  REDIS_PASSWORD: 'c'.repeat(20), JWT_SECRET: 'd'.repeat(40), FIELD_ENCRYPTION_KEYS: `v1:${Buffer.alloc(32).toString('base64')}`, VOUCHER_CODE_HASH_KEY: 'h'.repeat(40),
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

describe('[ARC-005] OpenAPI und Routen-Definitionen', () => {
  it('[ARC-005] jeder Endpunkt ist eindeutig und mit Anforderungs-IDs beschrieben', () => {
    const keys = ROUTES.map(routeKey);
    expect(new Set(keys).size).toBe(keys.length);
    for (const r of ROUTES) {
      expect(r.requirements.length, routeKey(r)).toBeGreaterThan(0);
      for (const id of r.requirements) expect(id).toMatch(/^[A-Z0-9]+-\d{3}$/);
      expect(r.summary.length).toBeGreaterThan(5);
    }
  });

  it('[SEC-006] [ARC-005] jeder Controller-Handler hat eine @Endpoint-Definition', () => {
    // Statisch: jede Methode mit Nest-Routen-Decorator muss @Endpoint verwenden
    for (const f of files(join(SRC, 'modules'))) {
      const text = readFileSync(f, 'utf8');
      expect(text, relative(SRC, f)).not.toMatch(/@(Get|Post|Put|Patch|Delete)\(/);
    }
  });

  it('[ARC-005] OpenAPI-Dokument enthält alle Endpunkte und ist im Repository aktuell', () => {
    const doc = buildOpenApiDocument() as { paths: Record<string, Record<string, unknown>> };
    const documented = Object.entries(doc.paths).flatMap(([p, methods]) => Object.keys(methods).map((m) => `${m.toUpperCase()} ${p.replace('/api/v1', '').replace(/\{(\w+)\}/g, ':$1')}`));
    expect(documented.sort()).toEqual(ROUTES.map(routeKey).sort());
    const committed = readFileSync(join(SRC, '../../../docs/api/openapi.json'), 'utf8');
    expect(JSON.parse(committed), 'pnpm --filter @boho/api openapi ausführen').toEqual(JSON.parse(JSON.stringify(doc)));
  });

  it('[SEC-016] öffentliche Endpunkte sind abschließend aufgezählt', () => {
    expect(ROUTES.filter((r) => r.auth === 'public').map(routeKey).sort()).toEqual([...PUBLIC_ROUTES].sort());
  });

  it('[I18N-003] Fehlercodes sind ausschließlich Codes aus dem Katalog', () => {
    const used = new Set<string>();
    for (const f of files(SRC)) {
      for (const m of readFileSync(f, 'utf8').matchAll(/ApiError\(\d{3}, '([A-Z_]+)'/g)) used.add(m[1]!);
    }
    for (const code of used) expect(ERROR_CODES as readonly string[]).toContain(code);
  });
});

describe('[SEC-014] [SEC-024] Verwendung der Systemrolle', () => {
  it('[SEC-024] der mandantenübergreifende Client wird nur in Anmeldung, Geräten, Wächter und Plattform verwendet', () => {
    const allowed = new Set([
      'common/auth.guard.ts',
      'modules/auth/auth.service.ts',
      'modules/auth/session.service.ts',
      'modules/devices/devices.service.ts',
      'modules/admin/misc.service.ts',
      'infra/database.service.ts',
      'worker.ts',
    ]);
    for (const f of files(SRC).filter((x) => !x.includes('/test/') && !x.endsWith('.test.ts'))) {
      const rel = relative(SRC, f);
      const text = readFileSync(f, 'utf8');
      if (/\.system\b|'system'/.test(text)) expect(allowed.has(rel), rel).toBe(true);
    }
    // In misc.service.ts nur im PlatformService
    const misc = readFileSync(join(SRC, 'modules/admin/misc.service.ts'), 'utf8');
    const platformIdx = misc.indexOf('export class PlatformService');
    const firstSystem = misc.indexOf('.system.');
    expect(firstSystem).toBeGreaterThan(platformIdx);
  });

  it('[SEC-007] keine rohen SQL-Abfragen mit String-Verkettung', () => {
    for (const f of files(SRC)) {
      const text = readFileSync(f, 'utf8');
      expect(text, relative(SRC, f)).not.toMatch(/\$(queryRawUnsafe|executeRawUnsafe)/);
    }
  });
});

describe('[ARC-019] Konfiguration', () => {
  it('[ARC-019] gültige Konfiguration wird geladen, fehlende Werte brechen ab', () => {
    expect(loadConfig(validEnv).API_PORT).toBe(4000);
    expect(() => loadConfig({ ...validEnv, JWT_SECRET: 'kurz' })).toThrow(ConfigError);
    expect(() => loadConfig({ APP_ENV: 'development' })).toThrow(ConfigError);
  });

  it('[SEC-002] [OPS-001] [SEC-011] Produktion verlangt sichere Cookies, HTTPS und echte Virenprüfung', () => {
    expect(() => loadConfig({ ...validEnv, APP_ENV: 'production', COOKIE_SECURE: 'false' })).toThrow(/COOKIE_SECURE/);
    expect(() => loadConfig({ ...validEnv, APP_ENV: 'production', COOKIE_SECURE: 'true', ADMIN_WEB_ORIGIN: 'http://x.example.com' })).toThrow(/ADMIN_WEB_ORIGIN/);
    expect(() => loadConfig({ ...validEnv, APP_ENV: 'production', COOKIE_SECURE: 'true', ADMIN_WEB_ORIGIN: 'https://x.example.com' })).toThrow(/FILE_SCANNER/);
    expect(loadConfig({ ...validEnv, APP_ENV: 'production', COOKIE_SECURE: 'true', ADMIN_WEB_ORIGIN: 'https://x.example.com', FILE_SCANNER: 'clamav' }).APP_ENV).toBe('production');
  });

  it('[SEC-008] Fehlermeldungen enthalten keine Geheimnisse', () => {
    try {
      loadConfig({ ...validEnv, JWT_SECRET: 'geheim-aber-zu-kurz' });
    } catch (e) {
      expect(String(e)).not.toContain('geheim-aber-zu-kurz');
    }
  });
});

describe('[SEC-012] [PRV-016] [ARC-018] Log-Redaktion', () => {
  function capture() {
    const lines: string[] = [];
    const stream = new Writable({ write(chunk, _enc, cb) { lines.push(chunk.toString()); cb(); } });
    return { logger: createLogger('info', stream), lines };
  }

  it('[SEC-012] Passwörter, PINs, Tokens, Codes und Cookies erscheinen nie im Log', () => {
    const { logger, lines } = capture();
    logger.info({
      body: { password: 'Geheim-123', pin: '583920', refreshToken: 'rt-abc', code: 'ABCDE-FGHIJ', recoveryCodes: ['X'], challengeToken: 'eyJx' },
      req: { headers: { authorization: 'Bearer eyJabc', cookie: 'boho_at=eyJabc' } },
    }, 'test');
    const out = lines.join('');
    for (const secret of ['Geheim-123', '583920', 'rt-abc', 'ABCDE-FGHIJ', 'eyJabc', 'eyJx']) expect(out).not.toContain(secret);
    expect(out).toContain('[REDACTED]');
  });

  it('[SEC-012] [MON-014] E-Mail-Adressen werden maskiert', () => {
    const { logger, lines } = capture();
    logger.info({ user: { email: 'max.mustermann@example.com' } }, 'login max.mustermann@example.com');
    const out = lines.join('');
    expect(out).not.toContain('max.mustermann@example.com');
    expect(out).toContain('m***@example.com');
    expect(maskEmail('a@b.example.com')).toBe('a***@b.example.com');
  });

  it('[AUD-001] IP-Adressen werden für das Audit-Log gekürzt', () => {
    expect(truncateIp('203.0.113.77')).toBe('203.0.113.0');
    expect(truncateIp('::ffff:203.0.113.77')).toBe('203.0.113.0');
    expect(truncateIp('2001:db8:85a3:8d3:1319:8a2e:370:7348')).toBe('2001:db8:85a3::');
    expect(truncateIp(undefined)).toBeNull();
  });
});

describe('[ARC-002] Dependency Injection', () => {
  it('[ARC-002] Konstruktorabhängigkeiten sind explizit mit @Inject markiert (unabhängig von Decorator-Metadaten)', () => {
    for (const f of files(SRC).filter((x) => !x.endsWith('.test.ts') && !x.includes('/test/'))) {
      const text = readFileSync(f, 'utf8');
      if (!/@(Injectable|Controller)\(/.test(text)) continue;
      for (const m of text.matchAll(/constructor\(((?:[^()]|\([^()]*\))*)\)/g)) {
        const params = m[1]!.split(/,\s*(?=@|private|public|protected|readonly|\w+:)/).map((p) => p.trim()).filter(Boolean);
        for (const p of params) {
          if (/:\s*AppConfig\b/.test(p)) continue;
          expect(p, relative(SRC, f)).toMatch(/^@Inject\(/);
        }
      }
    }
  });
});

describe('[DB-011] [GEN-006] keine physische Löschung von Stammdaten', () => {
  it('[DB-011] [GEN-006] die API bietet DELETE nur zum Widerruf eigener Sitzungen an', () => {
    const deletes = ROUTES.filter((r) => r.method === 'delete').map((r) => r.path);
    expect(deletes).toEqual(['/auth/sessions/:id']);
  });
});
