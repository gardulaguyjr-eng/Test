import { describe, expect, it } from 'vitest';
import {
  InMemoryNotificationProvider,
  NoopFiscalAdapter,
  PaymentError,
  redactProviderPayload,
  SimulatedPaymentProvider,
  toPaymentStatus,
  TestCaptchaVerifier,
  TestFileScanner,
} from './index.js';

const base = { currency: 'EUR' as const, reference: 'T-1' };

describe('[PAY-002] Zahlungsanbieter-Simulator', () => {
  it('[PAY-002] [PAY-003] gleiche Idempotenz-ID erzeugt keine zweite Zahlung', async () => {
    const p = new SimulatedPaymentProvider();
    const a = await p.createPayment({ ...base, idempotencyKey: 'k1', amountCents: 1250 });
    const b = await p.createPayment({ ...base, idempotencyKey: 'k1', amountCents: 1250 });
    expect(b.providerPaymentId).toBe(a.providerPaymentId);
    expect(a.status).toBe('CAPTURED');
  });

  it('[PAY-002] [PAY-003] Vorautorisierung, Teil-Capture, Teil- und Restrückerstattung', async () => {
    const p = new SimulatedPaymentProvider();
    const auth = await p.createPreauthorization({ ...base, idempotencyKey: 'k2', amountCents: 5000 });
    expect(auth.status).toBe('AUTHORIZED');
    const cap = await p.capturePayment(auth.providerPaymentId, 4000);
    expect(cap).toMatchObject({ status: 'CAPTURED', amountCents: 4000 });
    expect((await p.refundPayment(cap.providerPaymentId, 1000, 'r1')).payment.status).toBe('PARTIALLY_REFUNDED');
    const again = await p.refundPayment(cap.providerPaymentId, 1000, 'r1');
    expect(again.payment.refundedCents).toBe(1000);
    expect(again.status).toBe('SUCCEEDED');
    await expect(p.refundPayment(cap.providerPaymentId, 3001, 'r2')).rejects.toBeInstanceOf(PaymentError);
    expect((await p.refundPayment(cap.providerPaymentId, 3000, 'r3')).payment.status).toBe('REFUNDED');
  });

  it('[PAY-003] ungültige Beträge und Ablehnungen', async () => {
    const p = new SimulatedPaymentProvider({ declineAmounts: [666] });
    await expect(p.createPayment({ ...base, idempotencyKey: 'x', amountCents: 12.5 })).rejects.toThrow('INVALID_AMOUNT');
    expect((await p.createPayment({ ...base, idempotencyKey: 'y', amountCents: 666 })).status).toBe('FAILED');
    const auth = await p.createPreauthorization({ ...base, idempotencyKey: 'z', amountCents: 100 });
    expect((await p.releasePreauthorization(auth.providerPaymentId)).status).toBe('CANCELLED');
    await expect(p.capturePayment(auth.providerPaymentId)).rejects.toThrow('INVALID_STATE');
  });

  it('[PAY-003] verlorene Antwort: Wiederholung mit gleichem Schlüssel liefert die bereits ausgeführte Zahlung', async () => {
    const p = new SimulatedPaymentProvider({ loseResponseOnce: true });
    await expect(p.createPayment({ ...base, idempotencyKey: 'lost', amountCents: 900 })).rejects.toThrow('TIMEOUT');
    const retry = await p.createPayment({ ...base, idempotencyKey: 'lost', amountCents: 900 });
    expect(retry.status).toBe('CAPTURED');
  });

  it('[PAY-003] Verzögerung wird simuliert', async () => {
    const p = new SimulatedPaymentProvider({ delayMs: 50 });
    const t0 = Date.now();
    await p.createPayment({ ...base, idempotencyKey: 'slow', amountCents: 100 });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(45);
  });

  it('[PAY-002] [PAY-003] Webhooks: Signatur, Duplikat und Reihenfolge erkennbar', async () => {
    const p = new SimulatedPaymentProvider();
    const auth = await p.createPreauthorization({ ...base, idempotencyKey: 'w', amountCents: 300 });
    const first = p.buildWebhook(auth.providerPaymentId);
    await p.capturePayment(auth.providerPaymentId);
    const second = p.buildWebhook(auth.providerPaymentId);
    const e1 = p.verifyWebhook(first.rawBody, first.signature);
    const e2 = p.verifyWebhook(second.rawBody, second.signature);
    expect(e1?.status).toBe('AUTHORIZED');
    expect(e2?.status).toBe('CAPTURED');
    expect(e2!.sequence).toBeGreaterThan(e1!.sequence);
    // Duplikat: gleiche eventId bei erneuter Zustellung
    expect(p.verifyWebhook(first.rawBody, first.signature)?.eventId).toBe(e1?.eventId);
    expect(p.verifyWebhook(first.rawBody, 'falsch')).toBeNull();
    expect(p.verifyWebhook(first.rawBody.replace('AUTHORIZED', 'CAPTURED'), first.signature)).toBeNull();
    expect(p.getCapabilities().preauthorization).toBe(true);
  });

  it('[PAY-003] [PAY-014] Terminal: erst „wartet“, dann Ergebnis mit Trinkgeld und Terminalbeleg; Abbruch möglich', async () => {
    let now = 1_000;
    const p = new SimulatedPaymentProvider({ terminalApproveAfterMs: 5_000, terminalTipCents: 200, now: () => now });
    const a = await p.createPayment({ ...base, idempotencyKey: 't1', amountCents: 4_600, terminalId: 'term-1' });
    expect(a).toMatchObject({ status: 'PENDING', tipCents: null, terminalReference: null });
    now += 5_000;
    expect(await p.getPaymentStatus(a.providerPaymentId)).toMatchObject({ status: 'CAPTURED', tipCents: 200, terminalReference: 'SIM-000001' });
    const b = await p.createPayment({ ...base, idempotencyKey: 't2', amountCents: 1_000, terminalId: 'term-1' });
    expect((await p.cancelPayment(b.providerPaymentId)).status).toBe('CANCELLED');
    expect(await p.findPayment('t2')).toMatchObject({ status: 'CANCELLED' });
    expect(await p.findPayment('nie')).toBeNull();
    expect(toPaymentStatus('CAPTURED')).toBe('SUCCEEDED');
    expect(toPaymentStatus('AUTHORIZED')).toBe('PENDING');
  });

  it('[PAY-003] Testbeträge: x,13 abgelehnt, x,14 Antwort einmal verloren, x,15 hängt bis Abbruch', async () => {
    const p = new SimulatedPaymentProvider({ testAmountRules: true });
    const d = await p.createPayment({ ...base, idempotencyKey: 'a', amountCents: 1_213, terminalId: 'term-1' });
    expect(await p.getPaymentStatus(d.providerPaymentId)).toMatchObject({ status: 'FAILED', failureCode: 'DECLINED' });
    await expect(p.createPayment({ ...base, idempotencyKey: 'b', amountCents: 1_214, terminalId: 'term-1' })).rejects.toThrow('TIMEOUT');
    expect(await p.findPayment('b')).toMatchObject({ status: 'CAPTURED' });
    const h = await p.createPayment({ ...base, idempotencyKey: 'c', amountCents: 1_215, terminalId: 'term-1' });
    expect((await p.getPaymentStatus(h.providerPaymentId)).status).toBe('PENDING');
    p.completeTerminal(h.providerPaymentId, 'FAILED');
    expect((await p.getPaymentStatus(h.providerPaymentId)).status).toBe('FAILED');
  });

  it('[PAY-012] Transaktionsliste für den Tagesabgleich; [PAY-024] nur redigierte Felder', async () => {
    let now = Date.parse('2026-12-21T12:00:00Z');
    const p = new SimulatedPaymentProvider({ now: () => now });
    await p.createPayment({ ...base, idempotencyKey: 'x1', amountCents: 500 });
    now += 86_400_000;
    await p.createPayment({ ...base, idempotencyKey: 'x2', amountCents: 700 });
    const list = await p.listTransactions(new Date('2026-12-21T00:00:00Z'), new Date('2026-12-22T00:00:00Z'));
    expect(list.map((t) => [t.idempotencyKey, t.amountCents, t.status])).toEqual([['x1', 500, 'CAPTURED']]);
    expect(redactProviderPayload({ status: 'CAPTURED', amountCents: 5, cardNumber: '4111111111111111', nested: { a: 1 }, reference: 'x'.repeat(300) })).toEqual({ status: 'CAPTURED', amountCents: 5, reference: 'x'.repeat(100) });
  });

  it('[PAY-002] Schnittstelle kennt keine Kartendaten', () => {
    const source = SimulatedPaymentProvider.toString().toLowerCase();
    for (const word of ['pan', 'cvv', 'cvc', 'cardnumber', 'expiry']) expect(source).not.toMatch(new RegExp(`\\b${word}\\b`));
  });
});

describe('[ARC-014] Benachrichtigungen und weitere Adapter', () => {
  it('[ARC-014] In-Memory-Provider ist idempotent', async () => {
    const n = new InMemoryNotificationProvider();
    const msg = { channel: 'email' as const, to: 'a@example.com', templateKey: 'auth.reset', locale: 'fr', variables: {}, idempotencyKey: 'i1' };
    await n.send(msg);
    await n.send(msg);
    expect(n.sent).toHaveLength(1);
  });

  it('[ARC-014] Test-Scanner erkennt EICAR', async () => {
    const s = new TestFileScanner();
    expect((await s.scan(new TextEncoder().encode('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'), 'a.txt')).clean).toBe(false);
    expect((await s.scan(new TextEncoder().encode('hallo'), 'b.txt')).clean).toBe(true);
  });

  it('[ARC-014] Captcha- und Fiskal-Platzhalter', async () => {
    expect(await new TestCaptchaVerifier().verify('test-pass')).toBe(true);
    expect(await new TestCaptchaVerifier().verify('x')).toBe(false);
    expect((await new NoopFiscalAdapter().signReceipt()).signature).toBeNull();
  });
});
