import { describe, expect, it } from 'vitest';
import type { CommandResult, EmployeeSession } from './bridge.js';
import { VoucherCoordinator } from './voucher.js';
import { CloudError, type VoucherCloudApi, type VoucherRedemption } from '../sync/cloud-client.js';
import { ANNA, CHEF, DEV_A, KARL, PINS, T1, U, assertionFor, beerLine, burgerLine, envelope, harness, type Harness } from '../test/fixtures.js';

async function login(h: Harness, employeeId = ANNA, deviceId = DEV_A): Promise<EmployeeSession> {
  const { token } = await h.bridge.deviceToken(deviceId, await assertionFor(h, deviceId));
  const dev = h.bridge.authenticateDevice(token);
  const { sessionToken } = await h.bridge.pinLogin(dev, employeeId, PINS[employeeId]!);
  return h.bridge.authenticateSession(dev, sessionToken);
}
const accepted = (r: CommandResult) => {
  if (r.status !== 'accepted') throw new Error(`abgelehnt: ${JSON.stringify(r.error)}`);
  return r;
};
const online = (h: Harness, on = true) => h.bridge.setCloudStatus({ online: on, lastContactAt: null, cloudAckedSeq: 0, diverged: null });

const GOOD = 'K7QZ2B4DR8MXT5HW';

/** Nachbildung der Cloud-Gutscheinroute: Restwert je Code, idempotent über die Zahlungs-ID */
class FakeVoucherCloud implements VoucherCloudApi {
  balance = 5_000;
  readonly booked = new Map<string, { amountCents: number; reversed: boolean }>();
  calls: string[] = [];
  failNext: 'network' | null = null;
  failReverse = false;
  async voucherRedeem(b: { paymentId: string; code: string; amountCents: number }): Promise<VoucherRedemption> {
    this.calls.push(`redeem:${b.paymentId}`);
    if (b.code !== GOOD) throw new CloudError(404, 'VOUCHER_NOT_FOUND');
    if (!this.booked.has(b.paymentId)) {
      if (b.amountCents > this.balance) throw new CloudError(409, 'VOUCHER_INSUFFICIENT');
      this.balance -= b.amountCents;
      this.booked.set(b.paymentId, { amountCents: b.amountCents, reversed: false });
    }
    if (this.failNext === 'network') {
      this.failNext = null;
      throw new TypeError('fetch failed'); // gebucht, Antwort verloren
    }
    return this.dto(b.paymentId);
  }
  async voucherRedemption(paymentId: string) {
    return this.dto(paymentId);
  }
  async voucherReverse(paymentId: string) {
    this.calls.push(`reverse:${paymentId}`);
    if (this.failReverse) throw new TypeError('fetch failed');
    const e = this.booked.get(paymentId);
    if (!e) throw new CloudError(404, 'VOUCHER_REDEMPTION_NOT_FOUND');
    if (!e.reversed) {
      e.reversed = true;
      this.balance += e.amountCents;
    }
    return this.dto(paymentId);
  }
  private dto(paymentId: string): VoucherRedemption {
    const e = this.booked.get(paymentId)!;
    return { paymentId, voucherId: U(9100), codeLast4: GOOD.slice(-4), amountCents: e.amountCents, balanceAfterCents: this.balance, reversed: e.reversed };
  }
}

let n = 0;
async function setup() {
  const h = await harness();
  const cloud = new FakeVoucherCloud();
  const log: Record<string, unknown>[] = [];
  const v = new VoucherCoordinator({ bridge: h.bridge, cloud, log: (e) => log.push(e) });
  const chef = await login(h, CHEF);
  accepted(await h.bridge.submitCommand(chef, envelope({ type: 'cash.open', cashSessionId: U(8700), openingFloatCents: 10_000 }, { actorId: CHEF })));
  const s = await login(h);
  online(h);
  const k = ++n * 10;
  const orderId = U(8000 + k);
  const billId = U(8003 + k);
  accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.open', orderId, serviceType: 'TABLE', tableIds: [T1], guestCount: 2, customerName: null, pickupAt: null })));
  accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.addLine', orderId, line: burgerLine(U(8001 + k)) })));
  accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.addLine', orderId, line: beerLine(U(8002 + k)) })));
  accepted(await h.bridge.submitCommand(s, envelope({ type: 'bill.open', orderId, billId, split: { kind: 'ALL' } })));
  const redeem = (paymentId: string, amountCents: number, code = GOOD) => v.redeem(s, { billId, paymentId, code, amountCents });
  const payment = (id: string) => h.bridge.state.register!.bills[billId]!.payments.find((p) => p.paymentId === id);
  const issue = () => h.bridge.submitCommand(s, envelope({ type: 'bill.issue', billId, invoiceId: U(8005 + k), customer: null }));
  return { h, s, chef, cloud, v, log, billId, redeem, payment, issue };
}

