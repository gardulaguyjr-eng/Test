import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { businessDate, formatVoucherCode, generateVoucherCode } from '@boho/domain';
import { Client, createHarness, type Harness } from './test/harness.js';

/**
 * Modul 3.6a – Gutschein-Ledger in der Cloud (TST-061, TST-026): Import mit Eröffnungsbuchung,
 * Prüfung mit Sperre nach Fehlversuchen, Verlängern, Sperren, Stornieren, Erstatten, Idempotenz,
 * Verbindlichkeit, Mandantentrennung, Berechtigungen und Schutz der Datenbank.
 */
let h: Harness;
let owner: Client;
let manager: Client;
let compta: Client;
let host: Client;
let isoOwner: Client;

const today = () => businessDate(new Date(), 'Europe/Luxembourg', '04:00');
const plusDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
const reason = 'Test im Modul 3.6a';

async function importOne(c: Client, o: { code?: string; balanceCents?: number; validUntil?: string } = {}) {
  const code = o.code ?? generateVoucherCode();
  const r = await c.post('/vouchers/import', { items: [{ code, balanceCents: o.balanceCents ?? 5_000, validUntil: o.validUntil ?? plusDays(365) }], reason });
  expect(r.status).toBe(200);
  const l = await c.post('/vouchers/lookup', { code });
  expect(l.status).toBe(200);
  return { code, voucher: l.body as { id: string; balanceCents: number; status: string; validUntil: string } };
}

