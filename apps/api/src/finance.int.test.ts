import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDevice } from '@boho/test-utils';
import { masterDataSnapshotSchema } from '@boho/validation';
import { Client, createHarness, type Harness } from './test/harness.js';

/**
 * Modul 3.4 – Finanzdaten in der Cloud (TST-059): Kasseneinstellungen im Stammdatenexport,
 * Ableitung von Belegen, Zahlungen, Erstattungen und Kassenbewegungen aus dem Journal,
 * Idempotenz, Lückencheck und Rechte.
 */
let h: Harness;
let owner: Client;
let bridge: Client;

const A = () => h.seed.tenants['demo-bistro']!;
const ISO = () => h.seed.tenants['demo-isolation']!;

async function pairBridge() {
  const code = await owner.post('/devices/pairing-codes', { locationId: A().locationId, type: 'BRIDGE', name: 'Bridge Finanzen' });
  const dev = createTestDevice();
  const p = await h.client().post('/devices/pair', { code: code.body.code, publicKeyPem: dev.publicKeyPem, appVersion: '0.3.0' });
  const deviceId = p.body.deviceId as string;
  const t = await h.client().post('/devices/token', { deviceId, assertion: await dev.assertion(deviceId) });
  const client = h.client();
  client.bearer = t.body.accessToken;
  return client;
}

let n = 0;
let actor: string;
let stamp: Record<string, unknown>;
const device = randomUUID();
function env(command: Record<string, unknown>, withStamp: Record<string, unknown> | null = stamp) {
  n++;
  return {
    eventId: randomUUID(), schemaVersion: 1, issuedAt: new Date(Date.UTC(2026, 11, 21, 11, 0, n)).toISOString(), deviceId: device, actorId: actor, approvedBy: null, command,
    ...(withStamp ? { stamp: withStamp } : {}),
  };
}
const entry = (locationSeq: number, envelope: Record<string, unknown>) => ({ locationSeq, envelope, deviceIssuedAt: envelope.issuedAt as string, acceptedAt: envelope.issuedAt as string });
const push = (fromSeq: number, envs: Record<string, unknown>[]) =>
  bridge.post('/sync/push', { journal: { fromSeq, entries: envs.map((e, i) => entry(fromSeq + i, e)) }, audit: null, soldOut: [] });

const orderId = randomUUID();
const billId = randomUUID();
const invoiceId = randomUUID();
const paymentId = randomUUID();
const sessionId = randomUUID();
const creditId = randomUUID();
const refundId = randomUUID();
let journal: Record<string, unknown>[] = [];

beforeAll(async () => {
  h = await createHarness('boho_test_api_finance');
  owner = await h.login('owner@demo-bistro.example.com');
  bridge = await pairBridge();
  actor = (await h.db.owner.employee.findFirstOrThrow({ where: { displayName: 'Alex Service', tenantId: A().tenantId } })).id;
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  await h.resetRateLimits();
});

