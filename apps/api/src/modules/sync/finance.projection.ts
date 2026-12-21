import type { Prisma, Tx } from '@boho/database';
import type { DomainEvent, LocationState } from '@boho/domain';
import type { JournalEntry } from '@boho/offline-sync';

/**
 * Finanzdatensätze aus angenommenen Kassenbefehlen (Modul 3.4, DB-007, OFF-027).
 *
 * Wird je Journal-Eintrag direkt nach dem Anwenden aufgerufen, solange der Zustand genau diesem
 * Eintrag entspricht. Alle Zeilen sind unveränderlich und haben einen natürlichen Schlüssel;
 * eine erneute Übertragung fügt nichts doppelt ein (`skipDuplicates`, Regel 16). Die Tabellen sind
 * damit jederzeit vollständig aus `domain_events` reproduzierbar.
 */
export interface FinanceRows {
  invoices: Prisma.InvoiceCreateManyInput[];
  payments: Prisma.PaymentCreateManyInput[];
  statuses: Prisma.PaymentStatusChangeCreateManyInput[];
  refunds: Prisma.RefundCreateManyInput[];
  sessions: Prisma.CashSessionEventCreateManyInput[];
  movements: Prisma.CashMovementRecordCreateManyInput[];
}

export const emptyFinanceRows = (): FinanceRows => ({ invoices: [], payments: [], statuses: [], refunds: [], sessions: [], movements: [] });

const date = (d: string) => new Date(`${d}T00:00:00.000Z`);

export function collectFinanceRows(
  rows: FinanceRows,
  scope: { tenantId: string; locationId: string },
  state: LocationState,
  entry: JournalEntry,
  events: readonly DomainEvent[],
  acceptedAt: string,
): void {
  const { tenantId, locationId } = scope;
  const locationSeq = entry.locationSeq;
  const env = entry.envelope;
  const cmd = env.command;
  const register = state.register;
  for (const e of events) {
    if (e.type === 'invoice.issued') {
      const s = e.invoice;
      rows.invoices.push({
        id: s.invoiceId, tenantId, locationId, type: s.type, number: s.number, sequenceId: s.sequenceId, sequenceNo: s.sequenceNo, training: s.training,
        businessDate: date(s.businessDate), orderId: s.order?.orderId ?? null, correctsId: s.corrects?.invoiceId ?? null,
        totalGrossCents: s.totalGrossCents, totalNetCents: s.totalNetCents, totalTaxCents: s.totalTaxCents, tipCents: s.tipCents,
        hash: e.hash, previousHash: s.previousHash, snapshot: s as unknown as Prisma.InputJsonValue, locationSeq, issuedAt: new Date(s.issuedAt),
      });
      if (s.type === 'CREDIT_NOTE' && !s.training) {
        for (const p of s.payments) {
          if (p.amountCents >= 0) continue;
          rows.refunds.push({ id: p.paymentId, tenantId, locationId, creditNoteId: s.invoiceId, method: p.method, amountCents: -p.amountCents, at: new Date(s.issuedAt), by: s.issuedBy, locationSeq });
        }
      }
    } else if (e.type === 'bill.changed' && register) {
      const bill = register.bills[e.billId];
      if (!bill) continue;
      for (const p of bill.payments) {
        // Kartenzahlung erst mit definitivem Ausgang: Trinkgeld und Terminalbeleg stehen dann fest (PAY-010)
        const pending = p.method === 'CARD' && (p.status === 'CREATED' || p.status === 'PENDING' || p.status === 'UNKNOWN');
        if (!pending) rows.payments.push({
          id: p.paymentId, tenantId, locationId, billId: bill.billId, orderId: bill.orderId, method: p.method, amountCents: p.amountCents, tipCents: p.tipCents,
          givenCents: p.givenCents, changeCents: p.changeCents, reference: p.reference, cashSessionId: p.cashSessionId, createdBy: p.by, createdAt: new Date(p.at), locationSeq,
        });
        const voided = cmd.type === 'payment.void' && cmd.paymentId === p.paymentId;
        const card = cmd.type === 'payment.card.status' && cmd.paymentId === p.paymentId ? env.stamp?.cardStatus : undefined;
        rows.statuses.push({
          tenantId, locationId, paymentId: p.paymentId, status: p.status, reason: voided ? cmd.reason : card ? (card.failureCode ?? card.source) : null,
          at: new Date(p.status === 'SUCCEEDED' && p.method !== 'CARD' ? p.at : acceptedAt), by: voided ? env.actorId : p.by, locationSeq,
        });
      }
    } else if (e.type === 'cash.changed' && register) {
      const cs = register.cashSessions[e.cashSessionId];
      if (!cs) continue;
      rows.sessions.push({
        tenantId, locationId, cashSessionId: cs.cashSessionId, registerId: cs.registerId, kind: 'OPENED', businessDate: date(cs.businessDate),
        openingFloatCents: cs.openingFloatCents, at: new Date(cs.openedAt), by: cs.openedBy, locationSeq,
      });
      for (const m of cs.movements) {
        rows.movements.push({ tenantId, locationId, movementId: m.movementId, cashSessionId: cs.cashSessionId, type: m.type, amountCents: m.amountCents, reason: m.reason, employeeId: m.employeeId, at: new Date(m.at), locationSeq });
      }
      if (cs.status === 'CLOSED' && cs.closing) {
        rows.sessions.push({
          tenantId, locationId, cashSessionId: cs.cashSessionId, registerId: cs.registerId, kind: 'CLOSED', businessDate: date(cs.businessDate),
          expectedCents: cs.closing.expectedCents, countedCents: cs.closing.countedCents, differenceCents: cs.closing.differenceCents,
          counts: cmd.type === 'cash.close' ? (cmd.counts as Prisma.InputJsonValue) : undefined, reason: cmd.type === 'cash.close' ? cmd.reason : null,
          at: new Date(cs.closedAt ?? acceptedAt), by: cs.closedBy ?? env.actorId, locationSeq,
        });
      }
    }
  }
}

export async function writeFinanceRows(tx: Tx, rows: FinanceRows): Promise<void> {
  // Reihenfolge ohne Fremdschlüssel untereinander; jede Tabelle für sich idempotent
  if (rows.invoices.length) await tx.invoice.createMany({ data: rows.invoices, skipDuplicates: true });
  if (rows.payments.length) await tx.payment.createMany({ data: rows.payments, skipDuplicates: true });
  if (rows.statuses.length) await tx.paymentStatusChange.createMany({ data: rows.statuses, skipDuplicates: true });
  if (rows.refunds.length) await tx.refund.createMany({ data: rows.refunds, skipDuplicates: true });
  if (rows.sessions.length) await tx.cashSessionEvent.createMany({ data: rows.sessions, skipDuplicates: true });
  if (rows.movements.length) await tx.cashMovementRecord.createMany({ data: rows.movements, skipDuplicates: true });
}
