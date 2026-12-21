import { cpSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isUuidV7 } from '@boho/domain';
import { appendAudit, auditChainKey, verifyAuditChain } from './audit.js';
import { withTenant } from './client.js';
import { provisionTenant } from './provisioning.js';
import { DEMO, seedDemo, type SeedResult } from './seed/seed.js';
import {
  DATABASE_PACKAGE_DIR,
  MigrationError,
  createEmptyDatabase,
  createTestDatabase,
  dropDatabase,
  migrateDatabase,
  type TestDatabase,
} from './testing/test-db.js';

let db: TestDatabase;
let A: SeedResult['tenants'][string];
let B: SeedResult['tenants'][string];

beforeAll(async () => {
  db = await createTestDatabase('boho_test_database');
  const seeded = await seedDemo(db.system, { app: db.app, password: 'Seed-Passwort-nur-Test-123', pinFor: () => '583920' });
  A = seeded.tenants['demo-bistro']!;
  B = seeded.tenants['demo-isolation']!;
});

afterAll(async () => {
  await db?.close();
});

describe('[DB-015] [SEC-024] [ARC-004] [TST-005] Row-Level-Security', () => {
  it('[DB-015] [TEN-002] ohne Mandantenkontext sieht die Anwendungsrolle nichts', async () => {
    expect(await db.app.location.count()).toBe(0);
    expect(await db.app.role.count()).toBe(0);
    expect(await db.app.auditLog.count()).toBe(0);
  });

  it('[SEC-024] [TEN-002] mit Kontext nur eigene Daten, fremde IDs sind unsichtbar', async () => {
    const locs = await withTenant(db.app, A.tenantId, (tx) => tx.location.findMany());
    expect(locs.map((l) => l.tenantId)).toEqual([A.tenantId]);
    const foreign = await withTenant(db.app, A.tenantId, (tx) => tx.location.findUnique({ where: { id: B.locationId } }));
    expect(foreign).toBeNull();
    const tenants = await withTenant(db.app, A.tenantId, (tx) => tx.tenant.findMany());
    expect(tenants.map((t) => t.id)).toEqual([A.tenantId]);
  });

  it('[SEC-024] Schreiben in einen fremden Mandanten wird von der Datenbank abgelehnt', async () => {
    await expect(
      withTenant(db.app, A.tenantId, (tx) => tx.location.create({ data: { tenantId: B.tenantId, name: 'Fremd' } })),
    ).rejects.toThrow();
    await expect(
      withTenant(db.app, A.tenantId, (tx) => tx.location.updateMany({ where: { id: B.locationId }, data: { name: 'x' } })),
    ).resolves.toEqual({ count: 0 });
  });

  it('[SEC-024] Benutzer sind nur über eine Mitgliedschaft im eigenen Mandanten sichtbar', async () => {
    const usersA = await withTenant(db.app, A.tenantId, (tx) => tx.user.findMany({ select: { email: true } }));
    expect(usersA.map((u) => u.email).sort()).toEqual(DEMO.tenants[0].users.map((u) => u.email).sort());
    const usersB = await withTenant(db.app, B.tenantId, (tx) => tx.user.findMany({ select: { email: true } }));
    expect(usersB.map((u) => u.email)).toEqual(['owner@demo-isolation.example.com']);
  });

  it('[SEC-024] Rollenzuweisung auf eine Rolle eines fremden Mandanten scheitert am Fremdschlüssel', async () => {
    const membership = await db.system.membership.findFirstOrThrow({ where: { tenantId: A.tenantId } });
    await expect(
      db.system.roleAssignment.create({ data: { tenantId: A.tenantId, roleId: B.roleIds.MANAGER!, membershipId: membership.id } }),
    ).rejects.toThrow();
  });

  it('[DB-002] [TEN-001] [DB-015] jede Tabelle mit tenantId hat RLS; Ausnahmen sind abschließend', async () => {
    const c = await db.raw('owner');
    const { rows } = await c.query<{ table_name: string; has_tenant: boolean; rls: boolean }>(`
      SELECT t.table_name,
             EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_name = t.table_name AND c.column_name = 'tenantId') AS has_tenant,
             (SELECT relrowsecurity FROM pg_class WHERE relname = t.table_name AND relnamespace = 'public'::regnamespace) AS rls
      FROM information_schema.tables t
      WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND t.table_name <> '_prisma_migrations'`);
    const withoutTenant = rows.filter((r) => !r.has_tenant).map((r) => r.table_name).sort();
    // Dokumentierte Ausnahmen (DATABASE_MODEL.md): globale Personen und ihre Anmeldegeheimnisse, Mandanten selbst
    expect(withoutTenant).toEqual(['password_reset_tokens', 'recovery_codes', 'tenants', 'users']);
    for (const r of rows.filter((x) => x.has_tenant)) expect(r.rls, r.table_name).toBe(true);
    expect(rows.find((r) => r.table_name === 'users')?.rls).toBe(true);
    expect(rows.find((r) => r.table_name === 'tenants')?.rls).toBe(true);
  });
});

describe('[SEC-014] [SEC-025] getrennte Datenbankrollen', () => {
  it('[SEC-014] Anwendungsrolle hat keinen Zugriff auf Wiederherstellungscodes und Reset-Tokens', async () => {
    const c = await db.raw('app');
    await expect(c.query('SELECT * FROM recovery_codes')).rejects.toThrow(/permission denied/);
    await expect(c.query('SELECT * FROM password_reset_tokens')).rejects.toThrow(/permission denied/);
  });

  it('[SEC-014] Anwendungsrolle kann Passwort-Hash und Plattformrecht weder lesen noch ändern', async () => {
    const c = await db.raw('app');
    await expect(c.query('SELECT "passwordHash" FROM users')).rejects.toThrow(/permission denied/);
    await expect(c.query(`UPDATE users SET "isPlatformAdmin" = true`)).rejects.toThrow(/permission denied/);
  });

  it('[SEC-014] Berichtsrolle ist nur lesend und sieht keine PIN-Hashes', async () => {
    const c = await db.raw('report');
    await expect(c.query(`INSERT INTO settings (id, "tenantId", key, value, "validFrom") VALUES (gen_random_uuid(), gen_random_uuid(), 'a.b', '1', now())`)).rejects.toThrow(/permission denied/);
    await expect(c.query('SELECT "pinHash" FROM employees')).rejects.toThrow(/permission denied/);
    await expect(c.query('SELECT * FROM sessions')).rejects.toThrow(/permission denied/);
  });

  it('[SEC-014] Anwendungsrolle kann keinen Plattform-Admin anlegen', async () => {
    const c = await db.raw('app');
    await c.query('BEGIN');
    await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [A.tenantId]);
    await expect(
      c.query(`INSERT INTO users (id, email, "passwordHash", "isPlatformAdmin", "updatedAt") VALUES (gen_random_uuid(), 'evil@example.com', 'x', true, now())`),
    ).rejects.toThrow(/row-level security/);
    await c.query('ROLLBACK');
  });

  it('[SEC-025] Anwendungsrolle darf keine Tabellen anlegen', async () => {
    const c = await db.raw('app');
    await expect(c.query('CREATE TABLE evil (id int)')).rejects.toThrow(/permission denied/);
  });
});

