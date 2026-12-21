import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CommandResult, EmployeeSession } from './bridge.js';
import {
  ANNA, BEN, CHEF, DEV_A, DEV_B, KARL, LOC, O_CHEESE, G_EXTRA, P_BEER, P_SOLD_OUT, P_OPEN, PINS, PL_TERRACE, PR_BAR, PR_KITCHEN, PR_TERRACE, T1, T2, T_INACTIVE, T_TERRACE, U,
  assertionFor, beerLine, burgerLine, envelope, harness, masterData, type Harness,
} from '../test/fixtures.js';

const open = (orderId: string, tableId: string, o = {}) => envelope({ type: 'order.open', orderId, serviceType: 'TABLE', tableIds: [tableId], guestCount: 2, customerName: null, pickupAt: null }, o);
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

describe('[TST-048] [SEC-003] [AUTH-013] [AUTH-014] [AUTH-016] Geräte und Mitarbeiter an der Bridge', () => {
  it('[SEC-003] Gerät weist sich mit signierter Behauptung aus; Wiederholung, fremde Zielgruppe und deaktivierte Geräte werden abgewiesen', async () => {
    const h = await harness();
    const a = await assertionFor(h, DEV_A);
    const { token } = await h.bridge.deviceToken(DEV_A, a);
    expect(h.bridge.authenticateDevice(token)).toBe(DEV_A);
    await expect(h.bridge.deviceToken(DEV_A, a)).rejects.toMatchObject({ code: 'DEVICE_ASSERTION_INVALID' }); // Wiederholung
    const cloudAssertion = await h.devices[DEV_A]!.assertion(DEV_A); // für die Cloud bestimmt
    await expect(h.bridge.deviceToken(DEV_A, cloudAssertion)).rejects.toMatchObject({ code: 'DEVICE_ASSERTION_INVALID' });
    await expect(h.bridge.deviceToken(DEV_B, await assertionFor(h, DEV_A))).rejects.toMatchObject({ code: 'DEVICE_ASSERTION_INVALID' });
    expect(() => h.bridge.authenticateDevice('falsch')).toThrow(expect.objectContaining({ code: 'UNAUTHENTICATED' }));
    h.bridge.applyMasterData({ ...h.md, version: 2, devices: h.md.devices.map((d) => (d.id === DEV_A ? { ...d, active: false } : d)) });
    expect(() => h.bridge.authenticateDevice(token)).toThrow(expect.objectContaining({ code: 'DEVICE_REVOKED' }));
    h.clock.advance(901_000);
  });

  it('[AUTH-013] PIN-Anmeldung offline gegen den Schnappschuss; Sperre nach 5 Fehlversuchen; Audit', async () => {
    const h = await harness();
    const { token } = await h.bridge.deviceToken(DEV_A, await assertionFor(h, DEV_A));
    for (let i = 0; i < 5; i++) await expect(h.bridge.pinLogin(DEV_A, ANNA, '0000')).rejects.toMatchObject({ status: 401, code: 'AUTH_PIN_INVALID' });
    await expect(h.bridge.pinLogin(DEV_A, ANNA, PINS[ANNA]!)).rejects.toMatchObject({ status: 423, code: 'AUTH_PIN_LOCKED' });
    await expect(h.bridge.pinLogin(DEV_A, U(999), '1234')).rejects.toMatchObject({ code: 'AUTH_PIN_INVALID' });
    const actions = (h.db.prepare('SELECT action FROM audit_local ORDER BY id').all() as { action: string }[]).map((r) => r.action);
    expect(actions.filter((a) => a === 'auth.pin.failed')).toHaveLength(4);
    expect(actions).toContain('auth.pin.locked');
    expect(h.bridge.staffList().map((s) => s.displayName)).toEqual(['Anna', 'Ben', 'Chef', 'Karl']);
    void token;
  });

  it('[AUTH-016] Sitzung endet nach 60 s ohne Aktion; jede Aktion verlängert', async () => {
    const h = await harness();
    const { token } = await h.bridge.deviceToken(DEV_A, await assertionFor(h, DEV_A));
    const { sessionToken, idleTimeoutSeconds } = await h.bridge.pinLogin(DEV_A, ANNA, PINS[ANNA]!);
    expect(idleTimeoutSeconds).toBe(60);
    h.clock.advance(50_000);
    h.bridge.authenticateSession(DEV_A, sessionToken);
    h.clock.advance(50_000);
    h.bridge.authenticateSession(DEV_A, sessionToken);
    expect(() => h.bridge.authenticateSession(DEV_B, sessionToken)).toThrow(expect.objectContaining({ code: 'SESSION_REQUIRED' }));
    h.clock.advance(61_000);
    expect(() => h.bridge.authenticateSession(DEV_A, sessionToken)).toThrow(expect.objectContaining({ code: 'SESSION_EXPIRED' }));
    void token;
  });

  it('[AUTH-014] ohne Cloud-Kontakt nach 72 h melden sich nur noch Rollen mit offline.extended an', async () => {
    const h = await harness();
    h.clock.advance(73 * 3_600_000);
    await expect(h.bridge.pinLogin(DEV_A, ANNA, PINS[ANNA]!)).rejects.toMatchObject({ status: 403, code: 'RIGHTS_SNAPSHOT_EXPIRED' });
    await expect(h.bridge.pinLogin(DEV_A, CHEF, PINS[CHEF]!)).resolves.toMatchObject({ employee: { displayName: 'Chef' } });
  });

  it('[ARC-007] ohne Stammdaten ist die Bridge nicht betriebsbereit; fremder Standort wird abgewiesen', async () => {
    const h = await harness();
    const { openDatabase } = await import('../store/database.js');
    const { BridgeCore } = await import('./bridge.js');
    const empty = new BridgeCore({ db: openDatabase(':memory:'), clock: h.clock, tenantId: h.md.tenantId, locationId: LOC, transport: h.printers.transport });
    expect(() => empty.staffList()).toThrow(expect.objectContaining({ status: 503, code: 'BRIDGE_NOT_PROVISIONED' }));
    expect(() => empty.applyMasterData({ ...h.md, locationId: U(3) })).toThrow(expect.objectContaining({ code: 'MASTER_DATA_WRONG_LOCATION' }));
    expect(() => h.bridge.applyMasterData({ ...h.md, version: 0 })).toThrow(expect.objectContaining({ code: 'MASTER_DATA_OUTDATED' }));
    expect(() => h.bridge.applyMasterData({ ...h.md, staff: [{ employeeId: ANNA, displayName: 'x', pinHash: '1234', grants: [] }] })).toThrow();
  });
});

