import { describe, expect, it } from 'vitest';
import type { CommandResult, EmployeeSession } from './bridge.js';
import { DepositCoordinator } from './deposit.js';
import { CloudError, type DepositApplication, type DepositCloudApi, type DepositLookup } from '../sync/cloud-client.js';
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

const REF = 'AZ-K7QZ-2B4D';

/** Nachbildung der Cloud-Anzahlungsroute: Guthaben je Referenz, idempotent über die Zahlungs-ID */
class FakeDepositCloud implements DepositCloudApi {
  balance = 5_000;
  readonly booked = new Map<string, { amountCents: number; reversed: boolean }>();
  calls: string[] = [];
  failNext: 'network' | null = null;
  failReverse = false;
  async depositLookup(reference: string): Promise<DepositLookup> {
    if (reference !== REF) throw new CloudError(404, 'DEPOSIT_NOT_FOUND');
    return { depositId: U(9400), reference: REF, guestName: 'Gast Beispiel', status: 'OPEN', balanceCents: this.balance };
  }
  async depositApply(b: { paymentId: string; reference: string; amountCents: number }): Promise<DepositApplication> {
    this.calls.push(`apply:${b.paymentId}`);
    if (b.reference !== REF) throw new CloudError(404, 'DEPOSIT_NOT_FOUND');
    if (!this.booked.has(b.paymentId)) {
      if (b.amountCents > this.balance) throw new CloudError(409, 'DEPOSIT_INSUFFICIENT');
      this.balance -= b.amountCents;
      this.booked.set(b.paymentId, { amountCents: b.amountCents, reversed: false });
    }
    if (this.failNext === 'network') {
      this.failNext = null;
      throw new TypeError('fetch failed');
    }
    return this.dto(b.paymentId);
  }
  async depositReverse(paymentId: string): Promise<DepositApplication> {
    this.calls.push(`reverse:${paymentId}`);
    if (this.failReverse) throw new TypeError('fetch failed');
    const e = this.booked.get(paymentId);
    if (!e) throw new CloudError(404, 'DEPOSIT_APPLICATION_NOT_FOUND');
    if (!e.reversed) {
      e.reversed = true;
      this.balance += e.amountCents;
    }
    return this.dto(paymentId);
  }
  private dto(paymentId: string): DepositApplication {
    const e = this.booked.get(paymentId)!;
    return { paymentId, depositId: U(9400), reference: REF, amountCents: e.amountCents, balanceAfterCents: this.balance, reversed: e.reversed };
  }
}

let n = 0;
async function setup() {
  const h = await harness();
  const cloud = new FakeDepositCloud();
  const d = new DepositCoordinator({ bridge: h.bridge, cloud });
  const chef = await login(h, CHEF);
  accepted(await h.bridge.submitCommand(chef, envelope({ type: 'cash.open', cashSessionId: U(8700), openingFloatCents: 10_000 }, { actorId: CHEF })));
  const s = await login(h);
  online(h);
  const k = ++n * 10;
  const orderId = U(8500 + k);
  const billId = U(8503 + k);
  accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.open', orderId, serviceType: 'TABLE', tableIds: [T1], guestCount: 2, customerName: null, pickupAt: null })));
  accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.addLine', orderId, line: burgerLine(U(8501 + k)) })));
  accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.addLine', orderId, line: beerLine(U(8502 + k)) })));
  accepted(await h.bridge.submitCommand(s, envelope({ type: 'bill.open', orderId, billId, split: { kind: 'ALL' } })));
  const apply = (paymentId: string, amountCents: number, reference = REF) => d.apply(s, { billId, paymentId, reference, amountCents });
  const payment = (id: string) => h.bridge.state.register!.bills[billId]!.payments.find((p) => p.paymentId === id);
  const issue = () => h.bridge.submitCommand(s, envelope({ type: 'bill.issue', billId, invoiceId: U(8505 + k), customer: null }));
  return { h, s, chef, cloud, d, billId, apply, payment, issue };
}