describe('[AUD-002] [DB-007] [AUD-007] append-only', () => {
  it('[AUD-002] [TST-007] UPDATE/DELETE auf audit_logs scheitert für die Anwendungsrolle', async () => {
    const c = await db.raw('app');
    await c.query('BEGIN');
    await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [A.tenantId]);
    await expect(c.query(`UPDATE audit_logs SET action = 'x'`)).rejects.toThrow(/permission denied/);
    await c.query('ROLLBACK');
    await c.query('BEGIN');
    await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [A.tenantId]);
    await expect(c.query('DELETE FROM audit_logs')).rejects.toThrow(/permission denied/);
    await c.query('ROLLBACK');
  });

  it('[DB-007] [TST-007] Trigger lehnt Änderungen auch für Eigentümer und Systemrolle ab', async () => {
    const owner = await db.raw('owner');
    await expect(owner.query(`UPDATE audit_logs SET action = 'x'`)).rejects.toThrow(/append-only/);
    await expect(owner.query('DELETE FROM audit_logs')).rejects.toThrow(/append-only/);
    await expect(owner.query('TRUNCATE audit_logs')).rejects.toThrow(/append-only/);
    // seit Modul 3.4 enthält der Seed Einstellungen; der Zeilentrigger greift
    await expect(owner.query(`UPDATE settings SET key = 'x'`)).rejects.toThrow(/append-only/);
    const system = await db.raw('system');
    await expect(system.query(`UPDATE audit_logs SET action = 'x'`)).rejects.toThrow(/permission denied/);
  });

  it('[GEN-004] [DB-007] Einstellungen sind versioniert und unveränderlich', async () => {
    await withTenant(db.app, A.tenantId, (tx) =>
      tx.setting.create({ data: { tenantId: A.tenantId, key: 'auth.posInactivitySeconds', value: 90, validFrom: new Date() } }),
    );
    const owner = await db.raw('owner');
    await expect(owner.query(`UPDATE settings SET value = '1'`)).rejects.toThrow(/append-only/);
  });
});

describe('[AUD-001] [AUD-003] [AUD-009] Audit-Log', () => {
  it('[AUD-001] Eintrag enthält alle Pflichtfelder und keine Geheimnisse', async () => {
    const entry = await withTenant(db.app, A.tenantId, (tx) =>
      appendAudit(tx, {
        tenantId: A.tenantId, locationId: A.locationId, actorUserId: null, deviceId: null,
        action: 'test.action', resourceType: 'test', resourceId: 'r1',
        before: { a: 1 }, after: { a: 2, password: 'geheim', nested: { pinHash: 'x' } },
        reason: 'Test', ip: '192.0.2.0', correlationId: 'corr-1',
      }),
    );
    const row = await withTenant(db.app, A.tenantId, (tx) => tx.auditLog.findUniqueOrThrow({ where: { id: entry.id } }));
    expect(row).toMatchObject({ tenantId: A.tenantId, locationId: A.locationId, action: 'test.action', resourceType: 'test', resourceId: 'r1', reason: 'Test', ip: '192.0.2.0', correlationId: 'corr-1' });
    expect(row.occurredAt).toBeInstanceOf(Date);
    expect(row.receivedAt).toBeInstanceOf(Date);
    expect(row.after).toEqual({ a: 2, password: '[REDACTED]', nested: { pinHash: '[REDACTED]' } });
  });

  it('[AUD-009] Audit-Eintrag und Aktion werden gemeinsam zurückgerollt', async () => {
    const before = await withTenant(db.app, A.tenantId, (tx) => tx.auditLog.count());
    await expect(
      withTenant(db.app, A.tenantId, async (tx) => {
        await appendAudit(tx, { tenantId: A.tenantId, action: 'will.rollback', resourceType: 'x', correlationId: 'c' });
        throw new Error('Aktion fehlgeschlagen');
      }),
    ).rejects.toThrow('Aktion fehlgeschlagen');
    expect(await withTenant(db.app, A.tenantId, (tx) => tx.auditLog.count())).toBe(before);
  });

  it('[AUD-003] Kette ist lückenlos und auch bei parallelen Schreibern konsistent', async () => {
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        withTenant(db.app, A.tenantId, (tx) => appendAudit(tx, { tenantId: A.tenantId, action: `parallel.${i}`, resourceType: 'x', correlationId: `p${i}` })),
      ),
    );
    const res = await withTenant(db.app, A.tenantId, (tx) => verifyAuditChain(tx, auditChainKey(A.tenantId)));
    expect(res.ok).toBe(true);
    expect(res.checked).toBeGreaterThanOrEqual(15);
  });

  it('[AUD-003] Manipulation wird erkannt', async () => {
    await withTenant(db.app, B.tenantId, (tx) => appendAudit(tx, { tenantId: B.tenantId, action: 'a', resourceType: 'x', correlationId: 'c' }));
    const owner = await db.raw('owner');
    // Angreifer mit Eigentümerrechten schaltet den Trigger ab und ändert einen Eintrag
    await owner.query('BEGIN');
    await owner.query('ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_append_only');
    await owner.query(`UPDATE audit_logs SET reason = 'manipuliert' WHERE "tenantId" = $1 AND seq = 2`, [B.tenantId]);
    await owner.query('ALTER TABLE audit_logs ENABLE TRIGGER audit_logs_append_only');
    await owner.query('COMMIT');
    const res = await withTenant(db.app, B.tenantId, (tx) => verifyAuditChain(tx, auditChainKey(B.tenantId)));
    expect(res).toMatchObject({ ok: false, firstBrokenSeq: 2 });
  });
});

