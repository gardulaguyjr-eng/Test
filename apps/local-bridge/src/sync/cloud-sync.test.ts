import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyDeviceAssertion } from '@boho/auth';
import { createLocationState } from '@boho/domain';
import { Journal, parseEnvelope, receiveBatch } from '@boho/offline-sync';
import type { MasterDataSnapshot } from '@boho/validation';
import type { CommandResult, EmployeeSession } from '../core/bridge.js';
import { ANNA, CHEF, DEV_A, LOC, P_BEER, PINS, T1, T2, U, assertionFor, beerLine, envelope, harness, type Harness } from '../test/fixtures.js';
import { CloudClient, CloudError, type CloudApi, type HeartbeatBody, type PushBody, type PushResponse } from './cloud-client.js';
import { CloudSync } from './cloud-sync.js';

/**
 * Nachbildung der Cloud-Seite (Modul 2.9) mit derselben Protokolllogik wie die API
 * (receiveBatch, lückenlose Audit-Folge, „ausverkauft“ nach Zeitpunkt). Kann ausfallen,
 * Antworten verlieren und Uploads doppelt verarbeiten.
 */
class FakeCloud implements CloudApi {
  journal: Journal;
  audit: Record<string, unknown>[] = [];
  soldOut = new Map<string, { soldOut: boolean; changedAt: string }>();
  heartbeats: HeartbeatBody[] = [];
  lastBody: PushBody | null = null;
  pushes = 0;
  down = false;
  /** verarbeitet den nächsten Upload, verliert aber die Antwort (Szenario 4 analog) */
  loseNextResponse = false;
  snapshot: MasterDataSnapshot | null;
  constructor(md: MasterDataSnapshot) {
    this.snapshot = md;
    this.journal = new Journal(createLocationState(LOC, md.tables.map((t) => t.id)), () => null);
  }
  private check() {
    if (this.down) throw new TypeError('fetch failed');
  }
  async heartbeat(body: HeartbeatBody) {
    this.check();
    this.heartbeats.push(body);
    return { serverTime: new Date().toISOString(), clockSkewMs: 0 };
  }
  async masterData(knownVersion: number | null) {
    this.check();
    const md = this.snapshot!;
    return { version: md.version, snapshot: knownVersion === md.version ? null : md };
  }
  async push(body: PushBody): Promise<PushResponse> {
    this.check();
    this.pushes++;
    this.lastBody = body;
    const journal = body.journal
      ? receiveBatch(this.journal, {
          locationId: LOC,
          fromSeq: body.journal.fromSeq,
          entries: body.journal.entries.map((e) => {
            const p = parseEnvelope(e.envelope, { stamped: true });
            if (!p.ok) throw new Error('ungültiger Befehl');
            return { locationSeq: e.locationSeq, envelope: p.envelope };
          }),
        })
      : null;
    let audit: PushResponse['audit'] = null;
    if (body.audit) {
      let applied = 0;
      let skipped = 0;
      for (const [i, e] of body.audit.entries.entries()) {
        const seq = e.seq as number;
        if (seq !== body.audit.fromSeq + i || seq > this.audit.length + 1) {
          audit = { status: 'gap', ackUpToSeq: this.audit.length, expectedFromSeq: this.audit.length + 1 };
          break;
        }
        if (seq <= this.audit.length) skipped++;
        else {
          this.audit.push(e);
          applied++;
        }
      }
      audit ??= { status: 'ok', ackUpToSeq: this.audit.length, applied, skipped };
    }
    let applied = 0;
    for (const c of body.soldOut) {
      const cur = this.soldOut.get(c.productId);
      if (!cur || cur.changedAt < c.changedAt) {
        this.soldOut.set(c.productId, { soldOut: c.soldOut, changedAt: c.changedAt });
        applied++;
      }
    }
    const res: PushResponse = { journal, audit, cursors: { journal: this.journal.lastSeq, audit: this.audit.length }, soldOut: { applied, ignored: body.soldOut.length - applied } };
    if (this.loseNextResponse) {
      this.loseNextResponse = false;
      throw new TypeError('socket hang up');
    }
    return res;
  }
}