describe('[TST-061] [VOU-005] [VOU-006] [TST-026] Gutschein an der Bridge', () => {
  it('[VOU-005] Teileinlösung, Rest bar; Code steht weder im Journal noch im Audit', async () => {
    const t = await setup();
    const r = await t.redeem(U(8900), 2_000);
    expect(r).toMatchObject({ status: 'SUCCEEDED', amountCents: 2_000, reference: '…T5HW', balanceAfterCents: 3_000 });
    expect(t.payment(U(8900))).toMatchObject({ method: 'VOUCHER', status: 'SUCCEEDED', voucherId: U(9100) });
    accepted(await t.h.bridge.submitCommand(t.s, envelope({ type: 'payment.add', billId: t.billId, paymentId: U(8901), method: 'CASH', amountCents: 750, givenCents: 1_000, tipCents: 0, reference: null })));
    accepted(await t.issue());
    const journal = JSON.stringify(t.h.bridge.journalRowsAfter(0, 1_000));
    const audit = JSON.stringify(t.h.bridge.auditRowsAfter(0, 1_000));
    expect(journal).toContain('payment.voucher');
    expect(journal).not.toContain(GOOD);
    expect(audit).not.toContain(GOOD);
    expect(JSON.stringify(t.log)).not.toContain(GOOD);
  });

  it('[TST-026] Szenario 10: Antwort verloren, erneuter Tipp mit derselben ID bucht nicht doppelt; Doppeltipp danach liefert dasselbe Ergebnis', async () => {
    const t = await setup();
    t.cloud.failNext = 'network';
    await expect(t.redeem(U(8910), 1_000)).rejects.toMatchObject({ status: 502, code: 'VOUCHER_UNAVAILABLE' });
    expect(t.payment(U(8910))).toBeUndefined();
    await t.redeem(U(8910), 1_000);
    expect(t.cloud.balance).toBe(4_000);
    const again = await t.redeem(U(8910), 1_000);
    expect(again).toMatchObject({ status: 'SUCCEEDED', amountCents: 1_000 });
    expect(t.cloud.calls.filter((c) => c === `redeem:${U(8910)}`)).toHaveLength(2);
    await expect(t.redeem(U(8910), 999)).rejects.toMatchObject({ code: 'PAYMENT_EXISTS' });
  });

  it('[DEC-064] ohne Internet keine Einlösung; unbekannter Code und Betrag über dem offenen Rest abgewiesen', async () => {
    const t = await setup();
    await expect(t.redeem(U(8920), 3_000)).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(t.redeem(U(8920), 100, 'FALSCH0000000000')).rejects.toMatchObject({ status: 404, code: 'VOUCHER_NOT_FOUND' });
    online(t.h, false);
    await expect(t.redeem(U(8920), 100)).rejects.toMatchObject({ status: 503, code: 'VOUCHER_OFFLINE' });
    expect(t.cloud.booked.size).toBe(0);
  });

  it('[VOU-017] Storno vor Ausstellung bucht zurück, auch nach Ausfall der Cloud', async () => {
    const t = await setup();
    await t.redeem(U(8930), 2_750);
    online(t.h, false);
    accepted(await t.h.bridge.submitCommand(t.chef, envelope({ type: 'payment.void', paymentId: U(8930), reason: 'falscher Gutschein' }, { actorId: CHEF })));
    expect(t.payment(U(8930))).toMatchObject({ status: 'CANCELLED', voucherReversal: 'PENDING' });
    await t.v.tick();
    expect(t.cloud.balance).toBe(2_250); // offline: noch nicht zurück
    online(t.h);
    t.cloud.failReverse = true;
    await t.v.tick();
    expect(t.payment(U(8930))!.voucherReversal).toBe('PENDING');
    t.cloud.failReverse = false;
    await t.v.tick();
    expect(t.cloud.balance).toBe(5_000);
    expect(t.payment(U(8930))!.voucherReversal).toBe('DONE');
    await t.v.tick();
    expect(t.cloud.calls.filter((c) => c.startsWith('reverse:'))).toHaveLength(2);
  });

  it('[VOU-017] gebucht, aber von der Kasse abgelehnt: Ausgleich in der Cloud, übersteht einen Neustart', async () => {
    const t = await setup();
    // Teilbeleg wird zwischen Prüfung und Buchung anderweitig bezahlt
    const original = t.cloud.voucherRedeem.bind(t.cloud);
    t.cloud.voucherRedeem = async (b) => {
      const r = await original(b);
      accepted(await t.h.bridge.submitCommand(t.s, envelope({ type: 'payment.add', billId: t.billId, paymentId: U(8941), method: 'CASH', amountCents: 2_750, givenCents: 3_000, tipCents: 0, reference: null })));
      return r;
    };
    t.cloud.failReverse = true;
    await expect(t.redeem(U(8940), 1_000)).rejects.toMatchObject({ status: 409 });
    expect(t.v.compensations()).toEqual([U(8940)]);
    // neue Instanz (Neustart) holt den Ausgleich nach
    t.cloud.failReverse = false;
    const restarted = new VoucherCoordinator({ bridge: t.h.bridge, cloud: t.cloud });
    await restarted.tick();
    expect(t.cloud.balance).toBe(5_000);
    expect(restarted.compensations()).toEqual([]);
  });

  it('[PERM-001] ohne Recht voucher.redeem keine Einlösung; Systembefehl vom Tablet abgewiesen', async () => {
    const t = await setup();
    const karl = await login(t.h, KARL);
    await expect(t.v.redeem(karl, { billId: t.billId, paymentId: U(8951), code: GOOD, amountCents: 100 })).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(t.cloud.calls).toEqual([]);
    const r = await t.h.bridge.submitCommand(t.s, envelope({ type: 'payment.voucher', billId: t.billId, paymentId: U(8950), amountCents: 100 }));
    expect(r).toMatchObject({ status: 'rejected', error: { code: 'COMMAND_NOT_ALLOWED' } });
  });
});
