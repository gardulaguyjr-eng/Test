import type { BridgeCore } from '../core/bridge.js';
import type { Db } from '../store/database.js';
import type { SnapshotService } from './snapshots.js';

export interface SelfCheck {
  ok: boolean;
  checks: { name: 'database' | 'masterData' | 'journal' | 'printSpooler' | 'snapshots'; ok: boolean }[];
}

/**
 * Selbstprüfung nach Start und Update (OPS-007): Datenbank lesbar und konsistent, Stammdaten vorhanden,
 * Journal geladen, Druckdienst läuft, letzte Sicherung nicht älter als zwei Stunden (falls eingerichtet).
 * Das Update-Skript wartet auf `ready: true` in `GET /lan/v1/health` und kehrt sonst zur Vorversion zurück.
 */
export function selfCheck(bridge: BridgeCore, db: Db, snapshots: SnapshotService | null, now: Date): SelfCheck {
  const checks: SelfCheck['checks'] = [];
  const add = (name: SelfCheck['checks'][number]['name'], fn: () => boolean) => {
    try {
      checks.push({ name, ok: fn() });
    } catch {
      checks.push({ name, ok: false });
    }
  };
  add('database', () => db.pragma('quick_check', { simple: true }) === 'ok');
  add('masterData', () => bridge.masterData !== null);
  add('journal', () => {
    const row = db.prepare('SELECT COALESCE(MAX(location_seq), 0) AS seq FROM journal').get() as { seq: number };
    return row.seq === bridge.lastSeq;
  });
  add('printSpooler', () => bridge.spooler.active);
  if (snapshots) {
    add('snapshots', () => {
      const last = snapshots.status.lastSuccessAt;
      // frisch gestartete Bridge: erste Sicherung läuft beim Start; danach höchstens 2 h alt
      return last !== null && now.getTime() - Date.parse(last) <= 2 * 3_600_000;
    });
  }
  return { ok: checks.every((c) => c.ok), checks };
}