describe('[TST-048] [OFF-002] [OFF-003] [OFF-005] [OFF-019] [OFF-026] [PERM-005] Befehle an der Bridge', () => {
  it('[OFF-005] angenommen mit locationSeq, dauerhaft im Journal; Wiederholung wirkt nicht doppelt', async () => {
    const h = await harness();
    const s = await login(h);
    const o = open(U(500), T1);
    const r = accepted(await h.bridge.submitCommand(s, o));
    expect(r).toMatchObject({ locationSeq: 1, duplicate: false });
    expect(accepted(await h.bridge.submitCommand(s, o))).toMatchObject({ locationSeq: 1, duplicate: true });
    expect(h.db.prepare('SELECT COUNT(*) AS n FROM journal').get()).toEqual({ n: 1 });
    expect(() => h.db.prepare('DELETE FROM journal').run()).toThrow(/append-only/);
    expect(() => h.db.prepare("UPDATE journal SET envelope = '{}'").run()).toThrow(/append-only/);
  });

  it('[OFF-019] fachliche Zeit setzt die Bridge; Gerätezeit bleibt erhalten; Abweichung > 2 min wird gemeldet', async () => {
    const h = await harness();
    const s = await login(h);
    const r = accepted(await h.bridge.submitCommand(s, open(U(500), T1, { issuedAt: '2026-12-21T10:55:00.000Z' })));
    expect(r).toMatchObject({ clockSkewMs: 300_000, clockSkewWarning: true });
    const row = h.db.prepare('SELECT envelope, device_issued_at FROM journal').get() as { envelope: string; device_issued_at: string };
    expect(JSON.parse(row.envelope).issuedAt).toBe('2026-12-21T11:00:00.000Z');
    expect(row.device_issued_at).toBe('2026-12-21T10:55:00.000Z');
    expect(h.bridge.state.orders[U(500)]!.openedAt).toBe('2026-12-21T11:00:00.000Z');
  });

  it('[SEC-002] Gerät und Mitarbeiter müssen zur Sitzung passen; eine selbst gesetzte Freigabe wird ignoriert', async () => {
    const h = await harness();
    const s = await login(h);
    expect(await h.bridge.submitCommand(s, open(U(500), T1, { actorId: CHEF }))).toMatchObject({ status: 'rejected', error: { code: 'SESSION_MISMATCH' } });
    expect(await h.bridge.submitCommand(s, open(U(501), T1, { deviceId: DEV_B }))).toMatchObject({ status: 'rejected', error: { code: 'SESSION_MISMATCH' } });
    accepted(await h.bridge.submitCommand(s, open(U(502), T1)));
    accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.addLine', orderId: U(502), line: burgerLine(U(600)) })));
    accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.send', orderId: U(502), sendId: U(700), lineIds: null })));
    h.clock.advance(10 * 60_000);
    const voidCmd = (approvedBy: string | null) => envelope({ type: 'order.voidLine', orderId: U(502), lineId: U(600), quantity: 1, reason: 'Erreur' }, { approvedBy });
    expect(await h.bridge.submitCommand(s, voidCmd(CHEF))).toMatchObject({ status: 'rejected', error: { code: 'APPROVAL_REQUIRED' } });
  });

  it('[PERM-005] Manager-Freigabe per PIN für genau eine Aktion; beide Personen im Audit; falsche PIN und Selbstfreigabe abgewiesen', async () => {
    const h = await harness();
    const s = await login(h);
    accepted(await h.bridge.submitCommand(s, open(U(502), T1)));
    accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.addLine', orderId: U(502), line: burgerLine(U(600), { quantity: 2 }) })));
    accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.send', orderId: U(502), sendId: U(700), lineIds: null })));
    h.clock.advance(10 * 60_000);
    const voidCmd = () => envelope({ type: 'order.voidLine', orderId: U(502), lineId: U(600), quantity: 1, reason: 'Plat renvoyé' });
    await expect(h.bridge.submitCommand(s, voidCmd(), { employeeId: CHEF, pin: '0000' })).rejects.toMatchObject({ code: 'AUTH_PIN_INVALID' });
    expect(await h.bridge.submitCommand(s, voidCmd(), { employeeId: ANNA, pin: PINS[ANNA]! })).toMatchObject({ status: 'rejected', error: { code: 'APPROVAL_SELF' } });
    expect(await h.bridge.submitCommand(s, voidCmd(), { employeeId: BEN, pin: PINS[BEN]! })).toMatchObject({ status: 'rejected', error: { code: 'APPROVAL_INSUFFICIENT' } });
    accepted(await h.bridge.submitCommand(s, voidCmd(), { employeeId: CHEF, pin: PINS[CHEF]! }));
    // die nächste Aktion braucht wieder eine eigene Freigabe
    expect(await h.bridge.submitCommand(s, voidCmd())).toMatchObject({ status: 'rejected', error: { code: 'APPROVAL_REQUIRED' } });
    const audit = h.db.prepare("SELECT employee_id, approved_by, reason, location_seq FROM audit_local WHERE action = 'order.line.voided'").all();
    expect(audit).toEqual([{ employee_id: ANNA, approved_by: CHEF, reason: 'Plat renvoyé', location_seq: 4 }]);
  });

  it('[K-31] Preis-Snapshot wird gegen den Katalog geprüft (Preis, Bereichspreis, Steuerklasse, Modifier, ausverkauft, Tische)', async () => {
    const h = await harness();
    const s = await login(h);
    accepted(await h.bridge.submitCommand(s, open(U(500), T1)));
    accepted(await h.bridge.submitCommand(s, open(U(501), T_TERRACE)));
    const add = (orderId: string, line: object) => h.bridge.submitCommand(s, envelope({ type: 'order.addLine', orderId, line } as never));
    expect(await add(U(500), burgerLine(U(601), { product: { ...burgerLine(U(0)).product, unitPriceCents: 100 } }))).toMatchObject({ status: 'rejected', error: { code: 'PRICE_MISMATCH', details: { expected: 1850 } } });
    expect(await add(U(500), burgerLine(U(602), { product: { ...burgerLine(U(0)).product, taxClassId: U(31) } }))).toMatchObject({ status: 'rejected', error: { code: 'SNAPSHOT_MISMATCH' } });
    expect(await add(U(500), burgerLine(U(603), { modifiers: [] }))).toMatchObject({ status: 'rejected', error: { code: 'MODIFIER_INVALID' } }); // Garstufe Pflicht
    expect(await add(U(500), burgerLine(U(604), { modifiers: [...burgerLine(U(0)).modifiers, { optionId: O_CHEESE, groupId: G_EXTRA, name: 'Fromage', kitchenName: '+FROMAGE', priceDeltaCents: 0, quantity: 1, allergenKeys: [] }] }))).toMatchObject({ status: 'rejected', error: { code: 'PRICE_MISMATCH' } });
    expect(await add(U(500), { ...beerLine(U(605)), product: { ...beerLine(U(0)).product, productId: P_SOLD_OUT, stationId: U(40), taxClassId: U(30) } })).toMatchObject({ status: 'rejected', error: { code: 'PRODUCT_UNAVAILABLE', details: { reason: 'SOLD_OUT' } } });
    expect(await add(U(500), { ...beerLine(U(606)), product: { ...beerLine(U(0)).product, productId: U(999) } })).toMatchObject({ status: 'rejected', error: { code: 'UNKNOWN_PRODUCT' } });
    // Terrasse: eigener Preis (5,00 statt 4,50)
    expect(await add(U(501), beerLine(U(607)))).toMatchObject({ status: 'rejected', error: { code: 'PRICE_MISMATCH', details: { expected: 500, priceListId: PL_TERRACE } } });
    accepted(await add(U(501), beerLine(U(608), 500, PL_TERRACE)));
    accepted(await add(U(500), burgerLine(U(609))));
    expect(await h.bridge.submitCommand(s, open(U(502), T_INACTIVE))).toMatchObject({ status: 'rejected', error: { code: 'TABLE_INACTIVE' } });
    expect(await h.bridge.submitCommand(s, open(U(503), U(998)))).toMatchObject({ status: 'rejected', error: { code: 'UNKNOWN_TABLE' } });
    // offener Artikel des Katalogs: Preis frei, aber nur mit order.price.override (Domäne)
    const openItem = { ...beerLine(U(610)), product: { ...beerLine(U(0)).product, productId: P_OPEN, stationId: U(40), taxClassId: U(30), openItem: true, unitPriceCents: 1234, priceListId: null } };
    expect(await add(U(500), openItem)).toMatchObject({ status: 'rejected', error: { code: 'FORBIDDEN' } });
    expect(await add(U(500), { ...openItem, lineId: U(612), product: { ...openItem.product, productId: null } })).toMatchObject({ status: 'rejected', error: { code: 'SNAPSHOT_MISMATCH' } });
    // Ablehnung bleibt bei Wiederholung dieselbe (idempotent, auch nach Neustart)
    const e = envelope({ type: 'order.addLine', orderId: U(500), line: burgerLine(U(611), { modifiers: [] }) } as never);
    await h.bridge.submitCommand(s, e);
    expect(await h.reopen().submitCommand(s, e)).toMatchObject({ status: 'rejected', duplicate: true, error: { code: 'MODIFIER_INVALID' } });
  });

  it('[CAT-012] ausverkauft schalten: sofort wirksam und an alle Geräte verteilt, mit Recht und Audit', async () => {
    const h = await harness();
    const s = await login(h);
    const msgs: unknown[] = [];
    h.bridge.subscribe((m) => msgs.push(m));
    h.bridge.setSoldOut(s, P_BEER, true);
    expect(msgs).toContainEqual({ type: 'soldOut', productId: P_BEER, soldOut: true });
    expect(h.bridge.snapshot().soldOut[P_BEER]).toBe(true);
    accepted(await h.bridge.submitCommand(s, open(U(500), T1)));
    expect(await h.bridge.submitCommand(s, envelope({ type: 'order.addLine', orderId: U(500), line: beerLine(U(600)) }))).toMatchObject({ status: 'rejected', error: { code: 'PRODUCT_UNAVAILABLE' } });
    expect(h.reopen().snapshot().soldOut[P_BEER]).toBe(true); // übersteht Neustart
    h.bridge.setSoldOut(s, P_SOLD_OUT, false);
    expect(h.bridge.snapshot().soldOut[P_SOLD_OUT]).toBe(false);
    const k = await login(h, KARL, DEV_B);
    h.bridge.setSoldOut(k, P_BEER, false); // Küche darf ebenfalls
    expect(() => h.bridge.setSoldOut(k, U(999), true)).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
  });
});

