import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Tx } from '@boho/database';
import { businessDayWindow, transitionPayment, type PaymentStatus } from '@boho/domain';
import { PaymentError, redactProviderPayload, toPaymentStatus, type PaymentProvider, type PaymentResult, type ProviderTransaction, type RefundResult } from '@boho/integrations';
import { ApiError, notFound } from '../../common/api-error.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import type { BridgeDevice as SyncBridge } from '../sync/sync.service.js';

export type BridgeDevice = SyncBridge & { correlationId: string };
import { PAYMENT_PROVIDERS, type PaymentProviders, type ProviderName } from './providers.js';

/**
 * Kartenzahlung über den Zahlungsanbieter (Modul 3.5, DEC-064, PAYMENT_STRATEGY §3).
 *
 * Die Cloud ist die einzige Stelle, die den Anbieter anspricht. Die Bridge startet eine Zahlung und
 * fragt danach den Status ab; der Anbieter meldet sich zusätzlich per Webhook. Der Status geht nur
 * vorwärts (PAY-008); ein unklarer Ausgang wird beim Anbieter nachgefragt, nie neu belastet (PAY-007).
 * Gespeichert werden nur Beträge, Status und Referenzen, nie Kartendaten (PAY-001, PAY-024).
 */
type Attempt = NonNullable<Awaited<ReturnType<Tx['cardPaymentAttempt']['findUnique']>>>;
type Outcome = { status: PaymentStatus; providerPaymentId?: string | null; tipCents?: number | null; terminalReference?: string | null; failureCode?: string | null };

const IN_FLIGHT = new Set(['CREATED', 'PENDING', 'UNKNOWN']);

export const attemptDto = (a: Attempt) => ({
  paymentId: a.id, kind: a.kind as 'PAYMENT' | 'REFUND', parentPaymentId: a.parentPaymentId, status: a.status as PaymentStatus, providerPaymentId: a.providerPaymentId,
  amountCents: a.amountCents, tipCents: a.tipCents, terminalReference: a.terminalReference, failureCode: a.failureCode, updatedAt: a.updatedAt.toISOString(),
});

const fromResult = (r: PaymentResult): Outcome => ({ status: toPaymentStatus(r.status), providerPaymentId: r.providerPaymentId, tipCents: r.tipCents, terminalReference: r.terminalReference, failureCode: r.failureCode });
const fromRefund = (r: RefundResult): Outcome => ({ status: r.status, providerPaymentId: r.providerRefundId, failureCode: r.status === 'FAILED' ? 'REFUND_FAILED' : null });

/** Fehler des Anbieters: Zeitüberschreitung ⇒ unklar (abfragen); sonst definitiv gescheitert */
function fromError(e: unknown): Outcome {
  if (e instanceof PaymentError) {
    if (e.code === 'TIMEOUT' || e.code === 'UNAVAILABLE') return { status: 'UNKNOWN', failureCode: e.code };
    return { status: 'FAILED', failureCode: e.code };
  }
  return { status: 'UNKNOWN', failureCode: 'PROVIDER_ERROR' };
}

