import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { businessDate } from '@boho/domain';
import { SimulatedPaymentProvider } from '@boho/integrations';
import { createTestDevice } from '@boho/test-utils';
import { providerRegistry } from './modules/payments/providers.js';
import { Client, createHarness, type Harness } from './test/harness.js';

/**
 * Modul 3.5 – Kartenzahlung über die Cloud (TST-060, TST-023): idempotenter Start, Nachfrage nach
 * verlorener Antwort, Abbruch, Erstattung, Webhooks (Signatur, Duplikat, Reihenfolge), Tagesabgleich,
 * Anbieter nicht eingerichtet, Mandantentrennung und Kartennummernfilter.
 */
let h: Harness;
let owner: Client;
let bridge: Client;
let isoBridge: Client;
let strayPaymentId = '';
const sim = new SimulatedPaymentProvider({ webhookSecret: 'nur-fuer-tests-webhook-0001', testAmountRules: true, terminalApproveAfterMs: 3_600_000 });

const A = () => h.seed.tenants['demo-bistro']!;
const ISO = () => h.seed.tenants['demo-isolation']!;

async function pairBridge(o: Client, locationId: string) {
  const code = await o.post('/devices/pairing-codes', { locationId, type: 'BRIDGE', name: 'Bridge Karte' });
  const dev = createTestDevice();
  const p = await h.client().post('/devices/pair', { code: code.body.code, publicKeyPem: dev.publicKeyPem, appVersion: '0.3.0' });
  const deviceId = p.body.deviceId as string;
  const t = await h.client().post('/devices/token', { deviceId, assertion: await dev.assertion(deviceId) });
  const client = h.client();
  client.bearer = t.body.accessToken;
  return client;
}

const start = (c: Client, o: { paymentId?: string; billId?: string; amountCents?: number; tipCents?: number } = {}) =>
  c.post('/sync/payments/card', { paymentId: o.paymentId ?? randomUUID(), billId: o.billId ?? randomUUID(), orderNumber: 7, amountCents: o.amountCents ?? 2_750, tipCents: o.tipCents ?? 0, terminalId: 'SIM-TERM-1' });
const webhook = (tenantId: string, raw: string, signature: string | null) => {
  const c = h.client();
  return c.agent
    .post(`/api/v1/payments/webhooks/simulator/${tenantId}`)
    .set('content-type', 'application/json')
    .set('x-forwarded-for', c.ip)
    .set(signature ? { 'x-boho-signature': signature } : {})
    .send(raw);
};
const today = () => businessDate(new Date(), 'Europe/Luxembourg', '04:00');

beforeAll(async () => {
  h = await createHarness('boho_test_api_payments', { paymentProviders: providerRegistry({ SIMULATOR: sim }) });
  owner = await h.login('owner@demo-bistro.example.com');
  bridge = await pairBridge(owner, A().locationId);
  const isoOwner = await h.login('owner@demo-isolation.example.com');
  isoBridge = await pairBridge(isoOwner, ISO().locationId);
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  await h.resetRateLimits();
});