describe('[DB-001] [DB-003] [DB-004] [DB-008] [DB-009] Schema-Konventionen', () => {
  it('[DB-001] Primärschlüssel sind UUIDv7', async () => {
    const t = await db.system.tenant.findFirstOrThrow();
    const r = await db.system.role.findFirstOrThrow();
    expect(isUuidV7(t.id)).toBe(true);
    expect(isUuidV7(r.id)).toBe(true);
  });

  it('[DB-003] [DB-004] keine Fließkommaspalten, Zeitpunkte als timestamptz', async () => {
    const c = await db.raw('owner');
    const { rows } = await c.query<{ table_name: string; column_name: string; data_type: string }>(`
      SELECT table_name, column_name, data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name <> '_prisma_migrations'`);
    expect(rows.filter((r) => ['real', 'double precision', 'numeric'].includes(r.data_type))).toEqual([]);
    expect(rows.filter((r) => r.data_type === 'timestamp without time zone')).toEqual([]);
  });

  it('[DB-008] [DB-009] [DB-011] [GEN-006] veränderliche Stammdaten haben version, createdAt, updatedAt und archivedAt', async () => {
    const c = await db.raw('owner');
    const { rows } = await c.query<{ table_name: string; cols: string[] }>(`
      SELECT table_name, array_agg(column_name::text) AS cols FROM information_schema.columns
      WHERE table_schema = 'public' GROUP BY table_name`);
    const byTable = new Map(rows.map((r) => [r.table_name, r.cols]));
    for (const t of ['tenants', 'locations', 'users', 'memberships', 'employees', 'roles', 'devices']) {
      expect(byTable.get(t), t).toEqual(expect.arrayContaining(['version', 'createdAt', 'updatedAt']));
    }
    for (const t of ['tenants', 'locations', 'users', 'memberships', 'employees', 'roles']) {
      expect(byTable.get(t), t).toEqual(expect.arrayContaining(['createdBy', 'updatedBy', 'archivedAt']));
    }
  });
});

describe('[TEN-003] [PERM-002] [OPS-011] Bereitstellung und Seed', () => {
  it('[TEN-003] [PERM-010] neuer Mandant erhält Standort und Kopien der Systemrollen ohne SUPER_ADMIN', async () => {
    const p = await db.system.$transaction((tx) => provisionTenant(tx, { slug: 'drittes-lokal', name: 'Drittes Lokal', location: { name: 'Haupthaus' } }));
    const roles = await withTenant(db.app, p.tenantId, (tx) => tx.role.findMany({ include: { permissions: true } }));
    expect(roles.map((r) => r.key).sort()).toEqual(['ACCOUNTING', 'BAR', 'HOST', 'KITCHEN', 'MANAGER', 'OWNER', 'SERVICE', 'TEMPORARY_STAFF']);
    expect(roles.every((r) => r.isSystem)).toBe(true);
    expect(roles.find((r) => r.key === 'OWNER')?.requiresMfa).toBe(true);
    expect(roles.find((r) => r.key === 'SERVICE')?.permissions.find((x) => x.permissionKey === 'order.discount')?.constraints).toEqual({ maxDiscountBp: 1000 });
    const loc = await withTenant(db.app, p.tenantId, (tx) => tx.location.findFirstOrThrow());
    expect(loc).toMatchObject({ timezone: 'Europe/Luxembourg', businessDayCutoff: '05:00' });
  });

  it('[OPS-011] Demo-Daten sind synthetisch (nur example.com, keine BOHO-Daten)', async () => {
    const users = await db.system.user.findMany({ select: { email: true } });
    for (const u of users) expect(u.email).toMatch(/@([a-z0-9-]+\.)*example\.com$/);
    const tenants = await db.system.tenant.findMany({ select: { name: true, slug: true } });
    for (const t of tenants) expect(`${t.name} ${t.slug}`.toLowerCase()).not.toContain('boho');
  });

  it('[OPS-011] erneuter Seed mit App-Rolle legt keinen zweiten Katalog an', async () => {
    const before = await withTenant(db.app, A.tenantId, (tx) => tx.product.count());
    const again = await seedDemo(db.system, { app: db.app, password: 'Seed-Passwort-nur-Test-123' });
    expect(again.tenants['demo-bistro']).toBeUndefined();
    expect(await withTenant(db.app, A.tenantId, (tx) => tx.product.count())).toBe(before);
  });

  it('[OPS-011] Seed ist idempotent', async () => {
    const before = await db.system.user.count();
    await seedDemo(db.system, { password: 'Seed-Passwort-nur-Test-123' });
    expect(await db.system.user.count()).toBe(before);
  });
});

