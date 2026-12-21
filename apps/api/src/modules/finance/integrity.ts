import type { Tx } from '@boho/database';
import { createLocationState, invoiceHash, type CommandEnvelope, type InvoiceSnapshot } from '@boho/domain';
import { Journal } from '@boho/offline-sync';
import { collectFinanceRows, emptyFinanceRows } from '../sync/finance.projection.js';

/** höchstens so viele Einzelnummern je Liste im Bericht (der Befund bleibt „nicht in Ordnung“) */
const MAX_LISTED = 100;
const cap = <T>(xs: T[]) => xs.slice(0, MAX_LISTED);

export interface FinanceIntegrityReport {
  ok: boolean;
  checkedAt: string;
  invoicesChecked: number;
  sequences: { sequenceId: string; locationId: string; issuedCount: number; maxNo: number; missingNos: number[]; chainBreakNos: number[] }[];
  hashMismatchIds: string[];
  replay: { locationId: string; entries: number; missing: { invoices: string[]; payments: string[]; movements: string[] } }[];
}

/**
 * Prüft das Finanzarchiv eines Mandanten (INV-004, INV-009, OFF-027), läuft in der
 * Mandanten-Transaktion:
 * 1. Nummernkreise lückenlos ab 1 und Prüfwertkette (previousHash = Hash des Vorgängers);
 * 2. Prüfwert jedes Belegs aus dem gespeicherten Snapshot neu berechnet;
 * 3. Nachbildung aus `domain_events`: jeder Beleg, jede Zahlung und jede Kassenbewegung, die das
 *    Journal ergibt, ist gespeichert.
 */
export async function checkFinanceIntegrity(tx: Tx, tenantId: string, locationId?: string): Promise<FinanceIntegrityReport> {
  const where = { tenantId, ...(locationId ? { locationId } : {}) };
  const invoices = await tx.invoice.findMany({
    where,
    select: { id: true, locationId: true, sequenceId: true, sequenceNo: true, hash: true, previousHash: true, snapshot: true },
    orderBy: [{ sequenceId: 'asc' }, { sequenceNo: 'asc' }],
  });

  const hashMismatchIds = invoices.filter((i) => invoiceHash(i.snapshot as unknown as InvoiceSnapshot) !== i.hash).map((i) => i.id);

  const bySeq = new Map<string, typeof invoices>();
  for (const i of invoices) if (i.sequenceId) bySeq.set(i.sequenceId, [...(bySeq.get(i.sequenceId) ?? []), i]);
  const sequences = [...bySeq.entries()].map(([sequenceId, rows]) => {
    const byNo = new Map(rows.map((r) => [r.sequenceNo!, r]));
    const maxNo = Math.max(...byNo.keys());
    const missingNos: number[] = [];
    const chainBreakNos: number[] = [];
    for (let n = 1; n <= maxNo; n++) {
      const r = byNo.get(n);
      if (!r) {
        missingNos.push(n);
        continue;
      }
      const prev = n === 1 ? null : (byNo.get(n - 1)?.hash ?? undefined);
      // fehlt der Vorgänger, ist das bereits als Lücke gemeldet
      if (prev !== undefined && r.previousHash !== prev) chainBreakNos.push(n);
    }
    return { sequenceId, locationId: rows[0]!.locationId, issuedCount: rows.length, maxNo, missingNos: cap(missingNos), chainBreakNos: cap(chainBreakNos) };
  });

  const locationIds = locationId ? [locationId] : (await tx.location.findMany({ where: { tenantId }, select: { id: true }, orderBy: { id: 'asc' } })).map((l) => l.id);
  const replay: FinanceIntegrityReport['replay'] = [];
  for (const loc of locationIds) {
    const events = await tx.domainEvent.findMany({ where: { tenantId, locationId: loc }, orderBy: { locationSeq: 'asc' }, select: { locationSeq: true, envelope: true, acceptedAt: true } });
    if (events.length === 0) continue;
    const tableIds = (await tx.diningTable.findMany({ where: { locationId: loc }, select: { id: true }, orderBy: { id: 'asc' } })).map((t) => t.id);
    const journal = new Journal(createLocationState(loc, tableIds), () => null);
    const expected = emptyFinanceRows();
    for (const e of events) {
      const entry = { locationSeq: e.locationSeq, envelope: e.envelope as unknown as CommandEnvelope };
      const r = journal.applyReplicated(entry);
      if (!r.ok) throw new Error(`Journal nicht nachbildbar bei locationSeq ${e.locationSeq}: ${r.error.code}`);
      collectFinanceRows(expected, { tenantId, locationId: loc }, journal.state, entry, r.events, e.acceptedAt.toISOString());
    }
    const [inv, pay, mov] = await Promise.all([
      tx.invoice.findMany({ where: { tenantId, locationId: loc }, select: { id: true } }),
      tx.payment.findMany({ where: { tenantId, locationId: loc }, select: { id: true } }),
      tx.cashMovementRecord.findMany({ where: { tenantId, locationId: loc }, select: { movementId: true } }),
    ]);
    const have = { inv: new Set(inv.map((x) => x.id)), pay: new Set(pay.map((x) => x.id)), mov: new Set(mov.map((x) => x.movementId)) };
    const uniq = (xs: string[]) => [...new Set(xs)];
    replay.push({
      locationId: loc,
      entries: events.length,
      missing: {
        invoices: cap(uniq(expected.invoices.map((x) => x.id).filter((id) => !have.inv.has(id)))),
        payments: cap(uniq(expected.payments.map((x) => x.id).filter((id) => !have.pay.has(id)))),
        movements: cap(uniq(expected.movements.map((x) => x.movementId).filter((id) => !have.mov.has(id)))),
      },
    });
  }

  const ok =
    hashMismatchIds.length === 0 &&
    sequences.every((s) => s.missingNos.length === 0 && s.chainBreakNos.length === 0) &&
    replay.every((r) => r.missing.invoices.length + r.missing.payments.length + r.missing.movements.length === 0);
  return { ok, checkedAt: new Date().toISOString(), invoicesChecked: invoices.length, sequences, hashMismatchIds: cap(hashMismatchIds), replay };
}
