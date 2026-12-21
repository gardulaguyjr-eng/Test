import type { Command, CommandEnvelope } from '@boho/domain';
import { describe, expect, it } from 'vitest';
import { BridgeError, NetworkError, type CommandResult } from './bridge-client.js';
import { MemoryStore } from './kv.js';
import { MAX_ACCEPTED, Outbox } from './outbox.js';

let n = 0;
const env = (actorId = 'anna', command: Command = { type: 'order.setGuests', orderId: 'o1', guestCount: 2 }): CommandEnvelope => ({ eventId: `e${++n}`, schemaVersion: 1, issuedAt: '2026-12-21T11:00:00.000Z', deviceId: 'd1', actorId, approvedBy: null, command });

/** Bridge-Nachbildung: vergibt Journalnummern, erkennt doppelte eventIds, kann ausfallen */
function fakeBridge() {
  const seen = new Map<string, number>();
  const b = {
    down: false,
    reject: new Set<string>(),
    sent: [] as string[],
    send: async (e: CommandEnvelope): Promise<CommandResult> => {
      if (b.down) throw new NetworkError('down');
      b.sent.push(e.eventId);
      if (b.reject.has(e.eventId)) return { status: 'rejected', eventId: e.eventId, duplicate: false, error: { code: 'APPROVAL_REQUIRED' } };
      const seq = seen.get(e.eventId) ?? seen.size + 1;
      const duplicate = seen.has(e.eventId);
      seen.set(e.eventId, seq);
      return { status: 'accepted', eventId: e.eventId, locationSeq: seq, duplicate, events: [], clockSkewMs: 0, clockSkewWarning: false };
    },
  };
  return b;
}

