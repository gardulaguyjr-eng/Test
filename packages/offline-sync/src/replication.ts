import type { DomainEvent } from '@boho/domain';
import type { Journal, JournalEntry } from './journal.js';

/** Batch Bridge → Cloud (OFF-004): lückenlos ab `fromSeq`. */
export interface ReplicationBatch {
  locationId: string;
  fromSeq: number;
  entries: JournalEntry[];
}

export type ReplicationAck =
  | { status: 'ok'; ackUpToSeq: number; applied: number; skipped: number }
  | { status: 'gap'; ackUpToSeq: number; expectedFromSeq: number }
  | { status: 'diverged'; ackUpToSeq: number; atSeq: number; error: { code: string; details?: unknown } };

/**
 * Cloud-Seite: wendet Batches idempotent an. Bekannte Einträge (gleiche Nummer bzw. eventId)
 * werden übersprungen, eine Lücke wird gemeldet statt überbrückt; die Bridge sendet dann ab der
 * erwarteten Nummer erneut. Eine fachliche Ablehnung („diverged“) stoppt die Übernahme und muss
 * als Alarm behandelt werden (Ursache: abweichende Stammdaten/Rechte zwischen Bridge und Cloud).
 * `onApplied` erhält jeden neu übernommenen Eintrag mit seinen Ereignissen (Speichern, Projektionen).
 */
export function receiveBatch(journal: Journal, batch: ReplicationBatch, onApplied?: (entry: JournalEntry, events: DomainEvent[]) => void): ReplicationAck {
  if (batch.fromSeq > journal.lastSeq + 1) return { status: 'gap', ackUpToSeq: journal.lastSeq, expectedFromSeq: journal.lastSeq + 1 };
  let applied = 0;
  let skipped = 0;
  for (const [i, entry] of batch.entries.entries()) {
    if (entry.locationSeq !== batch.fromSeq + i) return { status: 'gap', ackUpToSeq: journal.lastSeq, expectedFromSeq: journal.lastSeq + 1 };
    if (entry.locationSeq <= journal.lastSeq || journal.has(entry.envelope.eventId)) {
      skipped++;
      continue;
    }
    const r = journal.applyReplicated(entry);
    if (!r.ok) return { status: 'diverged', ackUpToSeq: journal.lastSeq, atSeq: entry.locationSeq, error: r.error };
    onApplied?.(entry, r.events);
    applied++;
  }
  return { status: 'ok', ackUpToSeq: journal.lastSeq, applied, skipped };
}

/**
 * Bridge-Seite: merkt sich die letzte Cloud-Quittung und bildet den nächsten Batch.
 * Ohne Quittung wird derselbe Batch erneut gesendet (Wiederholung ist gefahrlos).
 */
export class Replicator {
  constructor(
    private readonly journal: Journal,
    private readonly locationId: string,
    private ackedSeq = 0,
  ) {}

  get cloudAckedSeq(): number {
    return this.ackedSeq;
  }
  get backlog(): number {
    return this.journal.lastSeq - this.ackedSeq;
  }

  nextBatch(limit = 200): ReplicationBatch | null {
    const entries = this.journal.entriesAfter(this.ackedSeq, limit);
    return entries.length === 0 ? null : { locationId: this.locationId, fromSeq: this.ackedSeq + 1, entries };
  }

  onAck(ack: ReplicationAck): void {
    // Quittungen sind monoton; eine ältere (verspätete) Quittung ändert nichts
    if (ack.ackUpToSeq > this.ackedSeq) this.ackedSeq = Math.min(ack.ackUpToSeq, this.journal.lastSeq);
    if (ack.status === 'gap' && ack.expectedFromSeq - 1 < this.ackedSeq) this.ackedSeq = ack.expectedFromSeq - 1;
  }
}