async function login(h: Harness, employeeId = ANNA): Promise<EmployeeSession> {
  const { token } = await h.bridge.deviceToken(DEV_A, await assertionFor(h, DEV_A));
  const dev = h.bridge.authenticateDevice(token);
  const { sessionToken } = await h.bridge.pinLogin(dev, employeeId, PINS[employeeId]!);
  return h.bridge.authenticateSession(dev, sessionToken);
}
const accepted = (r: CommandResult) => {
  if (r.status !== 'accepted') throw new Error(`abgelehnt: ${JSON.stringify(r.error)}`);
  return r;
};
async function setup() {
  const h = await harness();
  const cloud = new FakeCloud(h.md);
  const sync = new CloudSync({ bridge: h.bridge, cloud, clock: h.clock, appVersion: '0.2.0-test' });
  const s = await login(h);
  let k = 9000;
  const order = async (tableId = T1) => {
    const orderId = U(++k);
    accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.open', orderId, serviceType: 'TABLE', tableIds: [tableId], guestCount: 2, customerName: null, pickupAt: null })));
    accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.addLine', orderId, line: beerLine(U(++k)) })));
    return orderId;
  };
  return { h, cloud, sync, s, order };
}

describe('[TST-049] [OFF-006] Upload Bridge → Cloud', () => {
  it('[OFF-019] [INV-009] Kassenbefehle mit Fakten der Bridge: die Cloud spielt Belege und Prüfwerte identisch nach', async () => {
    const { h, cloud, sync, order } = await setup();
    const chef = await login(h, CHEF);
    accepted(await h.bridge.submitCommand(chef, envelope({ type: 'cash.open', cashSessionId: U(8800), openingFloatCents: 5_000 }, { actorId: CHEF })));
    const o1 = await order();
    accepted(await h.bridge.submitCommand(chef, envelope({ type: 'bill.open', orderId: o1, billId: U(8801), split: { kind: 'EQUAL', index: 1, of: 2 } }, { actorId: CHEF })));
    accepted(await h.bridge.submitCommand(chef, envelope({ type: 'payment.add', billId: U(8801), paymentId: U(8802), method: 'CASH', amountCents: 0, givenCents: 1_000, tipCents: 50, reference: null }, { actorId: CHEF })));
    const r = accepted(await h.bridge.submitCommand(chef, envelope({ type: 'bill.issue', billId: U(8801), invoiceId: U(8803), customer: null }, { actorId: CHEF })));
    const hash = r.events.flatMap((e) => (e.type === 'invoice.issued' ? [e.hash] : []))[0];
    expect(await sync.runOnce()).toMatchObject({ ok: true });
    expect(cloud.journal.state.register).toEqual(h.bridge.state.register);
    expect(cloud.journal.state.register!.invoices[U(8803)]!.hash).toBe(hash);
    expect(h.bridge.cloudStatus.diverged).toBeNull();
  });

  it('[OFF-006][OFF-004] überträgt Journal und Audit in Reihenfolge; Cloud-Zustand gleicht der Bridge; Quittung erreicht die Geräte', async () => {
    const { h, cloud, sync, order } = await setup();
    const messages: unknown[] = [];
    h.bridge.subscribe((m) => messages.push(m));
    const o1 = await order();
    await order(T2);
    const r = await sync.runOnce();
    expect(r).toMatchObject({ ok: true, pushed: { journal: 4 } });
    expect(cloud.journal.lastSeq).toBe(4);
    expect(cloud.journal.state.orders[o1]).toEqual(h.bridge.state.orders[o1]);
    expect(cloud.audit.length).toBe(h.bridge.lastAuditSeq);
    expect(cloud.audit.length).toBeGreaterThan(0);
    expect(h.bridge.cloudStatus).toMatchObject({ online: true, cloudAckedSeq: 4, diverged: null });
    expect(h.bridge.snapshot().cloud.cloudAckedSeq).toBe(4);
    expect(messages).toContainEqual(expect.objectContaining({ type: 'cloud', online: true, cloudAckedSeq: 4 }));
    // nichts Neues: kein weiterer Upload
    const before = cloud.pushes;
    await sync.runOnce();
    expect(cloud.pushes).toBe(before);
  });

  it('[OFF-001][OFF-006] Internetausfall: Betrieb läuft weiter, Status „getrennt“; danach wird alles nachgetragen', async () => {
    const { h, cloud, sync, order } = await setup();
    await sync.runOnce();
    cloud.down = true;
    await order();
    const r = await sync.runOnce();
    expect(r.ok).toBe(false);
    expect(h.bridge.cloudStatus.online).toBe(false);
    await order(T2); // weiterhin möglich
    expect(h.bridge.lastSeq).toBe(4);
    cloud.down = false;
    expect((await sync.runOnce()).ok).toBe(true);
    expect(cloud.journal.lastSeq).toBe(4);
    expect(h.bridge.cloudStatus).toMatchObject({ online: true, cloudAckedSeq: 4 });
  });

  it('[OFF-004][TST-011] verlorene Antwort: erneuter Upload wirkt nicht doppelt', async () => {
    const { h, cloud, sync, order } = await setup();
    await order();
    cloud.loseNextResponse = true;
    expect((await sync.runOnce()).ok).toBe(false);
    expect(cloud.journal.lastSeq).toBe(2); // verarbeitet, aber nicht quittiert
    expect(sync.journalAckedSeq).toBe(0);
    expect((await sync.runOnce()).ok).toBe(true);
    expect(cloud.journal.lastSeq).toBe(2);
    expect(sync.journalAckedSeq).toBe(2);
    expect(h.bridge.cloudStatus.cloudAckedSeq).toBe(2);
  });

  it('[OFF-006] Quittung übersteht einen Neustart der Bridge (dauerhaft gespeichert)', async () => {
    const { h, cloud, order } = await setup();
    await order();
    await new CloudSync({ bridge: h.bridge, cloud, clock: h.clock }).runOnce();
    const restarted = h.reopen();
    const sync2 = new CloudSync({ bridge: restarted, cloud, clock: h.clock });
    expect(sync2.journalAckedSeq).toBe(2);
    const pushes = cloud.pushes;
    await sync2.runOnce();
    expect(cloud.pushes).toBe(pushes);
  });

  it('[OFF-008] Abweichung: Upload des Journals hält an, Status zeigt die Stelle; Audit läuft weiter', async () => {
    const { h, cloud, sync, order } = await setup();
    await order();
    // Cloud kennt eine Bestellung nicht, die die Bridge angenommen hat → nachgebildete Abweichung
    cloud.journal = new Journal(createLocationState(LOC, []), () => null);
    const r = await sync.runOnce();
    expect(r.ok).toBe(true);
    expect(h.bridge.cloudStatus.diverged).toMatchObject({ atSeq: 1 });
    const pushes = cloud.pushes;
    await order(T2);
    h.bridge.setSoldOut(await login(h, CHEF), P_BEER, true); // erzeugt einen Audit-Eintrag
    await sync.runOnce();
    expect(cloud.pushes).toBe(pushes + 1);
    expect(cloud.lastBody?.journal).toBeNull(); // nur Audit und „ausverkauft“, kein Journal
    expect(cloud.audit.length).toBe(h.bridge.lastAuditSeq);
    expect(cloud.audit.length).toBeGreaterThan(0);
  });

  it('[OFF-006] Lücke in der Cloud (z. B. Wiederherstellung): Bridge sendet ab der erwarteten Nummer erneut', async () => {
    const { h, cloud, sync, s, order } = await setup();
    const first = await order();
    await order(T2);
    await sync.runOnce();
    // Cloud verliert die letzten Einträge (Restore) → erwartet ab 3
    const kept = h.bridge.entriesAfter(0, 2);
    cloud.journal = Journal.replay(createLocationState(LOC, h.md.tables.map((t) => t.id)), kept, () => null);
    accepted(await h.bridge.submitCommand(s, envelope({ type: 'order.setGuests', orderId: first, guestCount: 3 })));
    await sync.runOnce();
    expect(cloud.journal.lastSeq).toBe(5);
    expect(sync.journalAckedSeq).toBe(5);
    expect(cloud.journal.state).toEqual(h.bridge.state);
  });
});

