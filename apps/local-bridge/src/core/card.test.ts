import { describe, expect, it } from 'vitest';
import type { CommandResult, EmployeeSession } from './bridge.js';
import { CardCoordinator } from './card.js';
import { CloudError, type CardAttempt, type CardCloudApi, type CardPaymentBody } from '../sync/cloud-client.js';
import { ANNA, CHEF, DEV_A, PINS, T1, U, assertionFor, beerLine, burgerLine, envelope, harness, type Harness } from '../test/fixtures.js';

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

/** Nachbildung der Cloud-Kartenroute: zählt Aufrufe, Antworten frei steuerbar */
class FakeCardCloud implements CardCloudApi {
  attempts = new Map<string, CardAttempt>();
  calls: string[] = [];
  /** nächste Antwort von cardPayment geht verloren (Gerät erhält keine Antwort, Szenario 4) */
  loseNext = false;
  failWith: CloudError | null = null;
  async cardPayment(body: CardPaymentBody): Promise<CardAttempt> {
    this.calls.push(`pay:${body.paymentId}`);
    if (this.failWith) throw this.failWith;
    const existing = this.attempts.get(body.paymentId);
    const a = existing ?? this.attempt(body.paymentId, body.amountCents, 'PENDING');
    this.attempts.set(body.paymentId, a);
    if (this.loseNext) {
      this.loseNext = false;
      throw new Error('socket hang up');
    }
    return a;
  }
  async cardStatus(id: string): Promise<CardAttempt> {
    this.calls.push(`status:${id}`);
    const a = this.attempts.get(id);
    if (!a) throw new CloudError(404, 'PAYMENT_ATTEMPT_NOT_FOUND');
    return a;
  }
  async cardCancel(id: string): Promise<CardAttempt> {
    this.calls.push(`cancel:${id}`);
    const a = this.attempts.get(id);
    if (!a) throw new CloudError(404, 'PAYMENT_ATTEMPT_NOT_FOUND');
    const c = { ...a, status: 'CANCELLED' as const, failureCode: 'CANCELLED' };
    this.attempts.set(id, c);
    return c;
  }
  async cardRefund(parent: string, body: { refundId: string; creditNoteId: string; amountCents: number }): Promise<CardAttempt> {
    this.calls.push(`refund:${parent}:${body.refundId}`);
    const a = this.attempts.get(body.refundId) ?? { ...this.attempt(body.refundId, body.amountCents, 'SUCCEEDED'), kind: 'REFUND' as const, parentPaymentId: parent };
    this.attempts.set(body.refundId, a);
    return a;
  }
  settle(id: string, status: CardAttempt['status'], tipCents = 0) {
    const a = this.attempts.get(id)!;
    this.attempts.set(id, { ...a, status, tipCents, terminalReference: status === 'SUCCEEDED' ? 'AUTH-123' : null, failureCode: status === 'FAILED' ? 'DECLINED' : null });
  }
  private attempt(id: string, amountCents: number, status: CardAttempt['status']): CardAttempt {
    return { paymentId: id, kind: 'PAYMENT', parentPaymentId: null, status, amountCents, tipCents: 0, providerPaymentId: `sim_${id.slice(-8)}`, terminalReference: null, failureCode: null, updatedAt: '2026-12-21T11:00:00.000Z' };
  }
}

let n = 0;
async function setup(o: { cloud?: FakeCardCloud } = {}) {
  const h = await harness();
  const cloud = o.cloud ?? new FakeCardCloud();
  const log: Record<string, unknown>[] = [];
  const card = new CardCoordinator({ bridge: h.bridge, cloud, log: (e) => log.push(e) });
  const chef = await login(h, CHEF);
  accepted(await h.bridge.submitCommand(chef, envelope({ type: 'cash.open', cashSessionId: U(7700), openingFloatCents: 10_000 }, { actorId: CHEF })));
  const s = await login(h);
  online(h);
  const k = ++n * 10;
  const orderId = U(7000 + k);
  const billId = U(7003 + k);
  accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.open', orderId, serviceType: 'TABLE', tableIds: [T1], guestCount: 2, customerName: null, pickupAt: null })));
  accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.addLine', orderId, line: burgerLine(U(7001 + k)) })));
  accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.addLine', orderId, line: beerLine(U(7002 + k)) })));
  accepted(await h.bridge.submitCommand(s, envelope({ type: 'bill.open', orderId, billId, split: { kind: 'ALL' } })));
  const pay = (paymentId: string, amountCents = 2_750) => h.bridge.submitCommand(s, envelope({ type: 'payment.card.start', billId, paymentId, amountCents, tipCents: 0 }));
  const issue = () => h.bridge.submitCommand(s, envelope({ type: 'bill.issue', billId, invoiceId: U(7005 + k), customer: null }));
  const payment = (id: string) => h.bridge.state.register!.bills[billId]!.payments.find((p) => p.paymentId === id);
  return { h, s, chef, cloud, card, log, orderId, billId, pay, issue, payment, invoiceId: U(7005 + k) };
}

