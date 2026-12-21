import Database from 'better-sqlite3';

export type Db = Database.Database;

/**
 * Versionierte Migrationen der Bridge-Datenbank (Regel 21). Nur anhängen, nie ändern.
 * Stand in `PRAGMA user_version`. Jede Migration läuft in einer Transaktion.
 */
export const MIGRATIONS: readonly string[] = [
  // 1 – Grundschema Modul 2.8
  `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE master_data (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    version INTEGER NOT NULL,
    json TEXT NOT NULL,
    received_at TEXT NOT NULL
  );
  -- alle je bekannten Tische (wächst nur), damit der Neuaufbau des Journals nie an entfernten Tischen scheitert
  CREATE TABLE known_tables (id TEXT PRIMARY KEY);
  -- append-only: angenommene Befehle mit Standort-Sequenz (OFF-005)
  CREATE TABLE journal (
    location_seq INTEGER PRIMARY KEY,
    event_id TEXT NOT NULL UNIQUE,
    envelope TEXT NOT NULL,
    device_issued_at TEXT NOT NULL,
    accepted_at TEXT NOT NULL
  );
  CREATE TABLE rejections (event_id TEXT PRIMARY KEY, error TEXT NOT NULL, rejected_at TEXT NOT NULL);
  CREATE TABLE sold_out (product_id TEXT PRIMARY KEY, sold_out INTEGER NOT NULL, changed_at TEXT NOT NULL, changed_by TEXT NOT NULL);
  CREATE TABLE pin_failures (employee_id TEXT PRIMARY KEY, failed_count INTEGER NOT NULL, lock_count INTEGER NOT NULL, locked_until TEXT);
  -- persistente Druckwarteschlange (PRT-004); Zeilen bleiben als Druckprotokoll (PRT-020)
  CREATE TABLE print_jobs (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('KITCHEN', 'TEST')),
    ticket_id TEXT,
    station_id TEXT,
    printer_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('QUEUED', 'SENDING', 'PRINTED', 'RETRYING', 'FAILED', 'CANCELLED')),
    state TEXT NOT NULL,
    payload TEXT NOT NULL,
    locale TEXT NOT NULL,
    next_attempt_at INTEGER NOT NULL,
    last_error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    printed_at TEXT
  );
  CREATE INDEX print_jobs_due ON print_jobs (status, next_attempt_at);
  CREATE TABLE print_attempts (
    id INTEGER PRIMARY KEY,
    job_id TEXT NOT NULL REFERENCES print_jobs (id),
    printer_id TEXT NOT NULL,
    at TEXT NOT NULL,
    outcome TEXT NOT NULL
  );
  -- lokales Audit (AUD-006): ursprünglicher Zeitpunkt und Gerät; Übertragung zur Cloud in Modul 2.9
  CREATE TABLE audit_local (
    id INTEGER PRIMARY KEY,
    at TEXT NOT NULL,
    device_id TEXT,
    employee_id TEXT,
    approved_by TEXT,
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id TEXT,
    before TEXT,
    after TEXT,
    reason TEXT,
    location_seq INTEGER
  );
  CREATE TRIGGER journal_no_update BEFORE UPDATE ON journal BEGIN SELECT RAISE(ABORT, 'journal is append-only'); END;
  CREATE TRIGGER journal_no_delete BEFORE DELETE ON journal BEGIN SELECT RAISE(ABORT, 'journal is append-only'); END;
  CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_local BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;
  CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_local BEGIN SELECT RAISE(ABORT, 'audit is append-only'); END;
  `,
];

/**
 * Öffnet die Datenbank im WAL-Modus mit `synchronous = FULL` (OFF-017): Eine Transaktion ist dauerhaft
 * geschrieben, bevor das Gerät eine Bestätigung erhält.
 */
export function openDatabase(path: string): Db {
  const db = new Database(path);
  if (path !== ':memory:') db.pragma('journal_mode = WAL');
  db.pragma('synchronous = FULL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  migrate(db);
  return db;
}

export function migrate(db: Db): number {
  const current = db.pragma('user_version', { simple: true }) as number;
  if (current > MIGRATIONS.length) throw new Error(`Bridge-Datenbank ist neuer (${current}) als diese Version (${MIGRATIONS.length})`);
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]!);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
  return MIGRATIONS.length;
}