beforeAll(async () => {
  h = await createHarness('boho_test_api_vouchers');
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

describe('[TST-061] [VOU-001] [VOU-016] Import und Prüfung', () => {
  it('[MIG-005] Import legt Gutscheine mit Eröffnungsbuchung an und ist wiederholbar', async () => {
    const a = generateVoucherCode();
    const b = 'ALT-1234-OLD'.replace(/-/g, '');
    const body = { items: [{ code: formatVoucherCode(a), balanceCents: 2_500, validUntil: plusDays(100) }, { code: b, balanceCents: 1_000, validUntil: plusDays(30), kind: 'OPEN' }, { code: 'AB$$', balanceCents: 100, validUntil: plusDays(1) }], reason };
    const r1 = await owner.post('/vouchers/import', body);
    expect(r1.body).toEqual({ created: 2, existing: 0, errors: [{ index: 2, code: 'VOUCHER_CODE_INVALID' }] });
    const r2 = await owner.post('/vouchers/import', body);
    expect(r2.body).toMatchObject({ created: 0, existing: 2 });
    // gleicher Code mit anderem Restwert ⇒ Konflikt statt stiller Überschreibung
    const r3 = await owner.post('/vouchers/import', { items: [{ code: a, balanceCents: 9_999, validUntil: plusDays(100) }], reason });
    expect(r3.body.errors).toEqual([{ index: 0, code: 'VOUCHER_CODE_TAKEN' }]);
    const l = await owner.post('/vouchers/lookup', { code: a.toLowerCase() });
    expect(l.body).toMatchObject({ status: 'ACTIVE', balanceCents: 2_500, initialCents: 2_500, source: 'IMPORT', codeLast4: a.slice(-4), entries: [{ type: 'IMPORT', amountCents: 2_500 }] });
    expect(JSON.stringify(l.body)).not.toContain(a);
    const audit = await h.db.owner.auditLog.findMany({ where: { tenantId: h.seed.tenants['demo-bistro']!.tenantId, action: 'voucher.import' } });
    expect(audit.length).toBeGreaterThanOrEqual(1);
  });

  it('[SEC-010] Code nur als HMAC und verschlüsselt in der Datenbank', async () => {
    const { code, voucher } = await importOne(owner);
    const row = await h.db.owner.voucher.findUniqueOrThrow({ where: { id: voucher.id } });
    expect(row.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.codeEnc).not.toContain(code);
    expect(row.codeHash).not.toContain(code.toLowerCase());
  });

  it('[VOU-014] [SEC-022] Fehlversuche sperren die Prüfung; jede Prüfung im Audit ohne Code', async () => {
    const { code } = await importOne(manager);
    for (let i = 0; i < 5; i++) expect((await manager.post('/vouchers/lookup', { code: generateVoucherCode() })).status).toBe(404);
    const locked = await manager.post('/vouchers/lookup', { code });
    expect(locked.status).toBe(429);
    const rows = await h.db.owner.auditLog.findMany({ where: { action: 'voucher.lookup' } });
    expect(rows.length).toBeGreaterThanOrEqual(6);
    for (const r of rows) expect(JSON.stringify([r.before, r.after, r.reason])).not.toContain(code);
    // ein anderer Benutzer ist nicht betroffen
    expect((await owner.post('/vouchers/lookup', { code })).status).toBe(200);
  });
});

describe('[TST-061] [VOU-007] [VOU-008] [VOU-009] [VOU-017] Buchungen', () => {
  it('[VOU-008] Verlängern ist eine eigene Buchung und idempotent', async () => {
    const { voucher } = await importOne(owner, { validUntil: plusDays(10) });
    const key = randomUUID();
    const a = await manager.post(`/vouchers/${voucher.id}/extend`, { idempotencyKey: key, validUntil: plusDays(400), reason });
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ validUntil: plusDays(400), balanceCents: 5_000 });
    const b = await manager.post(`/vouchers/${voucher.id}/extend`, { idempotencyKey: key, validUntil: plusDays(400), reason });
    expect(b.body.entries).toHaveLength(2);
    expect((await manager.post(`/vouchers/${voucher.id}/extend`, { idempotencyKey: key, validUntil: plusDays(500), reason })).body.error.code).toBe('VOUCHER_IDEMPOTENCY_MISMATCH');
    expect((await manager.post(`/vouchers/${voucher.id}/extend`, { idempotencyKey: randomUUID(), validUntil: plusDays(5), reason })).body.error.code).toBe('VOUCHER_VALIDITY_INVALID');
    const audit = await h.db.owner.auditLog.findMany({ where: { resourceId: voucher.id, action: 'voucher.extend' } });
    expect(audit).toHaveLength(1);
    expect(audit[0]!.reason).toBe(reason);
  });

  it('[VOU-014] Sperren und Entsperren', async () => {
    const { voucher } = await importOne(owner);
    const b = await owner.post(`/vouchers/${voucher.id}/block`, { idempotencyKey: randomUUID(), block: true, reason });
    expect(b.body).toMatchObject({ status: 'BLOCKED', balanceCents: 5_000 });
    const u = await owner.post(`/vouchers/${voucher.id}/block`, { idempotencyKey: randomUUID(), block: false, reason });
    expect(u.body.status).toBe('ACTIVE');
  });

  it('[VOU-007] Stornieren bucht den Restwert aus; danach keine weiteren Buchungen', async () => {
    const { voucher } = await importOne(owner, { balanceCents: 3_000 });
    const c = await owner.post(`/vouchers/${voucher.id}/cancel`, { idempotencyKey: randomUUID(), reason });
    expect(c.body).toMatchObject({ status: 'CANCELLED', balanceCents: 0 });
    expect(c.body.entries.at(-1)).toMatchObject({ type: 'CANCEL', amountCents: -3_000 });
    expect((await owner.post(`/vouchers/${voucher.id}/extend`, { idempotencyKey: randomUUID(), validUntil: plusDays(900), reason })).body.error.code).toBe('VOUCHER_CANCELLED');
  });

  it('[VOU-009] Erstattung nur mit Einstellung und innerhalb der Rollengrenze', async () => {
    const { voucher } = await importOne(owner, { balanceCents: 80_000 });
    expect((await owner.post(`/vouchers/${voucher.id}/refund`, { idempotencyKey: randomUUID(), amountCents: 1_000, reason })).body.error.code).toBe('VOUCHER_REFUND_NOT_ALLOWED');
    expect((await owner.send('put', '/settings/voucher.refundAllowed', { value: true })).status).toBe(200);
    // Buchhaltung: Grenze 500 €
    expect((await compta.post(`/vouchers/${voucher.id}/refund`, { idempotencyKey: randomUUID(), amountCents: 60_000, reason })).status).toBe(403);
    const ok = await compta.post(`/vouchers/${voucher.id}/refund`, { idempotencyKey: randomUUID(), amountCents: 30_000, reason });
    expect(ok.body).toMatchObject({ balanceCents: 50_000 });
    expect((await owner.post(`/vouchers/${voucher.id}/refund`, { idempotencyKey: randomUUID(), amountCents: 50_001, reason })).body.error.code).toBe('VOUCHER_INSUFFICIENT');
    expect((await owner.send('put', '/settings/voucher.refundAllowed', { value: false })).status).toBe(200);
  });

  it('[TST-026] Gleichzeitige Buchungen überziehen den Restwert nie', async () => {
    const { voucher } = await importOne(owner, { balanceCents: 10_000 });
    await owner.send('put', '/settings/voucher.refundAllowed', { value: true });
    const rs = await Promise.all(Array.from({ length: 6 }, () => owner.post(`/vouchers/${voucher.id}/refund`, { idempotencyKey: randomUUID(), amountCents: 3_000, reason })));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(3);
    const d = await owner.get(`/vouchers/${voucher.id}`);
    expect(d.body.balanceCents).toBe(1_000);
    await owner.send('put', '/settings/voucher.refundAllowed', { value: false });
  });

  it('[VOU-013] Angaben berichtigen ändert weder Wert noch Buchungen; Audit ohne Personendaten', async () => {
    const { voucher } = await importOne(owner);
    const r = await owner.send('patch', `/vouchers/${voucher.id}/party`, { recipientName: 'Erika Beispiel', recipientEmail: 'erika@example.com' });
    expect(r.body).toMatchObject({ recipientName: 'Erika Beispiel', balanceCents: 5_000, entries: [{ type: 'IMPORT' }] });
    const a = await h.db.owner.auditLog.findFirstOrThrow({ where: { resourceId: voucher.id, action: 'voucher.party.update' } });
    expect(JSON.stringify(a.after)).not.toContain('Erika');
  });
});

