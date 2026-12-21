import { billCoverage, voucherSaleWork, voucherWork, type VoucherSale } from '@boho/domain';
import { CloudError, type VoucherCloudApi } from '../sync/cloud-client.js';
import type { BridgeCore, EmployeeSession } from './bridge.js';
import { BridgeError } from './errors.js';

export interface VoucherCoordinatorOptions {
  bridge: BridgeCore;
  cloud: VoucherCloudApi;
  /** Abstand der Wiederholungen für Rückbuchungen */
  pollMs?: number;
  log?: (entry: Record<string, unknown>) => void;
}

/** Einlösungen, die gebucht wurden, deren Zahlung die Kasse aber nicht annahm (Ausgleich offen) */
const COMPENSATE_KEY = 'voucher.compensate';

/**
 * Gutscheine an der Kasse (Modul 3.6b, DEC-064: nur online).
 *
 * Einlösung: Das Tablet schickt Code und Betrag; die Bridge bucht in der Cloud (Zahlungs-ID als
 * Idempotenzschlüssel) und schreibt danach die Zahlung als Systembefehl `payment.voucher` ins Journal.
 * Der Code steht nie im Journal, im Audit oder in Logs (SEC-019); nur die letzten vier Zeichen.
 *
 * Verlorene Antwort: dieselbe Zahlungs-ID wird erneut gesendet; die Cloud bucht nicht doppelt
 * (Szenario 10). Nimmt die Kasse die Zahlung danach doch nicht an (Teilbeleg inzwischen bezahlt),
 * wird die Einlösung zurückgebucht; ein offener Ausgleich übersteht einen Neustart.
 *
 * Rückbuchung nach Storno: arbeitet allein aus dem Journal-Zustand (`voucherWork`), bis die Cloud
 * bestätigt und `payment.voucher.reversed` im Journal steht.
 */