describe('[TST-049] [OFF-007] Stammdaten und „ausverkauft“', () => {
  it('[OFF-007][AUTH-014] neue Version wird übernommen; unveränderte zählt als Cloud-Kontakt', async () => {
    const { h, cloud, sync } = await setup();
    h.clock.advance(70 * 3_600_000);
    await sync.runOnce();
    expect(h.bridge.snapshot().masterDataAgeSeconds).toBe(0);
    cloud.snapshot = { ...h.md, version: 5, tables: h.md.tables.map((t) => (t.id === T2 ? { ...t, name: 'Neu 2' } : t)) };
    await sync.runOnce();
    expect(h.bridge.masterData?.version).toBe(5);
    expect(h.bridge.masterData?.tables.find((t) => t.id === T2)?.name).toBe('Neu 2');
    expect(cloud.heartbeats.at(-1)).toMatchObject({ appVersion: '0.2.0-test', masterDataVersion: 1 });
  });

  it('[CAT-012] eigene Änderung geht genau einmal hoch; neuere Cloud-Änderung wird übernommen, ältere nicht', async () => {
    const { h, cloud, sync } = await setup();
    const chef = await login(h, CHEF);
    h.bridge.setSoldOut(chef, P_BEER, true);
    await sync.runOnce();
    expect(cloud.soldOut.get(P_BEER)?.soldOut).toBe(true);
    const pushes = cloud.pushes;
    await sync.runOnce();
    expect(cloud.pushes).toBe(pushes); // nicht erneut gesendet
    // ältere Cloud-Änderung wird ignoriert
    const local = h.bridge.snapshot().soldOut[P_BEER];
    cloud.snapshot = { ...h.md, version: 2, products: h.md.products.map((p) => (p.id === P_BEER ? { ...p, soldOut: false, soldOutChangedAt: '2026-12-21T10:00:00.000Z' } : p)) };
    await sync.runOnce();
    expect(h.bridge.snapshot().soldOut[P_BEER]).toBe(local);
    // neuere wird übernommen und nicht zurückgesendet
    h.clock.advance(60_000);
    cloud.snapshot = { ...h.md, version: 3, products: h.md.products.map((p) => (p.id === P_BEER ? { ...p, soldOut: false, soldOutChangedAt: h.clock.now().toISOString() } : p)) };
    const p2 = cloud.pushes;
    await sync.runOnce();
    expect(h.bridge.snapshot().soldOut[P_BEER]).toBe(false);
    expect(cloud.pushes).toBe(p2);
  });

  it('[MON-006] Lebenszeichen meldet Rückstand und Drucker', async () => {
    const { cloud, sync, order } = await setup();
    await order();
    cloud.down = true;
    await sync.runOnce();
    cloud.down = false;
    await sync.runOnce();
    const hb = cloud.heartbeats.at(-1)!;
    expect(hb.journalSeq).toBe(2);
    expect(hb.cloudAckedSeq).toBe(0); // Stand vor dem Upload dieses Laufs
    expect(Array.isArray(hb.printers)).toBe(true);
  });
});