describe('[TST-048] [OFF-005] [OFF-017] Neustart und Dauerhaftigkeit', () => {
  it('[OFF-005] nach Neustart ist der Zustand identisch; neue Tische aus den Stammdaten kommen hinzu', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'boho-bridge-'));
    const h = await harness(join(dir, 'bridge.db'));
    expect(h.db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(h.db.pragma('synchronous', { simple: true })).toBe(2); // FULL
    const s = await login(h);
    accepted(await h.bridge.submitCommand(s, open(U(500), T1)));
    accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.addLine', orderId: U(500), line: burgerLine(U(600)) })));
    const before = h.bridge.state;
    const again = h.reopen();
    expect(again.state).toEqual(before);
    expect(again.lastSeq).toBe(2);
    const md2 = { ...h.md, version: 2, tables: [...h.md.tables.filter((t) => t.id !== T2), { id: U(25), name: '5', areaId: null, seats: 2, active: true }] };
    again.applyMasterData(md2);
    expect(Object.keys(again.state.tables)).toContain(U(25));
    expect(again.state.tables[T2]).toBeDefined(); // entfernter Tisch bleibt bekannt (Journal bleibt wiederherstellbar)
    expect(again.state.orders[U(500)]!.lines).toHaveLength(1);
  });

  it('[OFF-017] schlägt das Schreiben fehl, wird nichts bestätigt und der Zustand bleibt konsistent', async () => {
    const h = await harness();
    const s = await login(h);
    accepted(await h.bridge.submitCommand(s, open(U(500), T1)));
    h.db.exec("CREATE TRIGGER boom BEFORE INSERT ON journal BEGIN SELECT RAISE(ABORT, 'disk full'); END;");
    await expect(h.bridge.submitCommand(s, open(U(501), T2))).rejects.toThrow(/disk full/);
    expect(h.bridge.state.orders[U(501)]).toBeUndefined();
    expect(h.bridge.lastSeq).toBe(1);
    h.db.exec('DROP TRIGGER boom');
    expect(accepted(await h.bridge.submitCommand(s, open(U(501), T2))).locationSeq).toBe(2);
  });
});

