import { cardWork, isInFlight, transitionPayment, type CardStatusFact, type PaymentStatus } from '@boho/domain';
import { CloudError, type CardAttempt, type CardCloudApi } from '../sync/cloud-client.js';
import type { BridgeCore } from './bridge.js';
import { BridgeError } from './errors.js';

export interface CardCoordinatorOptions {
  bridge: BridgeCore;
  cloud: CardCloudApi;
  /** Abstand der Statusabfragen für offene Zahlungen (PAY-007) */
  pollMs?: number;
  log?: (entry: Record<string, unknown>) => void;
}

/**
 * Kartenzahlungen der Bridge (Modul 3.5, DEC-064, PAYMENT_STRATEGY §3).
 *
 * Arbeitet allein aus dem Journal-Zustand: Jede Zahlung oder Erstattung mit offenem Ausgang
 * (`cardWork`) wird an die Cloud gegeben bzw. dort abgefragt, bis sie definitiv ist. Ein Neustart
 * verliert daher nichts (OFF-017). Ergebnisse gehen als Systembefehl `payment.card.status` ins
 * Journal und von dort an alle Geräte und die Cloud.
 *
 * Regeln: Die Zahlungs-ID ist der Idempotenzschlüssel; eine verlorene Antwort führt zu „unklar“
 * und zur Nachfrage, nie zu einer zweiten Belastung (PAY-007, Szenarien 2–4).
 */
