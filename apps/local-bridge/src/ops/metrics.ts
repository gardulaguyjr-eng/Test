import { timingSafeEqual } from 'node:crypto';
import type { BridgeCore } from '../core/bridge.js';
import type { SelfCheck } from './self-check.js';
import type { SnapshotService } from './snapshots.js';

/** Zähler der Echtzeitverbindungen (MON-004), von `attachWebSocket` gepflegt */
export class WsStats {
  connected = 0;
  connectionsTotal = 0;
  disconnectsTotal = 0;
  rejectedTotal = 0;
}

type Sample = { name: string; help: string; type: 'gauge' | 'counter'; values: { labels?: Record<string, string>; value: number }[] };

const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
function render(samples: Sample[]): string {
  const out: string[] = [];
  for (const s of samples) {
    out.push(`# HELP ${s.name} ${s.help}`, `# TYPE ${s.name} ${s.type}`);
    for (const v of s.values) {
      const labels = v.labels ? `{${Object.entries(v.labels).map(([k, x]) => `${k}="${esc(x)}"`).join(',')}}` : '';
      out.push(`${s.name}${labels} ${Number.isFinite(v.value) ? v.value : 0}`);
    }
  }
  return `${out.join('\n')}\n`;
}

/**
 * Metriken der Bridge im Prometheus-Textformat (MON-004…007, MON-013): Verbindungen, Journal und
 * Rückstand zur Cloud, Druckwarteschlange je Drucker, Sicherungen, Selbstprüfung. Keine Personendaten,
 * keine Beträge; Drucker nur mit ID.
 */
export function bridgeMetrics(input: { bridge: BridgeCore; ws: WsStats; snapshots: SnapshotService | null; check: SelfCheck; now: Date; auditBacklog: number }): string {
  const { bridge, ws, snapshots, check, now } = input;
  const cloud = bridge.cloudStatus;
  const ageSec = (iso: string | null) => (iso ? Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / 1000)) : -1);
  const printers = bridge.printerHealth();
  const samples: Sample[] = [
    { name: 'boho_bridge_ready', help: 'Selbstpruefung bestanden (1) oder nicht (0)', type: 'gauge', values: [{ value: check.ok ? 1 : 0 }] },
    { name: 'boho_bridge_check', help: 'Einzelpruefungen der Selbstpruefung', type: 'gauge', values: check.checks.map((c) => ({ labels: { check: c.name }, value: c.ok ? 1 : 0 })) },
    { name: 'boho_bridge_ws_connected', help: 'Offene Echtzeitverbindungen', type: 'gauge', values: [{ value: ws.connected }] },
    { name: 'boho_bridge_ws_connections_total', help: 'Aufgebaute Echtzeitverbindungen', type: 'counter', values: [{ value: ws.connectionsTotal }] },
    { name: 'boho_bridge_ws_disconnects_total', help: 'Beendete Echtzeitverbindungen', type: 'counter', values: [{ value: ws.disconnectsTotal }] },
    { name: 'boho_bridge_ws_rejected_total', help: 'Abgelehnte Echtzeitverbindungen (ohne gueltiges Geraetetoken)', type: 'counter', values: [{ value: ws.rejectedTotal }] },
    { name: 'boho_bridge_journal_seq', help: 'Letzte Journalnummer', type: 'gauge', values: [{ value: bridge.lastSeq }] },
    { name: 'boho_bridge_cloud_acked_seq', help: 'Von der Cloud bestaetigte Journalnummer', type: 'gauge', values: [{ value: cloud.cloudAckedSeq }] },
    { name: 'boho_bridge_sync_backlog', help: 'Noch nicht bestaetigte Journal-Eintraege', type: 'gauge', values: [{ value: Math.max(0, bridge.lastSeq - cloud.cloudAckedSeq) }] },
    { name: 'boho_bridge_audit_backlog', help: 'Noch nicht uebertragene Audit-Eintraege', type: 'gauge', values: [{ value: input.auditBacklog }] },
    { name: 'boho_bridge_cloud_online', help: 'Verbindung zur Cloud', type: 'gauge', values: [{ value: cloud.online ? 1 : 0 }] },
    { name: 'boho_bridge_cloud_last_contact_age_seconds', help: 'Sekunden seit letztem Cloud-Kontakt (-1 = nie)', type: 'gauge', values: [{ value: ageSec(cloud.lastContactAt) }] },
    { name: 'boho_bridge_sync_diverged', help: 'Abweichung Bridge/Cloud, Upload angehalten', type: 'gauge', values: [{ value: cloud.diverged ? 1 : 0 }] },
    { name: 'boho_bridge_master_data_version', help: 'Version der Stammdaten', type: 'gauge', values: [{ value: bridge.masterData?.version ?? -1 }] },
    { name: 'boho_bridge_print_queued', help: 'Wartende Druckauftraege je Drucker', type: 'gauge', values: printers.map((p) => ({ labels: { printer: p.printerId }, value: p.queued })) },
    { name: 'boho_bridge_print_failed', help: 'Endgueltig fehlgeschlagene Druckauftraege je Drucker', type: 'gauge', values: printers.map((p) => ({ labels: { printer: p.printerId }, value: p.failed })) },
    { name: 'boho_bridge_printer_up', help: 'Letzter Druckversuch erfolgreich (1), Fehler (0), unbekannt (-1)', type: 'gauge', values: printers.map((p) => ({ labels: { printer: p.printerId }, value: p.state === 'OK' ? 1 : p.state === 'ERROR' ? 0 : -1 })) },
  ];
  if (snapshots) {
    samples.push(
      { name: 'boho_bridge_snapshot_age_seconds', help: 'Alter der letzten Sicherung (-1 = keine)', type: 'gauge', values: [{ value: ageSec(snapshots.status.lastSuccessAt) }] },
      { name: 'boho_bridge_snapshot_failures_total', help: 'Fehlgeschlagene Sicherungen seit Start', type: 'counter', values: [{ value: snapshots.status.failures }] },
    );
  }
  return render(samples);
}

/** Vergleich des Metrik-Tokens in konstanter Zeit */
export function tokenMatches(expected: string, given: string | undefined): boolean {
  if (!given) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}
