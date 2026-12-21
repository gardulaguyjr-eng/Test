import {
  buildCashClosing,
  buildVoucherReceipt,
  buildInvoiceReceipt,
  buildKitchenTicket,
  buildProvisionalReceipt,
  buildTestPage,
  decideAfterAttempt,
  initialJobState,
  renderEscPos,
  type AttemptOutcome,
  type JobState,
  type JobStatus,
  type KitchenTicketInput,
  type TestPageInput,
} from '@boho/printing';
import type { Locale } from '@boho/translations';
import type { MasterDataSnapshot } from '@boho/validation';
import type { Clock } from '../core/clock.js';
import type { Db } from '../store/database.js';
import type { PlannedJob } from './routing.js';
import type { ReceiptJob, ReceiptPayload } from '../core/finance.js';

type Printer = MasterDataSnapshot['printers'][number];
export type PrintTransport = (data: Uint8Array, printer: Printer) => Promise<AttemptOutcome>;

export interface PrintJobRow {
  id: string;
  kind: 'KITCHEN' | 'TEST' | 'RECEIPT' | 'DRAWER';
  ticket_id: string | null;
  station_id: string | null;
  printer_id: string;
  status: JobStatus;
  state: string;
  payload: string;
  locale: Locale;
  next_attempt_at: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  printed_at: string | null;
}

export interface PrintEvent {
  type: 'print.status';
  jobId: string;
  ticketId: string | null;
  printerId: string;
  status: JobStatus;
  alert?: 'fallback' | 'failed';
  error?: string | null;
}

export interface PrinterStatus {
  printerId: string;
  name: string;
  queued: number;
  lastPrintedAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
}

/**
 * Persistente Druckwarteschlange (PRT-004, PRT-005, PRT-011, PRT-018). Aufträge werden in derselben
 * Transaktion wie der Journal-Eintrag angelegt (`enqueueKitchen`), überstehen Neustarts und werden je
 * Drucker nacheinander gesendet. Gerendert wird erst beim Versuch, damit eine Wiederholung nach
 * unbekanntem Ausgang als „WIEDERHOLUNG“ gekennzeichnet werden kann.
 */