describe('[CAT-009] [TAX-001] [SEC-014] [SEC-024] Katalog in der Datenbank', () => {
  const cat = () => A.catalog!;
  it('[OPS-011] Seed legt einen fiktiven Katalog an, der Isolationsmandant nur einen minimalen', async () => {
    expect(Object.keys(cat().productIds).length).toBeGreaterThanOrEqual(8);
    expect(Object.keys(B.catalog!.productIds)).toHaveLength(1);
    const names = await withTenant(db.app, A.tenantId, (tx) => tx.taxClass.findMany({ select: { name: true } }));
    for (const n of names) expect(JSON.stringify(n.name)).toMatch(/fiktiv/);
  });

  it('[SEC-024] Katalogdaten eines fremden Mandanten sind unsichtbar und nicht referenzierbar', async () => {
    const foreignProduct = Object.values(B.catalog!.productIds)[0]!;
    expect(await withTenant(db.app, A.tenantId, (tx) => tx.product.findUnique({ where: { id: foreignProduct } }))).toBeNull();
    await expect(
      withTenant(db.app, A.tenantId, (tx) => tx.priceListItem.create({ data: { tenantId: A.tenantId, priceListId: cat().priceListIds.STANDARD!, productId: foreignProduct, priceCents: 100 } })),
    ).rejects.toThrow();
  });

  it('[TAX-001] [DB-007] Steuersätze sind unveränderlich, nur die Archivierung ist erlaubt', async () => {
    await expect(withTenant(db.app, A.tenantId, (tx) => tx.$executeRawUnsafe(`UPDATE tax_rates SET "rateBp" = 1`))).rejects.toThrow(/permission denied/);
    await expect(withTenant(db.app, A.tenantId, (tx) => tx.$executeRawUnsafe(`DELETE FROM tax_rates`))).rejects.toThrow(/permission denied/);
    const n = await withTenant(db.app, A.tenantId, (tx) => tx.$executeRawUnsafe(`UPDATE tax_rates SET "archivedAt" = "archivedAt"`));
    expect(n).toBeGreaterThan(0);
  });

  it('[CAT-009] [DB-011] Stammdaten sind nicht löschbar; Preise sind je Liste, Artikel und Variante eindeutig', async () => {
    await expect(withTenant(db.app, A.tenantId, (tx) => tx.$executeRawUnsafe(`DELETE FROM products`))).rejects.toThrow(/permission denied/);
    await expect(withTenant(db.app, A.tenantId, (tx) => tx.$executeRawUnsafe(`UPDATE price_list_items SET "priceCents" = 1`))).rejects.toThrow(/permission denied/);
    await expect(
      withTenant(db.app, A.tenantId, (tx) => tx.priceListItem.create({ data: { tenantId: A.tenantId, priceListId: cat().priceListIds.STANDARD!, productId: cat().productIds.SOUP!, priceCents: 1 } })),
    ).rejects.toThrow();
  });

  it('[CAT-006] [TAX-003] CHECK-Regeln: keine negativen Preise, Menüregel nur bei Menüs', async () => {
    await expect(
      withTenant(db.app, A.tenantId, (tx) => tx.priceListItem.create({ data: { tenantId: A.tenantId, priceListId: cat().priceListIds.HAPPY_HOUR!, productId: cat().productIds.SOUP!, priceCents: -1 } })),
    ).rejects.toThrow();
    await expect(
      withTenant(db.app, A.tenantId, (tx) => tx.$executeRawUnsafe(`UPDATE products SET "menuPriceRule" = NULL WHERE type = 'MENU'`)),
    ).rejects.toThrow(/products_menu_rule/);
  });

  it('[SEC-014] Systemrolle hat keinen Zugriff auf Katalogtabellen, Berichtsrolle nur lesend', async () => {
    await expect(db.system.product.count()).rejects.toThrow();
    await expect(db.report.$executeRawUnsafe(`UPDATE products SET sku = sku`)).rejects.toThrow(/permission denied/);
  });
});

describe('[TBL-001] [TBL-002] [PRT-006] [SEC-024] Tischplan und Stationen in der Datenbank', () => {
  const fl = () => A.floor!;
  it('[OPS-011] Seed legt fiktive Bereiche, Tische, Stationen und Drucker im Dokumentationsnetz an', async () => {
    expect(Object.keys(fl().areaIds)).toEqual(['HALL', 'VERANDA', 'TERRACE']);
    expect(Object.keys(B.floor!.areaIds)).toHaveLength(1);
    const hosts = await withTenant(db.app, A.tenantId, (tx) => tx.printer.findMany({ select: { host: true } }));
    for (const p of hosts) expect(p.host).toMatch(/^192\.0\.2\./);
  });

  it('[SEC-024] Tische eines fremden Mandanten sind unsichtbar und nicht kombinierbar', async () => {
    const foreignTable = Object.values(B.floor!.tableIds)[0]!;
    expect(await withTenant(db.app, A.tenantId, (tx) => tx.diningTable.findUnique({ where: { id: foreignTable } }))).toBeNull();
    await expect(
      withTenant(db.app, A.tenantId, (tx) => tx.tableCombinationTable.create({ data: { tenantId: A.tenantId, combinationId: fl().combinationIds['4+5']!, tableId: foreignTable } })),
    ).rejects.toThrow();
  });

  it('[TBL-002] Fremdschlüssel: Tisch und Bereich müssen am selben Standort liegen', async () => {
    const other = await db.system.location.create({ data: { tenantId: A.tenantId, name: 'Zweitstandort (fiktiv)', timezone: 'Europe/Luxembourg' } });
    await expect(
      withTenant(db.app, A.tenantId, (tx) =>
        tx.diningTable.create({ data: { tenantId: A.tenantId, locationId: other.id, areaId: fl().areaIds.HALL!, name: 'X1', seatsMin: 1, seatsMax: 2, shape: 'ROUND', x: 0, y: 0, width: 80, height: 80 } }),
      ),
    ).rejects.toThrow();
  });

  it('[TBL-002] [PRT-005] CHECK-Regeln: Platzspanne, Geometrie, Papierbreite, eigener Ersatzdrucker', async () => {
    const q = (sql: string) => withTenant(db.app, A.tenantId, (tx) => tx.$executeRawUnsafe(sql));
    await expect(q(`UPDATE tables SET "seatsMin" = 5, "seatsMax" = 2`)).rejects.toThrow(/tables_seats/);
    await expect(q(`UPDATE tables SET "rotation" = 360`)).rejects.toThrow(/tables_geometry/);
    await expect(q(`UPDATE printers SET "paperWidthMm" = 70`)).rejects.toThrow(/printers_paper_width/);
    await expect(q(`UPDATE printers SET "fallbackPrinterId" = id`)).rejects.toThrow(/printers_not_own_fallback/);
  });

  it('[DB-011] [SEC-014] Stammdaten nicht löschbar; Systemrolle ohne Zugriff, Berichtsrolle nur lesend', async () => {
    await expect(withTenant(db.app, A.tenantId, (tx) => tx.$executeRawUnsafe(`DELETE FROM tables`))).rejects.toThrow(/permission denied/);
    await expect(withTenant(db.app, A.tenantId, (tx) => tx.$executeRawUnsafe(`DELETE FROM printers`))).rejects.toThrow(/permission denied/);
    await expect(db.system.diningTable.count()).rejects.toThrow();
    await expect(db.report.$executeRawUnsafe(`UPDATE areas SET capacity = capacity`)).rejects.toThrow(/permission denied/);
  });

  it('[TST-045] [SEC-011] [SEC-024] Dateien und Importläufe: mandantengetrennt, nur sauber gespeichert, nicht löschbar', async () => {
    const sha = 'a'.repeat(64);
    const file = await withTenant(db.app, A.tenantId, (tx) =>
      tx.storedFile.create({ data: { tenantId: A.tenantId, purpose: 'PRODUCT_IMAGE', status: 'CLEAN', mimeType: 'image/png', sizeBytes: 10, sha256: sha, storageKey: `${A.tenantId}/x.png`, scanEngine: 'test' } }),
    );
    expect(await withTenant(db.app, B.tenantId, (tx) => tx.storedFile.findUnique({ where: { id: file.id } }))).toBeNull();
    const q = (sql: string) => withTenant(db.app, A.tenantId, (tx) => tx.$executeRawUnsafe(sql));
    await expect(q(`UPDATE files SET "mimeType" = 'image/svg+xml' WHERE id = '${file.id}'`)).rejects.toThrow(/files_mime/);
    await expect(q(`UPDATE files SET status = 'REJECTED' WHERE id = '${file.id}'`)).rejects.toThrow(/files_storage_only_clean/);
    await expect(q(`UPDATE files SET sha256 = 'kurz' WHERE id = '${file.id}'`)).rejects.toThrow(/files_sha256/);
    await expect(q(`DELETE FROM files`)).rejects.toThrow(/permission denied/);
    const run = await withTenant(db.app, A.tenantId, (tx) =>
      tx.importRun.create({ data: { tenantId: A.tenantId, kind: 'CATALOG_PRODUCTS', format: 'csv', sourceSha256: sha, rowCount: 1, status: 'PREVIEWED', summary: {}, planHash: sha } }),
    );
    await expect(q(`UPDATE import_runs SET status = 'APPLIED' WHERE id = '${run.id}'`)).rejects.toThrow(/import_runs_applied/);
    await expect(q(`UPDATE import_runs SET format = 'pdf' WHERE id = '${run.id}'`)).rejects.toThrow(/import_runs_format/);
    await withTenant(db.app, A.tenantId, (tx) => tx.importRow.create({ data: { tenantId: A.tenantId, runId: run.id, rowNumber: 2, key: 'X', action: 'CREATE', errors: [] } }));
    await expect(q(`UPDATE import_rows SET action = 'ERROR'`)).rejects.toThrow(/permission denied/);
    await expect(q(`DELETE FROM import_runs`)).rejects.toThrow(/permission denied/);
    await expect(db.system.storedFile.count()).rejects.toThrow();
    await expect(db.system.importRun.count()).rejects.toThrow();
    await expect(db.report.$executeRawUnsafe(`UPDATE files SET "sizeBytes" = 1`)).rejects.toThrow(/permission denied/);
  });
});

