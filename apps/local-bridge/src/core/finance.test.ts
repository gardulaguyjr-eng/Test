import { describe, expect, it } from 'vitest';
import { copyFileSync, existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { invoiceHash, type InvoiceSnapshot } from '@boho/domain';
import type { CommandResult, EmployeeSession } from './bridge.js';
import { ANNA, CHEF, DEV_A, DEV_B, DEV_TRAIN, PINS, PR_BAR, SEQ_R, T1, TAX_FOOD, U, assertionFor, beerLine, burgerLine, envelope, harness, type Harness } from '../test/fixtures.js';
import { MIGRATIONS, migrate, openDatabase } from '../store/database.js';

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
const issued = (r: CommandResult): { invoice: InvoiceSnapshot; hash: string } => {
  const e = accepted(r).events.find((x) => x.type === 'invoice.issued');
  if (e?.type !== 'invoice.issued') throw new Error('kein Beleg');
  return { invoice: e.invoice, hash: e.hash };
};

let n = 0;
/** Tisch 1: Burger + 2 Bier = 27,50 €, ganz bar bezahlt; liefert den Beleg */
async function sale(h: Harness, s: EmployeeSession, o: { serviceType?: 'TABLE' | 'TAKEAWAY'; deviceId?: string; open?: boolean; locale?: 'fr' | 'de' | 'en' } = {}) {
  const k = ++n * 10;
  const orderId = U(9000 + k);
  const dev = { deviceId: o.deviceId ?? DEV_A, actorId: s.employeeId };
  const table = o.serviceType === 'TAKEAWAY' ? [] : [T1];
  accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.open', orderId, serviceType: o.serviceType ?? 'TABLE', tableIds: table, guestCount: o.serviceType === 'TAKEAWAY' ? null : 2, customerName: null, pickupAt: null }, dev)));
  accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.addLine', orderId, line: burgerLine(U(9001 + k)) }, dev)));
  accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.addLine', orderId, line: beerLine(U(9002 + k)) }, dev)));
  accepted(await h.bridge.submitCommand(s, envelope({ type: 'bill.open', orderId, billId: U(9003 + k), split: { kind: 'ALL' } }, dev)));
  accepted(await h.bridge.submitCommand(s, envelope({ type: 'payment.add', billId: U(9003 + k), paymentId: U(9004 + k), method: 'CASH', amountCents: 0, givenCents: 3_000, tipCents: 0, reference: null }, dev)));
  const r = await h.bridge.submitCommand(s, envelope({ type: 'bill.issue', billId: U(9003 + k), invoiceId: U(9005 + k), customer: null, ...(o.locale ? { locale: o.locale } : {}) }, dev));
  const inv = issued(r);
  if (o.open !== true) accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.close', orderId }, dev)));
  return { orderId, ...inv, result: r };
}
async function openCash(h: Harness) {
  const chef = await login(h, CHEF);
  accepted(await h.bridge.submitCommand(chef, envelope({ type: 'cash.open', cashSessionId: U(8800), openingFloatCents: 10_000 }, { actorId: CHEF })));
  return chef;
}

describe('[TST-058] [INV-004] [INV-005] [INV-009] [CASH-004] [PRT-013] [PRT-014] Kasse an der Bridge', () => {
  it('[I18N-007] Beleg in der gewählten Sprache: Archiv und Bon auf Deutsch, Standard bleibt Französisch', async () => {
    const h = await harness();
    await openCash(h);
    const s = await login(h);
    const de = await sale(h, s, { locale: 'de' });
    expect(de.invoice.locale).toBe('de');
    const std = await sale(h, s);
    expect(std.invoice.locale).toBe('fr');
    const jobs = h.db.prepare("SELECT ticket_id AS refId, locale FROM print_jobs WHERE kind = 'RECEIPT' ORDER BY created_at, id").all() as { refId: string; locale: string }[];
    expect(jobs.find((j) => j.refId === de.invoice.invoiceId)?.locale).toBe('de');
    expect(jobs.find((j) => j.refId === std.invoice.invoiceId)?.locale).toBe('fr');
  });
  it('[INV-004] [PRT-013] [PRT-014] Barverkauf: Nummer der Bridge, Archiv, Schublade und Beleg auf dem Kassendrucker', async () => {
    const h = await harness();
    await openCash(h);
    const s = await login(h);
    const { invoice, hash, result } = await sale(h, s);
    expect(invoice).toMatchObject({ number: 'R-000001', sequenceId: SEQ_R, totalGrossCents: 2_750, businessDate: '2026-12-21', training: false });
    expect(invoice.taxSummary.map((r) => r.rateBp)).toEqual([300, 1700]);
    expect(accepted(result).printJobIds).toEqual([expect.stringMatching(/:1:receipt$/)]);
    const row = h.db.prepare('SELECT number, hash, total_gross_cents, location_seq FROM invoices').get() as { number: string; hash: string; total_gross_cents: number; location_seq: number };
    expect(row).toMatchObject({ number: 'R-000001', hash, total_gross_cents: 2_750 });
    expect(hash).toBe(invoiceHash(invoice));
    // Schublade bei der Barzahlung, Beleg beim Ausstellen; beides auf dem Kassendrucker
    const kinds = h.db.prepare('SELECT kind, printer_id FROM print_jobs WHERE kind IN (?, ?) ORDER BY created_at, id').all('DRAWER', 'RECEIPT') as { kind: string; printer_id: string }[];
    expect(kinds).toEqual([{ kind: 'DRAWER', printer_id: PR_BAR }, { kind: 'DRAWER', printer_id: PR_BAR }, { kind: 'RECEIPT', printer_id: PR_BAR }]);
    await h.bridge.spooler.tick();
    await h.bridge.spooler.tick();
    await h.bridge.spooler.tick();
    const receipt = h.printers.printed.filter((p) => p.printerId === PR_BAR).map((p) => p.text).join('\n');
    expect(receipt).toContain('TICKET DE CAISSE');
    expect(receipt).toContain('N° R-000001');
    expect(receipt).toContain(`Contrôle : ${hash.slice(0, 16)}`);
    expect(h.bridge.state.tables[T1]!.status).toBe('CLEANING');
  });

  it('[INV-009] Archiv ist unveränderlich; Nummern lückenlos und verkettet, auch nach Neustart', async () => {
    const h = await harness();
    await openCash(h);
    const s = await login(h);
    const a = await sale(h, s);
    expect(() => h.db.prepare('UPDATE invoices SET total_gross_cents = 1').run()).toThrow(/append-only/);
    expect(() => h.db.prepare('DELETE FROM invoices').run()).toThrow(/append-only/);
    const again = h.reopen();
    expect(again.state).toEqual(h.bridge.state);
    const s2 = await (async () => {
      const { token } = await again.deviceToken(DEV_A, await assertionFor(h, DEV_A));
      const dev = again.authenticateDevice(token);
      const { sessionToken } = await again.pinLogin(dev, ANNA, PINS[ANNA]!);
      return again.authenticateSession(dev, sessionToken);
    })();
    const b = await sale({ ...h, bridge: again }, s2);
    expect(b.invoice).toMatchObject({ number: 'R-000002', previousHash: a.hash });
  });

  it('[SEC-003] [INV-004] Geräte dürfen keine Fakten der Bridge mitsenden; ohne Kasseneinstellungen keine Kassenbefehle', async () => {
    const h = await harness();
    const s = await login(h);
    const forged = { ...envelope({ type: 'cash.open', cashSessionId: U(8801), openingFloatCents: 0 }), stamp: { training: true } };
    expect(await h.bridge.submitCommand(s, forged)).toMatchObject({ status: 'rejected', error: { code: 'INVALID_COMMAND' } });
    h.bridge.applyMasterData({ ...h.md, version: 2, finance: undefined });
    expect(await h.bridge.submitCommand(s, envelope({ type: 'cash.open', cashSessionId: U(8802), openingFloatCents: 0 }))).toMatchObject({ status: 'rejected', error: { code: 'FINANCE_NOT_CONFIGURED' } });
  });

  it('[CASH-001] Barzahlung ohne offene Kassensitzung und an einem Gerät ohne Kasse wird abgelehnt', async () => {
    const h = await harness();
    const s = await login(h);
    await expect(sale(h, s)).rejects.toThrow(/CASH_SESSION_REQUIRED/);
    await openCash(h);
    const b = await login(h, ANNA, DEV_B);
    await expect(sale(h, b, { deviceId: DEV_B, serviceType: 'TAKEAWAY' })).rejects.toThrow(/CASH_SESSION_REQUIRED/);
  });

  it('[TAX-002] Take-away bekommt den Satz der Verkaufsart aus den Stammdaten', async () => {
    const h = await harness();
    await openCash(h);
    const s = await login(h);
    const { invoice } = await sale(h, s, { serviceType: 'TAKEAWAY' });
    expect(invoice.saleContext).toBe('TAKEAWAY');
    expect(invoice.lines[0]!.taxes).toEqual([{ taxClassId: TAX_FOOD, rateBp: 800, grossCents: 1_850 }]);
  });

  it('[INV-017] Schulungsgerät: ohne Nummer, als Schulung archiviert und gekennzeichnet gedruckt', async () => {
    const h = await harness();
    const s = await login(h, ANNA, DEV_TRAIN);
    const { invoice } = await sale(h, s, { deviceId: DEV_TRAIN });
    expect(invoice).toMatchObject({ training: true, number: null });
    expect(h.db.prepare('SELECT training, number FROM invoices').get()).toEqual({ training: 1, number: null });
    for (let i = 0; i < 4; i++) await h.bridge.spooler.tick();
    expect(h.printers.printed.map((p) => p.text).join('\n')).toContain('FORMATION');
  });

  it('[INV-010] [INV-013] Gutschrift mit Original aus dem Archiv; Duplikat gekennzeichnet; Belege nur mit Recht', async () => {
    const h = await harness();
    const chef = await openCash(h);
    const s = await login(h);
    const { invoice, orderId } = await sale(h, s);
    expect(await h.bridge.submitCommand(s, envelope({ type: 'invoice.credit', originalInvoiceId: invoice.invoiceId, invoiceId: U(8900), selection: { kind: 'FULL' }, reason: 'Reklamation', refund: null }))).toMatchObject({ status: 'rejected', error: { code: 'FORBIDDEN' } });
    const cn = issued(await h.bridge.submitCommand(chef, envelope({ type: 'invoice.credit', originalInvoiceId: invoice.invoiceId, invoiceId: U(8901), selection: { kind: 'FULL' }, reason: 'Reklamation', refund: { paymentId: U(8902), method: 'CASH' } }, { actorId: CHEF })));
    expect(cn.invoice).toMatchObject({ type: 'CREDIT_NOTE', number: 'G-000001', totalGrossCents: -2_750, corrects: { invoiceId: invoice.invoiceId } });
    expect(h.db.prepare('SELECT corrects_id FROM invoices WHERE invoice_id = ?').get(U(8901))).toEqual({ corrects_id: invoice.invoiceId });
    // zweite volle Gutschrift: Bridge legt die erste bei, der Automat lehnt ab
    expect(await h.bridge.submitCommand(chef, envelope({ type: 'invoice.credit', originalInvoiceId: invoice.invoiceId, invoiceId: U(8903), selection: { kind: 'FULL' }, reason: 'nochmal', refund: null }, { actorId: CHEF }))).toMatchObject({ status: 'rejected', error: { code: 'VALIDATION' } });
    expect(await h.bridge.submitCommand(s, envelope({ type: 'invoice.duplicate', invoiceId: U(1) }))).toMatchObject({ status: 'rejected', error: { code: 'INVOICE_NOT_FOUND' } });
    accepted(await h.bridge.submitCommand(s, envelope({ type: 'invoice.duplicate', invoiceId: invoice.invoiceId })));
    for (let i = 0; i < 8; i++) await h.bridge.spooler.tick();
    const text = h.printers.printed.map((p) => p.text).join('\n');
    expect(text).toContain('NOTE DE CRÉDIT');
    expect(text).toContain('DUPLICATA N° 1');
    // Ansicht: Service nur am laufenden Geschäftstag
    expect(h.bridge.invoice(s, invoice.invoiceId)).toMatchObject({ invoice: { number: 'R-000001' } });
    expect(h.bridge.invoicesOfOrder(s, orderId).map((x) => x.number)).toEqual(['R-000001', 'G-000001']);
    h.clock.advance(24 * 3_600_000);
    const s2 = await login(h);
    expect(() => h.bridge.invoice(s2, invoice.invoiceId)).toThrow(/FORBIDDEN/);
    expect(h.bridge.invoicesOfOrder(s2, orderId)).toEqual([]);
    const chef2 = await login(h, CHEF);
    expect(h.bridge.invoice(chef2, invoice.invoiceId)).toMatchObject({ hash: expect.any(String) });
  });

  it('[PRT-011] [INV-009] unbekannter Druckausgang: die Wiederholung ist ein Duplikat, kein zweites Original', async () => {
    const h = await harness();
    await openCash(h);
    const s = await login(h);
    await sale(h, s);
    h.printers.fail(PR_BAR, { kind: 'PRINTED' }, { kind: 'PRINTED' }, { kind: 'UNKNOWN_OUTCOME', reason: 'connection_lost' });
    for (let i = 0; i < 3; i++) await h.bridge.spooler.tick();
    h.clock.advance(2_000);
    await h.bridge.spooler.tick();
    const receipts = h.printers.printed.filter((p) => p.text.includes('TICKET DE CAISSE'));
    expect(receipts).toHaveLength(2);
    expect(receipts[0]!.text).not.toContain('DUPLICATA');
    expect(receipts[1]!.text).toContain('DUPLICATA');
  });

  it('[CASH-007] Kassenabschluss druckt den Sitzungsbericht', async () => {
    const h = await harness();
    const chef = await openCash(h);
    const s = await login(h);
    await sale(h, s);
    accepted(await h.bridge.submitCommand(chef, envelope({ type: 'cash.close', cashSessionId: U(8800), counts: { '10000': 1, '2000': 1, '500': 1, '200': 1, '50': 1 }, reason: null }, { actorId: CHEF })));
    for (let i = 0; i < 6; i++) await h.bridge.spooler.tick();
    const text = h.printers.printed.map((p) => p.text).join('\n');
    expect(text).toContain('CLÔTURE DE CAISSE');
    expect(text).toMatch(/Attendu\s+127,50 €/);
  });
});

describe('[TST-058] [DB-010] Migration der Bridge-Datenbank', () => {
  it('Migration 2 übernimmt alle Druckaufträge und legt vorher eine Sicherung an (Regel 32)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'boho-mig-'));
    const path = join(dir, 'bridge.sqlite');
    const v1 = new Database(path);
    v1.pragma('foreign_keys = ON');
    v1.exec(MIGRATIONS[0] as string);
    v1.pragma('user_version = 1');
    v1.prepare(`INSERT INTO print_jobs (id, kind, printer_id, status, state, payload, locale, next_attempt_at, created_at, updated_at) VALUES ('j1', 'KITCHEN', 'p', 'PRINTED', '{}', '{}', 'fr', 0, 'x', 'x')`).run();
    v1.prepare(`INSERT INTO print_attempts (job_id, printer_id, at, outcome) VALUES ('j1', 'p', 'x', 'PRINTED')`).run();
    v1.close();
    const db = openDatabase(path);
    expect(db.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length);
    expect(db.prepare('SELECT id, kind FROM print_jobs').all()).toEqual([{ id: 'j1', kind: 'KITCHEN' }]);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(() => db.prepare(`INSERT INTO print_jobs (id, kind, printer_id, status, state, payload, locale, next_attempt_at, created_at, updated_at) VALUES ('j2', 'BOGUS', 'p', 'QUEUED', '{}', '{}', 'fr', 0, 'x', 'x')`).run()).toThrow(/CHECK/);
    const backups = readdirSync(dir).filter((f) => f.includes('.pre-v2-'));
    expect(backups).toHaveLength(1);
    const copy = new Database(join(dir, backups[0]!), { readonly: true });
    expect(copy.pragma('user_version', { simple: true })).toBe(1);
    copy.close();
    // erneutes Öffnen: keine weitere Sicherung, keine Migration
    db.close();
    copyFileSync(path, join(dir, 'copy.sqlite'));
    const again = openDatabase(join(dir, 'copy.sqlite'));
    expect(migrate(again, join(dir, 'copy.sqlite'))).toBe(MIGRATIONS.length);
    expect(readdirSync(dir).filter((f) => f.startsWith('copy.sqlite.pre-'))).toEqual([]);
    expect(existsSync(path)).toBe(true);
  });
});
