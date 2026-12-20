import { createServer } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { renderEscPos } from '../document.js';
import { buildKitchenTicket, type KitchenTicketInput } from '../layouts/kitchen-ticket.js';
import { decideAfterAttempt, initialJobState, type AttemptOutcome, type JobState } from '../retry.js';
import { PrinterSimulator } from './simulator.js';
import { sendToPrinter } from './transport.js';

const TICKET: KitchenTicketInput = {
  stationName: 'Bar', serviceType: 'TABLE', tableNames: ['T3'], guestCount: 2, staffName: 'Sam', createdAt: '2026-12-20T19:00:00Z',
  orderNumber: '7', ticketNumber: '1', flags: [], courses: [], items: [{ quantity: 2, name: 'BIÈRE PRESSION', modifiers: [], allergenKeys: ['gluten'] }],
};
const bytes = (input: KitchenTicketInput = TICKET) => renderEscPos(buildKitchenTicket(input, { locale: 'fr', timeZone: 'Europe/Luxembourg' }), { codePage: 'CP858', paperWidthMm: 80 });
const fast = { connectTimeoutMs: 300, responseTimeoutMs: 300 };

/** Port, an dem garantiert niemand lauscht (Drucker ausgeschaltet) */
async function closedPort(): Promise<number> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  const port = (s.address() as { port: number }).port;
  await new Promise<void>((r) => s.close(() => r()));
  return port;
}

let sim: PrinterSimulator;
beforeEach(async () => {
  sim = await new PrinterSimulator().start();
});
afterEach(async () => {
  await sim.stop();
});

describe('[TST-013] [PRT-001] [PRT-025] Versand an den Drucker-Simulator', () => {
  it('[PRT-001] [PRT-025] Erfolg: Bon wird vollständig gedruckt und bestätigt', async () => {
    const r = await sendToPrinter(bytes(), { host: '127.0.0.1', port: sim.port, ...fast });
    expect(r).toEqual({ kind: 'PRINTED' });
    expect(sim.jobs).toHaveLength(1);
    expect(sim.jobs[0]!.text()).toContain('2 x BIÈRE PRESSION');
    expect(sim.jobs[0]!.text()).toMatch(/^BI .*Céréales contenant du gluten/m);
  });

  it('[PRT-025] [PRT-022] Papier leer bzw. Deckel offen: sicher nicht gedruckt', async () => {
    sim.mode = 'paperOut';
    expect(await sendToPrinter(bytes(), { host: '127.0.0.1', port: sim.port, ...fast })).toEqual({ kind: 'NOT_PRINTED', reason: 'paper_out' });
    sim.mode = 'coverOpen';
    expect(await sendToPrinter(bytes(), { host: '127.0.0.1', port: sim.port, ...fast })).toEqual({ kind: 'NOT_PRINTED', reason: 'cover_open' });
    expect(sim.jobs).toHaveLength(0);
  });

  it('[PRT-025] Drucker antwortet nicht: Abbruch nach Zeitlimit, noch nichts gesendet', async () => {
    sim.mode = 'timeout';
    const started = Date.now();
    expect(await sendToPrinter(bytes(), { host: '127.0.0.1', port: sim.port, ...fast })).toEqual({ kind: 'NOT_PRINTED', reason: 'status_timeout' });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('[PRT-025] Drucker ohne Rückkanal und ohne Antwort: Ausgang unbekannt', async () => {
    sim.mode = 'timeout';
    expect(await sendToPrinter(bytes(), { host: '127.0.0.1', port: sim.port, ...fast, statusQuery: false })).toEqual({ kind: 'UNKNOWN_OUTCOME', reason: 'confirmation_timeout' });
  });

  it('[PRT-025] [PRT-011] Verbindungsabbruch während des Sendens: Ausgang unbekannt', async () => {
    sim.mode = 'drop';
    expect(await sendToPrinter(bytes(), { host: '127.0.0.1', port: sim.port, ...fast })).toEqual({ kind: 'UNKNOWN_OUTCOME', reason: 'connection_lost' });
  });

  it('[PRT-025] Drucker ausgeschaltet: Verbindung abgelehnt, sicher nicht gedruckt', async () => {
    expect(await sendToPrinter(bytes(), { host: '127.0.0.1', port: await closedPort(), ...fast })).toEqual({ kind: 'NOT_PRINTED', reason: 'connect_failed' });
  });
});

describe('[TST-013] [PRT-004] [PRT-005] [PRT-011] Szenario 5: Küchenbondrucker ist ausgeschaltet', () => {
  /** Kleine Ablaufschleife wie in der Bridge (Modul 2.8), ohne Wartezeiten */
  async function runJob(printers: Record<string, number>, fallback: Record<string, string | null>) {
    let state: JobState = initialJobState('KITCHEN');
    const log: { printer: string; outcome: AttemptOutcome }[] = [];
    for (;;) {
      const input: KitchenTicketInput = { ...TICKET, flags: state.markRetry ? ['RETRY'] : [] };
      const outcome = await sendToPrinter(bytes(input), { host: '127.0.0.1', port: printers[state.printerId]!, ...fast });
      log.push({ printer: state.printerId, outcome });
      const d = decideAfterAttempt(state, outcome, { fallbackPrinterId: fallback[state.printerId] ?? null });
      state = d.state;
      if (d.status !== 'RETRYING') return { status: d.status, log, alerts: d.status === 'FAILED' ? [d.alert] : [] };
    }
  }

  it('[PRT-005] Hauptdrucker aus → nach 3 Versuchen Ersatzdrucker, Bon kommt an', async () => {
    const off = await closedPort();
    const r = await runJob({ KITCHEN: off, PASS: sim.port }, { KITCHEN: 'PASS' });
    expect(r.status).toBe('PRINTED');
    expect(r.log.map((l) => l.printer)).toEqual(['KITCHEN', 'KITCHEN', 'KITCHEN', 'PASS']);
    expect(sim.jobs).toHaveLength(1);
    expect(sim.jobs[0]!.text()).not.toContain('RÉPÉTITION');
  });

  it('[PRT-011] Bon gedruckt, Bestätigung verloren → Wiederholung mit Kennzeichnung „doublon possible“', async () => {
    sim.mode = 'printThenDrop';
    const second = await new PrinterSimulator().start();
    try {
      const r = await runJob({ KITCHEN: sim.port, PASS: second.port }, { KITCHEN: 'PASS' });
      // erster Drucker druckt dreimal ohne Bestätigung, der Ersatz bestätigt
      expect(r.status).toBe('PRINTED');
      expect(sim.jobs).toHaveLength(3);
      expect(sim.jobs[0]!.text()).not.toContain('RÉPÉTITION');
      expect(sim.jobs[1]!.text()).toContain('RÉPÉTITION - doublon');
      expect(second.jobs[0]!.text()).toContain('RÉPÉTITION - doublon');
    } finally {
      await second.stop();
    }
  });

  it('[PRT-005] alle Drucker aus → FAILED mit Alarm statt endloser Wiederholung', async () => {
    const off = await closedPort();
    const r = await runJob({ KITCHEN: off, PASS: off }, { KITCHEN: 'PASS' });
    expect(r.status).toBe('FAILED');
    expect(r.alerts).toEqual(['failed']);
    expect(r.log).toHaveLength(6);
  });
});