describe('[DB-007] [INV-004] [SEC-024] Finanzdaten in der Datenbank', () => {
  const sha = (c: string) => c.repeat(64);
  const invoiceData = (tenantId: string, locationId: string, sequenceId: string, no: number, id: string) => ({
    id, tenantId, locationId, type: 'RECEIPT', number: `T${String(no).padStart(6, '0')}`, sequenceId, sequenceNo: no, training: false, businessDate: new Date('2026-12-21T00:00:00Z'),
    totalGrossCents: 1000, totalNetCents: 970, totalTaxCents: 30, tipCents: 0, hash: sha(String(no % 10)), previousHash: null, snapshot: {}, locationSeq: no, issuedAt: new Date(),
  });

  it('[OPS-011] Seed legt fiktive Nummernkreise, Aussteller und Kasse an', async () => {
    expect(A.finance?.sequenceIds.RECEIPT).toBeTruthy();
    const issuer = await withTenant(db.app, A.tenantId, (tx) => tx.setting.findFirst({ where: { key: 'finance.issuer' } }));
    expect(JSON.stringify(issuer?.value)).toMatch(/fictif/);
    expect(JSON.stringify(issuer?.value)).toMatch(/LU00000000/);
  });

  it('[DB-007] [TST-007] Belege, Zahlungen und Kassenbewegungen sind unveränderlich, auch für den Eigentümer', async () => {
    const seq = A.finance!.sequenceIds.RECEIPT;
    const id = '01900000-0000-7000-8000-000000000a01';
    await withTenant(db.app, A.tenantId, (tx) => tx.invoice.create({ data: invoiceData(A.tenantId, A.locationId, seq, 1, id) }));
    await withTenant(db.app, A.tenantId, (tx) =>
      tx.cashMovementRecord.create({ data: { tenantId: A.tenantId, locationId: A.locationId, movementId: 'm1', cashSessionId: id, type: 'SALE', amountCents: 100, employeeId: id, at: new Date(), locationSeq: 1 } }),
    );
    const q = (sql: string) => withTenant(db.app, A.tenantId, (tx) => tx.$executeRawUnsafe(sql));
    for (const t of ['invoices', 'cash_movements']) {
      await expect(q(`UPDATE ${t} SET "locationSeq" = 9`)).rejects.toThrow(/permission denied|append-only/);
      await expect(q(`DELETE FROM ${t}`)).rejects.toThrow(/permission denied|append-only/);
    }
    const owner = await db.raw('owner');
    // Zeilentrigger greifen nur auf vorhandene Zeilen; TRUNCATE ist für jede Finanztabelle gesperrt
    for (const t of ['invoices', 'cash_movements']) {
      await expect(owner.query(`UPDATE ${t} SET "locationSeq" = 9`)).rejects.toThrow(/append-only/);
      await expect(owner.query(`DELETE FROM ${t}`)).rejects.toThrow(/append-only/);
    }
    for (const t of ['invoices', 'payments', 'payment_status_changes', 'refunds', 'cash_session_events', 'cash_movements']) {
      await expect(owner.query(`TRUNCATE ${t}`)).rejects.toThrow(/append-only/);
    }
    // dieselbe Nummer oder Folge ein zweites Mal ist ausgeschlossen (INV-004)
    await expect(withTenant(db.app, A.tenantId, (tx) => tx.invoice.create({ data: { ...invoiceData(A.tenantId, A.locationId, seq, 1, '01900000-0000-7000-8000-000000000a02'), hash: sha('f') } }))).rejects.toThrow();
  });

  it('[INV-004] [INV-017] CHECK-Regeln: Nummer nur außerhalb des Schulungsmodus, Summen stimmig, Gutschrift mit Original', async () => {
    const seq = A.finance!.sequenceIds.INVOICE;
    const base = invoiceData(A.tenantId, A.locationId, seq, 1, '01900000-0000-7000-8000-000000000b01');
    const bad = async (patch: Record<string, unknown>, re: RegExp) =>
      expect(withTenant(db.app, A.tenantId, (tx) => tx.invoice.create({ data: { ...base, ...patch } as typeof base }))).rejects.toThrow(re);
    await bad({ training: true }, /invoices_numbering/);
    await bad({ totalTaxCents: 31 }, /invoices_totals/);
    await bad({ type: 'CREDIT_NOTE' }, /invoices_credit/);
    await bad({ hash: 'kurz' }, /invoices_hash/);
    await expect(
      withTenant(db.app, A.tenantId, (tx) => tx.cashSessionEvent.create({ data: { tenantId: A.tenantId, locationId: A.locationId, cashSessionId: base.id, registerId: base.id, kind: 'CLOSED', businessDate: base.businessDate, expectedCents: 100, countedCents: 90, differenceCents: 5, at: new Date(), by: base.id, locationSeq: 1 } })),
    ).rejects.toThrow(/cash_session_events_closing/);
  });

  it('[SEC-024] [SEC-014] Finanzdaten fremder Mandanten unsichtbar; Präfix unveränderlich; Systemrolle ohne Zugriff', async () => {
    expect(await withTenant(db.app, B.tenantId, (tx) => tx.invoice.count())).toBe(0);
    expect(await withTenant(db.app, B.tenantId, (tx) => tx.numberSequence.findUnique({ where: { id: A.finance!.sequenceIds.RECEIPT } }))).toBeNull();
    const q = (sql: string) => withTenant(db.app, A.tenantId, (tx) => tx.$executeRawUnsafe(sql));
    await expect(q(`UPDATE number_sequences SET prefix = 'X'`)).rejects.toThrow(/permission denied/);
    await expect(q(`DELETE FROM number_sequences`)).rejects.toThrow(/permission denied/);
    await expect(q(`DELETE FROM cash_registers`)).rejects.toThrow(/permission denied/);
    await expect(db.system.invoice.count()).rejects.toThrow();
    await expect(db.report.$executeRawUnsafe(`UPDATE cash_registers SET name = 'x'`)).rejects.toThrow(/permission denied/);
    // höchstens ein aktiver Nummernkreis je Art und Standort
    await expect(withTenant(db.app, A.tenantId, (tx) => tx.numberSequence.create({ data: { tenantId: A.tenantId, locationId: A.locationId, type: 'RECEIPT', prefix: 'TX' } }))).rejects.toThrow();
  });
});

