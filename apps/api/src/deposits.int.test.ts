import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { generateDepositReference } from '@boho/domain';
import { Client, createHarness, type Harness } from './test/harness.js';

/**
 * Modul 3.7 – Anzahlungs-Ledger in der Cloud (TST-062): Anlage mit Referenz, Zahlungseingang,
 * Erstattung, Aufhebung, Verrechnung über die Bridge, Idempotenz, Stichtag, Trennung, Rechte und
 * Schutz der Datenbank.
 */
let h: Harness;
let owner: Client;
let manager: Client;
let compta: Client;
let host: Client;
let isoOwner: Client;
const reason = 'Test im Modul 3.7';
const today = () => new Date().toISOString().slice(0, 10);

async function createDeposit(c: Client, requiredCents = 10_000, o: { receive?: number } = {}) {
  const r = await c.post('/deposits', { idempotencyKey: randomUUID(), requiredCents, guestName: 'Gast Beispiel', guestEmail: 'gast@example.com', dueDate: today() });
  expect(r.status).toBe(201);
  if (o.receive) expect((await c.post(`/deposits/${r.body.id}/receive`, { idempotencyKey: randomUUID(), amountCents: o.receive, method: 'TRANSFER', externalReference: 'VIR-0001' })).status).toBe(200);
  return r.body as { id: string; reference: string };
}

beforeAll(async () => {
  h = await createHarness('boho_test_api_deposits');
  owner = await h.login('owner@demo-bistro.example.com');
  manager = await h.login('manager@demo-bistro.example.com');
  compta = await h.login('compta@demo-bistro.example.com');
  host = await h.login('host@demo-bistro.example.com');
  isoOwner = await h.login('owner@demo-isolation.example.com');
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  await h.resetRateLimits();
});

describe('[TST-062] [DEP-003] [DEP-008] Anlage und Buchungen', () => {
  it('[DEP-003] Anlage mit eindeutiger Referenz; Wiederholung legt keine zweite an', async () => {
    const key = randomUUID();
    const body = { idempotencyKey: key, requiredCents: 12_000, guestName: 'Gast Beispiel', dueDate: today() };
    const a = await manager.post('/deposits', body);
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({ status: 'AWAITING', requiredCents: 12_000, outstandingCents: 12_000, balanceCents: 0, taxTreatment: 'ON_FINAL_INVOICE', entries: [] });
    expect(a.body.reference).toMatch(/^AZ-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
    const b = await manager.post('/deposits', body);
    expect(b.body.id).toBe(a.body.id);
    expect((await manager.post('/deposits', { ...body, requiredCents: 1 })).body.error.code).toBe('DEPOSIT_IDEMPOTENCY_MISMATCH');
    const audit = await h.db.owner.auditLog.findMany({ where: { resourceId: a.body.id, action: 'deposit.create' } });
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit[0]!.after)).not.toContain('Gast Beispiel');
  });

  it('[DEP-004] [DEP-008] [DEP-009] Zahlungseingang, Teilerstattung und Stand aus dem Ledger; jede Buchung auditiert', async () => {
    const d = await createDeposit(owner, 10_000);
    const key = randomUUID();
    const r1 = await owner.post(`/deposits/${d.id}/receive`, { idempotencyKey: key, amountCents: 10_000, method: 'TRANSFER', externalReference: 'VIR-42' });
    expect(r1.body).toMatchObject({ status: 'OPEN', receivedCents: 10_000, balanceCents: 10_000, outstandingCents: 0 });
    // Wiederholung (Doppelklick) bucht nicht erneut
    expect((await owner.post(`/deposits/${d.id}/receive`, { idempotencyKey: key, amountCents: 10_000, method: 'TRANSFER', externalReference: 'VIR-42' })).body.entries).toHaveLength(1);
    const r2 = await owner.post(`/deposits/${d.id}/refund`, { idempotencyKey: randomUUID(), amountCents: 2_500, method: 'TRANSFER', reason });
    expect(r2.body).toMatchObject({ status: 'OPEN', refundedCents: 2_500, balanceCents: 7_500, entries: [{ type: 'RECEIVE', amountCents: 10_000, method: 'TRANSFER' }, { type: 'REFUND', amountCents: -2_500 }] });
    expect((await owner.post(`/deposits/${d.id}/refund`, { idempotencyKey: randomUUID(), amountCents: 9_000, method: 'TRANSFER', reason })).body.error.code).toBe('DEPOSIT_INSUFFICIENT');
    const audit = await h.db.owner.auditLog.findMany({ where: { resourceId: d.id }, orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }] });
    expect(audit.map((a) => a.action)).toEqual(['deposit.create', 'deposit.receive', 'deposit.refund']);
  });

  it('[DEP-006] Erstattung innerhalb der Rollengrenze der Buchhaltung', async () => {
    const d = await createDeposit(owner, 80_000, { receive: 80_000 });
    expect((await compta.post(`/deposits/${d.id}/refund`, { idempotencyKey: randomUUID(), amountCents: 60_000, method: 'TRANSFER', reason })).status).toBe(403);
    expect((await compta.post(`/deposits/${d.id}/refund`, { idempotencyKey: randomUUID(), amountCents: 50_000, method: 'TRANSFER', reason })).status).toBe(200);
  });

  it('Aufheben nur ohne Zahlungseingang; danach keine Buchungen mehr', async () => {
    const paid = await createDeposit(owner, 5_000, { receive: 5_000 });
    expect((await owner.post(`/deposits/${paid.id}/cancel`, { idempotencyKey: randomUUID(), reason })).body.error.code).toBe('DEPOSIT_USED');
    const d = await createDeposit(owner, 5_000);
    expect((await owner.post(`/deposits/${d.id}/cancel`, { idempotencyKey: randomUUID(), reason })).body.status).toBe('CANCELLED');
    expect((await owner.post(`/deposits/${d.id}/receive`, { idempotencyKey: randomUUID(), amountCents: 5_000, method: 'EXTERNAL' })).body.error.code).toBe('DEPOSIT_CANCELLED');
  });

  it('[PRV-006] Gastangaben berichtigen ändert weder Betrag noch Buchungen; Audit ohne Personendaten', async () => {
    const d = await createDeposit(owner, 5_000, { receive: 5_000 });
    const r = await owner.send('patch', `/deposits/${d.id}/party`, { guestName: 'Gast Neu', guestEmail: null });
    expect(r.body).toMatchObject({ guestName: 'Gast Neu', guestEmail: null, balanceCents: 5_000, reference: d.reference });
    const a = await h.db.owner.auditLog.findFirstOrThrow({ where: { resourceId: d.id, action: 'deposit.party.update' } });
    expect(JSON.stringify(a.after)).not.toContain('Gast Neu');
  });
});