export class VoucherCoordinator {
  private timer: NodeJS.Timeout | null = null;
  private readonly busy = new Set<string>();
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly opts: VoucherCoordinatorOptions) {}

  start(): void {
    if (this.timer) return;
    this.unsubscribe = this.opts.bridge.subscribe((m) => {
      if (m.type === 'journal' && m.events.some((e) => e.type === 'voucher.reverse' || e.type === 'voucher.sale')) void this.tick();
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

  /** Gutschein einlösen; Antwort erst nach Buchung in der Cloud und im Journal */
  async redeem(session: EmployeeSession, body: { billId: string; paymentId: string; code: string; amountCents: number }) {
    const b = this.opts.bridge;
    if (!b.hasPermission(session.employeeId, 'voucher.redeem')) throw new BridgeError(403, 'FORBIDDEN', { permission: 'voucher.redeem' });
    const reg = b.state.register;
    const existing = Object.values(reg?.bills ?? {}).flatMap((x) => x.payments).find((p) => p.paymentId === body.paymentId);
    // Doppeltipp nach erfolgreicher Buchung: dasselbe Ergebnis, keine zweite Einlösung (Szenario 2)
    if (existing) {
      if (existing.method !== 'VOUCHER' || existing.billId !== body.billId || existing.amountCents !== body.amountCents) throw new BridgeError(409, 'PAYMENT_EXISTS', { paymentId: body.paymentId });
      return { paymentId: existing.paymentId, status: existing.status, amountCents: existing.amountCents, reference: existing.reference };
    }
    const bill = reg?.bills[body.billId];
    if (!bill || bill.status !== 'OPEN') throw new BridgeError(409, 'BILL_NOT_OPEN', { billId: body.billId });
    if (body.amountCents < 1 || body.amountCents > billCoverage(bill).payableCents) throw new BridgeError(409, 'VALIDATION', { field: 'amountCents' });
    if (!b.cloudStatus.online) throw new BridgeError(503, 'VOUCHER_OFFLINE');
    let r;
    try {
      r = await this.opts.cloud.voucherRedeem({ paymentId: body.paymentId, billId: body.billId, employeeId: session.employeeId, code: body.code, amountCents: body.amountCents });
    } catch (e) {
      if (e instanceof CloudError && e.status >= 400 && e.status < 500 && e.status !== 401) throw new BridgeError(e.status, e.code);
      // Antwort verloren oder Cloud gestört: Ausgang unklar; erneuter Versuch mit derselben ID ist sicher
      this.opts.log?.({ msg: 'voucher_redeem_unclear', paymentId: body.paymentId, code: e instanceof CloudError ? e.code : 'NETWORK' });
      throw new BridgeError(502, 'VOUCHER_UNAVAILABLE', { retrySamePaymentId: true });
    }
    const result = b.submitVoucherPayment(session, { billId: body.billId, paymentId: body.paymentId, amountCents: body.amountCents }, { voucherId: r.voucherId, codeLast4: r.codeLast4, amountCents: r.amountCents, balanceAfterCents: r.balanceAfterCents });
    if (result.status === 'rejected') {
      // gebucht, aber von der Kasse abgelehnt: sofort zurückbuchen, notfalls später (VOU-017)
      this.addCompensation(body.paymentId);
      void this.compensate(body.paymentId);
      throw new BridgeError(409, result.error.code, result.error.details as Record<string, unknown> | undefined);
    }
    return { paymentId: body.paymentId, status: 'SUCCEEDED' as const, amountCents: r.amountCents, reference: `…${r.codeLast4}`, balanceAfterCents: r.balanceAfterCents };
  }

  /** Ein Durchlauf: Ausgabe verkaufter Gutscheine, Rückbuchungen nach Storno und offene Ausgleiche */
  async tick(): Promise<void> {
    if (!this.opts.bridge.cloudStatus.online) return;
    await Promise.all([
      ...voucherSaleWork(this.opts.bridge.state).map((s) => this.issue(s)),
      ...voucherWork(this.opts.bridge.state).map((w) => this.reverse(w.paymentId)),
      ...this.compensations().map((id) => this.compensate(id)),
    ]);
  }

  /**
   * Verkaufter Gutschein (Modul 3.6b): in der Cloud ausgeben (Verkaufsschlüssel als Idempotenzschlüssel),
   * dann Gutscheinbon drucken und `voucher.issued` ins Journal. Ohne Internet bleibt der Verkauf offen
   * und wird nachgeholt; eine Wiederholung liefert denselben Gutschein.
   */
  private async issue(sale: VoucherSale): Promise<void> {
    const key = `sale:${sale.saleKey}`;
    if (this.busy.has(key)) return;
    this.busy.add(key);
    try {
      const r = await this.opts.cloud.voucherIssue({ saleKey: sale.saleKey, invoiceId: sale.invoiceId, lineId: sale.lineId, employeeId: sale.by, kind: sale.kind, amountCents: sale.amountCents });
      const result = this.opts.bridge.submitVoucherIssued(sale.saleKey, r);
      if (result.status === 'rejected') this.opts.log?.({ msg: 'voucher_issued_rejected', saleKey: sale.saleKey, code: result.error.code });
    } catch (e) {
      this.opts.log?.({ msg: 'voucher_issue_failed', saleKey: sale.saleKey, code: e instanceof CloudError ? e.code : 'NETWORK' });
    } finally {
      this.busy.delete(key);
    }
  }

  private async reverse(paymentId: string): Promise<void> {
    if (this.busy.has(paymentId)) return;
    this.busy.add(paymentId);
    try {
      await this.opts.cloud.voucherReverse(paymentId);
      const r = this.opts.bridge.submitVoucherReversed(paymentId);
      if (r.status === 'rejected') this.opts.log?.({ msg: 'voucher_reversed_rejected', paymentId, code: r.error.code });
    } catch (e) {
      this.opts.log?.({ msg: 'voucher_reverse_failed', paymentId, code: e instanceof CloudError ? e.code : 'NETWORK' });
    } finally {
      this.busy.delete(paymentId);
    }
  }

  private async compensate(paymentId: string): Promise<void> {
    if (this.busy.has(paymentId)) return;
    this.busy.add(paymentId);
    try {
      await this.opts.cloud.voucherReverse(paymentId);
      this.removeCompensation(paymentId);
      this.opts.log?.({ msg: 'voucher_compensated', paymentId });
    } catch (e) {
      // nie gebucht: nichts zurückzubuchen
      if (e instanceof CloudError && e.code === 'VOUCHER_REDEMPTION_NOT_FOUND') this.removeCompensation(paymentId);
      else this.opts.log?.({ msg: 'voucher_compensate_failed', paymentId, code: e instanceof CloudError ? e.code : 'NETWORK' });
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