describe('[TST-060] [PAY-006] [PAY-008] Kartenzahlungen', () => {
  const attemptId = '01900000-0000-7000-8000-000000000c01';
  it('[PAY-006] Status nur vorwärts, Betrag und Anbieter unveränderlich, kein Löschen', async () => {
    await withTenant(db.app, A.tenantId, (tx) =>
      tx.cardPaymentAttempt.create({ data: { id: attemptId, tenantId: A.tenantId, locationId: A.locationId, kind: 'PAYMENT', billId: attemptId, provider: 'SIMULATOR', terminalId: 'SIM-TERM-1', amountCents: 2_750, tipCents: 0, status: 'CREATED', createdBy: attemptId } }),
    );
    const upd = (data: Record<string, unknown>) => withTenant(db.app, A.tenantId, (tx) => tx.cardPaymentAttempt.update({ where: { id: attemptId }, data }));
    await upd({ status: 'PENDING', providerPaymentId: 'sim_1' });
    await upd({ status: 'SUCCEEDED', tipCents: 200 });
    await expect(upd({ status: 'PENDING' })).rejects.toThrow(/status/);
    const q = (sql: string) => withTenant(db.app, A.tenantId, (tx) => tx.$executeRawUnsafe(sql));
    await expect(q(`UPDATE card_payment_attempts SET "amountCents" = 1`)).rejects.toThrow(/permission denied|immutable/);
    await expect(q(`DELETE FROM card_payment_attempts`)).rejects.toThrow(/permission denied/);
    await expect(withTenant(db.app, A.tenantId, (tx) => tx.cardPaymentAttempt.create({ data: { id: '01900000-0000-7000-8000-000000000c02', tenantId: A.tenantId, locationId: A.locationId, kind: 'PAYMENT', provider: 'SIMULATOR', amountCents: 0, status: 'CREATED', createdBy: attemptId } }))).rejects.toThrow();
  });

  it('[PAY-008] Webhook-Ereignisse einmalig und unveränderlich; fremder Mandant sieht nichts', async () => {
    const ev = { tenantId: A.tenantId, locationId: A.locationId, provider: 'SIMULATOR', eventId: 'evt_db_1', providerPaymentId: 'sim_1', status: 'CAPTURED', sequence: 1, outcome: 'APPLIED', payload: { status: 'CAPTURED' } };
    await withTenant(db.app, A.tenantId, (tx) => tx.paymentWebhookEvent.create({ data: ev }));
    await expect(withTenant(db.app, A.tenantId, (tx) => tx.paymentWebhookEvent.create({ data: ev }))).rejects.toThrow();
    const q = (sql: string) => withTenant(db.app, A.tenantId, (tx) => tx.$executeRawUnsafe(sql));
    await expect(q(`UPDATE payment_webhook_events SET outcome = 'IGNORED'`)).rejects.toThrow(/permission denied/);
    await expect(q(`DELETE FROM payment_webhook_events`)).rejects.toThrow(/permission denied/);
    expect(await withTenant(db.app, B.tenantId, (tx) => tx.cardPaymentAttempt.count())).toBe(0);
    expect(await withTenant(db.app, B.tenantId, (tx) => tx.paymentWebhookEvent.count())).toBe(0);
  });
});