describe('[TST-062] [DEP-005] Anzahlung an der Bridge', () => {
  it('[DEP-005] Nachschlagen zeigt den Namen; Teilverrechnung, Rest bar, Beleg mit Zahlungsart DEPOSIT', async () => {
    const t = await setup();
    expect(await t.d.lookup(t.s, REF)).toMatchObject({ guestName: 'Gast Beispiel', balanceCents: 5_000 });
    const r = await t.apply(U(8900), 2_000);
    expect(r).toMatchObject({ status: 'SUCCEEDED', amountCents: 2_000, reference: REF, balanceAfterCents: 3_000 });
    expect(t.payment(U(8900))).toMatchObject({ method: 'DEPOSIT', status: 'SUCCEEDED', depositId: U(9400), reference: REF });
    accepted(await t.h.bridge.submitCommand(t.s, envelope({ type: 'payment.add', billId: t.billId, paymentId: U(8901), method: 'CASH', amountCents: 750, givenCents: 1_000, tipCents: 0, reference: null })));
    accepted(await t.issue());
    expect(JSON.stringify(t.h.bridge.journalRowsAfter(0, 1_000))).toContain('payment.deposit');
  });

  it('[TST-026] Antwort verloren: erneuter Tipp mit derselben ID bucht nicht doppelt', async () => {
    const t = await setup();
    t.cloud.failNext = 'network';
    await expect(t.apply(U(8910), 1_000)).rejects.toMatchObject({ status: 502, code: 'DEPOSIT_UNAVAILABLE' });
    expect(t.payment(U(8910))).toBeUndefined();
    await t.apply(U(8910), 1_000);
    expect(t.cloud.balance).toBe(4_000);
    expect(await t.apply(U(8910), 1_000)).toMatchObject({ status: 'SUCCEEDED', amountCents: 1_000 });
    await expect(t.apply(U(8910), 999)).rejects.toMatchObject({ code: 'PAYMENT_EXISTS' });
  });

  it('ohne Internet keine Verrechnung; unbekannte Referenz und Betrag über dem offenen Rest abgewiesen', async () => {
    const t = await setup();
    await expect(t.apply(U(8920), 3_000)).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(t.apply(U(8920), 100, 'AZ-2222-2222')).rejects.toMatchObject({ status: 404, code: 'DEPOSIT_NOT_FOUND' });
    online(t.h, false);
    await expect(t.apply(U(8920), 100)).rejects.toMatchObject({ status: 503, code: 'DEPOSIT_OFFLINE' });
    await expect(t.d.lookup(t.s, REF)).rejects.toMatchObject({ status: 503 });
    expect(t.cloud.booked.size).toBe(0);
  });

  it('[DEP-008] Storno vor Ausstellung bucht zurück, auch nach Ausfall der Cloud', async () => {
    const t = await setup();
    await t.apply(U(8930), 2_750);
    online(t.h, false);
    accepted(await t.h.bridge.submitCommand(t.chef, envelope({ type: 'payment.void', paymentId: U(8930), reason: 'falsche Anzahlung' }, { actorId: CHEF })));
    expect(t.payment(U(8930))).toMatchObject({ status: 'CANCELLED', depositReversal: 'PENDING' });
    await t.d.tick();
    expect(t.cloud.balance).toBe(2_250);
    online(t.h);
    t.cloud.failReverse = true;
    await t.d.tick();
    expect(t.payment(U(8930))!.depositReversal).toBe('PENDING');
    t.cloud.failReverse = false;
    await t.d.tick();
    expect(t.cloud.balance).toBe(5_000);
    expect(t.payment(U(8930))!.depositReversal).toBe('DONE');
  });

  it('gebucht, aber von der Kasse abgelehnt: Ausgleich in der Cloud, übersteht einen Neustart', async () => {
    const t = await setup();
    const original = t.cloud.depositApply.bind(t.cloud);
    t.cloud.depositApply = async (b) => {
      const r = await original(b);
      accepted(await t.h.bridge.submitCommand(t.s, envelope({ type: 'payment.add', billId: t.billId, paymentId: U(8941), method: 'CASH', amountCents: 2_750, givenCents: 3_000, tipCents: 0, reference: null })));
      return r;
    };
    t.cloud.failReverse = true;
    await expect(t.apply(U(8940), 1_000)).rejects.toMatchObject({ status: 409 });
    expect(t.d.compensations()).toEqual([U(8940)]);
    t.cloud.failReverse = false;
    const restarted = new DepositCoordinator({ bridge: t.h.bridge, cloud: t.cloud });
    await restarted.tick();
    expect(t.cloud.balance).toBe(5_000);
    expect(restarted.compensations()).toEqual([]);
  });

  it('[PERM-001] ohne Recht payment.create keine Verrechnung; Systembefehl vom Tablet abgewiesen', async () => {
    const t = await setup();
    const karl = await login(t.h, KARL);
    await expect(t.d.apply(karl, { billId: t.billId, paymentId: U(8951), reference: REF, amountCents: 100 })).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    expect(t.cloud.calls).toEqual([]);
    const r = await t.h.bridge.submitCommand(t.s, envelope({ type: 'payment.deposit', billId: t.billId, paymentId: U(8950), amountCents: 100 }));
    expect(r).toMatchObject({ status: 'rejected', error: { code: 'COMMAND_NOT_ALLOWED' } });
  });
});