describe('[TST-060] [PAY-002] [PAY-006] [PAY-007] Kartenzahlung über die Cloud', () => {
  it('[PAY-006] Start ist idempotent: gleiche ID ⇒ gleiche Zahlung, abweichende Daten ⇒ 409', async () => {
    const paymentId = randomUUID();
    const billId = randomUUID();
    const a = await start(bridge, { paymentId, billId });
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ paymentId, kind: 'PAYMENT', status: 'PENDING', amountCents: 2_750, providerPaymentId: expect.stringMatching(/^sim_/) });
    const b = await start(bridge, { paymentId, billId });
    expect(b.body.providerPaymentId).toBe(a.body.providerPaymentId);
    expect((await start(bridge, { paymentId, billId, amountCents: 100 })).body.error.code).toBe('PAYMENT_ATTEMPT_MISMATCH');
    const audit = await h.db.owner.auditLog.findMany({ where: { resourceId: paymentId, action: 'payment.card.requested' } });
    expect(audit).toHaveLength(1);
  });

  it('[PAY-007] [TST-022] Antwort des Anbieters verloren: „unklar“, Nachfrage findet dieselbe Zahlung', async () => {
    const paymentId = randomUUID();
    const a = await start(bridge, { paymentId, amountCents: 1_014 }); // x,14 €: Antwort geht einmal verloren
    expect(a.body).toMatchObject({ status: 'UNKNOWN', providerPaymentId: null });
    const s = await bridge.get(`/sync/payments/card/${paymentId}`);
    expect(s.body).toMatchObject({ status: 'PENDING', providerPaymentId: expect.stringMatching(/^sim_/) });
    sim.completeTerminal(s.body.providerPaymentId);
    const done = await bridge.get(`/sync/payments/card/${paymentId}`);
    expect(done.body).toMatchObject({ status: 'SUCCEEDED', terminalReference: expect.stringMatching(/^SIM-/) });
    const txs = await sim.listTransactions(new Date(Date.now() - 60_000), new Date(Date.now() + 60_000));
    expect(txs.filter((t) => t.idempotencyKey === paymentId)).toHaveLength(1);
  });

  it('[PAY-001] Ablehnung am Terminal, Abbruch, und zu später Abbruch nach Zahlung', async () => {
    const declined = await start(bridge, { amountCents: 1_013 });
    sim.completeTerminal(declined.body.providerPaymentId, 'FAILED');
    expect((await bridge.get(`/sync/payments/card/${declined.body.paymentId}`)).body).toMatchObject({ status: 'FAILED', failureCode: 'DECLINED' });

    const hang = await start(bridge, { amountCents: 1_015 });
    expect((await bridge.post(`/sync/payments/card/${hang.body.paymentId}/cancel`)).body).toMatchObject({ status: 'CANCELLED' });

    const paid = await start(bridge);
    sim.completeTerminal(paid.body.providerPaymentId);
    expect((await bridge.post(`/sync/payments/card/${paid.body.paymentId}/cancel`)).body).toMatchObject({ status: 'SUCCEEDED' });
  });

  it('[PAY-011] Erstattung auf die Karte: idempotent, nie mehr als bezahlt', async () => {
    const paid = await start(bridge, { amountCents: 4_000 });
    sim.completeTerminal(paid.body.providerPaymentId);
    await bridge.get(`/sync/payments/card/${paid.body.paymentId}`);
    const refundId = randomUUID();
    const body = { refundId, creditNoteId: randomUUID(), amountCents: 1_500 };
    const r = await bridge.post(`/sync/payments/card/${paid.body.paymentId}/refunds`, body);
    expect(r.body).toMatchObject({ paymentId: refundId, kind: 'REFUND', parentPaymentId: paid.body.paymentId, status: 'SUCCEEDED', amountCents: 1_500 });
    expect((await bridge.post(`/sync/payments/card/${paid.body.paymentId}/refunds`, body)).body.status).toBe('SUCCEEDED');
    expect((await bridge.get(`/sync/payments/card/${paid.body.paymentId}`)).body.status).toBe('PARTIALLY_REFUNDED');
    const tooMuch = await bridge.post(`/sync/payments/card/${paid.body.paymentId}/refunds`, { refundId: randomUUID(), creditNoteId: randomUUID(), amountCents: 3_000 });
    expect(tooMuch.body.status).toBe('FAILED');
    expect((await bridge.post(`/sync/payments/card/${paid.body.paymentId}/refunds`, { ...body, amountCents: 1 })).body.error.code).toBe('PAYMENT_ATTEMPT_MISMATCH');
  });
});

describe('[TST-023] [PAY-008] [SEC-015] Webhooks des Anbieters', () => {
  it('ungültige oder fehlende Signatur ⇒ 401, nichts gespeichert', async () => {
    const paid = await start(bridge);
    const w = sim.buildWebhook(paid.body.providerPaymentId);
    expect((await webhook(A().tenantId, w.rawBody, null)).status).toBe(401);
    expect((await webhook(A().tenantId, w.rawBody, 'a'.repeat(64))).body.error.code).toBe('WEBHOOK_SIGNATURE_INVALID');
    expect(await h.db.owner.paymentWebhookEvent.count({ where: { eventId: w.event.eventId } })).toBe(0);
  });

  it('[TST-023] dasselbe Ereignis zweimal und vertauschte Reihenfolge: einmal angewendet, alter Stand ignoriert', async () => {
    const paid = await start(bridge);
    const early = sim.buildWebhook(paid.body.providerPaymentId); // PENDING
    sim.completeTerminal(paid.body.providerPaymentId);
    await sim.getPaymentStatus(paid.body.providerPaymentId);
    const late = sim.buildWebhook(paid.body.providerPaymentId); // CAPTURED
    const first = await webhook(A().tenantId, late.rawBody, late.signature);
    expect(first.body).toEqual({ received: true, duplicate: false });
    expect((await webhook(A().tenantId, late.rawBody, late.signature)).body).toEqual({ received: true, duplicate: true });
    expect((await webhook(A().tenantId, early.rawBody, early.signature)).body).toEqual({ received: true, duplicate: false });
    const a = await h.db.owner.cardPaymentAttempt.findUniqueOrThrow({ where: { id: paid.body.paymentId } });
    expect(a.status).toBe('SUCCEEDED');
    const events = await h.db.owner.paymentWebhookEvent.findMany({ where: { providerPaymentId: paid.body.providerPaymentId }, orderBy: { sequence: 'asc' } });
    expect(events.map((e) => e.outcome)).toEqual(['IGNORED', 'APPLIED']);
    const statusAudit = await h.db.owner.auditLog.findMany({ where: { resourceId: paid.body.paymentId, action: 'payment.card.status' } });
    expect(statusAudit.filter((x) => (x.after as { status?: string }).status === 'SUCCEEDED')).toHaveLength(1);
  });

  it('[TEN-001] Webhook an einen fremden Mandanten findet die Zahlung nicht', async () => {
    const paid = await start(bridge);
    sim.completeTerminal(paid.body.providerPaymentId);
    await sim.getPaymentStatus(paid.body.providerPaymentId);
    const w = sim.buildWebhook(paid.body.providerPaymentId);
    await webhook(ISO().tenantId, w.rawBody, w.signature).expect(200);
    strayPaymentId = paid.body.paymentId;
    const ev = await h.db.owner.paymentWebhookEvent.findFirstOrThrow({ where: { eventId: w.event.eventId } });
    expect(ev).toMatchObject({ tenantId: ISO().tenantId, outcome: 'UNKNOWN_PAYMENT' });
    expect((await h.db.owner.cardPaymentAttempt.findUniqueOrThrow({ where: { id: paid.body.paymentId } })).status).toBe('PENDING');
  });
});