describe('[TST-062] [DEP-011] Stichtag, Liste, Trennung, Rechte', () => {
  it('[DEP-011] [DEP-013] offene Anzahlungen zum Stichtag', async () => {
    const before = (await owner.get(`/deposits/liability?date=${today()}`)).body;
    await createDeposit(owner, 3_000, { receive: 3_000 });
    await createDeposit(owner, 7_000);
    const after = (await owner.get(`/deposits/liability?date=${today()}`)).body;
    expect(after.openCount - before.openCount).toBe(1);
    expect(after.openCents - before.openCents).toBe(3_000);
    expect(after.awaitingCents - before.awaitingCents).toBe(7_000);
    expect(after.taxTreatment).toBe('ON_FINAL_INVOICE');
    // vor Anlage: nichts
    expect((await owner.get('/deposits/liability?date=2020-01-01')).body).toMatchObject({ openCount: 0, openCents: 0, awaitingCents: 0 });
  });

  it('Liste mit Statusfilter', async () => {
    const d = await createDeposit(owner, 1_000);
    const r = await owner.get('/deposits?status=AWAITING&limit=200');
    expect(r.body.items.some((x: { id: string }) => x.id === d.id)).toBe(true);
    expect(r.body.items.every((x: { status: string }) => x.status === 'AWAITING')).toBe(true);
  });

  it('[TEN-001] Anzahlungen eines anderen Mandanten sind nicht sichtbar', async () => {
    const d = await createDeposit(owner);
    expect((await isoOwner.get(`/deposits/${d.id}`)).status).toBe(404);
    expect((await isoOwner.post(`/deposits/${d.id}/receive`, { idempotencyKey: randomUUID(), amountCents: 100, method: 'TRANSFER' })).status).toBe(404);
  });

  it('[PERM-002] Host legt an und verbucht Eingänge, darf aber weder erstatten noch den Stichtag sehen', async () => {
    const d = await createDeposit(host, 1_000, { receive: 1_000 });
    expect((await host.post(`/deposits/${d.id}/refund`, { idempotencyKey: randomUUID(), amountCents: 100, method: 'TRANSFER', reason })).status).toBe(403);
    expect((await host.get(`/deposits/liability?date=${today()}`)).status).toBe(403);
    expect((await compta.get(`/deposits/liability?date=${today()}`)).status).toBe(200);
  });

  it('[DB-009] Buchungen sind unveränderlich; ein negatives Guthaben lehnt die Datenbank ab', async () => {
    const d = await createDeposit(owner, 500, { receive: 500 });
    const tenantId = h.seed.tenants['demo-bistro']!.tenantId;
    await expect(h.db.owner.depositEntry.updateMany({ where: { depositId: d.id }, data: { amountCents: 1 } })).rejects.toThrow();
    await expect(h.db.owner.depositEntry.deleteMany({ where: { depositId: d.id } })).rejects.toThrow();
    await expect(h.db.owner.deposit.deleteMany({ where: { id: d.id } })).rejects.toThrow();
    await expect(h.db.owner.depositEntry.create({ data: { tenantId, depositId: d.id, type: 'REFUND', amountCents: -600, method: 'TRANSFER', idempotencyKey: randomUUID(), at: new Date() } })).rejects.toThrow();
  });
});

