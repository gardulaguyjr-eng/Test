import type { Tx } from '@boho/database';

/** Ab dieser Dauer gilt ein offener Kartenvorgang als hängend (PAY-007, MON-008) */
export const CARD_STALE_MINUTES = 30;

/**
 * Prüfung ohne Anbieter (Modul 3.5): Kartenvorgänge, die zu lange „wartet“/„unklar“ sind, und
 * gescheiterte Erstattungen. Liefert nur IDs und Zustände, keine Beträge oder Personendaten (SEC-019).
 * Der Abgleich gegen den Anbieter selbst läuft über GET /payments/reconciliation (PAY-012).
 */
export async function checkCardAttempts(tx: Tx, now: Date = new Date()) {
  const before = new Date(now.getTime() - CARD_STALE_MINUTES * 60_000);
  const [stale, failedRefunds] = await Promise.all([
    tx.cardPaymentAttempt.findMany({ where: { status: { in: ['CREATED', 'PENDING', 'UNKNOWN'] }, createdAt: { lt: before } }, select: { id: true, kind: true, status: true }, orderBy: { createdAt: 'asc' }, take: 100 }),
    tx.cardPaymentAttempt.findMany({ where: { kind: 'REFUND', status: 'FAILED', updatedAt: { gte: new Date(now.getTime() - 24 * 3_600_000) } }, select: { id: true }, take: 100 }),
  ]);
  return { ok: stale.length === 0 && failedRefunds.length === 0, stale, failedRefunds: failedRefunds.map((r) => r.id) };
}