describe('[PAY-012] [PAY-016] [PAY-023] Abgleich, Einrichtung, Trennung', () => {
  it('[PAY-012] Tagesabgleich: bezahlte Zahlungen stimmen mit dem Anbieter überein', async () => {
    const r = await owner.get(`/payments/reconciliation?locationId=${A().locationId}&date=${today()}`);
    expect(r.status).toBe(200);
    // die Zahlung, deren Webhook beim falschen Mandanten landete, ist beim Anbieter bezahlt, bei uns noch offen
    expect(r.body).toMatchObject({ provider: 'SIMULATOR', ok: false });
    expect(r.body.rows.filter((x: { issue: string }) => x.issue !== 'OK')).toEqual([expect.objectContaining({ paymentId: strayPaymentId, issue: 'STATUS_MISMATCH', bohoStatus: 'PENDING', providerStatus: 'SUCCEEDED' })]);
    // Nachfrage der Bridge klärt den Stand, danach stimmt der Abgleich
    await bridge.get(`/sync/payments/card/${strayPaymentId}`);
    const again = await owner.get(`/payments/reconciliation?locationId=${A().locationId}&date=${today()}`);
    expect(again.body.ok).toBe(true);
    expect(again.body.totals.bohoCardCents).toBe(again.body.totals.providerCents);
    expect(again.body.rows.length).toBeGreaterThan(0);
  });

  it('[PERM-001] Abgleich nur mit report.financial.view', async () => {
    const host = await h.login('host@demo-bistro.example.com');
    expect((await host.get(`/payments/reconciliation?locationId=${A().locationId}&date=${today()}`)).status).toBe(403);
  });

  it('[PAY-023] Mandant ohne Anbieter: Kartenzahlung definitiv abgelehnt', async () => {
    const r = await start(isoBridge);
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('PAYMENT_PROVIDER_NOT_CONFIGURED');
  });

  it('[TEN-001] fremde Bridge sieht keine Zahlung des anderen Mandanten', async () => {
    const paid = await start(bridge);
    expect((await isoBridge.get(`/sync/payments/card/${paid.body.paymentId}`)).status).toBe(404);
    expect((await isoBridge.post(`/sync/payments/card/${paid.body.paymentId}/cancel`)).status).toBe(404);
  });

  it('[AUTH-001] ohne Gerätetoken keine Kartenroute; Benutzer-Sitzung genügt nicht', async () => {
    expect((await h.client().post('/sync/payments/card', {})).status).toBe(401);
    expect((await start(owner)).status).toBe(403);
  });
});

describe('[PAY-002] [SEC-012] Kartennummernfilter', () => {
  it('Kartennummer im Body ⇒ 400 ohne Echo, Audit ohne Nummer', async () => {
    const pan = '4111111111111111';
    const r = await bridge.post('/sync/payments/card', { paymentId: randomUUID(), billId: randomUUID(), orderNumber: 7, amountCents: 100, tipCents: 0, terminalId: pan });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatchObject({ code: 'CARD_DATA_REJECTED', details: [{ path: 'body.terminalId', code: 'card_data' }] });
    expect(JSON.stringify(r.body)).not.toContain(pan);
    const audit = await h.db.owner.auditLog.findFirstOrThrow({ where: { action: 'security.card_data_rejected', tenantId: A().tenantId }, orderBy: { occurredAt: 'desc' } });
    expect(JSON.stringify({ before: audit.before, after: audit.after, reason: audit.reason })).not.toContain(pan);
    const cvv = await owner.post('/finance/registers', { locationId: A().locationId, name: 'X', cvv: '123' });
    expect(cvv.body.error.code).toBe('CARD_DATA_REJECTED');
  });
});
