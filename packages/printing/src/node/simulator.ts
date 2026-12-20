import { createServer, type Server, type Socket } from 'node:net';
import { OFFLINE_BITS, STATUS_OK } from '../escpos.js';
import { EscPosParser, formatPrinted } from '../parser.js';

/**
 * Virtueller ESC/POS-Netzwerkdrucker für automatisierte Tests (PRT-025, TST-013).
 * Verhalten je Modus:
 * - `ok`: beantwortet Status und Abschluss-Probe, „druckt“ alles
 * - `timeout`: nimmt Verbindungen an, antwortet nie
 * - `drop`: beantwortet den Status, bricht die Verbindung nach den ersten Datenbytes ab
 * - `paperOut` / `coverOpen`: meldet den Zustand im Status, druckt nichts
 * - `printThenDrop`: druckt den Auftrag vollständig, trennt aber vor der Bestätigung (unbekannter Ausgang)
 */
export type SimulatorMode = 'ok' | 'timeout' | 'drop' | 'paperOut' | 'coverOpen' | 'printThenDrop';

export interface PrintedJob {
  parser: EscPosParser;
  /** lesbare Ausgabe wie in den Snapshot-Tests */
  text: (columns?: number) => string;
}

export class PrinterSimulator {
  mode: SimulatorMode = 'ok';
  /** vollständig gedruckte Aufträge (mit Schnitt) */
  readonly jobs: PrintedJob[] = [];
  connections = 0;
  private server: Server | null = null;
  private readonly sockets = new Set<Socket>();

  get port(): number {
    const a = this.server?.address();
    if (!a || typeof a === 'string') throw new Error('simulator_not_started');
    return a.port;
  }

  async start(port = 0): Promise<this> {
    this.server = createServer((s) => this.handle(s));
    await new Promise<void>((resolve) => this.server!.listen(port, '127.0.0.1', resolve));
    return this;
  }

  async stop(): Promise<void> {
    for (const s of this.sockets) s.destroy();
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
    this.server = null;
  }

  private handle(socket: Socket): void {
    this.connections++;
    this.sockets.add(socket);
    socket.on('close', () => this.sockets.delete(socket));
    socket.on('error', () => undefined);
    const mode = this.mode;
    if (mode === 'timeout') return; // schweigt; der Sender muss selbst abbrechen
    const parser = new EscPosParser((e) => {
      if (e.type === 'status') {
        const v = STATUS_OK | (mode === 'paperOut' ? OFFLINE_BITS.paperEnd : 0) | (mode === 'coverOpen' ? OFFLINE_BITS.coverOpen : 0);
        socket.write(Buffer.from([v]));
      } else if (e.type === 'cut') {
        this.jobs.push({ parser, text: (columns = 48) => formatPrinted(parser, columns) });
      } else if (e.type === 'probe') {
        if (mode === 'printThenDrop') socket.destroy();
        else socket.write(Buffer.from([STATUS_OK]));
      }
    });
    socket.on('data', (chunk: Buffer) => {
      const statusOnly = chunk.length === 3 && chunk[0] === 0x10 && chunk[1] === 0x04;
      // drop: Status ja, aber beim ersten Datenpaket bricht die Verbindung ab
      if (mode === 'drop' && !statusOnly) return void socket.destroy();
      // Papier leer / Deckel offen: nur Status beantworten, Daten verwerfen
      if ((mode === 'paperOut' || mode === 'coverOpen') && !statusOnly) return;
      parser.push(chunk);
    });
  }
}