describe('[TST-062] [DEP-005] Verrechnung über die Bridge', () => {
  let bridge: Client;
  let employeeId: string;
  beforeAll(async () => {
    const { createTestDevice } = await import('@boho/test-utils');
    const code = await owner.post('/devices/pairing-codes', { locationId: h.seed.tenants['demo-bistro']!.locationId, type: 'BRIDGE', name: 'Bridge Anzahlung' });
    const dev = createTestDevice();
    const p = await h.client().post('/devices/pair', { code: code.body.code, publicKeyPem: dev.publicKeyPem, appVersion: '0.3.0' });
    const t = await h.client().post('/devices/token', { deviceId: p.body.deviceId, assertion: await dev.assertion(p.body.deviceId) });
    bridge = h.client();
    bridge.bearer = t.body.accessToken;
    employeeId = (await h.db.owner.employee.findFirstOrThrow({ where: { tenantId: h.seed.tenants['demo-bistro']!.tenantId } })).id;
  });
  const apply = (reference: string, amountCents: number, paymentId = randomUUID()) => bridge.post('/sync/deposits/applications', { paymentId, billId: randomUUID(), employeeId, reference, amountCents });

  it('Nachschlagen zeigt Name und Guthaben; Schreibweise der Referenz egal', async () => {
    const d = await createDeposit(owner, 4_000, { receive: 4_000 });
    const r = await bridge.post('/sync/deposits/lookup', { reference: d.reference.toLowerCase().replace(/-/g, ' ') });
    expect(r.body).toEqual({ depositId: d.id, reference: d.reference, guestName: 'Gast Beispiel', status: 'OPEN', balanceCents: 4_000 });
    expect((await bridge.post('/sync/deposits/lookup', { reference: generateDepositReference() })).body.error.code).toBe('DEPOSIT_NOT_FOUND');
  });

  it('[TST-026] doppelt gesendete Verrechnung bucht genau einmal; Stand nach verlorener Antwort abrufbar', async () => {
    const d = await createDeposit(owner, 10_000, { receive: 10_000 });
    const paymentId = randomUUID();
    const [a, b] = await Promise.all([apply(d.reference, 6_000, paymentId), apply(d.reference, 6_000, paymentId)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body).toMatchObject({ paymentId, depositId: d.id, amountCents: 6_000, balanceAfterCents: 4_000, reversed: false });
    expect((await bridge.get(`/sync/deposits/applications/${paymentId}`)).body.balanceAfterCents).toBe(4_000);
    expect((await apply(d.reference, 5_000, paymentId)).body.error.code).toBe('DEPOSIT_IDEMPOTENCY_MISMATCH');
    expect((await apply(d.reference, 5_000)).body.error.code).toBe('DEPOSIT_INSUFFICIENT');
    const audit = await h.db.owner.auditLog.findMany({ where: { resourceId: d.id, action: 'deposit.apply' } });
    expect(audit).toHaveLength(1);
    expect(audit[0]!.actorEmployeeId).toBe(employeeId);
  });

  it('Rückbuchung nach Storno ist idempotent und stellt das Guthaben wieder her', async () => {
    const d = await createDeposit(owner, 3_000, { receive: 3_000 });
    const paymentId = randomUUID();
    await apply(d.reference, 3_000, paymentId);
    expect((await owner.get(`/deposits/${d.id}`)).body.status).toBe('CLOSED');
    const r1 = await bridge.post(`/sync/deposits/applications/${paymentId}/reverse`, {});
    const r2 = await bridge.post(`/sync/deposits/applications/${paymentId}/reverse`, {});
    expect(r1.body).toMatchObject({ reversed: true, balanceAfterCents: 3_000 });
    expect(r2.body).toEqual(r1.body);
    expect((await owner.get(`/deposits/${d.id}`)).body).toMatchObject({ status: 'OPEN', balanceCents: 3_000 });
    expect((await bridge.post(`/sync/deposits/applications/${randomUUID()}/reverse`, {})).body.error.code).toBe('DEPOSIT_APPLICATION_NOT_FOUND');
  });

  it('nicht bezahlte oder aufgehobene Anzahlung wird nicht verrechnet', async () => {
    const d = await createDeposit(owner, 2_000);
    expect((await apply(d.reference, 1_000)).body.error.code).toBe('DEPOSIT_NOT_PAID');
    await owner.post(`/deposits/${d.id}/cancel`, { idempotencyKey: randomUUID(), reason });
    expect((await apply(d.reference, 1_000)).body.error.code).toBe('DEPOSIT_CANCELLED');
  });

  it('[PERM-001] nur eine aktive Bridge darf verrechnen', async () => {
    const d = await createDeposit(owner, 1_000, { receive: 1_000 });
    expect((await owner.post('/sync/deposits/applications', { paymentId: randomUUID(), billId: randomUUID(), employeeId, reference: d.reference, amountCents: 100 })).status).toBe(403);
  });
});
