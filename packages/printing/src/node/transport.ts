import { Socket } from 'node:net';
import { CMD, OFFLINE_BITS } from '../escpos.js';
import type { AttemptOutcome } from '../retry.js';

export interface SendOptions {
  host: string;
  port: number;
  connectTimeoutMs?: number;
  /** Wartezeit auf Statusantworten und die Abschluss-Probe */
  responseTimeoutMs?: number;
  /** Vorab-Statusabfrage (Deckel, Papier; PRT-022). Abschaltbar für Modelle ohne Rückkanal. */
  statusQuery?: boolean;
}

/**
 * Sendet einen Auftrag per TCP (Port 9100, PRT-001) und klassifiziert den Ausgang:
 * NOT_PRINTED nur, wenn sicher nichts gedruckt wurde; sonst UNKNOWN_OUTCOME (PRT-011).
 * Bestätigt wird über eine Probe am Ende, die der Drucker erst nach den Daten davor beantwortet.
 */
export function sendToPrinter(data: Uint8Array, opts: SendOptions): Promise<AttemptOutcome> {
  const connectTimeoutMs = opts.connectTimeoutMs ?? 3_000;
  const responseTimeoutMs = opts.responseTimeoutMs ?? 10_000;
  return new Promise((resolve) => {
    const socket = new Socket();
    let phase: 'connect' | 'status' | 'data' | 'done' = 'connect';
    let timer: NodeJS.Timeout | undefined;
    const finish = (o: AttemptOutcome) => {
      if (phase === 'done') return;
      phase = 'done';
      clearTimeout(timer);
      socket.destroy();
      resolve(o);
    };
    const arm = (ms: number, onTimeout: () => void) => {
      clearTimeout(timer);
      timer = setTimeout(onTimeout, ms);
    };
    const sendJob = () => {
      phase = 'data';
      arm(responseTimeoutMs, () => finish({ kind: 'UNKNOWN_OUTCOME', reason: 'confirmation_timeout' }));
      socket.write(Buffer.concat([Buffer.from(data), Buffer.from(CMD.completionProbe)]));
    };

    arm(connectTimeoutMs, () => finish({ kind: 'NOT_PRINTED', reason: 'connect_timeout' }));
    socket.on('error', () => {
      if (phase === 'connect') finish({ kind: 'NOT_PRINTED', reason: 'connect_failed' });
      else if (phase === 'status') finish({ kind: 'NOT_PRINTED', reason: 'connect_failed' });
      else finish({ kind: 'UNKNOWN_OUTCOME', reason: 'connection_lost' });
    });
    socket.on('close', () => {
      if (phase === 'status') finish({ kind: 'NOT_PRINTED', reason: 'connect_failed' });
      else if (phase === 'data') finish({ kind: 'UNKNOWN_OUTCOME', reason: 'connection_lost' });
    });
    socket.on('data', (chunk: Buffer) => {
      const b = chunk[chunk.length - 1]!;
      if (phase === 'status') {
        if (b & OFFLINE_BITS.coverOpen) return finish({ kind: 'NOT_PRINTED', reason: 'cover_open' });
        if (b & OFFLINE_BITS.paperEnd) return finish({ kind: 'NOT_PRINTED', reason: 'paper_out' });
        if (b & OFFLINE_BITS.error) return finish({ kind: 'NOT_PRINTED', reason: 'printer_error' });
        sendJob();
      } else if (phase === 'data') {
        finish({ kind: 'PRINTED' });
      }
    });
    socket.connect({ host: opts.host, port: opts.port }, () => {
      if (opts.statusQuery === false) return sendJob();
      phase = 'status';
      arm(responseTimeoutMs, () => finish({ kind: 'NOT_PRINTED', reason: 'status_timeout' }));
      socket.write(Buffer.from(CMD.statusOffline));
    });
  });
}