export class CardCoordinator {
  private timer: NodeJS.Timeout | null = null;
  private readonly busy = new Set<string>();
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly opts: CardCoordinatorOptions) {}

  start(): void {
    if (this.timer) return;
    // neue Zahlung sofort an die Cloud, nicht erst beim nächsten Takt
    this.unsubscribe = this.opts.bridge.subscribe((m) => {
      if (m.type === 'journal' && m.events.some((e) => e.type === 'card.changed' && e.status === 'CREATED')) void this.tick();
    });
    const loop = () => {
      this.timer = setTimeout(() => void this.tick().finally(loop), this.opts.pollMs ?? 2_000);
    };
    loop();
    void this.tick();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  /** Ein Durchlauf über alle offenen Kartenvorgänge; gleichzeitige Arbeit an derselben ID wird übersprungen. */
  async tick(): Promise<void> {
    if (!this.opts.bridge.cloudStatus.online) return; // offline: nichts senden, Zahlungen bleiben „unklar“/„wartet“
    await Promise.all(cardWork(this.opts.bridge.state).map((w) => this.work(w.kind, w.paymentId)));
  }

  /** Abbruch am Terminal (POS-Knopf „Abbrechen“), nur mit `payment.create` */
  async cancel(employeeId: string, paymentId: string): Promise<void> {
    const b = this.opts.bridge;
    if (!b.hasPermission(employeeId, 'payment.create')) throw new BridgeError(403, 'FORBIDDEN', { permission: 'payment.create' });
    const p = this.find(paymentId);
    if (!p) throw new BridgeError(404, 'NOT_FOUND');
    if (!isInFlight(p.status)) return;
    if (!b.cloudStatus.online) throw new BridgeError(503, 'PAYMENT_OFFLINE');
    try {
      this.applyAttempt(paymentId, p.status, await this.opts.cloud.cardCancel(paymentId), 'BRIDGE');
    } catch (e) {
      if (e instanceof CloudError && e.code === 'PAYMENT_ATTEMPT_NOT_FOUND') {
        // nie bei der Cloud angekommen: endgültig abbrechen
        this.submit(paymentId, p.status, { status: 'CANCELLED', source: 'BRIDGE', providerPaymentId: null, tipCents: null, reference: null, failureCode: 'CANCELLED' });
        return;
      }
      throw new BridgeError(502, 'PAYMENT_PROVIDER_UNAVAILABLE');
    }
  }

  private find(id: string): { kind: 'PAYMENT' | 'REFUND'; status: PaymentStatus } | null {
    const reg = this.opts.bridge.state.register;
    for (const b of Object.values(reg?.bills ?? {})) {
      const p = b.payments.find((x) => x.paymentId === id);
      if (p) return { kind: 'PAYMENT', status: p.status };
    }
    const r = reg?.cardRefunds?.[id];
    return r ? { kind: 'REFUND', status: r.status } : null;
  }

  private async work(kind: 'PAYMENT' | 'REFUND', id: string): Promise<void> {
    if (this.busy.has(id)) return;
    this.busy.add(id);
    try {
      const status = this.find(id)?.status;
      if (!status || !isInFlight(status)) return;
      const attempt = kind === 'PAYMENT' ? await this.payment(id, status) : await this.refund(id);
      if (attempt) this.applyAttempt(id, status, attempt, status === 'CREATED' ? 'BRIDGE' : 'POLL');
    } catch (e) {
      const code = e instanceof CloudError ? e.code : 'NETWORK';
      this.opts.log?.({ msg: 'card_work_failed', kind, paymentId: id, code });
      const status = this.find(id)?.status;
      if (status !== 'CREATED') return; // offene Zahlung: beim nächsten Takt erneut fragen
      const definitive = e instanceof CloudError && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429;
      // fachlich abgelehnt (z. B. kein Anbieter eingerichtet): definitiv gescheitert, Gast zahlt anders.
      // Sonst Antwort verloren oder Cloud gestört: Ausgang unklar, wird nachgefragt (Szenario 4).
      this.submit(id, status, definitive
        ? { status: 'FAILED', source: 'BRIDGE', providerPaymentId: null, tipCents: null, reference: null, failureCode: safeCode(code) }
        : { status: 'UNKNOWN', source: 'BRIDGE', providerPaymentId: null, tipCents: null, reference: null, failureCode: 'NO_RESPONSE' });
    } finally {
      this.busy.delete(id);
    }
  }

  private async payment(id: string, status: PaymentStatus): Promise<CardAttempt | null> {
    const { cloud, bridge } = this.opts;
    const start = async () => {
      const reg = bridge.state.register!;
      const bill = Object.values(reg.bills).find((b) => b.payments.some((p) => p.paymentId === id))!;
      const p = bill.payments.find((x) => x.paymentId === id)!;
      const order = bridge.state.orders[bill.orderId];
      return cloud.cardPayment({ paymentId: id, billId: bill.billId, orderNumber: order?.number ?? 1, amountCents: p.amountCents, tipCents: p.tipCents, terminalId: p.terminalId ?? '' });
    };
    if (status === 'CREATED') return start();
    try {
      return await cloud.cardStatus(id);
    } catch (e) {
      // „unklar“, aber bei der Cloud nie angekommen: mit derselben ID neu senden (kein Doppel möglich)
      if (e instanceof CloudError && e.code === 'PAYMENT_ATTEMPT_NOT_FOUND') return start();
      throw e;
    }
  }

  private async refund(id: string): Promise<CardAttempt | null> {
    const r = this.opts.bridge.state.register?.cardRefunds?.[id];
    if (!r) return null;
    // idempotent: wiederholter Aufruf liefert die bestehende Erstattung
    return this.opts.cloud.cardRefund(r.originalPaymentId, { refundId: id, creditNoteId: r.creditNoteId, amountCents: r.amountCents });
  }

  private applyAttempt(id: string, current: PaymentStatus, a: CardAttempt, source: CardStatusFact['source']): void {
    // Erstattungsstände der Originalzahlung entstehen aus den Erstattungen selbst
    const status = a.status === 'PARTIALLY_REFUNDED' || a.status === 'REFUNDED' ? 'SUCCEEDED' : a.status;
    this.submit(id, current, { status, source, providerPaymentId: a.providerPaymentId, tipCents: a.tipCents, reference: a.terminalReference, failureCode: a.failureCode ? safeCode(a.failureCode) : null });
  }

  private submit(id: string, current: PaymentStatus, fact: CardStatusFact): void {
    if (fact.status === current) return;
    try {
      if (transitionPayment(current, fact.status).kind === 'ignore') return;
    } catch {
      this.opts.log?.({ msg: 'card_status_conflict', paymentId: id, from: current, to: fact.status });
      return;
    }
    const r = this.opts.bridge.submitCardStatus(id, fact);
    if (r.status === 'rejected') this.opts.log?.({ msg: 'card_status_rejected', paymentId: id, code: r.error.code });
  }
}

const safeCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 40) || 'ERROR';