describe('[TST-051] [OFF-003] [OFF-004] Warteschlange der Kasse', () => {
  it('speichert vor dem Senden, sendet in Reihenfolge und überlebt einen Neustart der App', async () => {
    const store = new MemoryStore();
    const bridge = fakeBridge();
    bridge.down = true;
    const a = new Outbox(store, bridge.send);
    const [e1, e2, e3] = [env(), env(), env()];
    for (const e of [e1, e2, e3]) await a.enqueue(e!);
    await a.enqueue(e1!); // Doppeltipp: kein zweiter Eintrag (NFR-007)
    expect(await a.flush('anna')).toEqual({ sent: 0, blocked: 'network' });
    expect(a.pending().map((e) => e.eventId)).toEqual([e1!.eventId, e2!.eventId, e3!.eventId]);
    expect(a.entries[0]!.attempts).toBe(1);

    // App neu geladen (Tablet-Neustart): Warteschlange kommt aus dem Speicher
    const b = new Outbox(store, bridge.send);
    await b.load();
    bridge.down = false;
    expect(await b.flush('anna')).toEqual({ sent: 3, blocked: null });
    expect(bridge.sent).toEqual([e1!.eventId, e2!.eventId, e3!.eventId]);
    expect(b.entries.map((e) => [e.state, e.locationSeq])).toEqual([['accepted', 1], ['accepted', 2], ['accepted', 3]]);
    expect(b.pending()).toEqual([]);
  });

  it('[OFF-004] angenommene Befehle bleiben bis zur Cloud-Quittung; Wiederholung ist gefahrlos', async () => {
    const bridge = fakeBridge();
    const o = new Outbox(new MemoryStore(), bridge.send);
    const e1 = env();
    await o.enqueue(e1);
    await o.flush('anna');
    // Antwort ging verloren, Gerät sendet erneut: die Bridge meldet ein Duplikat mit derselben Nummer
    expect(await bridge.send(e1)).toMatchObject({ status: 'accepted', locationSeq: 1, duplicate: true });
    await o.prune(0);
    expect(o.entries).toHaveLength(1);
    await o.prune(1);
    expect(o.entries).toHaveLength(0);
  });

  it('abgelehnte Befehle bleiben sichtbar, bis sie bestätigt oder freigegeben werden', async () => {
    const bridge = fakeBridge();
    const changes: number[] = [];
    const o = new Outbox(new MemoryStore(), bridge.send, (e) => changes.push(e.length));
    const [e1, e2] = [env(), env()];
    bridge.reject.add(e1.eventId);
    await o.enqueue(e1);
    await o.enqueue(e2);
    await o.flush('anna');
    expect(o.entries.map((e) => e.state)).toEqual(['rejected', 'accepted']);
    expect(o.entries[0]!.error).toEqual({ code: 'APPROVAL_REQUIRED' });
    await o.resolve(e1.eventId, { status: 'accepted', eventId: e1.eventId, locationSeq: 9, duplicate: false, events: [], clockSkewMs: 0, clockSkewWarning: false });
    expect(o.entries[0]).toMatchObject({ state: 'accepted', locationSeq: 9, error: null });
    const e3 = env();
    bridge.reject.add(e3.eventId);
    await o.enqueue(e3);
    await o.flush('anna');
    await o.dismiss(e3.eventId);
    await o.dismiss(e1.eventId); // angenommene lassen sich nicht wegklicken
    expect(o.entries.map((e) => e.envelope.eventId)).toEqual([e1.eventId, e2.eventId]);
    expect(changes.length).toBeGreaterThan(5);
  });

  it('sendet nur Befehle der angemeldeten Person; Sitzungs- und Gerätefehler halten an, 400 wird abgelehnt', async () => {
    const bridge = fakeBridge();
    const o = new Outbox(new MemoryStore(), bridge.send);
    const ben = env('ben');
    const anna = env('anna');
    await o.enqueue(ben);
    await o.enqueue(anna);
    expect(await o.flush(null)).toEqual({ sent: 0, blocked: 'session' });
    expect(await o.flush('anna')).toEqual({ sent: 1, blocked: null });
    expect(o.pending().map((e) => e.actorId)).toEqual(['ben']);

    const fail = (err: Error) => new Outbox(new MemoryStore(), async () => Promise.reject(err));
    for (const [err, blocked] of [
      [new BridgeError(401, 'SESSION_EXPIRED'), 'session'],
      [new BridgeError(401, 'DEVICE_REVOKED'), 'device'],
      [new BridgeError(503, 'BRIDGE_NOT_PROVISIONED'), 'network'],
      [new BridgeError(429, 'RATE_LIMITED'), 'network'],
    ] as const) {
      const x = fail(err);
      await x.enqueue(env());
      expect(await x.flush('anna')).toEqual({ sent: 0, blocked });
      expect(x.pending()).toHaveLength(1);
    }
    const invalid = fail(new BridgeError(400, 'VALIDATION_FAILED', { issues: [] }));
    await invalid.enqueue(env());
    expect(await invalid.flush('anna')).toEqual({ sent: 0, blocked: null });
    expect(invalid.entries[0]).toMatchObject({ state: 'rejected', error: { code: 'VALIDATION_FAILED' } });
  });

  it('[NFR-010] wiederholt automatisch, bis die Bridge wieder erreichbar ist', async () => {
    const bridge = fakeBridge();
    bridge.down = true;
    const o = new Outbox(new MemoryStore(), bridge.send);
    await o.enqueue(env());
    const seen: unknown[] = [];
    await o.flushWithRetry(() => 'anna', (b) => seen.push(b));
    expect(seen).toEqual(['network']);
    bridge.down = false;
    await new Promise((r) => setTimeout(r, 700));
    expect(seen).toEqual(['network', null]);
    expect(o.pending()).toHaveLength(0);
    o.stop();
  });

  it('begrenzt unbestätigte, angenommene Befehle', async () => {
    const bridge = fakeBridge();
    const o = new Outbox(new MemoryStore(), bridge.send);
    for (let i = 0; i < MAX_ACCEPTED + 5; i++) await o.enqueue(env());
    await o.flush('anna');
    await o.prune(0);
    expect(o.entries).toHaveLength(MAX_ACCEPTED);
    expect(o.entries[0]!.locationSeq).toBe(6);
  });
});