const randomCode = () => Array.from({ length: 64 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('');

describe('[TST-061] [VOU-017] [DB-009] Gutscheine', () => {
  const vId = '01900000-0000-7000-8000-000000000d01';
  const entry = (o: Record<string, unknown>) => withTenant(db.app, A.tenantId, (tx) => tx.voucherEntry.create({ data: { tenantId: A.tenantId, voucherId: vId, at: new Date(), ...o } as never }));
  it('[VOU-017] Vorzeichen je Buchungsart, kein negativer Restwert, Buchungen unveränderlich', async () => {
    await withTenant(db.app, A.tenantId, (tx) => tx.voucher.create({ data: { id: vId, tenantId: A.tenantId, codeHash: 'a'.repeat(64), codeEnc: 'v1:x', codeLast4: 'ABCD', kind: 'FIXED', purpose: 'MULTI', source: 'IMPORT' } }));
    await entry({ type: 'IMPORT', amountCents: 1_000, validUntil: new Date('2030-01-01'), idempotencyKey: 'imp' });
    await expect(entry({ type: 'IMPORT', amountCents: 1_000, idempotencyKey: 'imp2' })).rejects.toThrow(/voucher_entries/); // ohne Gültigkeit
    await expect(entry({ type: 'REDEEM', amountCents: 500, idempotencyKey: 'r1' })).rejects.toThrow(/voucher_entries/); // falsches Vorzeichen
    await expect(entry({ type: 'REDEEM', amountCents: -1_001, idempotencyKey: 'r2' })).rejects.toThrow(/balance|Restwert|negative/i);
    await entry({ type: 'REDEEM', amountCents: -400, idempotencyKey: 'r3' });
    await expect(entry({ type: 'REDEEM', amountCents: -400, idempotencyKey: 'r3' })).rejects.toThrow(); // Schlüssel einmalig
    const q = (sql: string) => withTenant(db.app, A.tenantId, (tx) => tx.$executeRawUnsafe(sql));
    await expect(q(`UPDATE voucher_entries SET "amountCents" = -1 WHERE "idempotencyKey" = 'r3'`)).rejects.toThrow(/permission denied|immutable/);
    await expect(q(`DELETE FROM voucher_entries`)).rejects.toThrow(/permission denied/);
    await expect(q(`DELETE FROM vouchers`)).rejects.toThrow(/permission denied/);
    await expect(q(`UPDATE vouchers SET "codeHash" = 'b'`)).rejects.toThrow(/permission denied/);
    expect(await q(`UPDATE vouchers SET "recipientName" = 'Erika Beispiel' WHERE id = '${vId}'`)).toBe(1);
  });

  it('[VOU-001] [VOU-002] Verkaufsschlüssel nur für Kassenverkäufe mit Beleg und eindeutig; Gutscheinartikel nur einfach oder offen', async () => {
    const mk = (o: Record<string, unknown>) => withTenant(db.app, A.tenantId, (tx) => tx.voucher.create({ data: { tenantId: A.tenantId, codeHash: randomCode(), codeEnc: 'v1:x', codeLast4: 'WXYZ', kind: 'FIXED', purpose: 'MULTI', ...o } as never }));
    const inv = '01900000-0000-7000-8000-000000000e01';
    await expect(mk({ source: 'IMPORT', saleKey: 'k'.repeat(20) })).rejects.toThrow(/vouchers_sale_key/);
    await expect(mk({ source: 'POS', saleKey: 'k'.repeat(20) })).rejects.toThrow(/vouchers_sale_key/);
    await mk({ source: 'POS', saleInvoiceId: inv, saleKey: 'k'.repeat(20) });
    await expect(mk({ source: 'POS', saleInvoiceId: inv, saleKey: 'k'.repeat(20) })).rejects.toThrow(); // eindeutig je Mandant
    const q = (sql: string) => withTenant(db.app, A.tenantId, (tx) => tx.$executeRawUnsafe(sql));
    await expect(q(`UPDATE products SET voucher = true WHERE type = 'MENU'`)).rejects.toThrow(/products_voucher_kind/);
  });

  it('[SEC-024] Fremder Mandant sieht keine Gutscheine; Bericht nur lesend', async () => {
    expect(await withTenant(db.app, B.tenantId, (tx) => tx.voucher.count())).toBe(0);
    expect(await withTenant(db.app, B.tenantId, (tx) => tx.voucherEntry.count())).toBe(0);
    await expect(db.report.$executeRawUnsafe(`DELETE FROM voucher_entries`)).rejects.toThrow(/permission denied/);
  });
});

describe('[TST-062] [DEP-008] [DB-009] Anzahlungen', () => {
  const dId = '01900000-0000-7000-8000-000000000d21';
  const entry = (o: Record<string, unknown>) => withTenant(db.app, A.tenantId, (tx) => tx.depositEntry.create({ data: { tenantId: A.tenantId, depositId: dId, at: new Date(), ...o } as never }));
  it('[DEP-008] Vorzeichen, Zahlungsart und Referenz geprüft; kein negatives Guthaben; Buchungen unveränderlich', async () => {
    const mk = (o: Record<string, unknown>) => withTenant(db.app, A.tenantId, (tx) => tx.deposit.create({ data: { tenantId: A.tenantId, requiredCents: 1_000, guestName: 'Gast', createKey: crypto.randomUUID(), ...o } as never }));
    await expect(mk({ reference: 'AZ-1111-1111' })).rejects.toThrow(/deposits_reference/); // 1 nicht im Alphabet
    await expect(mk({ reference: 'AZ-2222-2223', requiredCents: 0 })).rejects.toThrow(/deposits_required/);
    await mk({ id: dId, reference: 'AZ-2222-2224' });
    await expect(mk({ reference: 'AZ-2222-2224' })).rejects.toThrow(); // Referenz eindeutig
    await expect(entry({ type: 'RECEIVE', amountCents: 1_000, idempotencyKey: 'r0' })).rejects.toThrow(/deposit_entries_method/); // ohne Zahlungsart
    await expect(entry({ type: 'REFUND', amountCents: 100, method: 'TRANSFER', idempotencyKey: 'f0' })).rejects.toThrow(/deposit_entries_sign/);
    await entry({ type: 'RECEIVE', amountCents: 1_000, method: 'TRANSFER', idempotencyKey: 'r1' });
    await expect(entry({ type: 'APPLY', amountCents: -100, idempotencyKey: 'a0' })).rejects.toThrow(/deposit_entries_payment/);
    await expect(entry({ type: 'APPLY', amountCents: -1_001, paymentId: crypto.randomUUID(), idempotencyKey: 'a1' })).rejects.toThrow(/negative/);
    await entry({ type: 'APPLY', amountCents: -600, paymentId: crypto.randomUUID(), idempotencyKey: 'a2' });
    await expect(entry({ type: 'APPLY', amountCents: -100, paymentId: crypto.randomUUID(), idempotencyKey: 'a2' })).rejects.toThrow(); // Schlüssel einmalig
    const q = (sql: string) => withTenant(db.app, A.tenantId, (tx) => tx.$executeRawUnsafe(sql));
    await expect(q(`UPDATE deposit_entries SET "amountCents" = -1 WHERE "idempotencyKey" = 'a2'`)).rejects.toThrow(/permission denied|immutable/);
    await expect(q(`DELETE FROM deposit_entries`)).rejects.toThrow(/permission denied/);
    await expect(q(`DELETE FROM deposits`)).rejects.toThrow(/permission denied/);
    await expect(q(`UPDATE deposits SET "requiredCents" = 1`)).rejects.toThrow(/permission denied/);
    expect(await q(`UPDATE deposits SET "guestName" = 'Erika Beispiel' WHERE id = '${dId}'`)).toBe(1);
  });

  it('[SEC-024] Fremder Mandant sieht keine Anzahlungen; Bericht nur lesend', async () => {
    expect(await withTenant(db.app, B.tenantId, (tx) => tx.deposit.count())).toBe(0);
    expect(await withTenant(db.app, B.tenantId, (tx) => tx.depositEntry.count())).toBe(0);
    await expect(db.report.$executeRawUnsafe(`DELETE FROM deposit_entries`)).rejects.toThrow(/permission denied/);
  });
});

describe('[TST-008] [DB-010] Migrationen', () => {
  function tempConfig(migrations: string[], extra?: { name: string; sql: string }): string {
    const dir = mkdtempSync(join(tmpdir(), 'boho-mig-'));
    mkdirSync(join(dir, 'migrations'));
    cpSync(join(DATABASE_PACKAGE_DIR, 'prisma/migrations/migration_lock.toml'), join(dir, 'migrations/migration_lock.toml'));
    for (const m of migrations) cpSync(join(DATABASE_PACKAGE_DIR, 'prisma/migrations', m), join(dir, 'migrations', m), { recursive: true });
    if (extra) {
      mkdirSync(join(dir, 'migrations', extra.name));
      writeFileSync(join(dir, 'migrations', extra.name, 'migration.sql'), extra.sql);
    }
    const cfg = join(dir, 'prisma.config.ts');
    writeFileSync(
      cfg,
      `import { defineConfig } from 'prisma/config';
export default defineConfig({ schema: ${JSON.stringify(join(DATABASE_PACKAGE_DIR, 'prisma/schema.prisma'))}, migrations: { path: ${JSON.stringify(join(dir, 'migrations'))} }, datasource: { url: process.env.DATABASE_URL_MIGRATE! } });\n`,
    );
    return cfg;
  }

  it('[TST-008] jede Migration ist in eine Transaktion eingeschlossen', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const dir = join(DATABASE_PACKAGE_DIR, 'prisma/migrations');
    for (const m of readdirSync(dir).filter((x) => /^\d{14}_/.test(x))) {
      const sql = readFileSync(join(dir, m, 'migration.sql'), 'utf8').trim();
      expect(sql.startsWith('BEGIN;'), m).toBe(true);
      expect(sql.endsWith('COMMIT;'), m).toBe(true);
    }
  });

  it('[TST-008] Migration auf Datenbank mit Daten des vorherigen Stands', async () => {
    const name = 'boho_test_mig_upgrade';
    await createEmptyDatabase(name);
    try {
      migrateDatabase(name, tempConfig(['20261219000000_init']));
      const { default: pg } = await import('pg');
      const { buildDatabaseUrl } = await import('./client.js');
      const c = new pg.Client({ connectionString: buildDatabaseUrl('owner', process.env, name) });
      await c.connect();
      await c.query(`INSERT INTO tenants (id, slug, name, "updatedAt") VALUES ('0190a0a0-0000-7000-8000-000000000001', 'alt-daten', 'Alt', now())`);
      await c.end();
      migrateDatabase(name);
      const c2 = new pg.Client({ connectionString: buildDatabaseUrl('owner', process.env, name) });
      await c2.connect();
      const { rows } = await c2.query(`SELECT slug FROM tenants`);
      const { rows: mig } = await c2.query(`SELECT count(*)::int AS n FROM _prisma_migrations WHERE finished_at IS NOT NULL`);
      await c2.end();
      expect(rows).toEqual([{ slug: 'alt-daten' }]);
      const { readdirSync } = await import('node:fs');
      const total = readdirSync(join(DATABASE_PACKAGE_DIR, 'prisma/migrations')).filter((x) => /^\d{14}_/.test(x)).length;
      expect(total).toBeGreaterThanOrEqual(3);
      expect(mig[0].n).toBe(total);
    } finally {
      await dropDatabase(name);
    }
  });

  it('[TST-008] fehlerhafte Migration bricht ohne Teilzustand ab (Szenario 12)', async () => {
    const name = 'boho_test_mig_broken';
    await createEmptyDatabase(name);
    try {
      const cfg = tempConfig(['20261219000000_init', '20261219000100_security'], {
        name: '20991231000000_broken',
        sql: 'BEGIN;\nCREATE TABLE "half_done" (id int);\nALTER TABLE tenants ADD COLUMN "x" int;\nSELECT * FROM does_not_exist;\nCOMMIT;\n',
      });
      expect(() => migrateDatabase(name, cfg)).toThrow(MigrationError);
      const { default: pg } = await import('pg');
      const { buildDatabaseUrl } = await import('./client.js');
      const c = new pg.Client({ connectionString: buildDatabaseUrl('owner', process.env, name) });
      await c.connect();
      const { rows } = await c.query(`SELECT to_regclass('half_done') AS t,
        EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'tenants' AND column_name = 'x') AS col,
        to_regclass('audit_logs') AS audit`);
      await c.end();
      expect(rows[0]).toEqual({ t: null, col: false, audit: 'audit_logs' });
    } finally {
      await dropDatabase(name);
    }
  });
});
