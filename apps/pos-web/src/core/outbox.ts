import type { CommandEnvelope } from '@boho/domain';
import { BridgeError, NetworkError, reconnectDelay, type CommandResult } from './bridge-client.js';
import type { KeyValueStore } from './kv.js';

export type OutboxState = 'pending' | 'accepted' | 'rejected';
export interface OutboxEntry {
  envelope: CommandEnvelope;
  state: OutboxState;
  /** von der Bridge vergebene Journalnummer nach Annahme */
  locationSeq: number | null;
  error: { code: string; details?: unknown } | null;
  attempts: number;
}
export type FlushOutcome = { sent: number; blocked: null | 'network' | 'session' | 'device' };

const KEY = 'outbox';
/** angenommene Befehle, die höchstens aufbewahrt werden, solange die Cloud sie noch nicht bestätigt hat */
export const MAX_ACCEPTED = 500;

/**
 * Warteschlange der Kassen-App (OFF-003, OFF-004, NFR-010): Jeder Befehl wird zuerst dauerhaft auf
 * dem Gerät gespeichert und dann in Reihenfolge an die Bridge gesendet. Wiederholungen nach
 * Verbindungsabbruch sind gefahrlos, weil die Bridge doppelte `eventId`s erkennt. Angenommene
 * Befehle bleiben, bis die Cloud sie bestätigt hat; abgelehnte bleiben sichtbar, bis sie
 * jemand bestätigt (keine stillen Verluste).
 */
export class Outbox {
  private list: OutboxEntry[] = [];
  private flushing: Promise<FlushOutcome> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryAttempt = 0;

  constructor(
    private readonly store: KeyValueStore,
    private readonly send: (env: CommandEnvelope) => Promise<CommandResult>,
    private readonly onChange: (entries: readonly OutboxEntry[]) => void = () => undefined,
  ) {}

  async load(): Promise<void> {
    this.list = (await this.store.get<OutboxEntry[]>(KEY)) ?? [];
    this.onChange(this.list);
  }
  get entries(): readonly OutboxEntry[] {
    return this.list;
  }
  /** noch nicht von der Bridge angenommene Befehle, in Reihenfolge (für die vorläufige Anzeige) */
  pending(): CommandEnvelope[] {
    return this.list.filter((e) => e.state === 'pending').map((e) => e.envelope);
  }

  /** speichert den Befehl dauerhaft, bevor gesendet wird (OFF-003) */
  async enqueue(envelope: CommandEnvelope): Promise<void> {
    if (this.list.some((e) => e.envelope.eventId === envelope.eventId)) return; // Doppeltipp (NFR-007)
    this.list = [...this.list, { envelope, state: 'pending', locationSeq: null, error: null, attempts: 0 }];
    await this.persist();
  }

  /**
   * Sendet ausstehende Befehle des angemeldeten Mitarbeiters in Reihenfolge. Befehle anderer
   * Mitarbeiter warten, bis diese sich wieder anmelden (die Bridge prüft Gerät und Person).
   */
  flush(actorId: string | null): Promise<FlushOutcome> {
    this.flushing ??= this.doFlush(actorId).finally(() => (this.flushing = null));
    return this.flushing;
  }

  private async doFlush(actorId: string | null): Promise<FlushOutcome> {
    let sent = 0;
    if (!actorId) return { sent, blocked: 'session' };
    for (;;) {
      const entry = this.list.find((e) => e.state === 'pending' && e.envelope.actorId === actorId);
      if (!entry) return { sent, blocked: null };
      let r: CommandResult;
      try {
        r = await this.send(entry.envelope);
      } catch (e) {
        await this.update(entry.envelope.eventId, { attempts: entry.attempts + 1 });
        if (e instanceof NetworkError) return { sent, blocked: 'network' };
        if (e instanceof BridgeError && e.status === 401) return { sent, blocked: e.code === 'DEVICE_REVOKED' || e.code === 'DEVICE_NOT_PAIRED' ? 'device' : 'session' };
        if (e instanceof BridgeError && (e.status >= 500 || e.status === 429)) return { sent, blocked: 'network' };
        // andere Ablehnung der Schnittstelle (z. B. 400): sichtbar machen, nicht endlos wiederholen
        await this.update(entry.envelope.eventId, { state: 'rejected', error: { code: e instanceof BridgeError ? e.code : 'SEND_FAILED', details: e instanceof BridgeError ? e.details : undefined } });
        continue;
      }
      sent++;
      if (r.status === 'accepted') await this.update(entry.envelope.eventId, { state: 'accepted', locationSeq: r.locationSeq, error: null });
      else await this.update(entry.envelope.eventId, { state: 'rejected', error: r.error });
    }
  }

  /**
   * Sendet nach Fehlschlag automatisch erneut (0,5 s bis 10 s, NFR-010). `actor` liefert den gerade
   * angemeldeten Mitarbeiter; `onBlocked` meldet Netzwerk- oder Sitzungsprobleme an die Oberfläche.
   */
  async flushWithRetry(actor: () => string | null, onBlocked: (b: FlushOutcome['blocked']) => void = () => undefined): Promise<void> {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const r = await this.flush(actor());
    onBlocked(r.blocked);
    if (r.blocked === 'network' && this.list.some((e) => e.state === 'pending')) {
      this.retryTimer = setTimeout(() => void this.flushWithRetry(actor, onBlocked), reconnectDelay(this.retryAttempt++));
    } else this.retryAttempt = 0;
  }
  stop() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  /** abgelehnten Befehl zur Kenntnis genommen */
  async dismiss(eventId: string): Promise<void> {
    this.list = this.list.filter((e) => !(e.envelope.eventId === eventId && e.state === 'rejected'));
    await this.persist();
  }
  /** Ergebnis eines direkt (mit Manager-Freigabe) gesendeten Befehls übernehmen */
  async resolve(eventId: string, r: CommandResult): Promise<void> {
    await this.update(eventId, r.status === 'accepted' ? { state: 'accepted', locationSeq: r.locationSeq, error: null } : { state: 'rejected', error: r.error });
  }

  /** entfernt angenommene Befehle, die die Cloud bestätigt hat (OFF-004), und begrenzt den Rest */
  async prune(cloudAckedSeq: number): Promise<void> {
    const before = this.list.length;
    let next = this.list.filter((e) => !(e.state === 'accepted' && e.locationSeq !== null && e.locationSeq <= cloudAckedSeq));
    const accepted = next.filter((e) => e.state === 'accepted');
    if (accepted.length > MAX_ACCEPTED) {
      const drop = new Set(accepted.slice(0, accepted.length - MAX_ACCEPTED).map((e) => e.envelope.eventId));
      next = next.filter((e) => !drop.has(e.envelope.eventId));
    }
    if (next.length === before) return;
    this.list = next;
    await this.persist();
  }

  private async update(eventId: string, patch: Partial<OutboxEntry>) {
    this.list = this.list.map((e) => (e.envelope.eventId === eventId ? { ...e, ...patch } : e));
    await this.persist();
  }
  private async persist() {
    await this.store.set(KEY, this.list);
    this.onChange(this.list);
  }
}