@Injectable()
export class PaymentsService {
  private readonly log = new Logger('payments');
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(PAYMENT_PROVIDERS) private readonly providers: PaymentProviders,
  ) {}

  // ------------------------------------------------------------------ Anbieter je Mandant (PAY-023)
  private async providerName(tx: Tx): Promise<ProviderName> {
    const row = await tx.setting.findFirst({ where: { key: 'payment.provider', locationId: null, validFrom: { lte: new Date() } }, orderBy: [{ validFrom: 'desc' }, { createdAt: 'desc' }] });
    const name = (row?.value as string | undefined) ?? 'NONE';
    // der Simulator ist in Produktion gar nicht registriert (PAY-023, Regel 8)
    if (name !== 'SIMULATOR' || !this.providers.get(name)) throw new ApiError(409, 'PAYMENT_PROVIDER_NOT_CONFIGURED');
    return name;
  }
  private provider(name: ProviderName): PaymentProvider {
    const p = this.providers.get(name);
    if (!p) throw new ApiError(409, 'PAYMENT_PROVIDER_NOT_CONFIGURED');
    return p;
  }

  // ------------------------------------------------------------------ Bridge: Zahlung starten (PAY-002, PAY-006)
  async createCardPayment(bridge: BridgeDevice, input: { paymentId: string; billId: string; orderNumber: number; amountCents: number; tipCents: number; terminalId: string }) {
    const { attempt, name, fresh } = await this.db.tenant(bridge.tenantId, async (tx) => {
      const existing = await tx.cardPaymentAttempt.findUnique({ where: { id: input.paymentId } });
      if (existing) {
        // Doppeltipp / Wiederholung: gleiche Zahlung, kein zweiter Versuch (Szenario 2)
        if (existing.kind !== 'PAYMENT' || existing.locationId !== bridge.locationId || existing.billId !== input.billId || existing.amountCents !== input.amountCents) {
          throw new ApiError(409, 'PAYMENT_ATTEMPT_MISMATCH');
        }
        return { attempt: existing, name: existing.provider as ProviderName, fresh: false };
      }
      const name = await this.providerName(tx);
      const attempt = await tx.cardPaymentAttempt.create({
        data: {
          id: input.paymentId, tenantId: bridge.tenantId, locationId: bridge.locationId, kind: 'PAYMENT', billId: input.billId, provider: name,
          terminalId: input.terminalId, amountCents: input.amountCents, tipCents: input.tipCents, status: 'CREATED', createdBy: bridge.deviceId,
        },
      });
      await this.audit.write(tx, {
        tenantId: bridge.tenantId, locationId: bridge.locationId, deviceId: bridge.deviceId, action: 'payment.card.requested', resourceType: 'payment', resourceId: attempt.id,
        after: { amountCents: attempt.amountCents, tipCents: attempt.tipCents, terminalId: attempt.terminalId, provider: name }, correlationId: bridge.correlationId,
      });
      return { attempt, name, fresh: true };
    });
    if (!fresh && !IN_FLIGHT.has(attempt.status)) return attemptDto(attempt);
    return attemptDto(await this.sendPayment(bridge, attempt, name, input.orderNumber));
  }

  /** Zahlung beim Anbieter anlegen; gleicher Schlüssel ⇒ gleiche Zahlung (auch nach verlorener Antwort) */
  private async sendPayment(bridge: BridgeDevice, a: Attempt, name: ProviderName, orderNumber: number | null): Promise<Attempt> {
    const p = this.provider(name);
    let out: Outcome;
    try {
      out = fromResult(await p.createPayment({ idempotencyKey: a.id, amountCents: a.amountCents, currency: 'EUR', reference: orderNumber ? `BOHO-${orderNumber}` : `BOHO-${a.id.slice(0, 8)}`, terminalId: a.terminalId ?? undefined, tipCents: a.tipCents ?? 0 }));
    } catch (e) {
      out = fromError(e);
      this.alert('payment_provider_error', bridge.tenantId, a.id, out.failureCode);
    }
    return this.apply(bridge.tenantId, a.id, out, 'BRIDGE', bridge.correlationId);
  }

  // ------------------------------------------------------------------ Bridge: Status abfragen (PAY-007)
  async getAttempt(bridge: BridgeDevice, paymentId: string) {
    const a = await this.attemptOf(bridge, paymentId);
    if (!IN_FLIGHT.has(a.status)) return attemptDto(a);
    return attemptDto(await this.refresh(bridge, a));
  }

  private async refresh(bridge: BridgeDevice, a: Attempt): Promise<Attempt> {
    const p = this.provider(a.provider as ProviderName);
    if (a.kind === 'REFUND') {
      const parent = await this.attemptOf(bridge, a.parentPaymentId!);
      return this.sendRefund(bridge, parent, a);
    }
    let out: Outcome;
    try {
      if (a.providerPaymentId) out = fromResult(await p.getPaymentStatus(a.providerPaymentId));
      else {
        // Antwort ging verloren oder Anfrage kam nie an: über den Schlüssel suchen, sonst erneut senden (gleicher Schlüssel)
        const found = await p.findPayment(a.id);
        if (!found) return this.sendPayment(bridge, a, a.provider as ProviderName, null);
        out = fromResult(found);
      }
    } catch (e) {
      out = fromError(e);
      if (out.status === 'FAILED') out = { status: 'UNKNOWN', failureCode: out.failureCode }; // eine Abfrage beendet keine Zahlung
    }
    return this.apply(bridge.tenantId, a.id, out, 'POLL', bridge.correlationId);
  }

  // ------------------------------------------------------------------ Bridge: Abbruch am Terminal
  async cancelAttempt(bridge: BridgeDevice, paymentId: string) {
    const a = await this.attemptOf(bridge, paymentId);
    if (a.kind !== 'PAYMENT') throw new ApiError(409, 'PAYMENT_INVALID_STATE');
    if (!IN_FLIGHT.has(a.status)) return attemptDto(a);
    const p = this.provider(a.provider as ProviderName);
    const id = a.providerPaymentId ?? (await p.findPayment(a.id).catch(() => null))?.providerPaymentId ?? null;
    if (!id) {
      // beim Anbieter nie angekommen: endgültig abgebrochen
      return attemptDto(await this.apply(bridge.tenantId, a.id, { status: 'CANCELLED', failureCode: 'CANCELLED' }, 'BRIDGE', bridge.correlationId));
    }
    let out: Outcome;
    try {
      out = fromResult(await p.cancelPayment(id));
    } catch (e) {
      // zu spät (bereits bezahlt) oder Anbieter nicht erreichbar: aktuellen Stand holen
      if (e instanceof PaymentError && e.code === 'INVALID_STATE') out = fromResult(await p.getPaymentStatus(id));
      else out = { ...fromError(e), status: 'UNKNOWN' };
    }
    return attemptDto(await this.apply(bridge.tenantId, a.id, out, 'BRIDGE', bridge.correlationId));
  }

  // ------------------------------------------------------------------ Bridge: Erstattung auf Karte (PAY-011)
  async createRefund(bridge: BridgeDevice, parentId: string, input: { refundId: string; creditNoteId: string; amountCents: number }) {
    const parent = await this.attemptOf(bridge, parentId);
    if (parent.kind !== 'PAYMENT' || (parent.status !== 'SUCCEEDED' && parent.status !== 'PARTIALLY_REFUNDED') || !parent.providerPaymentId) {
      throw new ApiError(409, 'PAYMENT_INVALID_STATE', { status: parent.status });
    }
    const refund = await this.db.tenant(bridge.tenantId, async (tx) => {
      const existing = await tx.cardPaymentAttempt.findUnique({ where: { id: input.refundId } });
      if (existing) {
        if (existing.kind !== 'REFUND' || existing.parentPaymentId !== parentId || existing.amountCents !== input.amountCents) throw new ApiError(409, 'PAYMENT_ATTEMPT_MISMATCH');
        return existing;
      }
      const r = await tx.cardPaymentAttempt.create({
        data: {
          id: input.refundId, tenantId: bridge.tenantId, locationId: bridge.locationId, kind: 'REFUND', parentPaymentId: parentId, creditNoteId: input.creditNoteId,
          provider: parent.provider, amountCents: input.amountCents, status: 'CREATED', createdBy: bridge.deviceId,
        },
      });
      await this.audit.write(tx, {
        tenantId: bridge.tenantId, locationId: bridge.locationId, deviceId: bridge.deviceId, action: 'payment.card.refund.requested', resourceType: 'payment', resourceId: r.id,
        after: { parentPaymentId: parentId, creditNoteId: input.creditNoteId, amountCents: r.amountCents }, correlationId: bridge.correlationId,
      });
      return r;
    });
    if (!IN_FLIGHT.has(refund.status)) return attemptDto(refund);
    return attemptDto(await this.sendRefund(bridge, parent, refund));
  }

  private async sendRefund(bridge: BridgeDevice, parent: Attempt, r: Attempt): Promise<Attempt> {
    const p = this.provider(r.provider as ProviderName);
    let out: Outcome;
    try {
      const res = await p.refundPayment(parent.providerPaymentId!, r.amountCents, r.id);
      out = fromRefund(res);
      await this.apply(bridge.tenantId, parent.id, fromResult(res.payment), 'BRIDGE', bridge.correlationId);
    } catch (e) {
      out = fromError(e);
      if (out.status === 'FAILED') this.alert('payment_refund_failed', bridge.tenantId, r.id, out.failureCode);
    }
    return this.apply(bridge.tenantId, r.id, out, 'BRIDGE', bridge.correlationId);
  }

  // ------------------------------------------------------------------ Webhook (PAY-008, SEC-015)
  async webhook(tenantId: string, name: ProviderName, raw: Buffer, signature: string | undefined, correlationId: string) {
    const p = this.providers.get(name);
    const body = raw.toString('utf8');
    const event = p && signature ? p.verifyWebhook(body, signature) : null;
    if (!event) {
      this.log.warn({ event: 'payment_webhook_signature_invalid', provider: name });
      throw new ApiError(401, 'WEBHOOK_SIGNATURE_INVALID');
    }
    return this.db.tenant(tenantId, async (tx) => {
      const dup = await tx.paymentWebhookEvent.findUnique({ where: { tenantId_provider_eventId: { tenantId, provider: name, eventId: event.eventId } } });
      if (dup) return { received: true as const, duplicate: true };
      const a = await tx.cardPaymentAttempt.findUnique({ where: { tenantId_provider_providerPaymentId: { tenantId, provider: name, providerPaymentId: event.providerPaymentId } } });
      let outcome: 'APPLIED' | 'IGNORED' | 'UNKNOWN_PAYMENT' = 'UNKNOWN_PAYMENT';
      if (a) {
        if (a.lastEventSequence !== null && event.sequence <= a.lastEventSequence) outcome = 'IGNORED'; // vertauschte Zustellung
        else {
          const changed = await this.applyTx(tx, a, { status: toPaymentStatus(event.status), tipCents: event.tipCents, terminalReference: event.terminalReference, failureCode: event.failureCode }, 'WEBHOOK', correlationId, event.sequence);
          outcome = changed ? 'APPLIED' : 'IGNORED';
        }
      }
      // ON CONFLICT: gleichzeitige Zustellung desselben Ereignisses
      const inserted = await tx.paymentWebhookEvent.createMany({
        data: [{ tenantId, locationId: a?.locationId ?? null, provider: name, eventId: event.eventId, providerPaymentId: event.providerPaymentId, status: event.status, sequence: event.sequence, outcome, payload: redactProviderPayload(event) as object }],
        skipDuplicates: true,
      });
      return { received: true as const, duplicate: inserted.count === 0 };
    });
  }

  // ------------------------------------------------------------------ Tagesabgleich (PAY-012, PAY-016)
  async reconciliation(tenantId: string, locationId: string, date: string) {
    return this.db.tenant(tenantId, async (tx) => {
      const loc = await tx.location.findUnique({ where: { id: locationId } });
      if (!loc) throw notFound();
      const { from, to } = businessDayWindow(date, loc.timezone, loc.businessDayCutoff);
      const name = await this.providerName(tx);
      const [attempts, manual] = await Promise.all([
        tx.cardPaymentAttempt.findMany({ where: { locationId, kind: 'PAYMENT', createdAt: { gte: from, lt: to } }, orderBy: { createdAt: 'asc' } }),
        tx.payment.findMany({ where: { locationId, method: 'CARD_MANUAL', createdAt: { gte: from, lt: to } }, orderBy: { createdAt: 'asc' } }),
      ]);
      const txs = await this.provider(name).listTransactions(from, to);
      return buildReconciliation(locationId, date, name, attempts, manual, txs);
    });
  }

  // ------------------------------------------------------------------ intern
  private async attemptOf(bridge: BridgeDevice, id: string): Promise<Attempt> {
    const a = await this.db.tenant(bridge.tenantId, (tx) => tx.cardPaymentAttempt.findUnique({ where: { id } }));
    if (!a || a.locationId !== bridge.locationId) throw new ApiError(404, 'PAYMENT_ATTEMPT_NOT_FOUND');
    return a;
  }

  private apply(tenantId: string, id: string, out: Outcome, source: string, correlationId: string): Promise<Attempt> {
    return this.db.tenant(tenantId, async (tx) => {
      const a = await tx.cardPaymentAttempt.findUniqueOrThrow({ where: { id } });
      await this.applyTx(tx, a, out, source, correlationId, null);
      return tx.cardPaymentAttempt.findUniqueOrThrow({ where: { id } });
    });
  }

  /** Status nur vorwärts übernehmen; veraltete Meldungen werden ignoriert. Liefert, ob sich etwas änderte. */
  private async applyTx(tx: Tx, a: Attempt, out: Outcome, source: string, correlationId: string, sequence: number | null): Promise<boolean> {
    const current = a.status as PaymentStatus;
    let next = current;
    if (out.status !== current) {
      try {
        const t = transitionPayment(current, out.status);
        if (t.kind === 'apply') next = t.status;
      } catch {
        // widersprüchlich (z. B. „abgelehnt“ nach „bezahlt“): nicht übernehmen, melden
        this.alert('payment_status_conflict', a.tenantId, a.id, `${current}->${out.status}`);
      }
    }
    const data = {
      ...(next !== current ? { status: next } : {}),
      ...(out.providerPaymentId && !a.providerPaymentId ? { providerPaymentId: out.providerPaymentId } : {}),
      ...(next === 'SUCCEEDED' && out.tipCents !== undefined && out.tipCents !== null ? { tipCents: out.tipCents } : {}),
      ...(out.terminalReference && !a.terminalReference ? { terminalReference: out.terminalReference } : {}),
      ...(next !== current && out.failureCode !== undefined ? { failureCode: out.failureCode } : {}),
      ...(sequence !== null ? { lastEventSequence: sequence } : {}),
      lastCheckedAt: new Date(),
    };
    await tx.cardPaymentAttempt.update({ where: { id: a.id }, data });
    if (next === current) return false;
    await this.audit.write(tx, {
      tenantId: a.tenantId, locationId: a.locationId, action: a.kind === 'REFUND' ? 'payment.card.refund.status' : 'payment.card.status', resourceType: 'payment', resourceId: a.id,
      before: { status: current }, after: { status: next, source, failureCode: data.failureCode ?? null }, correlationId,
    });
    if (next === 'FAILED' && a.kind === 'REFUND') this.alert('payment_refund_failed', a.tenantId, a.id, out.failureCode ?? null);
    return true;
  }

  /** Strukturierte Warnung für Monitoring (MON-008); nur IDs, keine Beträge oder Personendaten */
  private alert(event: string, tenantId: string, paymentId: string, code: string | null | undefined) {
    this.log.warn({ event, alert: true, tenantId, paymentId, code: code ?? null });
  }
}

