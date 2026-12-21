import { MAX_SYNC_AUDIT_ENTRIES, MAX_SYNC_JOURNAL_ENTRIES } from '@boho/validation';
import type { BridgeCore } from '../core/bridge.js';
import type { Clock } from '../core/clock.js';
import { CloudError, type CloudApi, type PushBody, type PushResponse } from './cloud-client.js';

const META_JOURNAL = 'cloud_journal_seq';
const META_AUDIT = 'cloud_audit_seq';
const META_SOLDOUT = 'cloud_soldout_since';

export interface CloudSyncOptions {
  bridge: BridgeCore;
  cloud: CloudApi;
  clock: Clock;
  appVersion?: string | null;
  /** Abstand zwischen zwei Durchläufen, solange die Cloud erreichbar ist */
  intervalMs?: number;
  /** Obergrenze für den Abstand nach Fehlern (exponentielles Warten) */
  maxBackoffMs?: number;
  log?: (entry: Record<string, unknown>) => void;
}

export interface SyncRunResult {
  ok: boolean;
  pushed: { journal: number; audit: number; soldOut: number };
  masterDataVersion: number | null;
  error: string | null;
}

/**
 * Abgleich Bridge ↔ Cloud (Modul 2.9, OFF-004…OFF-007, AUD-006, MON-005).
 *
 * Ein Durchlauf: Lebenszeichen → Stammdaten holen → Journal, Audit und „ausverkauft“ hochladen,
 * bis nichts mehr offen ist. Quittungen werden dauerhaft gespeichert; nach einem Abbruch wird ab
 * der letzten Quittung erneut gesendet (die Cloud wendet jede eventId höchstens einmal an).
 * Der Betrieb im Restaurant hängt nie von diesem Ablauf ab: Fehler ändern nur den Cloud-Status.
 */
export class CloudSync {
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<SyncRunResult> | null = null;
  private failures = 0;
  private stopped = true;
  private diverged: { atSeq: number; code: string } | null = null;
  private lastContactAt: string | null = null;

  constructor(private readonly opts: CloudSyncOptions) {}

  get journalAckedSeq(): number {
    return Number(this.opts.bridge.getMeta(META_JOURNAL) ?? 0);
  }
  get auditAckedSeq(): number {
    return Number(this.opts.bridge.getMeta(META_AUDIT) ?? 0);
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.publish(false);
    this.schedule(0);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.running;
  }