describe('[TST-061] [VOU-015] Verbindlichkeit, Liste, Trennung, Rechte', () => {
  it('[VOU-015] Verbindlichkeit zum Stichtag summiert aktive und gesperrte Restwerte', async () => {
    const before = await compta.get(`/vouchers/liability?date=${today()}`);
    expect(before.status).toBe(200);
    await importOne(owner, { balanceCents: 1_234 });
    const after = await compta.get(`/vouchers/liability?date=${today()}`);
    expect(after.body.openCents - before.body.openCents).toBe(1_234);
    const yesterday = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
    expect((await compta.get(`/vouchers/liability?date=${yesterday}`)).body.openCents).toBe(0);
  });

  it('Liste ohne Codes mit Seitenweise-Abruf', async () => {
    const r = await compta.get('/vouchers?limit=2');
    expect(r.status).toBe(200);
    expect(r.body.items).toHaveLength(2);
    expect(r.body.nextBefore).toEqual(expect.any(String));
    for (const v of r.body.items) expect(Object.keys(v)).not.toContain('code');
  });

  it('[TEN-001] Gutscheine eines anderen Mandanten sind weder sichtbar noch prüfbar', async () => {
    const { code, voucher } = await importOne(owner);
    expect((await isoOwner.get(`/vouchers/${voucher.id}`)).status).toBe(404);
    expect((await isoOwner.post('/vouchers/lookup', { code })).status).toBe(404);
    expect((await isoOwner.post(`/vouchers/${voucher.id}/cancel`, { idempotencyKey: randomUUID(), reason })).status).toBe(404);
  });

  it('[PERM-002] Rechte: Host prüft, darf aber weder importieren noch stornieren; Buchhaltung prüft nicht', async () => {
    const { code, voucher } = await importOne(owner);
    expect((await host.post('/vouchers/lookup', { code })).status).toBe(200);
    expect((await host.post('/vouchers/import', { items: [{ code: generateVoucherCode(), balanceCents: 100, validUntil: plusDays(1) }], reason })).status).toBe(403);
    expect((await host.post(`/vouchers/${voucher.id}/cancel`, { idempotencyKey: randomUUID(), reason })).status).toBe(403);
    expect((await compta.post('/vouchers/lookup', { code })).status).toBe(403);
  });

  it('[DB-009] Buchungen sind unveränderlich, ein negativer Restwert wird von der Datenbank abgelehnt', async () => {
    const { voucher } = await importOne(owner, { balanceCents: 500 });
    const tenantId = h.seed.tenants['demo-bistro']!.tenantId;
    await expect(h.db.owner.voucherEntry.updateMany({ where: { voucherId: voucher.id }, data: { amountCents: 1 } })).rejects.toThrow();
    await expect(h.db.owner.voucherEntry.deleteMany({ where: { voucherId: voucher.id } })).rejects.toThrow();
    await expect(h.db.owner.voucherEntry.create({ data: { tenantId, voucherId: voucher.id, type: 'REFUND', amountCents: -600, idempotencyKey: randomUUID(), at: new Date() } })).rejects.toThrow();
  });
});