type ManualRow = { id: string; amountCents: number; tipCents: number; reference: string | null };
export function buildReconciliation(locationId: string, date: string, provider: string, attempts: Attempt[], manual: ManualRow[], txs: ProviderTransaction[]) {
  const byKey = new Map(txs.map((t) => [t.idempotencyKey, t]));
  const rows: { paymentId: string | null; providerPaymentId: string | null; method: string; bohoStatus: string | null; providerStatus: string | null; bohoCents: number | null; providerCents: number | null; issue: 'OK' | 'MISSING_AT_PROVIDER' | 'MISSING_IN_BOHO' | 'STATUS_MISMATCH' | 'AMOUNT_MISMATCH' | 'MANUAL_CARD' }[] = [];
  let bohoCard = 0;
  let providerTotal = 0;
  const settled = (s: string) => s === 'SUCCEEDED' || s === 'PARTIALLY_REFUNDED' || s === 'REFUNDED';
  for (const a of attempts) {
    const t = byKey.get(a.id);
    byKey.delete(a.id);
    const bohoCents = settled(a.status) ? a.amountCents + (a.tipCents ?? 0) : 0;
    bohoCard += bohoCents;
    const providerStatus = t ? toPaymentStatus(t.status) : null;
    const providerCents = t && settled(providerStatus!) ? t.amountCents + t.tipCents : t ? 0 : null;
    if (providerCents) providerTotal += providerCents;
    let issue: (typeof rows)[number]['issue'] = 'OK';
    if (!t) issue = bohoCents > 0 ? 'MISSING_AT_PROVIDER' : 'OK';
    else if (settled(a.status) !== settled(providerStatus!)) issue = 'STATUS_MISMATCH';
    else if (bohoCents !== providerCents) issue = 'AMOUNT_MISMATCH';
    if (!t && bohoCents === 0) continue; // nie beim Anbieter angekommen und nichts bezahlt
    rows.push({ paymentId: a.id, providerPaymentId: a.providerPaymentId, method: 'CARD', bohoStatus: a.status, providerStatus, bohoCents, providerCents, issue });
  }
  for (const t of byKey.values()) {
    const ps = toPaymentStatus(t.status);
    const cents = settled(ps) ? t.amountCents + t.tipCents : 0;
    providerTotal += cents;
    if (cents === 0) continue;
    rows.push({ paymentId: null, providerPaymentId: t.providerPaymentId, method: 'CARD', bohoStatus: null, providerStatus: ps, bohoCents: null, providerCents: cents, issue: 'MISSING_IN_BOHO' });
  }
  let manualCents = 0;
  for (const m of manual) {
    manualCents += m.amountCents + m.tipCents;
    // Notfall-Terminal: Abgleich gegen den Terminalbericht von Hand (PAY-016)
    rows.push({ paymentId: m.id, providerPaymentId: m.reference, method: 'CARD_MANUAL', bohoStatus: 'SUCCEEDED', providerStatus: null, bohoCents: m.amountCents + m.tipCents, providerCents: null, issue: 'MANUAL_CARD' });
  }
  return { locationId, date, provider, ok: rows.every((r) => r.issue === 'OK' || r.issue === 'MANUAL_CARD'), totals: { bohoCardCents: bohoCard, providerCents: providerTotal, manualCardCents: manualCents }, rows };
}
