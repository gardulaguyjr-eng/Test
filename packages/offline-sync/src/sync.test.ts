import { describe, expect, it } from 'vitest';
import { createLocationState, type ApplyContext, type Command, type CommandEnvelope } from '@boho/domain';
import { PermissionSet, ROLE_TEMPLATES, type SystemRoleKey } from '@boho/permissions';
import { Journal, Outbox, OUTBOX_BACKOFF_MS, Replicator, parseEnvelope, receiveBatch, type ContextResolver } from './index.js';

// ---------------------------------------------------------------- fiktive Testdaten
const U = (n: number) => `0190f3a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const LOC = U(1);
const TABLES = [U(101), U(102), U(103)];
const ANNA = U(201); // Service
const CHEF = U(202); // Manager
const DEVICE_A = U(301);
const DEVICE_B = U(302);
const perms = (role: SystemRoleKey) => new PermissionSet(ROLE_TEMPLATES.find((r) => r.key === role)!.grants);
const STAFF: Record<string, PermissionSet> = { [ANNA]: perms('SERVICE'), [CHEF]: perms('MANAGER') };
const resolve: ContextResolver = (e) => {
  const actor = STAFF[e.actorId];
  if (!actor) return null;
  const ctx: ApplyContext = { actor };
  if (e.approvedBy) ctx.approver = STAFF[e.approvedBy];
  return ctx;
};

let n = 1000;
const T0 = Date.parse('2026-12-20T18:00:00Z');
function env(command: Command, o: Partial<CommandEnvelope> = {}): CommandEnvelope {
  n++;
  return { eventId: U(n), schemaVersion: 1, issuedAt: new Date(T0 + n * 1000).toISOString(), deviceId: DEVICE_A, actorId: ANNA, approvedBy: null, command, ...o };
}
const product = { productId: U(401), variantId: null, sku: 'DEMO-1', name: 'Burger Démo', kitchenName: 'BURGER', taxClassId: U(402), stationId: U(403), allergenKeys: ['gluten'], unitPriceCents: 1850, priceListId: U(404), openItem: false, manualPrice: false };
const open = (orderId: string, tableId: string) => env({ type: 'order.open', orderId, serviceType: 'TABLE', tableIds: [tableId], guestCount: 2, customerName: null, pickupAt: null });
const add = (orderId: string, lineId: string, o: Partial<CommandEnvelope> = {}) =>
  env({ type: 'order.addLine', orderId, line: { lineId, product, quantity: 1, modifiers: [], note: null, kitchenNote: null, seat: null, courseId: null, hold: false, components: null } }, o);
const send = (orderId: string, sendId: string) => env({ type: 'order.send', orderId, sendId, lineIds: null });
const fresh = () => new Journal(createLocationState(LOC, TABLES), resolve);
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T; // wie über das Netz

describe('[TST-047] [OFF-021] Eingangsprüfung', () => {
  it('[OFF-021] fremde Schemaversion wird abgelehnt und gemeldet, nicht umgedeutet', () => {
    expect(parseEnvelope({ ...open(U(501), TABLES[0]!), schemaVersion: 2 })).toEqual({ ok: false, error: { code: 'UNSUPPORTED_SCHEMA_VERSION', details: { received: 2, supported: 1 } } });
    expect(parseEnvelope('kaputt')).toMatchObject({ ok: false, error: { code: 'UNSUPPORTED_SCHEMA_VERSION', details: { received: null } } });
    const bad = parseEnvelope({ ...open(U(501), TABLES[0]!), actorId: 'anna' });
    expect(bad).toMatchObject({ ok: false, error: { code: 'INVALID_COMMAND', details: { issues: [{ path: 'actorId' }] } } });
  });

  it('[SEC-002] unbekannter Mitarbeiter wird abgelehnt', () => {
    expect(fresh().submit({ ...open(U(502), TABLES[0]!), actorId: U(299) })).toMatchObject({ status: 'rejected', error: { code: 'FORBIDDEN' } });
  });
});

describe('[TST-011] [OFF-004] Idempotenz: doppelte und wiederholte Befehle', () => {
  it('[OFF-004] dieselbe eventId wirkt genau einmal; Wiederholung liefert das ursprüngliche Ergebnis', () => {
    const j = fresh();
    const a = j.submit(json(open(U(501), TABLES[0]!)));
    const cmd = json(add(U(501), U(601)));
    const first = j.submit(cmd);
    const again = j.submit(cmd);
    expect(a).toMatchObject({ status: 'accepted', locationSeq: 1 });
    expect(first).toMatchObject({ status: 'accepted', locationSeq: 2, duplicate: false });
    expect(again).toMatchObject({ status: 'accepted', locationSeq: 2, duplicate: true });
    expect(again.status === 'accepted' && again.events).toEqual(first.status === 'accepted' && first.events);
    expect(j.state.orders[U(501)]!.lines).toHaveLength(1);
    expect(j.lastSeq).toBe(2);
  });

  it('[OFF-004] eine Ablehnung bleibt bei Wiederholung dieselbe, auch wenn sich der Zustand inzwischen geändert hat', () => {
    const j = fresh();
    const early = json(add(U(501), U(601))); // Bestellung existiert noch nicht
    expect(j.submit(early)).toMatchObject({ status: 'rejected', error: { code: 'ORDER_NOT_FOUND' }, duplicate: false });
    j.submit(json(open(U(501), TABLES[0]!)));
    expect(j.submit(early)).toMatchObject({ status: 'rejected', error: { code: 'ORDER_NOT_FOUND' }, duplicate: true });
    expect(j.state.orders[U(501)]!.lines).toHaveLength(0);
  });

  it('[POS-016] Manager-Freigabe über approvedBy mit echten Rollenvorlagen', () => {
    const j = fresh();
    j.submit(open(U(501), TABLES[0]!));
    j.submit(add(U(501), U(601)));
    j.submit(send(U(501), U(701)));
    const voidCmd = (o: Partial<CommandEnvelope>) => env({ type: 'order.voidLine', orderId: U(501), lineId: U(601), quantity: 1, reason: 'Erreur' }, { issuedAt: new Date(T0 + 3_600_000 * 2).toISOString(), ...o });
    expect(j.submit(voidCmd({}))).toMatchObject({ status: 'rejected', error: { code: 'APPROVAL_REQUIRED' } });
    expect(j.submit(voidCmd({ approvedBy: CHEF }))).toMatchObject({ status: 'accepted' });
  });
});

describe('[TST-011] [OFF-005] Deterministischer Neuaufbau', () => {
  it('[OFF-005] Neustart der Bridge: Replay ergibt identischen Zustand, auch nach Rechteänderung', () => {
    const j = fresh();
    j.submit(open(U(501), TABLES[0]!));
    j.submit(add(U(501), U(601)));
    j.submit(send(U(501), U(701)));
    j.submit(open(U(502), TABLES[1]!));
    const stored = json(j.entriesAfter(0));
    const noOneAllowed: ContextResolver = () => null;
    const rebuilt = Journal.replay(createLocationState(LOC, TABLES), stored, noOneAllowed);
    expect(rebuilt.state).toEqual(j.state);
    expect(rebuilt.lastSeq).toBe(4);
    // nach dem Neustart erkennt das Journal bekannte Befehle wieder
    expect(rebuilt.has(stored[1]!.envelope.eventId)).toBe(true);
  });

  it('[OFF-005] fehlerhaftes Journal (Lücke) wird nicht stillschweigend übernommen', () => {
    const j = fresh();
    j.submit(open(U(501), TABLES[0]!));
    j.submit(add(U(501), U(601)));
    const [, second] = j.entriesAfter(0);
    expect(() => Journal.replay(createLocationState(LOC, TABLES), [second!], resolve)).toThrow(/locationSeq 2/);
  });
});

describe('[TST-010] [TST-011] [OFF-003] [OFF-006] Outbox des Geräts', () => {
  it('[OFF-003] bleibt bis zur Cloud-Quittung; Wiederholung mit wachsendem Abstand; Reihenfolge bleibt', () => {
    const box = new Outbox();
    const a = open(U(501), TABLES[0]!);
    const b = add(U(501), U(601));
    box.enqueue(a, 0);
    box.enqueue(b, 0);
    box.enqueue(a, 0); // doppelt eingereiht → einmal
    expect(box.due(0).map((e) => e.eventId)).toEqual([a.eventId, b.eventId]);
    box.markAttemptFailed([a.eventId, b.eventId], 0);
    expect(box.due(OUTBOX_BACKOFF_MS[0] - 1)).toEqual([]);
    expect(box.due(OUTBOX_BACKOFF_MS[0])).toHaveLength(2);
    box.markAttemptFailed([a.eventId], 500);
    expect(box.list()[0]!.nextAttemptAt).toBe(500 + OUTBOX_BACKOFF_MS[1]);
    box.markAccepted(a.eventId, 1);
    box.markAccepted(b.eventId, 2);
    expect(box.due(10_000)).toEqual([]);
    expect(box.unsyncedCount).toBe(2);
    expect(box.ackCloudUpTo(1)).toBe(1);
    expect(box.unsyncedCount).toBe(1);
    const restored = Outbox.restore(json(box.snapshot()));
    expect(restored.ackCloudUpTo(2)).toBe(1);
    expect(restored.unsyncedCount).toBe(0);
  });

  it('[OFF-006] abgelehnter Befehl bleibt sichtbar, bis der Nutzer ihn verwirft', () => {
    const box = new Outbox();
    const a = add(U(599), U(601));
    box.enqueue(a, 0);
    box.markRejected(a.eventId, { code: 'ORDER_NOT_FOUND' });
    expect(box.list()[0]).toMatchObject({ status: 'REJECTED', error: { code: 'ORDER_NOT_FOUND' } });
    expect(box.due(0)).toEqual([]);
    expect(box.unsyncedCount).toBe(0);
    box.dismiss(a.eventId);
    expect(box.list()).toEqual([]);
  });

  it('[OFF-003] Backoff bleibt beim letzten Wert stehen', () => {
    const box = new Outbox();
    const a = open(U(501), TABLES[0]!);
    box.enqueue(a, 0);
    for (let i = 0; i < 10; i++) box.markAttemptFailed([a.eventId], 0);
    expect(box.list()[0]!.nextAttemptAt).toBe(OUTBOX_BACKOFF_MS.at(-1));
  });
});

describe('[TST-011] [OFF-004] Replikation Bridge → Cloud: doppelt, verspätet, vertauscht, verloren', () => {
  function bridgeWith(count: number) {
    const bridge = fresh();
    bridge.submit(open(U(501), TABLES[0]!));
    for (let i = 0; i < count - 1; i++) bridge.submit(add(U(501), U(600 + i)));
    return bridge;
  }

  it('[OFF-004] verlorene Quittung: derselbe Batch wird erneut gesendet und übersprungen', () => {
    const bridge = bridgeWith(5);
    const cloud = fresh();
    const rep = new Replicator(bridge, LOC);
    const batch = json(rep.nextBatch()!);
    expect(receiveBatch(cloud, batch)).toEqual({ status: 'ok', ackUpToSeq: 5, applied: 5, skipped: 0 });
    // Quittung geht verloren → Bridge sendet erneut
    const again = receiveBatch(cloud, json(rep.nextBatch()!));
    expect(again).toEqual({ status: 'ok', ackUpToSeq: 5, applied: 0, skipped: 5 });
    rep.onAck(again);
    expect(rep.nextBatch()).toBeNull();
    expect(cloud.state).toEqual(bridge.state);
  });

  it('[OFF-004] vertauschte Batches: Lücke wird gemeldet, nicht überbrückt; danach vollständig', () => {
    const bridge = bridgeWith(6);
    const cloud = fresh();
    const rep = new Replicator(bridge, LOC);
    const late = { locationId: LOC, fromSeq: 4, entries: json(bridge.entriesAfter(3)) };
    expect(receiveBatch(cloud, late)).toEqual({ status: 'gap', ackUpToSeq: 0, expectedFromSeq: 1 });
    expect(cloud.lastSeq).toBe(0);
    // Batch mit innerer Lücke
    const holey = { locationId: LOC, fromSeq: 1, entries: json([bridge.entriesAfter(0)[0]!, bridge.entriesAfter(2)[0]!]) };
    expect(receiveBatch(cloud, holey)).toMatchObject({ status: 'gap', ackUpToSeq: 1, expectedFromSeq: 2 });
    rep.onAck({ status: 'gap', ackUpToSeq: 1, expectedFromSeq: 2 });
    expect(rep.nextBatch()!.fromSeq).toBe(2);
    rep.onAck(receiveBatch(cloud, json(rep.nextBatch()!)));
    expect(rep.backlog).toBe(0);
    expect(cloud.state).toEqual(bridge.state);
  });

  it('[OFF-004] verspätete ältere Quittung setzt den Stand nicht zurück; Batches überlappen gefahrlos', () => {
    const bridge = bridgeWith(4);
    const cloud = fresh();
    const rep = new Replicator(bridge, LOC);
    const first = receiveBatch(cloud, json(rep.nextBatch(2)!));
    const firstAck = first;
    rep.onAck(first);
    const second = receiveBatch(cloud, { locationId: LOC, fromSeq: 1, entries: json(bridge.entriesAfter(0)) }); // überlappend
    expect(second).toEqual({ status: 'ok', ackUpToSeq: 4, applied: 2, skipped: 2 });
    rep.onAck(second);
    rep.onAck(firstAck); // kommt verspätet an
    expect(rep.cloudAckedSeq).toBe(4);
  });

  it('[OFF-004] Cloud nach Wiederherstellung mit älterem Stand: Bridge sendet ab der erwarteten Nummer erneut', () => {
    const bridge = bridgeWith(4);
    const rep = new Replicator(bridge, LOC, 4);
    const restoredCloud = fresh();
    receiveBatch(restoredCloud, { locationId: LOC, fromSeq: 1, entries: json(bridge.entriesAfter(0, 2)) });
    bridge.submit(add(U(501), U(690)));
    const ack = receiveBatch(restoredCloud, json(rep.nextBatch()!));
    expect(ack).toEqual({ status: 'gap', ackUpToSeq: 2, expectedFromSeq: 3 });
    rep.onAck(ack);
    rep.onAck(receiveBatch(restoredCloud, json(rep.nextBatch()!)));
    expect(restoredCloud.state).toEqual(bridge.state);
  });

  it('[OFF-004] fachliche Abweichung zwischen Bridge und Cloud stoppt die Übernahme (Alarm)', () => {
    const bridge = bridgeWith(2);
    const cloud = fresh();
    cloud.submit(open(U(509), TABLES[0]!)); // Cloud hat abweichend Tisch 1 belegt
    const entries = json(bridge.entriesAfter(0)).map((e) => ({ ...e, locationSeq: e.locationSeq + 1 }));
    expect(receiveBatch(cloud, { locationId: LOC, fromSeq: 2, entries })).toMatchObject({ status: 'diverged', atSeq: 2, error: { code: 'TABLE_OCCUPIED' } });
  });
});

describe('[TST-010] [OFF-001] [OFF-003] Szenario 1: Internet fällt während einer Bestellung aus', () => {
  it('[OFF-001] Betrieb im LAN läuft weiter; nach Rückkehr wird alles genau einmal nachgereicht', () => {
    const bridge = fresh();
    const cloud = fresh();
    const rep = new Replicator(bridge, LOC);
    const tabA = new Outbox();
    const tabB = new Outbox();
    let now = 0;
    let internet = true;

    const tick = () => {
      for (const [box, deviceId] of [[tabA, DEVICE_A], [tabB, DEVICE_B]] as const) {
        for (const e of box.due(now)) {
          const r = bridge.submit(json(e));
          if (r.status === 'accepted') box.markAccepted(e.eventId, r.locationSeq);
          else box.markRejected(e.eventId, r.error);
          void deviceId;
        }
      }
      if (internet) {
        const batch = rep.nextBatch(3);
        if (batch) {
          const ack = receiveBatch(cloud, json(batch));
          rep.onAck(ack);
          tabA.ackCloudUpTo(rep.cloudAckedSeq);
          tabB.ackCloudUpTo(rep.cloudAckedSeq);
        }
      }
      now += 1000;
    };

    tabA.enqueue(open(U(501), TABLES[0]!), now);
    tabA.enqueue(add(U(501), U(601)), now);
    tick();
    internet = false; // Ausfall mitten in der Bestellung
    tabA.enqueue(add(U(501), U(602)), now);
    tabB.enqueue(add(U(501), U(603), { deviceId: DEVICE_B }), now);
    tabA.enqueue(send(U(501), U(701)), now);
    tick();
    tick();
    // Bestellung läuft lokal weiter: Küche hat den Bon über die Bridge. Die Position von Gerät B
    // traf nach dem Senden von Gerät A ein und bleibt offen, bis sie gesendet wird (POS-019).
    expect(bridge.state.orders[U(501)]!.lines.map((l) => [l.lineId, l.kitchen])).toEqual([[U(601), 'SENT'], [U(602), 'SENT'], [U(603), 'PENDING']]);
    expect(rep.backlog).toBeGreaterThan(0);
    expect(tabA.unsyncedCount + tabB.unsyncedCount).toBeGreaterThan(0);
    internet = true;
    for (let i = 0; i < 5; i++) tick();
    expect(rep.backlog).toBe(0);
    expect(tabA.unsyncedCount + tabB.unsyncedCount).toBe(0);
    expect(cloud.state).toEqual(bridge.state);
    expect(cloud.lastSeq).toBe(5);
  });
});
