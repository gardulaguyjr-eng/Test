import { applyCommand, type ApplyContext, type CommandEnvelope, type DomainEvent, type LocationState, type OrderError } from '@boho/domain';
import { parseEnvelope, type ParseResult } from './envelope.js';

/** Eintrag im Journal: nur angenommene Befehle erhalten eine fortlaufende `locationSeq` (OFF-003). */
export interface JournalEntry {
  locationSeq: number;
  envelope: CommandEnvelope;
}

export type SubmitResult =
  | { status: 'accepted'; eventId: string; locationSeq: number; events: DomainEvent[]; duplicate: boolean }
  | { status: 'rejected'; eventId: string | null; error: OrderError | Extract<ParseResult, { ok: false }>['error']; duplicate: boolean };

/** Liefert die Rechte von Handelndem und ggf. Freigebendem (auf der Bridge aus Rollen und PIN-Prüfung). */
export type ContextResolver = (envelope: CommandEnvelope) => ApplyContext | null;

const MAX_REMEMBERED_REJECTIONS = 10_000;

/**
 * Kontext für bereits angenommene Einträge (Replikation, Neustart): Die Rechte wurden bei der
 * Annahme auf der Bridge geprüft (dort führend, OFFLINE_STRATEGY §3). Eine erneute Prüfung mit
 * inzwischen geänderten Rollen würde den Verlauf verfälschen; Fachregeln gelten weiterhin.
 */
export const REPLAY_CONTEXT: ApplyContext = { actor: { has: () => true, constraintsFor: () => ({}) } };

/**
 * Befehls-Journal eines Standorts (Bridge führend, Cloud als Kopie).
 *
 * - Idempotent (OFF-004): dieselbe eventId wirkt genau einmal; eine Wiederholung erhält das
 *   ursprüngliche Ergebnis zurück (auch eine Ablehnung), ohne erneut zu wirken.
 * - Deterministisch (OFF-005): Der Zustand ergibt sich allein aus der Folge der Einträge;
 *   `replay` baut ihn identisch neu auf.
 * - Speicherneutral: Persistenz (SQLite auf der Bridge, PostgreSQL in der Cloud) übernimmt der
 *   Aufrufer über `entries` und `restore`.
 */
export class Journal {
  private current: LocationState;
  private readonly entries: JournalEntry[] = [];
  private readonly accepted = new Map<string, { locationSeq: number; events: DomainEvent[] }>();
  private readonly rejected = new Map<string, Extract<SubmitResult, { status: 'rejected' }>['error']>();

  constructor(
    initial: LocationState,
    private readonly resolve: ContextResolver,
  ) {
    this.current = structuredClone(initial);
  }

  get state(): LocationState {
    return this.current;
  }
  get lastSeq(): number {
    return this.entries.length === 0 ? 0 : this.entries[this.entries.length - 1]!.locationSeq;
  }
  has(eventId: string): boolean {
    return this.accepted.has(eventId);
  }

  /** Nimmt einen rohen Befehl entgegen (vom Gerät, beliebig oft gesendet). */
  submit(raw: unknown): SubmitResult {
    const eventId = typeof raw === 'object' && raw !== null && typeof (raw as { eventId?: unknown }).eventId === 'string' ? (raw as { eventId: string }).eventId : null;
    if (eventId !== null) {
      const known = this.accepted.get(eventId);
      if (known) return { status: 'accepted', eventId, ...known, duplicate: true };
      const rej = this.rejected.get(eventId);
      if (rej) return { status: 'rejected', eventId, error: rej, duplicate: true };
    }
    const parsed = parseEnvelope(raw, { stamped: true }); // von der Bridge ergänzte Fakten sind hier erlaubt; Geräte prüft die Bridge vorher ohne
    if (!parsed.ok) return { status: 'rejected', eventId, error: parsed.error, duplicate: false };
    const env = parsed.envelope;
    const ctx = this.resolve(env);
    if (!ctx) return this.reject(env.eventId, { code: 'FORBIDDEN', details: { reason: 'unknown actor' } });
    const r = applyCommand(this.current, env, ctx);
    if (!r.ok) return this.reject(env.eventId, r.error);
    const locationSeq = this.lastSeq + 1;
    this.entries.push({ locationSeq, envelope: env });
    this.accepted.set(env.eventId, { locationSeq, events: r.events });
    this.current = r.state;
    return { status: 'accepted', eventId: env.eventId, locationSeq, events: r.events, duplicate: false };
  }

  /** Einträge nach `afterSeq` (Pull-Cursor der Geräte, Upload-Batch zur Cloud). */
  entriesAfter(afterSeq: number, limit = 500): JournalEntry[] {
    // Einträge sind lückenlos ab 1 nummeriert → direkter Index
    return this.entries.slice(Math.max(0, afterSeq), Math.max(0, afterSeq) + limit);
  }

  /**
   * Übernimmt einen bereits anderswo angenommenen Eintrag mit vorgegebener Nummer (Cloud-Kopie).
   * Rechte wurden bei der Annahme geprüft (REPLAY_CONTEXT); eine fachliche Ablehnung bedeutet
   * Abweichung zwischen Bridge und Cloud.
   */
  applyReplicated(entry: JournalEntry): { ok: true; events: DomainEvent[] } | { ok: false; error: OrderError } {
    if (entry.locationSeq !== this.lastSeq + 1) return { ok: false, error: { code: 'VALIDATION', details: { field: 'locationSeq', expected: this.lastSeq + 1 } } };
    const r = applyCommand(this.current, entry.envelope, REPLAY_CONTEXT);
    if (!r.ok) return r;
    this.entries.push(structuredClone(entry));
    this.accepted.set(entry.envelope.eventId, { locationSeq: entry.locationSeq, events: r.events });
    this.current = r.state;
    return { ok: true, events: r.events };
  }

  /** Baut ein Journal aus gespeicherten Einträgen neu auf (Neustart der Bridge, OFF-005). */
  static replay(initial: LocationState, entries: readonly JournalEntry[], resolve: ContextResolver): Journal {
    const j = new Journal(initial, resolve);
    for (const e of entries) {
      const r = j.applyReplicated(e);
      if (!r.ok) throw new Error(`Journal nicht wiederherstellbar bei locationSeq ${e.locationSeq}: ${r.error.code}`);
    }
    return j;
  }

  private reject(eventId: string, error: OrderError): SubmitResult {
    if (this.rejected.size >= MAX_REMEMBERED_REJECTIONS) this.rejected.delete(this.rejected.keys().next().value as string);
    this.rejected.set(eventId, error);
    return { status: 'rejected', eventId, error, duplicate: false };
  }
}