describe('[TST-049] [AUTH-011] CloudClient', () => {
  const keys = () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    return { publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(), privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
  };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

  it('[AUTH-011] meldet sich mit signierter Behauptung an, nutzt das Token wieder und erneuert es nach 401', async () => {
    const k = keys();
    const deviceId = U(777);
    const calls: { url: string; auth: string | null }[] = [];
    let tokens = 0;
    let rejectOnce = false;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      const headers = init.headers as Record<string, string>;
      calls.push({ url, auth: headers.authorization ?? null });
      if (url.endsWith('/devices/token')) {
        const body = JSON.parse(init.body as string) as { deviceId: string; assertion: string };
        await verifyDeviceAssertion(body.assertion, k.publicKeyPem, deviceId);
        tokens++;
        return json(200, { accessToken: `tok-${tokens}`, expiresIn: 900 });
      }
      if (rejectOnce) {
        rejectOnce = false;
        return json(401, { error: { code: 'UNAUTHENTICATED' } });
      }
      return json(200, { serverTime: new Date().toISOString(), clockSkewMs: 0 });
    }) as unknown as typeof fetch;
    const c = new CloudClient({ baseUrl: 'https://cloud.example.com/api/v1', deviceId, privateKeyPem: k.privateKeyPem, fetchImpl });
    const hb = { bridgeTime: new Date().toISOString(), appVersion: null, journalSeq: 0, cloudAckedSeq: 0, auditBacklog: 0, masterDataVersion: null, printers: [] };
    await c.heartbeat(hb);
    await c.heartbeat(hb);
    expect(tokens).toBe(1);
    rejectOnce = true;
    await c.heartbeat(hb);
    expect(tokens).toBe(2);
    expect(calls.filter((x) => x.url.endsWith('/sync/heartbeat')).map((x) => x.auth)).toEqual(['Bearer tok-1', 'Bearer tok-1', 'Bearer tok-1', 'Bearer tok-2']);
  });

  it('[AUTH-015] widerrufenes Gerät: Fehler mit Code, keine Endlosschleife; ungültige Antwort wird abgelehnt', async () => {
    const k = keys();
    let n = 0;
    const revoked = (async () => {
      n++;
      return json(401, { error: { code: 'DEVICE_REVOKED' } });
    }) as unknown as typeof fetch;
    const c = new CloudClient({ baseUrl: 'https://cloud.example.com/api/v1', deviceId: U(778), privateKeyPem: k.privateKeyPem, fetchImpl: revoked });
    await expect(c.masterData(null)).rejects.toEqual(new CloudError(401, 'DEVICE_REVOKED'));
    expect(n).toBe(1);
    const bad = (async (url: string) => (url.endsWith('/devices/token') ? json(200, { accessToken: 't', expiresIn: 900 }) : json(200, { version: 'x' }))) as unknown as typeof fetch;
    await expect(new CloudClient({ baseUrl: 'https://c.example.com', deviceId: U(779), privateKeyPem: k.privateKeyPem, fetchImpl: bad }).masterData(null)).rejects.toThrow();
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    expect(() => new CloudClient({ baseUrl: 'https://c.example.com', deviceId: U(780), privateKeyPem: rsa })).toThrow();
  });
});

