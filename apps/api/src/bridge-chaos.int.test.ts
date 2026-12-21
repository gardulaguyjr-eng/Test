/**
 * [TST-053] Gesamttest Bridge ↔ Cloud (Modul 2.12): echte Bridge (SQLite, Journal, Druck) gegen die echte
 * API (PostgreSQL), dazwischen eine gestörte Verbindung. Kritische Szenarien 1, 4 und 6 sowie OFF-022:
 * Internetausfall während des Betriebs, verlorene Antworten, doppelte, verspätete und umsortierte Anfragen.
 * Erwartung: Das Restaurant arbeitet ohne Unterbrechung weiter; nach der Störung stimmen Cloud und Bridge
 * überein, nichts fehlt und nichts ist doppelt.
 */
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolvePrice } from '@boho/domain';
import { createTestDevice, type TestDevice } from '@boho/test-utils';
import { BridgeCore, CloudClient, CloudSync, openDatabase, systemClock } from '@boho/local-bridge/testing';
import { PIN, createHarness, type Client, type Harness } from './test/harness.js';

let h: Harness;
let owner: Client;
let baseUrl: string;
let bridge: BridgeCore;
let sync: CloudSync;
let pos: { deviceId: string; dev: TestDevice };
const printed: string[] = [];
const timings = { command: [] as number[], send: [] as number[] };
const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.ceil(xs.length * 0.95) - 1]!;

const A = () => h.seed.tenants['demo-bistro']!;

