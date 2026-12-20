import { mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ClamAvScanner, LocalFsObjectStorage } from './index.js';

/** Minimaler clamd-Ersatz: liest INSTREAM-Blöcke und antwortet nach der Vorgabe. */
function fakeClamd(reply: (content: Buffer) => string | null): Promise<{ server: Server; port: number; received: () => Buffer }> {
  let last = Buffer.alloc(0);
  const server = createServer((sock) => {
    let buf = Buffer.alloc(0);
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      const cmd = 'zINSTREAM\0';
      if (buf.length < cmd.length) return;
      expect(buf.subarray(0, cmd.length).toString()).toBe(cmd);
      let off = cmd.length;
      const parts: Buffer[] = [];
      while (off + 4 <= buf.length) {
        const len = buf.readUInt32BE(off);
        if (len === 0) {
          last = Buffer.concat(parts);
          const r = reply(last);
          if (r === null) return; // nie antworten → Timeout
          sock.end(`${r}\0`);
          return;
        }
        if (off + 4 + len > buf.length) return;
        parts.push(buf.subarray(off + 4, off + 4 + len));
        off += 4 + len;
      }
    });
  });
  return new Promise((res) => server.listen(0, '127.0.0.1', () => res({ server, port: (server.address() as { port: number }).port, received: () => last })));
}

let server: Server | undefined;
afterEach(() => server?.close());

describe('[SEC-011] ClamAV-Adapter (INSTREAM)', () => {
  it('[SEC-011] sauber: Inhalt in mehreren Blöcken vollständig übertragen', async () => {
    const f = await fakeClamd(() => 'stream: OK');
    server = f.server;
    const content = Buffer.alloc(150_000, 7);
    const r = await new ClamAvScanner({ host: '127.0.0.1', port: f.port, chunkSize: 64 * 1024 }).scan(content);
    expect(r).toEqual({ clean: true });
    expect(f.received().equals(content)).toBe(true);
  });

  it('[SEC-011] Fund: Signatur wird gemeldet', async () => {
    const f = await fakeClamd(() => 'stream: Eicar-Signature FOUND');
    server = f.server;
    expect(await new ClamAvScanner({ host: '127.0.0.1', port: f.port }).scan(Buffer.from('x'))).toEqual({ clean: false, signature: 'Eicar-Signature' });
  });

  it('[SEC-011] Fehlerantwort, Zeitüberschreitung und nicht erreichbar werfen (nie „sauber“)', async () => {
    const f = await fakeClamd(() => 'INSTREAM size limit exceeded. ERROR');
    server = f.server;
    await expect(new ClamAvScanner({ host: '127.0.0.1', port: f.port }).scan(Buffer.from('x'))).rejects.toThrow(/clamav_error/);
    f.server.close();
    const slow = await fakeClamd(() => null);
    server = slow.server;
    await expect(new ClamAvScanner({ host: '127.0.0.1', port: slow.port, timeoutMs: 200 }).scan(Buffer.from('x'))).rejects.toThrow(/clamav_timeout/);
    await expect(new ClamAvScanner({ host: '127.0.0.1', port: 1, timeoutMs: 500 }).scan(Buffer.from('x'))).rejects.toThrow(/clamav_/);
  });
});

describe('[SEC-011] Lokaler Objektspeicher', () => {
  it('[SEC-011] speichern und lesen; unbekannter Schlüssel liefert null', async () => {
    const s = new LocalFsObjectStorage(mkdtempSync(join(tmpdir(), 'boho-store-')));
    await s.put('t1/abc.png', new Uint8Array([1, 2, 3]));
    expect(Array.from((await s.get('t1/abc.png'))!)).toEqual([1, 2, 3]);
    expect(await s.get('t1/missing.png')).toBeNull();
  });

  it('[SEC-011] Schlüssel mit Pfadausbruch oder Sonderzeichen werden abgelehnt', async () => {
    const s = new LocalFsObjectStorage(mkdtempSync(join(tmpdir(), 'boho-store-')));
    for (const k of ['../x', 't1/../../x', '/etc/passwd', 't1/a b', '', 't1\\x']) {
      await expect(s.put(k, new Uint8Array([1])), k).rejects.toThrow('invalid_storage_key');
    }
  });
});
