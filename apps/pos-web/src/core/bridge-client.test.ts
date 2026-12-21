import { describe, expect, it } from 'vitest';
import { BridgeClient, BridgeError, NetworkError, reconnectDelay } from './bridge-client.js';

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
function fakeBridge(handler: (c: Call, n: number) => { status: number; body: unknown } | 'network') {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const c = { url, method: init.method ?? 'GET', headers: init.headers as Record<string, string>, body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(c);
    const r = handler(c, calls.length);
    if (r === 'network') throw new TypeError('fetch failed');
    return new Response(JSON.stringify(r.body), { status: r.status });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

describe('[TST-051] [OFF-023] Bridge-Client der Kasse', () => {
  it('[OFF-019] gleicht die Uhr für die Gerätebehauptung an und hält das Gerätetoken im Speicher', async () => {
    let now = 1_000_000;
    const signedAt: number[] = [];
    const b = fakeBridge((c) => {
      if (c.url.endsWith('/health')) return { status: 200, body: { status: 'ok', provisioned: true, serverTime: new Date(now + 300_000).toISOString() } };
      if (c.url.endsWith('/device/token')) return { status: 200, body: { token: 'tok-1', expiresIn: 900 } };
      return { status: 200, body: { items: [] } };
    });
    const client = new BridgeClient({ fetchImpl: b.fetchImpl, now: () => now, deviceId: 'd1', locationId: 'loc', sign: async (aud, at) => (signedAt.push(at), `sig:${aud}`) });
    await client.staff();
    await client.staff();
    expect(client.clockOffsetMs).toBe(300_000);
    expect(signedAt).toEqual([now + 300_000]);
    expect(b.calls.filter((c) => c.url.endsWith('/device/token'))).toHaveLength(1);
    expect(b.calls[1]!.body).toEqual({ deviceId: 'd1', assertion: 'sig:boho-bridge:loc' });
    expect(b.calls[2]!.headers.authorization).toBe('Bearer tok-1');
    now += 880_000; // Token läuft in < 30 s ab: neu anmelden
    await client.staff();
    expect(b.calls.filter((c) => c.url.endsWith('/device/token'))).toHaveLength(2);
  });

  it('meldet sich nach Neustart der Bridge einmal neu an; Sitzungsfehler löschen die PIN-Sitzung', async () => {
    let tokens = 0;
    let rejectOnce = true;
    const b = fakeBridge((c) => {
      if (c.url.endsWith('/health')) return { status: 200, body: { status: 'ok', provisioned: true, serverTime: new Date().toISOString() } };
      if (c.url.endsWith('/device/token')) return { status: 200, body: { token: `tok-${++tokens}`, expiresIn: 900 } };
      if (c.url.endsWith('/session/pin')) return { status: 200, body: { sessionToken: 's1', employee: { employeeId: 'e', displayName: 'E' }, permissions: [], grants: [], idleTimeoutSeconds: 60 } };
      if (c.url.endsWith('/state') && rejectOnce) return (rejectOnce = false), { status: 401, body: { error: { code: 'UNAUTHENTICATED' } } };
      if (c.url.endsWith('/sold-out')) return { status: 401, body: { error: { code: 'SESSION_EXPIRED' } } };
      return { status: 200, body: {} };
    });
    const client = new BridgeClient({ fetchImpl: b.fetchImpl, deviceId: 'd1', locationId: 'loc', sign: async () => 'sig' });
    await client.state();
    expect(tokens).toBe(2);
    await expect(client.setSoldOut('p', true)).rejects.toThrow(BridgeError);
    await client.pinLogin('e', '1234');
    expect(client.hasSession).toBe(true);
    await expect(client.setSoldOut('p', true)).rejects.toMatchObject({ status: 401, code: 'SESSION_EXPIRED' });
    expect(b.calls.at(-1)!.headers['x-boho-session']).toBe('s1');
    expect(client.hasSession).toBe(false);
  });

  it('[OFF-004] Netzwerkfehler werden als NetworkError gemeldet; ungepaartes Gerät bekommt kein Token', async () => {
    const down = new BridgeClient({ fetchImpl: fakeBridge(() => 'network').fetchImpl, deviceId: 'd', locationId: 'l', sign: async () => 's' });
    await expect(down.state()).rejects.toBeInstanceOf(NetworkError);
    const unpaired = new BridgeClient({ fetchImpl: fakeBridge(() => ({ status: 200, body: {} })).fetchImpl });
    expect(unpaired.paired).toBe(false);
    await expect(unpaired.state()).rejects.toMatchObject({ code: 'DEVICE_NOT_PAIRED' });
    const bad = new BridgeClient({ fetchImpl: (async () => new Response('<html>', { status: 502 })) as unknown as typeof fetch });
    await expect(bad.health()).rejects.toMatchObject({ status: 502, code: 'INVALID_RESPONSE' });
  });

  it('[AUTH-010] Kopplung ohne Gerätetoken', async () => {
    const b = fakeBridge(() => ({ status: 200, body: { deviceId: 'new', locationId: 'loc' } }));
    const r = await new BridgeClient({ fetchImpl: b.fetchImpl }).pair('ABCD-1234', 'PEM', '1.0');
    expect(r).toEqual({ deviceId: 'new', locationId: 'loc' });
    expect(b.calls[0]!.headers.authorization).toBeUndefined();
    expect(b.calls[0]!.body).toEqual({ code: 'ABCD-1234', publicKeyPem: 'PEM', appVersion: '1.0' });
  });

  it('[NFR-010] Wiederholung mit 0,5 s bis 10 s', () => {
    expect([0, 1, 2, 3, 4, 5, 10].map(reconnectDelay)).toEqual([500, 1000, 2000, 4000, 8000, 10_000, 10_000]);
  });
});
