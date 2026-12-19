import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedDemo } from './seed/seed.js';
import { createTestDatabase, DATABASE_PACKAGE_DIR, type TestDatabase } from './testing/test-db.js';

const SCRIPTS = join(DATABASE_PACKAGE_DIR, '../../infrastructure/backups');
const DB = 'boho_test_backup';
let db: TestDatabase;
let dir: string;
let recipient: string;
let identity: string;

const pgEnv = () => ({
  ...process.env,
  PGHOST: process.env.POSTGRES_HOST ?? '127.0.0.1',
  PGPORT: process.env.POSTGRES_PORT ?? '5432',
  PGUSER: 'boho_owner',
  PGPASSWORD: process.env.BOHO_OWNER_PASSWORD ?? '',
  PGDATABASE: 'postgres',
});

const run = (script: string, args: string[], env: Record<string, string>) =>
  spawnSync('bash', [join(SCRIPTS, script), ...args], { env: { ...pgEnv(), ...env }, encoding: 'utf8' });

beforeAll(async () => {
  db = await createTestDatabase(DB);
  await seedDemo(db.system, { password: 'Testpasswort-nur-fuer-CI-2026', pinFor: () => '583920' });
  dir = mkdtempSync(join(tmpdir(), 'boho-backup-'));
  identity = join(dir, 'identity.txt');
  execFileSync('age-keygen', ['-o', identity], { stdio: 'pipe' });
  recipient = /public key: (age1\w+)/.exec(readFileSync(identity, 'utf8'))![1]!;
}, 120_000);

afterAll(async () => {
  await db?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe('[BAK-001] [BAK-003] [BAK-006] [BAK-007] [TST-015] Backup und Wiederherstellung', () => {
  let backupFile: string;

  it('[BAK-001] [BAK-003] [BAK-012] erstellt ein verschlüsseltes Voll-Backup mit Prüfsumme und Metadaten', () => {
    const r = run('backup.sh', ['--label', 'vor-migration'], { BOHO_DB_NAME: DB, BACKUP_DIR: join(dir, 'out'), BACKUP_AGE_RECIPIENT: recipient });
    expect(r.status, r.stderr).toBe(0);
    const files = readdirSync(join(dir, 'out'));
    const dump = files.find((f) => f.endsWith('-vor-migration.dump.age'))!;
    expect(dump).toBeDefined();
    backupFile = join(dir, 'out', dump);
    expect(files).toContain(dump.replace('.dump.age', '.sha256'));
    // verschlüsselt: weder PGDMP-Signatur noch Klartextdaten
    const bytes = readFileSync(backupFile);
    expect(bytes.subarray(0, 21).toString()).toBe('age-encryption.org/v1');
    expect(bytes.includes(Buffer.from('demo-bistro'))).toBe(false);
    const meta = JSON.parse(readFileSync(backupFile.replace('.dump.age', '.json'), 'utf8'));
    expect(meta.counts.tenants).toBe(2);
    expect(meta.counts.migrations.length).toBeGreaterThanOrEqual(2);
  });

  it('[BAK-007] [TST-015] Wiederherstellung in eine neue Datenbank mit Plausibilitätsprüfung (Szenario 13)', () => {
    const r = run('restore-test.sh', [backupFile], { BACKUP_AGE_IDENTITY: identity, RESTORE_DB_NAME: 'boho_restore_test_ci' });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('Plausibilität OK');
    // Zieldatenbank wurde danach wieder entfernt
    const exists = execFileSync('psql', ['-X', '-A', '-t', '-c', "SELECT count(*) FROM pg_database WHERE datname = 'boho_restore_test_ci'"], { env: pgEnv(), encoding: 'utf8' });
    expect(exists.trim()).toBe('0');
  });

  it('[BAK-006] [BAK-011] manipuliertes Backup wird erkannt und löst den Alarmbefehl aus', () => {
    const tampered = backupFile.replace('.dump.age', '-x.dump.age');
    execFileSync('cp', [backupFile, tampered]);
    execFileSync('cp', [backupFile.replace('.dump.age', '.json'), tampered.replace('.dump.age', '.json')]);
    execFileSync('bash', ['-c', `cd "${join(dir, 'out')}" && sha256sum "$(basename "${tampered}")" > "$(basename "${tampered}" .dump.age).sha256"`]);
    appendFileSync(tampered, 'x');
    const alarm = join(dir, 'alarm.txt');
    const r = run('restore-test.sh', [tampered], { BACKUP_AGE_IDENTITY: identity, BACKUP_ON_FAILURE: `echo alarm > ${alarm}` });
    expect(r.status).not.toBe(0);
    expect(readFileSync(alarm, 'utf8').trim()).toBe('alarm');
  });

  it('[BAK-003] ohne privaten Schlüssel ist keine Wiederherstellung möglich', () => {
    const other = join(dir, 'other.txt');
    execFileSync('age-keygen', ['-o', other], { stdio: 'pipe' });
    const r = run('restore-test.sh', [backupFile], { BACKUP_AGE_IDENTITY: other });
    expect(r.status).not.toBe(0);
  });

  it('[BAK-007] verweigert Zieldatenbanken außerhalb des Test-Namensraums', () => {
    const r = run('restore-test.sh', [backupFile], { BACKUP_AGE_IDENTITY: identity, RESTORE_DB_NAME: 'boho' });
    expect(r.status).toBe(2);
  });
});
