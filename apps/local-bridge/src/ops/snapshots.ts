import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import type { Clock } from '../core/clock.js';
import type { Db } from '../store/database.js';

export interface SnapshotResult {
  file: string;
  sha256: string;
  bytes: number;
  at: string;
}
export interface SnapshotStatus {
  lastSuccessAt: string | null;
  lastFile: string | null;
  lastError: string | null;
  failures: number;
}

const NAME = /^bridge-(\d{8}T\d{6}Z)\.db$/;
const sha256File = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

/**
 * Prüft eine Sicherungsdatei: Prüfsumme, Lesbarkeit, `integrity_check`, Schemaversion. Die Prüfsummendatei
 * ist Pflicht, außer bei der frisch erzeugten Kopie vor dem Umbenennen (`requireChecksum: false`).
 */
export function verifySnapshot(
  path: string,
  opts: { expectedUserVersion?: number; requireChecksum?: boolean } = {},
): { ok: true; userVersion: number; journalSeq: number } | { ok: false; reason: string } {
  const { expectedUserVersion, requireChecksum = true } = opts;
  if (!existsSync(path)) return { ok: false, reason: 'missing' };
  const sumFile = `${path}.sha256`;
  if (requireChecksum && !existsSync(sumFile)) return { ok: false, reason: 'checksum-missing' };
  if (existsSync(sumFile) && readFileSync(sumFile, 'utf8').trim().split(/\s+/)[0] !== sha256File(path)) return { ok: false, reason: 'checksum' };
  let db: Database.Database | null = null;
  try {
    db = new Database(path, { readonly: true, fileMustExist: true });
    if (db.pragma('integrity_check', { simple: true }) !== 'ok') return { ok: false, reason: 'integrity' };
    const userVersion = db.pragma('user_version', { simple: true }) as number;
    if (expectedUserVersion !== undefined && userVersion !== expectedUserVersion) return { ok: false, reason: 'schema' };
    const row = db.prepare('SELECT COALESCE(MAX(location_seq), 0) AS seq FROM journal').get() as { seq: number };
    return { ok: true, userVersion, journalSeq: row.seq };
  } catch {
    return { ok: false, reason: 'unreadable' };
  } finally {
    db?.close();
  }
}

/**
 * Stündliche Sicherung der Bridge-Datenbank (BAK-008) auf einen zweiten Datenträger: Online-Backup von
 * SQLite (konsistent während des Betriebs), Prüfung der Kopie, Prüfsumme, dann atomar umbenannt. Es
 * bleiben die neuesten `keep` Dateien (Standard 48 = zwei Tage). Fehler werden gezählt und gemeldet,
 * nie verschluckt (Metrik `boho_bridge_snapshot_failures_total`, MON-010).
 */
export class SnapshotService {
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<SnapshotResult> | null = null;
  readonly status: SnapshotStatus = { lastSuccessAt: null, lastFile: null, lastError: null, failures: 0 };

  constructor(
    private readonly opts: { db: Db; dir: string; clock: Clock; keep?: number; log?: (e: Record<string, unknown>) => void },
  ) {
    const last = this.list().at(-1);
    if (last) {
      this.status.lastFile = last;
      this.status.lastSuccessAt = statSync(join(opts.dir, last)).mtime.toISOString();
    }
  }

  list(): string[] {
    try {
      return readdirSync(this.opts.dir).filter((f) => NAME.test(f)).sort();
    } catch {
      // Verzeichnis fehlt oder ist unlesbar: der nächste Lauf meldet den Fehler
      return [];
    }
  }

  run(): Promise<SnapshotResult> {
    this.running ??= this.doRun().finally(() => (this.running = null));
    return this.running;
  }

  private async doRun(): Promise<SnapshotResult> {
    const { db, dir, clock } = this.opts;
    const at = clock.now();
    const stamp = at.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const file = `bridge-${stamp}.db`;
    const target = join(dir, file);
    const tmp = `${target}.tmp`;
    try {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      await db.backup(tmp);
      // Kopie in den Rollback-Journal-Modus setzen: eine einzelne, eigenständige Datei ohne -wal/-shm
      const copy = new Database(tmp, { fileMustExist: true });
      try {
        copy.pragma('journal_mode = DELETE');
      } finally {
        copy.close();
      }
      const userVersion = db.pragma('user_version', { simple: true }) as number;
      const check = verifySnapshot(tmp, { expectedUserVersion: userVersion, requireChecksum: false });
      if (!check.ok) throw new Error(`snapshot verification failed: ${check.reason}`);
      const sha256 = sha256File(tmp);
      renameSync(tmp, target);
      writeFileSync(`${target}.sha256`, `${sha256}  ${file}\n`, { mode: 0o600 });
      const bytes = statSync(target).size;
      this.prune();
      Object.assign(this.status, { lastSuccessAt: at.toISOString(), lastFile: file, lastError: null });
      this.opts.log?.({ msg: 'bridge snapshot', file, bytes, journalSeq: check.journalSeq });
      return { file: target, sha256, bytes, at: at.toISOString() };
    } catch (e) {
      this.status.failures++;
      try {
        for (const f of [tmp, `${tmp}-wal`, `${tmp}-shm`]) rmSync(f, { force: true });
      } catch {
        // Zielpfad unbrauchbar (z. B. kein Verzeichnis): es gibt nichts aufzuräumen
      }
      this.status.lastError = e instanceof Error ? e.message : 'snapshot failed';
      this.opts.log?.({ msg: 'bridge snapshot failed', error: this.status.lastError });
      throw e;
    }
  }

  private prune() {
    const keep = this.opts.keep ?? 48;
    const files = this.list();
    for (const f of files.slice(0, Math.max(0, files.length - keep))) {
      rmSync(join(this.opts.dir, f), { force: true });
      rmSync(join(this.opts.dir, `${f}.sha256`), { force: true });
    }
  }

  start(intervalMs = 3_600_000): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.run().catch(() => undefined), intervalMs);
    this.timer.unref();
  }
  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.running?.catch(() => undefined);
  }
}
