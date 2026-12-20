import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { dirname, resolve, sep } from 'node:path';
import type { FileScanner, ObjectStorage } from '../misc.js';

/**
 * ClamAV über das clamd-Protokoll INSTREAM (TCP). Keine Bibliothek nötig: Kommando `zINSTREAM\0`,
 * danach Blöcke mit 4-Byte-Länge (Big Endian), Abschluss mit Länge 0. Antwort:
 * `stream: OK`, `stream: <Signatur> FOUND` oder eine Fehlermeldung.
 */
export class ClamAvScanner implements FileScanner {
  readonly engine = 'clamav';
  constructor(private readonly opts: { host: string; port: number; timeoutMs?: number; chunkSize?: number }) {}

  scan(content: Uint8Array): Promise<{ clean: boolean; signature?: string }> {
    const { host, port, timeoutMs = 15_000, chunkSize = 64 * 1024 } = this.opts;
    return new Promise((resolvePromise, reject) => {
      const socket = connect({ host, port });
      const chunks: Buffer[] = [];
      let settled = false;
      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        reject(err);
      };
      socket.setTimeout(timeoutMs, () => fail(new Error('clamav_timeout')));
      socket.on('error', (e) => fail(new Error(`clamav_unavailable: ${e.message}`)));
      socket.on('connect', () => {
        socket.write('zINSTREAM\0');
        for (let off = 0; off < content.length; off += chunkSize) {
          const part = content.subarray(off, off + chunkSize);
          const len = Buffer.alloc(4);
          len.writeUInt32BE(part.length);
          socket.write(len);
          socket.write(part);
        }
        socket.write(Buffer.alloc(4));
      });
      socket.on('data', (d) => chunks.push(d));
      socket.on('end', () => {
        if (settled) return;
        settled = true;
        const reply = Buffer.concat(chunks).toString('utf8').replace(/\0/g, '').trim();
        const found = /^stream: (.+) FOUND$/.exec(reply);
        if (reply === 'stream: OK') resolvePromise({ clean: true });
        else if (found) resolvePromise({ clean: false, signature: found[1]! });
        else reject(new Error(`clamav_error: ${reply.slice(0, 200)}`));
      });
    });
  }
}

/**
 * Objektspeicher im lokalen Dateisystem (Entwicklung, Tests, Bridge). Schlüssel bestehen nur aus
 * erlaubten Zeichen; Pfade außerhalb des Wurzelverzeichnisses werden abgelehnt.
 */
export class LocalFsObjectStorage implements ObjectStorage {
  private readonly root: string;
  constructor(root: string) {
    this.root = resolve(root);
  }

  private path(key: string): string {
    if (!/^[A-Za-z0-9][A-Za-z0-9/_.-]{0,250}$/.test(key) || key.includes('..')) throw new Error('invalid_storage_key');
    const p = resolve(this.root, key);
    if (!p.startsWith(this.root + sep)) throw new Error('invalid_storage_key');
    return p;
  }

  async put(key: string, content: Uint8Array): Promise<void> {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    // erst vollständig schreiben, dann umbenennen: nie halbe Dateien unter dem endgültigen Schlüssel
    const tmp = `${p}.${process.pid}.tmp`;
    await writeFile(tmp, content, { mode: 0o600 });
    await rename(tmp, p);
  }

  async get(key: string): Promise<Uint8Array | null> {
    try {
      return new Uint8Array(await readFile(this.path(key)));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }
}