/** deterministischer Zufall (Mulberry32), damit ein Fehlschlag reproduzierbar ist */
function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Mode = 'ok' | 'down' | 'chaos';
const net = {
  mode: 'ok' as Mode,
  random: rng(Number(process.env.CHAOS_SEED ?? 20261221)),
  stats: { requests: 0, dropped: 0, lostResponses: 0, duplicated: 0, replayedLate: 0, delayed: 0 },
  /** zurückgehaltene Kopien von Uploads, die später (nach neueren Uploads) zugestellt werden */
  late: [] as (() => Promise<unknown>)[],
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** gestörte Verbindung zwischen Bridge und Cloud */
const chaosFetch: typeof fetch = async (input, init) => {
  net.stats.requests++;
  if (net.mode === 'down') throw new TypeError('fetch failed (Internet getrennt)');
  if (net.mode === 'ok') return fetch(input, init);
  const r = net.random;
  const url = String(input);
  const isPush = url.endsWith('/sync/push');
  if (r() < 0.15) {
    net.stats.dropped++;
    throw new TypeError('fetch failed (Anfrage verloren)');
  }
  if (r() < 0.3) {
    net.stats.delayed++;
    await sleep(Math.floor(r() * 40));
  }
  if (isPush && r() < 0.35) {
    // verspätete Kopie derselben Anfrage, die erst nach späteren Uploads eintrifft (umsortiert)
    net.stats.replayedLate++;
    const body = init?.body;
    const headers = init?.headers;
    net.late.push(() => fetch(input, { method: 'POST', headers, body }));
  }
  if (r() < 0.2) {
    // doppelt gesendet: zwei gleichzeitige Zustellungen
    net.stats.duplicated++;
    const [a] = await Promise.all([fetch(input, init), fetch(input, { ...init })]);
    return a;
  }
  const res = await fetch(input, init);
  if (r() < 0.2) {
    // Cloud hat verarbeitet, die Antwort geht verloren (Szenario 4)
    net.stats.lostResponses++;
    await res.arrayBuffer();
    throw new TypeError('fetch failed (Antwort verloren)');
  }
  return res;
};
async function flushLate() {
  while (net.late.length > 0) {
    const batch = net.late.splice(0).reverse(); // umgekehrte Reihenfolge
    for (const send of batch) await send();
  }
}

async function pair(type: 'POS' | 'BRIDGE', name: string) {
  const code = await owner.post('/devices/pairing-codes', { locationId: A().locationId, type, name });
  expect(code.status).toBe(201);
  const dev = createTestDevice();
  const p = await h.client().post('/devices/pair', { code: code.body.code, publicKeyPem: dev.publicKeyPem, appVersion: '0.2.0' });
  expect(p.status).toBe(201);
  return { deviceId: p.body.deviceId as string, dev };
}

async function session(employeeName: string) {
  const employeeId = (await h.db.owner.employee.findFirstOrThrow({ where: { displayName: employeeName, tenantId: A().tenantId } })).id;
  const { token } = await bridge.deviceToken(pos.deviceId, await pos.dev.assertion(pos.deviceId, `boho-bridge:${A().locationId}`));
  const dev = bridge.authenticateDevice(token);
  const { sessionToken } = await bridge.pinLogin(dev, employeeId, PIN);
  return { s: bridge.authenticateSession(dev, sessionToken), employeeId };
}

/** Position so, wie ein Tablet sie aus dem Katalog der Bridge bildet (Preis zur aktuellen Zeit und zum Bereich des Tisches) */
function line(lineId: string, tableId: string) {
  const md = bridge.masterData!;
  const p = md.products.find((x) => x.id === A().catalog!.productIds.FRIES)!;
  const areaId = md.tables.find((t) => t.id === tableId)!.areaId;
  const price = resolvePrice(md.priceLists, { productId: p.id, variantId: null, areaId, saleContext: 'DINE_IN', at: new Date(), timeZone: md.timeZone })!;
  return {
    lineId,
    product: { productId: p.id, variantId: null, sku: null, name: 'Frites', kitchenName: 'FRITES', taxClassId: p.taxClassId, stationId: p.stationId, allergenKeys: [], unitPriceCents: price.priceCents, priceListId: price.priceListId, openItem: false, manualPrice: false },
    quantity: 1, modifiers: [], note: null, kitchenNote: null, seat: null, courseId: null, hold: false, components: null,
  };
}

/** ein Gast am Tisch: öffnen, zwei Positionen, an die Küche, Gästezahl ändern */
async function serveTable(employeeName: string, tableKey: string) {
  const { s, employeeId } = await session(employeeName);
  const orderId = randomUUID();
  const tableId = A().floor!.tableIds[tableKey]!;
  const env = (command: Record<string, unknown>) => ({ eventId: randomUUID(), schemaVersion: 1, issuedAt: new Date().toISOString(), deviceId: pos.deviceId, actorId: employeeId, approvedBy: null, command });
  const cmds = [
    env({ type: 'order.open', orderId, serviceType: 'TABLE', tableIds: [tableId], guestCount: 2, customerName: null, pickupAt: null }),
    env({ type: 'order.addLine', orderId, line: line(randomUUID(), tableId) }),
    env({ type: 'order.addLine', orderId, line: line(randomUUID(), tableId) }),
    env({ type: 'order.send', orderId, sendId: randomUUID(), lineIds: null }),
    env({ type: 'order.setGuests', orderId, guestCount: 3 }),
  ];
  for (const c of cmds) {
    const t0 = performance.now();
    const r = await bridge.submitCommand(s, c);
    const ms = performance.now() - t0;
    // „Senden“ legt die Küchenbons in derselben Transaktion in die Druckwarteschlange (NFR-003)
    (c.command.type === 'order.send' ? timings.send : timings.command).push(ms);
    expect(r.status, JSON.stringify(r)).toBe('accepted');
    // doppelter Tipp am Tablet (Szenario 2): dieselbe eventId wirkt nur einmal
    expect(await bridge.submitCommand(s, c)).toMatchObject({ status: 'accepted', duplicate: true });
  }
  return orderId;
}

/** Abgleich, bis die Cloud alles quittiert hat (höchstens `max` Durchläufe) */
async function syncUntilDone(max: number) {
  for (let i = 0; i < max; i++) {
    const r = await sync.runOnce();
    if (r.ok && bridge.cloudStatus.cloudAckedSeq === bridge.lastSeq && Number(bridge.getMeta('cloud_audit_seq') ?? 0) === bridge.lastAuditSeq) return i + 1;
  }
  throw new Error(`nach ${max} Durchläufen nicht abgeglichen: ${JSON.stringify(bridge.cloudStatus)}`);
}

beforeAll(async () => {
  h = await createHarness('boho_test_api_chaos');
  owner = await h.login('owner@demo-bistro.example.com');
  await h.app.listen(0, '127.0.0.1');
  baseUrl = `http://127.0.0.1:${(h.app.getHttpServer().address() as AddressInfo).port}/api/v1`;
  const b = await pair('BRIDGE', 'Bridge Chaos');
  pos = await pair('POS', 'Tablet Chaos');
  bridge = new BridgeCore({
    db: openDatabase(':memory:'),
    clock: systemClock,
    tenantId: A().tenantId,
    locationId: A().locationId,
    transport: async (data) => {
      printed.push(Buffer.from(data).toString('latin1'));
      return { kind: 'PRINTED' };
    },
  });
  const cloud = new CloudClient({ baseUrl, deviceId: b.deviceId, privateKeyPem: b.dev.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), fetchImpl: chaosFetch, timeoutMs: 5000 });
  sync = new CloudSync({ bridge, cloud, clock: systemClock, maxBackoffMs: 10 });
});
afterAll(async () => {
  await sync?.stop();
  await bridge?.spooler.stop();
  await h?.close();
});

