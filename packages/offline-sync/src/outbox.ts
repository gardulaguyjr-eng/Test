import type { CommandEnvelope } from '@boho/domain';

export type OutboxStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED';
export interface OutboxItem {
  envelope: CommandEnvelope;
  status: OutboxStatus;
  attempts: number;
  /** frühester nächster Sendeversuch (ms seit Epoche) */
  nextAttemptAt: number;
  locationSeq: number | null;
  error: { code: string; details?: unknown } | null;
}

export const OUTBOX_BACKOFF_MS = [500, 1000, 2000, 5000, 10_000] as const;

/**
 * Outbox des Geräts (OFF-003): Jeder Befehl bleibt gespeichert, bis die Cloud ihn quittiert hat.
 * Versand beliebig oft (gleiche eventId); die Bridge macht ihn idempotent. Abgelehnte Befehle
 * bleiben sichtbar, bis der Nutzer sie verwirft (OFFLINE_STRATEGY §4: „Nutzer entscheidet“).
 * Speicherneutral: `snapshot`/`restore` für die dauerhafte Ablage auf dem Gerät.
 */
export class Outbox {
  private items: OutboxItem[] = [];

  enqueue(envelope: CommandEnvelope, now: number): void {
    if (this.items.some((i) => i.envelope.eventId === envelope.eventId)) return;
    this.items.push({ envelope, status: 'PENDING', attempts: 0, nextAttemptAt: now, locationSeq: null, error: null });
  }

  /** Fällige Befehle in Erzeugungsreihenfolge; nach einem noch offenen Befehl wird nicht vorgegriffen. */
  due(now: number, limit = 50): CommandEnvelope[] {
    const pending = this.items.filter((i) => i.status === 'PENDING');
    const first = pending[0];
    if (!first || first.nextAttemptAt > now) return [];
    return pending.slice(0, limit).map((i) => i.envelope);
  }

  /** Versand gescheitert (Netz weg, Zeitüberschreitung): später erneut, mit wachsendem Abstand. */
  markAttemptFailed(eventIds: readonly string[], now: number): void {
    for (const i of this.items) {
      if (i.status !== 'PENDING' || !eventIds.includes(i.envelope.eventId)) continue;
      i.attempts++;
      i.nextAttemptAt = now + OUTBOX_BACKOFF_MS[Math.min(i.attempts - 1, OUTBOX_BACKOFF_MS.length - 1)]!;
    }
  }

  markAccepted(eventId: string, locationSeq: number): void {
    const i = this.find(eventId);
    if (i) Object.assign(i, { status: 'ACCEPTED', locationSeq, error: null });
  }
  markRejected(eventId: string, error: { code: string; details?: unknown }): void {
    const i = this.find(eventId);
    if (i && i.status === 'PENDING') Object.assign(i, { status: 'REJECTED', error });
  }

  /** Cloud-Quittung bis `locationSeq` (weitergereicht von der Bridge): bestätigte Befehle entfernen. */
  ackCloudUpTo(locationSeq: number): number {
    const before = this.items.length;
    this.items = this.items.filter((i) => !(i.status === 'ACCEPTED' && i.locationSeq !== null && i.locationSeq <= locationSeq));
    return before - this.items.length;
  }

  /** Abgelehnten Befehl nach Kenntnisnahme verwerfen. */
  dismiss(eventId: string): void {
    this.items = this.items.filter((i) => !(i.envelope.eventId === eventId && i.status === 'REJECTED'));
  }

  list(): readonly OutboxItem[] {
    return this.items;
  }
  /** noch nicht von der Cloud bestätigt (Anzeige „n Änderungen nicht synchronisiert“) */
  get unsyncedCount(): number {
    return this.items.filter((i) => i.status !== 'REJECTED').length;
  }
  snapshot(): OutboxItem[] {
    return structuredClone(this.items);
  }
  static restore(items: readonly OutboxItem[]): Outbox {
    const o = new Outbox();
    o.items = structuredClone([...items]);
    return o;
  }

  private find(eventId: string): OutboxItem | undefined {
    return this.items.find((i) => i.envelope.eventId === eventId);
  }
}