describe('[TST-059] Kasseneinstellungen für die Bridge', () => {
  it('[INV-004] [TEN-004] Stammdaten enthalten Nummernkreise, Aussteller, Steuersätze und Kassen', async () => {
    const md = masterDataSnapshotSchema.parse((await bridge.get('/sync/master-data')).body.snapshot);
    const f = md.finance!;
    expect(f.sequences.RECEIPT.sequenceId).toBe(A().finance!.sequenceIds.RECEIPT);
    expect(f.sequences.RECEIPT.prefix).toBe('T');
    expect(f.issuer.vatNumber).toBe('LU00000000');
    expect(f.taxRates.length).toBeGreaterThan(0);
    expect(f.registers.map((r) => r.id)).toEqual([A().finance!.registerId]);
    expect(f).toMatchObject({ taxRounding: 'PER_RATE', tableAfterClose: 'CLEANING', receiptLocale: 'fr', businessDayStart: '05:00' });
    const rates: Record<string, number> = {};
    for (const r of f.taxRates) if (r.saleContext !== 'TAKEAWAY') rates[r.taxClassId] = r.rateBp;
    stamp = {
      tenantId: A().tenantId, businessDate: '2026-12-21', registerId: A().finance!.registerId, training: false, locale: 'fr', taxRounding: 'PER_RATE',
      rates, issuer: f.issuer, sequences: f.sequences, tableAfterClose: 'CLEANING',
    };
  });

  it('[CASH-001] [AUD-004] Kasse anlegen und ändern; ungültige Geräte abgewiesen; neue Version der Stammdaten', async () => {
    const before = (await bridge.get('/sync/master-data')).body.version as number;
    const bad = await owner.post('/finance/registers', { locationId: A().locationId, name: 'Terrasse', deviceIds: [randomUUID()] });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('FINANCE_REGISTER_INVALID');
    const r = await owner.post('/finance/registers', { locationId: A().locationId, name: 'Terrasse' });
    expect(r.status).toBe(201);
    const u = await owner.send('patch', `/finance/registers/${r.body.id}`, { version: r.body.version, archived: true });
    expect(u.body.archived).toBe(true);
    expect(await h.db.owner.auditLog.count({ where: { tenantId: A().tenantId, action: { startsWith: 'cash_register.' } } })).toBe(2);
    // archiviert ⇒ gleicher Inhalt wie vorher ⇒ keine neue Version
    expect((await bridge.get(`/sync/master-data?knownVersion=${before}`)).body.snapshot).toBeNull();
  });

  it('[INV-004] Nummernkreis: aktiver Kreis nur mit Ersatz, Präfix je Standort einmalig, alter Kreis bleibt archiviert', async () => {
    const dup = await owner.post('/finance/sequences', { locationId: A().locationId, type: 'INVOICE', prefix: 'F2' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('FINANCE_SEQUENCE_ACTIVE');
    const taken = await owner.post('/finance/sequences', { locationId: A().locationId, type: 'INVOICE', prefix: 'T', replaceActive: true });
    expect(taken.body.error.code).toBe('FINANCE_SEQUENCE_PREFIX_TAKEN');
    const list = await owner.get(`/finance/sequences?locationId=${A().locationId}`);
    expect(list.body.items.map((s: { prefix: string }) => s.prefix).sort()).toEqual(['F', 'G', 'T']);
  });
});

describe('[TST-059] Belege und Bargeld aus dem Journal', () => {
  it('[DB-007] [OFF-027] Verkauf mit Barzahlung, Beleg, Gutschrift mit Erstattung und Kassenabschluss werden abgeleitet', async () => {
    const c = A().catalog!;
    const line = {
      lineId: randomUUID(),
      product: { productId: c.productIds.FRIES!, variantId: null, sku: 'DEMO-FRIES', name: 'Frites', kitchenName: 'FRITES', taxClassId: c.taxClassIds.FOOD!, stationId: null, allergenKeys: [], unitPriceCents: 450, priceListId: null, openItem: false, manualPrice: false },
      quantity: 2, modifiers: [], note: null, kitchenNote: null, seat: null, courseId: null, hold: false, components: null,
    };
    journal = [
      env({ type: 'cash.open', cashSessionId: sessionId, openingFloatCents: 10_000 }),
      env({ type: 'order.open', orderId, serviceType: 'TABLE', tableIds: [A().floor!.tableIds['5']!], guestCount: 2, customerName: null, pickupAt: null }, null),
      env({ type: 'order.addLine', orderId, line }, null),
      env({ type: 'bill.open', orderId, billId, split: { kind: 'ALL' } }),
      env({ type: 'payment.add', billId, paymentId, method: 'CASH', amountCents: 900, givenCents: 2_000, tipCents: 100, reference: null }),
      env({ type: 'bill.issue', billId, invoiceId, customer: null }),
      env({ type: 'order.close', orderId }),
    ];
    const r = await push(1, journal);
    expect(r.body.journal).toEqual({ status: 'ok', ackUpToSeq: 7, applied: 7, skipped: 0 });

    const inv = await h.db.owner.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    expect(inv).toMatchObject({ type: 'RECEIPT', number: 'T000001', sequenceNo: 1, training: false, totalGrossCents: 900, tipCents: 100, previousHash: null, locationSeq: 6 });
    expect(inv.totalNetCents + inv.totalTaxCents).toBe(900);
    expect((await h.db.owner.orderProjection.findUniqueOrThrow({ where: { id: orderId } })).status).toBe('CLOSED');
    expect(await h.db.owner.payment.findUniqueOrThrow({ where: { id: paymentId } })).toMatchObject({ method: 'CASH', amountCents: 900, tipCents: 100, givenCents: 2_000, changeCents: 1_000, cashSessionId: sessionId });
    expect((await h.db.owner.paymentStatusChange.findMany({ where: { paymentId } })).map((s) => s.status)).toEqual(['SUCCEEDED']);

    // Gutschrift über den ganzen Beleg mit Barerstattung: die Bridge stempelt das Original
    const original = (await owner.get(`/finance/invoices/${invoiceId}`)).body.snapshot;
    const more = [
      env({ type: 'invoice.credit', originalInvoiceId: invoiceId, invoiceId: creditId, selection: { kind: 'FULL' }, reason: 'Test: Reklamation', refund: { paymentId: refundId, method: 'CASH' } }, { ...stamp, original, previousCredits: [] }),
      env({ type: 'cash.close', cashSessionId: sessionId, counts: { '5000': 2, '100': 1 }, reason: null }),
    ];
    journal.push(...more);
    expect((await push(8, more)).body.journal).toMatchObject({ status: 'ok', ackUpToSeq: 9, applied: 2 });

    const credit = await h.db.owner.invoice.findUniqueOrThrow({ where: { id: creditId } });
    expect(credit).toMatchObject({ type: 'CREDIT_NOTE', number: 'G000001', correctsId: invoiceId, totalGrossCents: -900 });
    expect(await h.db.owner.refund.findUniqueOrThrow({ where: { id: refundId } })).toMatchObject({ creditNoteId: creditId, method: 'CASH', amountCents: 900 });
    const movements = await h.db.owner.cashMovementRecord.findMany({ where: { cashSessionId: sessionId }, orderBy: { locationSeq: 'asc' } });
    expect(movements.map((m) => [m.type, m.amountCents])).toEqual([['SALE', 1_000], ['REFUND', 900]]);
    const sessions = await h.db.owner.cashSessionEvent.findMany({ where: { cashSessionId: sessionId }, orderBy: { locationSeq: 'asc' } });
    expect(sessions.map((s) => s.kind)).toEqual(['OPENED', 'CLOSED']);
    // erwartet 100,00 + 10,00 − 9,00 = 101,00 €; gezählt 101,00 €
    expect(sessions[1]).toMatchObject({ expectedCents: 10_100, countedCents: 10_100, differenceCents: 0, counts: { '5000': 2, '100': 1 } });
  });

  it('[OFF-004] [INV-004] erneuter Upload und Neustart legen nichts doppelt an', async () => {
    const r = await push(1, journal);
    expect(r.body.journal).toMatchObject({ status: 'ok', applied: 0, skipped: 9 });
    expect(await h.db.owner.invoice.count({ where: { locationId: A().locationId } })).toBe(2);
    expect(await h.db.owner.cashMovementRecord.count({ where: { locationId: A().locationId } })).toBe(2);
    expect(await h.db.owner.cashSessionEvent.count({ where: { locationId: A().locationId } })).toBe(2);
  });

  it('[INV-020] [INV-009] Archiv lesen: Zeitraum, Snapshot mit Prüfwert, Gutschriften am Original', async () => {
    const list = await owner.get(`/finance/invoices?locationId=${A().locationId}&from=2026-12-21&to=2026-12-21`);
    expect(list.status).toBe(200);
    expect(list.body.items.map((i: { number: string }) => i.number)).toEqual(['T000001', 'G000001']);
    expect(list.body.truncated).toBe(false);
    const d = await owner.get(`/finance/invoices/${invoiceId}`);
    expect(d.body).toMatchObject({ number: 'T000001', creditNoteIds: [creditId] });
    expect(d.body.snapshot.invoiceId).toBe(invoiceId);
    expect((await owner.get('/finance/invoices?from=2026-01-01&to=2026-12-31')).status).toBe(400);
  });

  it('[INV-008] [INV-012] [I18N-007] Beleg als PDF aus dem Archiv: Kopie, Sprache wählbar, nicht zwischengespeichert, nur mit Recht', async () => {
    const r = await owner.download(`/finance/invoices/${invoiceId}/pdf`);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('application/pdf');
    expect(r.headers['content-disposition']).toBe('attachment; filename="T000001.pdf"');
    expect(r.headers['cache-control']).toBe('no-store');
    const pdf = r.body as Buffer;
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    // dieselbe Anfrage ergibt dieselben Bytes (deterministisch aus dem Snapshot)
    expect((await owner.download(`/finance/invoices/${invoiceId}/pdf`)).body.equals(pdf)).toBe(true);
    const de = (await owner.download(`/finance/invoices/${invoiceId}/pdf?locale=de`)).body as Buffer;
    expect(de.equals(pdf)).toBe(false);
    expect((await owner.download(`/finance/invoices/${invoiceId}/pdf?locale=xx`)).status).toBe(400);
    expect((await owner.download(`/finance/invoices/${randomUUID()}/pdf`)).status).toBe(404);
    const iso = await h.login('owner@demo-isolation.example.com');
    expect((await iso.download(`/finance/invoices/${invoiceId}/pdf`)).status).toBe(404);
    // Bedienung sieht nur den laufenden Geschäftstag (PERM-004): ein Beleg vom 21.12.2026 ist unsichtbar
    const host = await h.login('host@demo-bistro.example.com');
    expect([403, 404]).toContain((await host.download(`/finance/invoices/${invoiceId}/pdf`)).status);
  });

  it('[INV-004] [INV-009] [OFF-027] Integritätsprüfung: in Ordnung, dann Lücke und veränderter Snapshot erkannt', async () => {
    const ok = await owner.get(`/finance/integrity?locationId=${A().locationId}`);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ ok: true, invoicesChecked: 2, hashMismatchIds: [] });
    expect(ok.body.replay[0]).toMatchObject({ entries: 9, missing: { invoices: [], payments: [], movements: [] } });

    // Manipulation am Archiv (direkt mit der Eigentümerrolle, Trigger umgangen): beides wird erkannt
    const seq = A().finance!.sequenceIds.RECEIPT;
    await h.db.owner.$executeRaw`ALTER TABLE invoices DISABLE TRIGGER invoices_append_only`;
    try {
      await h.db.owner.$executeRaw`UPDATE invoices SET snapshot = jsonb_set(snapshot, '{totalGrossCents}', '1') WHERE id = ${invoiceId}::uuid`;
      await h.db.owner.invoice.create({
        data: { id: randomUUID(), tenantId: A().tenantId, locationId: A().locationId, type: 'RECEIPT', number: 'T000003', sequenceId: seq, sequenceNo: 3, training: false, businessDate: new Date('2026-12-21T00:00:00Z'), totalGrossCents: 0, totalNetCents: 0, totalTaxCents: 0, tipCents: 0, hash: 'e'.repeat(64), previousHash: 'f'.repeat(64), snapshot: {}, locationSeq: 99, issuedAt: new Date() },
      });
      const bad = await owner.get(`/finance/integrity?locationId=${A().locationId}`);
      expect(bad.body.ok).toBe(false);
      expect(bad.body.hashMismatchIds).toContain(invoiceId);
      expect(bad.body.sequences.find((s: { sequenceId: string }) => s.sequenceId === seq)).toMatchObject({ maxNo: 3, missingNos: [2] });
    } finally {
      await h.db.owner.$executeRaw`UPDATE invoices SET snapshot = jsonb_set(snapshot, '{totalGrossCents}', '900') WHERE id = ${invoiceId}::uuid`;
      await h.db.owner.$executeRaw`DELETE FROM invoices WHERE number = ${"T000003"}`;
      await h.db.owner.$executeRaw`ALTER TABLE invoices ENABLE TRIGGER invoices_append_only`;
    }
    expect((await owner.get(`/finance/integrity?locationId=${A().locationId}`)).body.ok).toBe(true);
  });

  it('[PERM-001] [TEN-002] Rechte und Mandantentrennung', async () => {
    const host = await h.login('host@demo-bistro.example.com');
    expect((await host.get('/finance/invoices?from=2026-12-21&to=2026-12-21')).status).toBe(403);
    expect((await host.get('/finance/integrity')).status).toBe(403);
    const compta = await h.login('compta@demo-bistro.example.com');
    expect((await compta.get(`/finance/invoices/${invoiceId}`)).status).toBe(200);
    expect((await compta.post('/finance/registers', { locationId: A().locationId, name: 'X' })).status).toBe(403);
    const other = await h.login('owner@demo-isolation.example.com');
    expect((await other.get(`/finance/invoices/${invoiceId}`)).status).toBe(404);
    expect((await other.get('/finance/invoices?from=2026-12-21&to=2026-12-21')).body.items).toEqual([]);
    expect((await other.post('/finance/sequences', { locationId: A().locationId, type: 'RECEIPT', prefix: 'Z' })).body.error.code).toBe('LOCATION_NOT_FOUND');
    expect(ISO().tenantId).not.toBe(A().tenantId);
  });
});