describe('[TST-061] [VOU-005] [TST-026] Einlösung über die Bridge', () => {
  let bridge: Client;
  let employeeId: string;
  beforeAll(async () => {
    const { createTestDevice } = await import('@boho/test-utils');
    const code = await owner.post('/devices/pairing-codes', { locationId: h.seed.tenants['demo-bistro']!.locationId, type: 'BRIDGE', name: 'Bridge Gutschein' });
    const dev = createTestDevice();
    const p = await h.client().post('/devices/pair', { code: code.body.code, publicKeyPem: dev.publicKeyPem, appVersion: '0.3.0' });
    const t = await h.client().post('/devices/token', { deviceId: p.body.deviceId, assertion: await dev.assertion(p.body.deviceId) });
    bridge = h.client();
    bridge.bearer = t.body.accessToken;
    employeeId = (await h.db.owner.employee.findFirstOrThrow({ where: { tenantId: h.seed.tenants['demo-bistro']!.tenantId } })).id;
  });
  const redeem = (code: string, amountCents: number, paymentId = randomUUID()) => bridge.post('/sync/vouchers/redemptions', { paymentId, billId: randomUUID(), employeeId, code, amountCents });

  it('[TST-026] Szenario 10: doppelt gesendete Einlösung bucht genau einmal; Stand nach verlorener Antwort abrufbar', async () => {
    const { code, voucher } = await importOne(owner, { balanceCents: 5_000 });
    const paymentId = randomUUID();
    const [a, b] = await Promise.all([redeem(code, 1_500, paymentId), redeem(code, 1_500, paymentId)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body).toMatchObject({ paymentId, voucherId: voucher.id, amountCents: 1_500, balanceAfterCents: 3_500, reversed: false });
    expect((await bridge.get(`/sync/vouchers/redemptions/${paymentId}`)).body.balanceAfterCents).toBe(3_500);
    expect((await owner.get(`/vouchers/${voucher.id}`)).body).toMatchObject({ balanceCents: 3_500, entries: [{ type: 'IMPORT' }, { type: 'REDEEM', amountCents: -1_500, paymentId }] });
    // gleiche Zahlungs-ID mit anderem Betrag ⇒ Konflikt
    expect((await redeem(code, 1_000, paymentId)).body.error.code).toBe('VOUCHER_IDEMPOTENCY_MISMATCH');
    expect((await redeem(code, 3_501)).body.error.code).toBe('VOUCHER_INSUFFICIENT');
    const audit = await h.db.owner.auditLog.findMany({ where: { resourceId: voucher.id, action: 'voucher.redeem' } });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actorEmployeeId: employeeId });
  });

  it('[VOU-017] Rückbuchung nach Storno ist idempotent und stellt den Restwert wieder her', async () => {
    const { code, voucher } = await importOne(owner, { balanceCents: 2_000 });
    const paymentId = randomUUID();
    await redeem(code, 2_000, paymentId);
    expect((await owner.get(`/vouchers/${voucher.id}`)).body.status).toBe('REDEEMED');
    const r1 = await bridge.post(`/sync/vouchers/redemptions/${paymentId}/reverse`);
    const r2 = await bridge.post(`/sync/vouchers/redemptions/${paymentId}/reverse`);
    expect(r1.body).toMatchObject({ reversed: true, balanceAfterCents: 2_000 });
    expect(r2.body).toEqual(r1.body);
    expect((await owner.get(`/vouchers/${voucher.id}`)).body).toMatchObject({ status: 'ACTIVE', balanceCents: 2_000 });
    expect((await bridge.post(`/sync/vouchers/redemptions/${randomUUID()}/reverse`)).body.error.code).toBe('VOUCHER_REDEMPTION_NOT_FOUND');
  });

  it('[VOU-014] gesperrter, abgelaufener oder unbekannter Gutschein; Fehlversuche sperren den Mitarbeiter', async () => {
    const { code, voucher } = await importOne(owner);
    await owner.post(`/vouchers/${voucher.id}/block`, { idempotencyKey: randomUUID(), block: true, reason });
    expect((await redeem(code, 100)).body.error.code).toBe('VOUCHER_BLOCKED');
    for (let i = 0; i < 5; i++) expect((await redeem(generateVoucherCode(), 100)).status).toBe(404);
    expect((await redeem(code, 100)).status).toBe(429);
  });

  it('[VOU-001] [VOU-002] Verkauf an der Kasse: genau ein Gutschein je Schlüssel, Code bei Wiederholung erneut für den Druck', async () => {
    const invoiceId = randomUUID();
    const lineId = randomUUID();
    const body = { saleKey: `${invoiceId}:${lineId}:0`, invoiceId, lineId, employeeId, kind: 'OPEN', amountCents: 4_200 };
    const r1 = await bridge.post('/sync/vouchers/sales', body);
    expect(r1.status).toBe(200);
    expect(r1.body.code).toMatch(/^[0-9A-Z]{16}$/);
    expect(r1.body.codeLast4).toBe(r1.body.code.slice(-4));
    const r2 = await bridge.post('/sync/vouchers/sales', body);
    expect(r2.body).toEqual(r1.body);
    const rows = await h.db.owner.voucher.findMany({ where: { saleKey: body.saleKey }, include: { entries: true } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: 'POS', kind: 'OPEN', saleInvoiceId: invoiceId, saleLineId: lineId });
    expect(rows[0]!.entries.map((e) => [e.type, e.amountCents])).toEqual([['ISSUE', 4_200]]);
    // Gültigkeit nach Einstellung (Standard 36 Monate, DEC-065), ausgehend vom Geschäftstag
    expect(r1.body.validUntil.slice(0, 4)).toBe(String(Number(today().slice(0, 4)) + 3));
    // Der verkaufte Gutschein ist sofort einlösbar
    const l = await owner.post('/vouchers/lookup', { code: r1.body.code });
    expect(l.body).toMatchObject({ balanceCents: 4_200, status: 'ACTIVE' });
    // Audit ohne Code
    const audit = await h.db.owner.auditLog.findMany({ where: { action: 'voucher.issue', resourceId: rows[0]!.id } });
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit, (_k, v: unknown) => (typeof v === "bigint" ? String(v) : v))).not.toContain(r1.body.code);
  });

  it('[VOU-006] Wiederholung mit abweichendem Betrag oder Schlüssel ohne passenden Beleg wird abgelehnt', async () => {
    const invoiceId = randomUUID();
    const lineId = randomUUID();
    const body = { saleKey: `${invoiceId}:${lineId}:0`, invoiceId, lineId, employeeId, kind: 'FIXED', amountCents: 5_000 };
    expect((await bridge.post('/sync/vouchers/sales', body)).status).toBe(200);
    const mismatch = await bridge.post('/sync/vouchers/sales', { ...body, amountCents: 6_000 });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.error.code).toBe('VOUCHER_IDEMPOTENCY_MISMATCH');
    const foreign = await bridge.post('/sync/vouchers/sales', { ...body, saleKey: `${randomUUID()}:${lineId}:0` });
    expect(foreign.status).toBe(400);
    expect((await owner.post('/sync/vouchers/sales', body)).status).toBe(403);
  });

  it('[PERM-001] nur eine aktive Bridge darf einlösen', async () => {
    const { code } = await importOne(owner);
    expect((await owner.post('/sync/vouchers/redemptions', { paymentId: randomUUID(), billId: randomUUID(), employeeId, code, amountCents: 100 })).status).toBe(403);
  });
});