  /** Ein vollständiger Durchlauf; gleichzeitige Aufrufe teilen sich denselben Lauf. */
  runOnce(): Promise<SyncRunResult> {
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private schedule(ms: number) {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      void this.runOnce().then((r) => {
        const base = this.opts.intervalMs ?? 5000;
        const delay = r.ok ? base : Math.min(this.opts.maxBackoffMs ?? 60_000, base * 2 ** Math.min(this.failures, 6));
        this.schedule(delay);
      });
    }, ms);
    this.timer.unref?.();
  }

  private async run(): Promise<SyncRunResult> {
    const { bridge, cloud } = this.opts;
    const pushed = { journal: 0, audit: 0, soldOut: 0 };
    try {
      await cloud.heartbeat({
        bridgeTime: this.opts.clock.now().toISOString(),
        appVersion: this.opts.appVersion ?? null,
        journalSeq: bridge.lastSeq,
        cloudAckedSeq: this.journalAckedSeq,
        auditBacklog: Math.max(0, bridge.lastAuditSeq - this.auditAckedSeq),
        masterDataVersion: bridge.masterData?.version ?? null,
        printers: bridge.printerHealth(),
      });
      this.lastContactAt = this.opts.clock.now().toISOString();

      const md = await cloud.masterData(bridge.masterData?.version ?? null);
      if (md.snapshot) bridge.applyMasterData(md.snapshot);
      else bridge.markCloudContact();

      // hochladen, bis nichts mehr offen ist (höchstens 50 Runden je Durchlauf)
      for (let round = 0; round < 50; round++) {
        const body = this.nextBatch();
        if (!body) break;
        const res = await cloud.push(body);
        const n = this.applyAck(body, res);
        pushed.journal += n.journal;
        pushed.audit += n.audit;
        pushed.soldOut += n.soldOut;
        if (n.journal + n.audit + n.soldOut === 0 && !n.progress) break; // kein Fortschritt (z. B. Abweichung)
      }
      this.failures = 0;
      this.publish(true);
      return { ok: true, pushed, masterDataVersion: bridge.masterData?.version ?? null, error: null };
    } catch (e) {
      this.failures++;
      const error = e instanceof CloudError ? e.code : e instanceof Error ? e.name : 'unknown';
      this.opts.log?.({ msg: 'cloud sync failed', error, failures: this.failures });
      this.publish(false);
      return { ok: false, pushed, masterDataVersion: bridge.masterData?.version ?? null, error };
    }
  }

  private nextBatch(): PushBody | null {
    const { bridge } = this.opts;
    const journalFrom = this.journalAckedSeq;
    const journalRows = this.diverged ? [] : bridge.journalRowsAfter(journalFrom, MAX_SYNC_JOURNAL_ENTRIES);
    const auditRows = bridge.auditRowsAfter(this.auditAckedSeq, MAX_SYNC_AUDIT_ENTRIES);
    const soldOut = bridge.soldOutChangesSince(bridge.getMeta(META_SOLDOUT));
    // bereits quittierte „ausverkauft“-Stände nur einmal senden: der Zeitstempel ist inklusiv
    const soldOutAcked = bridge.getMeta(`${META_SOLDOUT}_ids`);
    const ackedIds = new Set(soldOutAcked ? (JSON.parse(soldOutAcked) as string[]) : []);
    const since = bridge.getMeta(META_SOLDOUT);
    const soldOutNew = soldOut.filter((s) => !(s.changedAt === since && ackedIds.has(s.productId))).slice(0, 1000);
    if (journalRows.length === 0 && auditRows.length === 0 && soldOutNew.length === 0) return null;
    return {
      journal: journalRows.length ? { fromSeq: journalRows[0]!.locationSeq, entries: journalRows } : null,
      audit: auditRows.length ? { fromSeq: auditRows[0]!.seq, entries: auditRows as unknown as Record<string, unknown>[] } : null,
      soldOut: soldOutNew,
    };
  }

  private applyAck(body: PushBody, res: PushResponse): { journal: number; audit: number; soldOut: number; progress: boolean } {
    const { bridge } = this.opts;
    const beforeJ = this.journalAckedSeq;
    const beforeA = this.auditAckedSeq;
    // Quittungen sind monoton und nie größer als der eigene Stand
    if (res.journal) {
      let next = Math.min(res.journal.ackUpToSeq, bridge.lastSeq);
      if (res.journal.status === 'gap') next = Math.min(next, res.journal.expectedFromSeq - 1);
      if (res.journal.status === 'diverged') {
        this.diverged = { atSeq: res.journal.atSeq, code: res.journal.error.code };
        this.opts.log?.({ msg: 'cloud journal diverged', atSeq: res.journal.atSeq, code: res.journal.error.code });
      }
      bridge.setMeta(META_JOURNAL, String(res.journal.status === 'gap' ? next : Math.max(beforeJ, next)));
    } else if (res.cursors.journal > beforeJ && res.cursors.journal <= bridge.lastSeq) {
      bridge.setMeta(META_JOURNAL, String(res.cursors.journal));
    }
    if (res.audit) {
      let next = Math.min(res.audit.ackUpToSeq, bridge.lastAuditSeq);
      if (res.audit.status === 'gap') next = Math.min(next, res.audit.expectedFromSeq - 1);
      bridge.setMeta(META_AUDIT, String(res.audit.status === 'gap' ? next : Math.max(beforeA, next)));
    }
    if (body.soldOut.length > 0) {
      const last = body.soldOut[body.soldOut.length - 1]!.changedAt;
      bridge.setMeta(META_SOLDOUT, last);
      bridge.setMeta(`${META_SOLDOUT}_ids`, JSON.stringify(body.soldOut.filter((s) => s.changedAt === last).map((s) => s.productId)));
    }
    const journal = Math.max(0, this.journalAckedSeq - beforeJ);
    const audit = Math.max(0, this.auditAckedSeq - beforeA);
    const gapRetry = res.journal?.status === 'gap' || res.audit?.status === 'gap';
    return { journal, audit, soldOut: body.soldOut.length, progress: gapRetry && (this.journalAckedSeq !== beforeJ || this.auditAckedSeq !== beforeA) };
  }

  private publish(online: boolean) {
    this.opts.bridge.setCloudStatus({ online, lastContactAt: this.lastContactAt, cloudAckedSeq: this.journalAckedSeq, diverged: this.diverged });
  }
}