describe('[TST-053] [OFF-022] [TST-010] [TST-011] Bridge ↔ Cloud unter Störungen', () => {
  const orders: string[] = [];

  it('[OFF-007] Einrichtung: Bridge holt Stammdaten aus der Cloud', async () => {
    expect(bridge.masterData).toBeNull();
    await syncUntilDone(1);
    expect(bridge.masterData).not.toBeNull();
    expect(bridge.cloudStatus.online).toBe(true);
  });

  it('[OFF-001] [OFF-011] Szenario 1: Internet fällt während des Service aus – Bestellungen und Küchenbons laufen weiter', async () => {
    bridge.spooler.start();
    orders.push(await serveTable('Alex Service', '1'));
    net.mode = 'down';
    expect((await sync.runOnce()).ok).toBe(false);
    expect(bridge.cloudStatus.online).toBe(false);
    for (const t of ['2', '3', '4']) {
      orders.push(await serveTable('Alex Service', t));
    }
    for (let i = 0; i < 50 && printed.length < 4; i++) await sleep(20);
    expect(printed.length).toBeGreaterThanOrEqual(4); // ein Bon je Tisch, ohne Cloud
    expect(bridge.cloudStatus.cloudAckedSeq).toBeLessThan(bridge.lastSeq);
  });

  it('[OFF-004] [OFF-006] Szenarien 4 und 6: Wiederverbindung über gestörte Leitung – doppelt, verspätet, umsortiert, verloren', async () => {
    net.mode = 'chaos';
    // Service läuft weiter, während die Bridge über die gestörte Leitung nachträgt
    for (const t of ['5', '6', 'V1', 'V2', 'V3', 'T1', 'T2', 'T3', 'T4']) {
      orders.push(await serveTable('Alex Service', t));
      await sync.runOnce();
    }
    const runs = await syncUntilDone(200);
    expect(runs).toBeGreaterThan(0);
    // verspätete Kopien alter Uploads treffen erst jetzt ein – sie dürfen nichts mehr ändern
    await flushLate();
    net.mode = 'ok';
    await syncUntilDone(3);
    const s = net.stats;
    console.warn(`[TST-053] Störungen (Seed ${process.env.CHAOS_SEED ?? 20261221}): ${JSON.stringify(s)}, Durchläufe bis abgeglichen: ${runs}`);
    // die Störungen sind tatsächlich aufgetreten
    expect(s.dropped + s.lostResponses).toBeGreaterThan(0);
    expect(s.duplicated + s.replayedLate).toBeGreaterThan(0);
  });

  it('[OFF-005] [ARC-009] [DB-017] Ergebnis: Cloud und Bridge stimmen überein – nichts fehlt, nichts doppelt, keine Konflikte', async () => {
    const events = await h.db.owner.domainEvent.findMany({ where: { locationId: A().locationId }, orderBy: { locationSeq: 'asc' } });
    expect(events).toHaveLength(bridge.lastSeq);
    expect(events.map((e) => e.locationSeq)).toEqual(Array.from({ length: bridge.lastSeq }, (_, i) => i + 1));
    expect(new Set(events.map((e) => e.eventId)).size).toBe(events.length);
    const local = bridge.entriesAfter(0).map((e) => e.envelope.eventId);
    expect(events.map((e) => e.eventId)).toEqual(local);

    for (const id of orders) {
      const cloud = await h.db.owner.orderProjection.findUniqueOrThrow({ where: { id } });
      const mine = bridge.state.orders[id]!;
      expect(cloud).toMatchObject({ status: 'OPEN', lineCount: 2, guestCount: 3 });
      expect(cloud.totalCents).toBe(mine.lines.reduce((sum, l) => sum + l.product.unitPriceCents * l.quantity, 0));
      expect(mine.guestCount).toBe(cloud.guestCount);
      expect(mine.lines).toHaveLength(cloud.lineCount);
    }
    const audit = await h.db.owner.auditLog.count({ where: { tenantId: A().tenantId, source: 'bridge' } });
    expect(audit).toBe(bridge.lastAuditSeq);
    const conflicts = await owner.get('/sync/conflicts?open=true');
    expect(conflicts.body.items).toEqual([]);
    expect(bridge.cloudStatus).toMatchObject({ online: true, cloudAckedSeq: bridge.lastSeq });
  });

  it('[NFR-001] [NFR-003] Befehl an der Bridge < 200 ms, Küchenbon in der Warteschlange < 300 ms (p95), auch ohne Cloud', () => {
    const c = p95(timings.command);
    const k = p95(timings.send);
    // Messwerte für den Bericht
    console.warn(`[NFR-001] Bridge-Befehl p95 ${c.toFixed(1)} ms (n=${timings.command.length}); [NFR-003] Senden→Warteschlange p95 ${k.toFixed(1)} ms (n=${timings.send.length})`);
    expect(c).toBeLessThan(200);
    expect(k).toBeLessThan(300);
  });
});