describe('[TST-060] [PAY-001] [PAY-007] [PAY-015] [PAY-021] Kartenzahlung an der Bridge', () => {
  it('[PAY-001] Erfolg: Start → Terminal wartet → bestätigt → Beleg mit Trinkgeld und Terminalreferenz', async () => {
    const t = await setup();
    accepted(await t.pay(U(7900)));
    expect(t.payment(U(7900))).toMatchObject({ method: 'CARD', status: 'CREATED', terminalId: 'SIM-TERM-1' });
    // offener Kartenvorgang blockiert den Beleg
    expect((await t.issue()).status).toBe('rejected');
    await t.card.tick();
    expect(t.payment(U(7900))!.status).toBe('PENDING');
    t.cloud.settle(U(7900), 'SUCCEEDED', 250);
    await t.card.tick();
    expect(t.payment(U(7900))).toMatchObject({ status: 'SUCCEEDED', tipCents: 250, reference: 'AUTH-123' });
    accepted(await t.issue());
    expect(t.cloud.calls.filter((c) => c.startsWith('pay:'))).toHaveLength(1);
  });

  it('[TST-020] Doppeltipp auf „Bezahlen“: zweiter Start derselben ID abgewiesen, zweite ID solange eine läuft auch', async () => {
    const t = await setup();
    accepted(await t.pay(U(7901)));
    const again = await t.pay(U(7901));
    expect(again.status).toBe('rejected');
    const other = await t.pay(U(7902));
    expect(other).toMatchObject({ status: 'rejected', error: { details: { paymentId: U(7901), status: 'CREATED' } } });
    await Promise.all([t.card.tick(), t.card.tick()]);
    expect(t.cloud.calls.filter((c) => c.startsWith('pay:'))).toEqual([`pay:${U(7901)}`]);
  });

  it('[TST-021] Anbieter antwortet verspätet: Zahlung bleibt „wartet“, kein zweiter Auftrag, nur Nachfragen', async () => {
    const t = await setup();
    accepted(await t.pay(U(7903)));
    for (let i = 0; i < 5; i++) await t.card.tick();
    expect(t.payment(U(7903))!.status).toBe('PENDING');
    expect(t.cloud.calls.filter((c) => c.startsWith('pay:'))).toHaveLength(1);
    expect(t.cloud.calls.filter((c) => c.startsWith('status:'))).toHaveLength(4);
  });

  it('[TST-022] Zahlung erfolgreich, Antwort verloren: „unklar“, Nachfrage klärt, keine Doppelbelastung', async () => {
    const t = await setup();
    t.cloud.loseNext = true;
    accepted(await t.pay(U(7904)));
    await t.card.tick();
    expect(t.payment(U(7904))).toMatchObject({ status: 'UNKNOWN' });
    t.cloud.settle(U(7904), 'SUCCEEDED');
    await t.card.tick();
    expect(t.payment(U(7904))!.status).toBe('SUCCEEDED');
    expect(t.cloud.calls.filter((c) => c.startsWith('pay:'))).toHaveLength(1);
    accepted(await t.issue());
  });

  it('[PAY-007] „unklar“ und nie bei der Cloud angekommen: dieselbe ID wird erneut gesendet', async () => {
    const t = await setup();
    t.cloud.failWith = new CloudError(503, 'UNAVAILABLE');
    accepted(await t.pay(U(7905)));
    await t.card.tick();
    expect(t.payment(U(7905))!.status).toBe('UNKNOWN');
    t.cloud.failWith = null;
    t.cloud.attempts.clear();
    await t.card.tick();
    expect(t.cloud.calls.slice(-2)).toEqual([`status:${U(7905)}`, `pay:${U(7905)}`]);
    expect(t.payment(U(7905))!.status).toBe('PENDING');
  });

  it('[PAY-001] fachliche Ablehnung der Cloud (kein Anbieter): definitiv gescheitert, andere Zahlart möglich', async () => {
    const t = await setup();
    t.cloud.failWith = new CloudError(409, 'PAYMENT_PROVIDER_NOT_CONFIGURED');
    accepted(await t.pay(U(7906)));
    await t.card.tick();
    expect(t.payment(U(7906))).toMatchObject({ status: 'FAILED' });
    accepted(await t.pay(U(7907)));
  });

  it('[PAY-021] Ablehnung am Terminal wird angezeigt, danach neuer Versuch', async () => {
    const t = await setup();
    accepted(await t.pay(U(7908)));
    await t.card.tick();
    t.cloud.settle(U(7908), 'FAILED');
    await t.card.tick();
    expect(t.payment(U(7908))).toMatchObject({ status: 'FAILED' });
    accepted(await t.pay(U(7909)));
  });

  it('[PAY-015] ohne Cloud keine Kartenzahlung; offene Vorgänge warten bis zur Rückkehr', async () => {
    const t = await setup();
    online(t.h, false);
    expect(await t.pay(U(7910))).toMatchObject({ status: 'rejected', error: { code: 'PAYMENT_OFFLINE' } });
    online(t.h);
    accepted(await t.pay(U(7911)));
    online(t.h, false);
    await t.card.tick();
    expect(t.cloud.calls).toEqual([]);
    online(t.h);
    await t.card.tick();
    expect(t.payment(U(7911))!.status).toBe('PENDING');
  });

  it('[SEC-001] Gerät darf keinen Kartenstatus senden', async () => {
    const t = await setup();
    accepted(await t.pay(U(7912)));
    const r = await t.h.bridge.submitCommand(t.s, envelope({ type: 'payment.card.status', paymentId: U(7912) }));
    expect(r).toMatchObject({ status: 'rejected', error: { code: 'COMMAND_NOT_ALLOWED' } });
    expect(t.payment(U(7912))!.status).toBe('CREATED');
  });

  it('[PAY-021] Abbruch durch Personal; ohne Recht verboten', async () => {
    const t = await setup();
    accepted(await t.pay(U(7913)));
    await t.card.tick();
    await t.card.cancel(ANNA, U(7913));
    expect(t.payment(U(7913))!.status).toBe('CANCELLED');
    await expect(t.card.cancel('00000000-0000-4000-8000-00000000dead', U(7913))).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('[OFF-017] Neustart der Bridge verliert keinen offenen Kartenvorgang', async () => {
    const t = await setup();
    accepted(await t.pay(U(7914)));
    await t.card.tick();
    const bridge = t.h.reopen();
    bridge.applyMasterData(t.h.md);
    bridge.setCloudStatus({ online: true, lastContactAt: null, cloudAckedSeq: 0, diverged: null });
    const again = new CardCoordinator({ bridge, cloud: t.cloud });
    t.cloud.settle(U(7914), 'SUCCEEDED');
    await again.tick();
    expect(bridge.state.register!.bills[t.billId]!.payments.find((p) => p.paymentId === U(7914))!.status).toBe('SUCCEEDED');
    expect(t.cloud.calls.filter((c) => c.startsWith('pay:'))).toHaveLength(1);
  });

  it('[PAY-009] Kartenerstattung mit der Gutschrift, endgültig erst nach Bestätigung', async () => {
    const t = await setup();
    accepted(await t.pay(U(7915)));
    await t.card.tick();
    t.cloud.settle(U(7915), 'SUCCEEDED');
    await t.card.tick();
    accepted(await t.issue());
    const credit = await t.h.bridge.submitCommand(t.chef, envelope({ type: 'invoice.credit', originalInvoiceId: t.invoiceId, invoiceId: U(7916), selection: { kind: 'AMOUNT', amountCents: 1_000 }, reason: 'Reklamation', refund: { paymentId: U(7917), method: 'CARD', originalPaymentId: U(7915) } }, { actorId: CHEF }));
    accepted(credit);
    expect(t.h.bridge.state.register!.cardRefunds![U(7917)]).toMatchObject({ status: 'CREATED', amountCents: 1_000 });
    await t.card.tick();
    expect(t.cloud.calls).toContain(`refund:${U(7915)}:${U(7917)}`);
    expect(t.h.bridge.state.register!.cardRefunds![U(7917)]!.status).toBe('SUCCEEDED');
    expect(t.payment(U(7915))).toMatchObject({ refundedCents: 1_000 });
  });
});