describe('[TST-048] [PRT-004] [PRT-005] [PRT-006] [PRT-011] [PRT-018] [NFR-003] Druck über die Bridge', () => {
  async function orderWithSend(h: Harness, tableId = T1) {
    const s = await login(h);
    accepted(await h.bridge.submitCommand(s, open(U(500), tableId)));
    accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.setAllergyNote', orderId: U(500), seat: null, note: 'Arachides' })));
    accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.addLine', orderId: U(500), line: burgerLine(U(600), { kitchenNote: 'sans oignons' }) })));
    accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.addLine', orderId: U(500), line: tableId === T_TERRACE ? beerLine(U(601), 500, PL_TERRACE) : beerLine(U(601)) })));
    const r = accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.send', orderId: U(500), sendId: U(700), lineIds: null })));
    return { s, r };
  }

  it('[NFR-003] [PRT-006] Senden legt die Aufträge in derselben Transaktion an: Küche Sammelbon, Bar Einzelbon in Stationssprache', async () => {
    const h = await harness();
    const t0 = performance.now();
    const { r } = await orderWithSend(h);
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(r.printJobIds).toEqual([`${U(700)}:${U(40)}:${PR_KITCHEN}:1`, `${U(700)}:${U(41)}:${PR_BAR}:1`]);
    const rows = h.db.prepare('SELECT printer_id, status, locale FROM print_jobs ORDER BY id').all();
    expect(rows).toEqual([{ printer_id: PR_KITCHEN, status: 'QUEUED', locale: 'fr' }, { printer_id: PR_BAR, status: 'QUEUED', locale: 'de' }]);
    await h.bridge.spooler.tick();
    const kitchen = h.printers.printed.find((p) => p.printerId === PR_KITCHEN)!.text;
    expect(kitchen).toContain('Cuisine');
    expect(kitchen).toContain('BURGER D');
    expect(kitchen).toContain('Arachides');
    expect(h.printers.printed.find((p) => p.printerId === PR_BAR)!.text).toContain('Tisch 1');
    expect(h.db.prepare("SELECT COUNT(*) AS n FROM print_jobs WHERE status = 'PRINTED'").get()).toEqual({ n: 2 });
  });

  it('[PRT-006] Bereichsroute: Terrassen-Bestellung druckt an der Bar auf dem Terrassendrucker', async () => {
    const h = await harness();
    const { r } = await orderWithSend(h, T_TERRACE);
    expect(r.printJobIds).toContain(`${U(700)}:${U(41)}:${PR_TERRACE}:1`);
    expect(r.printJobIds.some((id) => id.includes(PR_BAR))).toBe(false);
  });

  it('[PRT-005] [Szenario 5] Drucker aus: Wiederholung mit Abstand, dann Ersatzdrucker mit Alarm; Status sichtbar', async () => {
    const h = await harness();
    h.printers.fail(PR_KITCHEN, ...Array.from({ length: 3 }, () => ({ kind: 'NOT_PRINTED' as const, reason: 'connect_failed' as const })));
    const events: unknown[] = [];
    h.bridge.subscribe((m) => m.type === 'print.status' && events.push(m));
    await orderWithSend(h);
    await h.bridge.spooler.tick();
    expect(h.bridge.printerStatus().find((p) => p.printerId === PR_KITCHEN)).toMatchObject({ queued: 1, lastError: 'NOT_PRINTED:connect_failed' });
    h.clock.advance(2_000);
    await h.bridge.spooler.tick();
    h.clock.advance(1_000);
    await h.bridge.spooler.tick(); // noch nicht fällig (5 s)
    expect(h.printers.printed.filter((p) => p.printerId === PR_BAR)).toHaveLength(1);
    h.clock.advance(4_000);
    await h.bridge.spooler.tick(); // dritter Fehlschlag → Ersatzdrucker
    expect(events).toContainEqual(expect.objectContaining({ status: 'RETRYING', alert: 'fallback', printerId: PR_BAR }));
    await h.bridge.spooler.tick();
    const fallback = h.printers.printed.filter((p) => p.printerId === PR_BAR);
    expect(fallback).toHaveLength(2);
    expect(fallback[1]!.text).toContain('Cuisine');
    expect(h.db.prepare("SELECT status FROM print_jobs WHERE printer_id = ? AND ticket_id LIKE ?").get(PR_BAR, `${U(700)}:${U(40)}`)).toEqual({ status: 'PRINTED' });
    expect(h.db.prepare('SELECT COUNT(*) AS n FROM print_attempts').get()).toEqual({ n: 5 });
  });

  it('[PRT-011] [PRT-004] Absturz während des Sendens: nach Neustart als WIEDERHOLUNG gedruckt', async () => {
    const h = await harness();
    await orderWithSend(h);
    h.db.prepare("UPDATE print_jobs SET status = 'SENDING' WHERE printer_id = ?").run(PR_KITCHEN);
    const again = h.reopen();
    expect(h.db.prepare('SELECT status FROM print_jobs WHERE printer_id = ?').get(PR_KITCHEN)).toEqual({ status: 'RETRYING' });
    await again.spooler.tick();
    expect(h.printers.printed.find((p) => p.printerId === PR_KITCHEN)!.text).toContain('RÉPÉTITION');
  });

  it('[PRT-011] unbekannter Ausgang wird beim nächsten Versuch als WIEDERHOLUNG gekennzeichnet; Wiederholung eines Befehls erzeugt keine doppelten Aufträge', async () => {
    const h = await harness();
    h.printers.fail(PR_KITCHEN, { kind: 'UNKNOWN_OUTCOME', reason: 'confirmation_timeout' });
    const { s } = await orderWithSend(h);
    await h.bridge.spooler.tick();
    h.clock.advance(2_000);
    await h.bridge.spooler.tick();
    const k = h.printers.printed.filter((p) => p.printerId === PR_KITCHEN);
    expect(k).toHaveLength(2);
    expect(k[0]!.text).not.toContain('RÉPÉTITION');
    expect(k[1]!.text).toContain('RÉPÉTITION');
    const n = (h.db.prepare('SELECT COUNT(*) AS n FROM print_jobs').get() as { n: number }).n;
    const sendAgain = h.db.prepare('SELECT envelope FROM journal WHERE location_seq = 5').get() as { envelope: string };
    await h.bridge.submitCommand(s, JSON.parse(sendAgain.envelope));
    expect(h.db.prepare('SELECT COUNT(*) AS n FROM print_jobs').get()).toEqual({ n });
  });

  it('[PRT-012] Testseite vom POS nur mit Recht; KDS-Stationen drucken nicht', async () => {
    const h = await harness();
    const anna = await login(h);
    expect(() => h.bridge.printTestPage(anna, PR_BAR, 'fr')).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
    const chef = await login(h, CHEF, DEV_B);
    h.bridge.printTestPage(chef, PR_BAR, 'de');
    await h.bridge.spooler.tick();
    expect(h.printers.printed[0]).toMatchObject({ printerId: PR_BAR });
    expect(h.printers.printed[0]!.text).toContain('192.0.2.11');
    expect(() => h.bridge.printTestPage(chef, U(999), 'de')).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
  });
});

describe('[TST-048] Stammdaten-Fixture', () => {
  it('erzeugt gültige Stammdaten', async () => {
    const md = await masterData({});
    expect(md.staff).toHaveLength(4);
  });
});