export class PrintSpooler {
  private timer: NodeJS.Timeout | null = null;
  private readonly busy = new Set<string>();
  private readonly running = new Set<Promise<void>>();

  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly printers: () => readonly Printer[],
    private readonly transport: PrintTransport,
    private readonly emit: (e: PrintEvent) => void,
    private readonly timeZone: () => string,
  ) {}

  /** Nach einem Neustart: Aufträge „wird gesendet“ haben einen unbekannten Ausgang (PRT-011). */
  recover(): number {
    const rows = this.db.prepare(`SELECT * FROM print_jobs WHERE status = 'SENDING'`).all() as PrintJobRow[];
    for (const r of rows) {
      const st: JobState = { ...(JSON.parse(r.state) as JobState), markRetry: true };
      this.db.prepare(`UPDATE print_jobs SET status = 'RETRYING', state = ?, next_attempt_at = ?, updated_at = ? WHERE id = ?`).run(JSON.stringify(st), this.clock.now().getTime(), this.clock.now().toISOString(), r.id);
    }
    return rows.length;
  }

  /** Muss innerhalb der Journal-Transaktion aufgerufen werden (NFR-003: sofort in der Warteschlange). */
  enqueueKitchen(jobs: readonly PlannedJob[]): void {
    const now = this.clock.now();
    const ins = this.db.prepare(
      `INSERT OR IGNORE INTO print_jobs (id, kind, ticket_id, station_id, printer_id, status, state, payload, locale, next_attempt_at, created_at, updated_at)
       VALUES (?, 'KITCHEN', ?, ?, ?, 'QUEUED', ?, ?, ?, ?, ?, ?)`,
    );
    for (const j of jobs) ins.run(j.id, j.ticketId, j.stationId, j.printerId, JSON.stringify(initialJobState(j.printerId)), JSON.stringify(j.payload), j.locale, now.getTime(), now.toISOString(), now.toISOString());
  }

  /** Kassenbelege und Schubladenimpulse; ebenfalls in der Journal-Transaktion (PRT-013, PRT-014) */
  enqueueReceipts(jobs: readonly ReceiptJob[]): void {
    const now = this.clock.now();
    const ins = this.db.prepare(
      `INSERT OR IGNORE INTO print_jobs (id, kind, ticket_id, station_id, printer_id, status, state, payload, locale, next_attempt_at, created_at, updated_at)
       VALUES (?, ?, ?, NULL, ?, 'QUEUED', ?, ?, ?, ?, ?, ?)`,
    );
    for (const j of jobs) ins.run(j.id, j.kind, j.refId, j.printerId, JSON.stringify(initialJobState(j.printerId)), JSON.stringify(j.payload), j.locale, now.getTime(), now.toISOString(), now.toISOString());
  }

  enqueueTestPage(id: string, printerId: string, locale: Locale, input: TestPageInput): void {
    const now = this.clock.now();
    this.db
      .prepare(
        `INSERT INTO print_jobs (id, kind, ticket_id, station_id, printer_id, status, state, payload, locale, next_attempt_at, created_at, updated_at)
         VALUES (?, 'TEST', NULL, NULL, ?, 'QUEUED', ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, printerId, JSON.stringify(initialJobState(printerId)), JSON.stringify(input), locale, now.getTime(), now.toISOString(), now.toISOString());
  }

  /** läuft der Druckdienst? (Selbstprüfung, OPS-007) */
  get active(): boolean {
    return this.timer !== null;
  }

  start(intervalMs = 200): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), intervalMs);
    this.timer.unref();
  }
  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await Promise.all(this.running);
  }

  /** Startet fällige Aufträge, höchstens einen je Drucker gleichzeitig. Liefert, wenn alle gestarteten fertig sind. */
  async tick(): Promise<void> {
    const due = this.db
      .prepare(`SELECT * FROM print_jobs WHERE status IN ('QUEUED', 'RETRYING') AND next_attempt_at <= ? ORDER BY created_at, id`)
      .all(this.clock.now().getTime()) as PrintJobRow[];
    const started: Promise<void>[] = [];
    for (const job of due) {
      const st = JSON.parse(job.state) as JobState;
      if (this.busy.has(st.printerId)) continue;
      this.busy.add(st.printerId);
      const p = this.attempt(job, st).finally(() => {
        this.busy.delete(st.printerId);
        this.running.delete(p);
      });
      this.running.add(p);
      started.push(p);
    }
    await Promise.all(started);
  }

  private async attempt(job: PrintJobRow, st: JobState): Promise<void> {
    const printers = this.printers();
    const printer = printers.find((p) => p.id === st.printerId);
    const nowIso = () => this.clock.now().toISOString();
    this.db.prepare(`UPDATE print_jobs SET status = 'SENDING', updated_at = ? WHERE id = ?`).run(nowIso(), job.id);
    let outcome: AttemptOutcome;
    if (!printer || !printer.active) {
      outcome = { kind: 'NOT_PRINTED', reason: 'printer_error' };
    } else {
      try {
        outcome = await this.transport(this.render(job, st, printer), printer);
      } catch {
        outcome = { kind: 'NOT_PRINTED', reason: 'printer_error' };
      }
    }
    const fallbackPrinterId = printer?.fallbackPrinterId ?? null;
    const d = decideAfterAttempt(st, outcome, { fallbackPrinterId });
    const error = outcome.kind === 'PRINTED' ? null : outcome.reason;
    const now = this.clock.now();
    this.db.transaction(() => {
      this.db.prepare(`INSERT INTO print_attempts (job_id, printer_id, at, outcome) VALUES (?, ?, ?, ?)`).run(job.id, st.printerId, now.toISOString(), outcome.kind === 'PRINTED' ? 'PRINTED' : `${outcome.kind}:${outcome.reason}`);
      this.db
        .prepare(`UPDATE print_jobs SET status = ?, state = ?, printer_id = ?, next_attempt_at = ?, last_error = ?, updated_at = ?, printed_at = ? WHERE id = ?`)
        .run(d.status, JSON.stringify(d.state), d.state.printerId, now.getTime() + (d.status === 'RETRYING' ? d.delayMs : 0), error, now.toISOString(), d.status === 'PRINTED' ? now.toISOString() : null, job.id);
    })();
    this.emit({ type: 'print.status', jobId: job.id, ticketId: job.ticket_id, printerId: d.state.printerId, status: d.status, alert: 'alert' in d ? d.alert : undefined, error });
  }

  private render(job: PrintJobRow, st: JobState, printer: Printer): Uint8Array {
    const opts = { locale: job.locale, timeZone: this.timeZone() };
    const render = { codePage: printer.codePage, paperWidthMm: printer.paperWidthMm };
    if (job.kind === 'TEST') return renderEscPos(buildTestPage(JSON.parse(job.payload) as TestPageInput, opts), render);
    // Schublade: nur der Impuls, kein Papier (PRT-014). Bei unbekanntem Ausgang nicht wiederholen lassen wäre
    // falsch herum: ein zweiter Impuls ist harmlos, ein fehlender verzögert nur das Rückgeld.
    if (job.kind === 'DRAWER') return renderEscPos({ blocks: [] }, render, { cut: false, drawerKick: true });
    if (job.kind === 'RECEIPT') {
      const p = JSON.parse(job.payload) as ReceiptPayload;
      if (p.kind === 'PROVISIONAL') return renderEscPos(buildProvisionalReceipt(p.provisional, opts), render);
      // Nachdruck nach unklarem Ausgang ist als Duplikat gekennzeichnet; der Code bleibt derselbe Gutschein
      if (p.kind === 'VOUCHER') return renderEscPos(buildVoucherReceipt({ ...p.voucher, duplicate: st.markRetry }, opts), render);
      if (p.kind === 'CASH_CLOSING') return renderEscPos(buildCashClosing({ ...p.closing, duplicate: st.markRetry }, opts), render);
      // Wiederholung nach unbekanntem Ausgang druckt nie ein zweites Original, sondern ein Duplikat (INV-009, PRT-011)
      const duplicate = p.kind === 'DUPLICATE' ? { copyNo: p.copyNo } : st.markRetry ? { copyNo: null } : null;
      return renderEscPos(buildInvoiceReceipt(p.invoice, { ...opts, tableNames: p.tableNames, hash: p.hash, duplicate }), render);
    }
    const input = JSON.parse(job.payload) as KitchenTicketInput;
    const flags = [...input.flags];
    // Auf dem Ersatzdrucker steht der Stationsname groß oben; NOTFALL bleibt dem Notfallablauf vorbehalten (OFF-015)
    if (st.markRetry && !flags.includes('RETRY')) flags.unshift('RETRY');
    return renderEscPos(buildKitchenTicket({ ...input, flags }, opts), render);
  }

  status(): PrinterStatus[] {
    return this.printers().map((p) => {
      const q = this.db.prepare(`SELECT COUNT(*) AS n FROM print_jobs WHERE printer_id = ? AND status IN ('QUEUED', 'SENDING', 'RETRYING')`).get(p.id) as { n: number };
      const ok = this.db.prepare(`SELECT MAX(at) AS at FROM print_attempts WHERE printer_id = ? AND outcome = 'PRINTED'`).get(p.id) as { at: string | null };
      const err = this.db.prepare(`SELECT at, outcome FROM print_attempts WHERE printer_id = ? AND outcome <> 'PRINTED' ORDER BY id DESC LIMIT 1`).get(p.id) as { at: string; outcome: string } | undefined;
      const errAfterOk = err && (!ok.at || err.at >= ok.at);
      return { printerId: p.id, name: p.name, queued: q.n, lastPrintedAt: ok.at, lastError: errAfterOk ? err.outcome : null, lastErrorAt: errAfterOk ? err.at : null };
    });
  }

  jobsForTicket(ticketId: string): Pick<PrintJobRow, 'id' | 'printer_id' | 'status' | 'last_error'>[] {
    return this.db.prepare(`SELECT id, printer_id, status, last_error FROM print_jobs WHERE ticket_id = ? ORDER BY id`).all(ticketId) as Pick<PrintJobRow, 'id' | 'printer_id' | 'status' | 'last_error'>[];
  }
}
