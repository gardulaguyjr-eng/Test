import { billCoverage, depositWork } from '@boho/domain';
import { CloudError, type DepositCloudApi } from '../sync/cloud-client.js';
import type { BridgeCore, EmployeeSession } from './bridge.js';
import { BridgeError } from './errors.js';

export interface DepositCoordinatorOptions {
  bridge: BridgeCore;
  cloud: DepositCloudApi;
  /** Abstand der Wiederholungen für Rückbuchungen */
  pollMs?: number;
  log?: (entry: Record<string, unknown>) => void;
}

/** Verrechnungen, die gebucht wurden, deren Zahlung die Kasse aber nicht annahm (Ausgleich offen) */
const COMPENSATE_KEY = 'deposit.compensate';

/**
 * Anzahlungen an der Kasse (Modul 3.7, DEC-064: nur online).
 *
 * Nachschlagen: die Kasse zeigt den Namen des Gastes zur Bestätigung, bevor verrechnet wird; die
 * Referenz ist kein Geheimnis. Verrechnung: die Bridge bucht in der Cloud (Zahlungs-ID als
 * Idempotenzschlüssel) und schreibt danach `payment.deposit` mit den Fakten der Cloud ins Journal.
 * Verlorene Antwort, abgelehnte Zahlung und Storno werden wie bei Gutscheinen ausgeglichen.
 */
export class DepositCoordinator {
  private timer: NodeJS.Timeout | null = null;
  private readonly busy = new Set<string>();
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly opts: DepositCoordinatorOptions) {}

  start(): void {
    if (this.timer) return;
    this.unsubscribe = this.opts.bridge.subscribe((m) => {
      if (m.type === 'journal' && m.events.some((e) => e.type === 'deposit.reverse')) void this.tick();
    });
    const loop = () => {
      this.timer = setTimeout(() => void this.tick().finally(loop), this.opts.pollMs ?? 5_000);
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

  async lookup(session: EmployeeSession, reference: string) {
    this.requirePermission(session);
    if (!this.opts.bridge.cloudStatus.online) throw new BridgeError(503, 'DEPOSIT_OFFLINE');
    try {
      return await this.opts.cloud.depositLookup(reference);
    } catch (e) {
      if (e instanceof CloudError && e.status >= 400 && e.status < 500 && e.status !== 401) throw new BridgeError(e.status, e.code);
      throw new BridgeError(502, 'DEPOSIT_UNAVAILABLE');
    }
  }

  /** Anzahlung verrechnen; Antwort erst nach Buchung in der Cloud und im Journal */
  async apply(session: EmployeeSession, body: { billId: string; paymentId: string; reference: string; amountCents: number }) {
    const b = this.opts.bridge;
    this.requirePermission(session);
    const reg = b.state.register;
    const existing = Object.values(reg?.bills ?? {}).flatMap((x) => x.payments).find((p) => p.paymentId === body.paymentId);
    // Doppeltipp nach erfolgreicher Buchung: dasselbe Ergebnis, keine zweite Verrechnung (Szenario 2)
    if (existing) {
      if (existing.method !== 'DEPOSIT' || existing.billId !== body.billId || existing.amountCents !== body.amountCents) throw new BridgeError(409, 'PAYMENT_EXISTS', { paymentId: body.paymentId });
      return { paymentId: existing.paymentId, status: existing.status, amountCents: existing.amountCents, reference: existing.reference };
    }
    const bill = reg?.bills[body.billId];
    if (!bill || bill.status !== 'OPEN') throw new BridgeError(409, 'BILL_NOT_OPEN', { billId: body.billId });
    if (body.amountCents < 1 || body.amountCents > billCoverage(bill).payableCents) throw new BridgeError(409, 'VALIDATION', { field: 'amountCents' });
    if (!b.cloudStatus.online) throw new BridgeError(503, 'DEPOSIT_OFFLINE');
    let r;
    try {
      r = await this.opts.cloud.depositApply({ paymentId: body.paymentId, billId: body.billId, employeeId: session.employeeId, reference: body.reference, amountCents: body.amountCents });
    } catch (e) {
      if (e instanceof CloudError && e.status >= 400 && e.status < 500 && e.status !== 401) throw new BridgeError(e.status, e.code);
      this.opts.log?.({ msg: 'deposit_apply_unclear', paymentId: body.paymentId, code: e instanceof CloudError ? e.code : 'NETWORK' });
      throw new BridgeError(502, 'DEPOSIT_UNAVAILABLE', { retrySamePaymentId: true });
    }
    const result = b.submitDepositPayment(session, { billId: body.billId, paymentId: body.paymentId, amountCents: body.amountCents }, { depositId: r.depositId, reference: r.reference, amountCents: r.amountCents, balanceAfterCents: r.balanceAfterCents });
    if (result.status === 'rejected') {
      this.addCompensation(body.paymentId);
      void this.compensate(body.paymentId);
      throw new BridgeError(409, result.error.code, result.error.details as Record<string, unknown> | undefined);
    }
    return { paymentId: body.paymentId, status: 'SUCCEEDED' as const, amountCents: r.amountCents, reference: r.reference, balanceAfterCents: r.balanceAfterCents };
  }

  /** Ein Durchlauf: Rückbuchungen nach Storno und offene Ausgleiche */
  async tick(): Promise<void> {
    if (!this.opts.bridge.cloudStatus.online) return;
    await Promise.all([...depositWork(this.opts.bridge.state).map((w) => this.reverse(w.paymentId)), ...this.compensations().map((id) => this.compensate(id))]);
  }

  private requirePermission(session: EmployeeSession) {
    if (!this.opts.bridge.hasPermission(session.employeeId, 'payment.create')) throw new BridgeError(403, 'FORBIDDEN', { permission: 'payment.create' });
  }

  private async reverse(paymentId: string): Promise<void> {
    if (this.busy.has(paymentId)) return;
    this.busy.add(paymentId);
    try {
      await this.opts.cloud.depositReverse(paymentId);
      const r = this.opts.bridge.submitDepositReversed(paymentId);
      if (r.status === 'rejected') this.opts.log?.({ msg: 'deposit_reversed_rejected', paymentId, code: r.error.code });
    } catch (e) {
      this.opts.log?.({ msg: 'deposit_reverse_failed', paymentId, code: e instanceof CloudError ? e.code : 'NETWORK' });
    } finally {
      this.busy.delete(paymentId);
    }
  }

  private async compensate(paymentId: string): Promise<void> {
    if (this.busy.has(paymentId)) return;
    this.busy.add(paymentId);
    try {
      await this.opts.cloud.depositReverse(paymentId);
      this.removeCompensation(paymentId);
      this.opts.log?.({ msg: 'deposit_compensated', paymentId });
    } catch (e) {
      // nie gebucht: nichts zurückzubuchen
      if (e instanceof CloudError && e.code === 'DEPOSIT_APPLICATION_NOT_FOUND') this.removeCompensation(paymentId);
      else this.opts.log?.({ msg: 'deposit_compensate_failed', paymentId, code: e instanceof CloudError ? e.code : 'NETWORK' });
    } finally {
      this.busy.delete(paymentId);
    }
  }

  compensations(): string[] {
    const raw = this.opts.bridge.getMeta(COMPENSATE_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  }
  private addCompensation(id: string): void {
    this.opts.bridge.setMeta(COMPENSATE_KEY, JSON.stringify([...new Set([...this.compensations(), id])]));
  }
  private removeCompensation(id: string): void {
    this.opts.bridge.setMeta(COMPENSATE_KEY, JSON.stringify(this.compensations().filter((x) => x !== id)));
  }
}
