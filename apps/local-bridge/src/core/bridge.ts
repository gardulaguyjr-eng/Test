import { randomUUID } from 'node:crypto';
import { DEFAULT_LOCKOUT_POLICY, getDummyHash, isLocked, randomToken, registerFailure, verifyDeviceAssertion, verifySecret } from '@boho/auth';
import { businessDate, createLocationState, ORDER_SCHEMA_VERSION, SYSTEM_COMMAND_TYPES, type ApplyContext, type CardStatusFact, type CommandEnvelope, type DomainEvent, type LocationState, type VoucherRedemptionFact, type DepositApplicationFact } from '@boho/domain';
import { Journal, parseEnvelope, type ContextResolver, type JournalEntry } from '@boho/offline-sync';
import { PermissionSet, type PermissionKey } from '@boho/permissions';
import type { Locale } from '@boho/translations';
import { masterDataSnapshotSchema, type MasterDataSnapshot } from '@boho/validation';
import { planKitchenJobs } from '../print/routing.js';
import { PrintSpooler, type PrintEvent, type PrintTransport, type PrinterStatus } from '../print/spooler.js';
import { Catalog, checkCommand } from './catalog-check.js';
import { archiveInvoices, financeStamp, FinanceError, loadInvoice, planReceiptJobs } from './finance.js';
import type { Db } from '../store/database.js';
import type { Clock } from './clock.js';
import { BridgeError } from './errors.js';

export interface BridgeOptions {
  db: Db;
  clock: Clock;
  tenantId: string;
  locationId: string;
  transport: PrintTransport;
  /** Gültigkeit des Rechte-Schnappschusses ohne Cloud-Kontakt (AUTH-014) */
  rightsMaxAgeHours?: number;
  /** Abmeldung nach Inaktivität (AUTH-016) */
  sessionIdleSeconds?: number;
  deviceTokenTtlSeconds?: number;
  /** eigene Geräte-ID der Bridge (Absender von Systembefehlen, z. B. Kartenstatus) */
  deviceId?: string | null;
}

/** Absender von Systembefehlen, wenn die Bridge (noch) keine Geräte-ID hat (lokaler Betrieb ohne Cloud) */
export const LOCAL_BRIDGE_DEVICE_ID = '00000000-0000-4000-8000-000000000b1d';

export const BRIDGE_AUDIENCE = 'boho-bridge';
const CLOCK_SKEW_WARN_MS = 2 * 60_000; // OFF-019

export type BridgeMessage =
  | { type: 'journal'; locationSeq: number; eventId: string; events: DomainEvent[] }
  | { type: 'soldOut'; productId: string; soldOut: boolean }
  | { type: 'masterData'; version: number }
  | ({ type: 'cloud' } & CloudStatus)
  | PrintEvent;

/** Verbindung zur Cloud (OFF-010) und deren Quittungsstand (OFF-004: Geräte behalten Befehle bis dahin) */
export interface CloudStatus {
  online: boolean;
  /** seit wann der aktuelle Zustand (verbunden/getrennt) besteht */
  since: string | null;
  lastContactAt: string | null;
  cloudAckedSeq: number;
  /** Abweichung zwischen Bridge und Cloud (OFF-008): Upload angehalten, Alarm im Backoffice */
  diverged: { atSeq: number; code: string } | null;
}

/** Zeilen für den Upload zur Cloud (Modul 2.9) */
export interface JournalRow {
  locationSeq: number;
  envelope: Record<string, unknown>;
  deviceIssuedAt: string;
  acceptedAt: string;
}
export interface AuditRow {
  seq: number;
  at: string;
  deviceId: string | null;
  employeeId: string | null;
  approvedBy: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  locationSeq: number | null;
}
export interface SoldOutRow {
  productId: string;
  soldOut: boolean;
  changedAt: string;
  changedBy: string;
}
/** Kennzeichen für Änderungen, die aus der Cloud übernommen wurden (werden nicht zurückgesendet) */
export const CHANGED_BY_CLOUD = 'cloud';

export type CommandResult =
  | { status: 'accepted'; eventId: string; locationSeq: number; duplicate: boolean; events: DomainEvent[]; printJobIds: string[]; clockSkewMs: number | null; clockSkewWarning: boolean }
  | { status: 'rejected'; eventId: string | null; duplicate: boolean; error: { code: string; details?: unknown } };

interface DeviceToken {
  deviceId: string;
  expiresAt: number;
}
export interface EmployeeSession {
  employeeId: string;
  deviceId: string;
  lastUsedAt: number;
}
type Staff = MasterDataSnapshot['staff'][number];

/**
 * Kern der Local Bridge (ARC-007, OFF-002): maßgebliche Instanz für den laufenden Betrieb eines
 * Standorts. Ohne HTTP; die LAN-Schnittstelle (`http/`) ruft nur diese Klasse auf.
 */
export class BridgeCore {
  readonly spooler: PrintSpooler;
  private catalog: Catalog | null = null;
  private masterDataReceivedAt: string | null = null;
  private cloud: CloudStatus = { online: false, since: null, lastContactAt: null, cloudAckedSeq: 0, diverged: null };
  private journal!: Journal;
  private readonly soldOut = new Map<string, boolean>();
  private readonly listeners = new Set<(m: BridgeMessage) => void>();
  private readonly deviceTokens = new Map<string, DeviceToken>();
  private readonly sessions = new Map<string, EmployeeSession>();
  private readonly usedAssertions = new Map<string, number>();
  private readonly rightsMaxAgeMs: number;
  private readonly sessionIdleMs: number;
  private readonly deviceTokenTtlMs: number;

  constructor(private readonly opts: BridgeOptions) {
    this.rightsMaxAgeMs = (opts.rightsMaxAgeHours ?? 72) * 3_600_000;
    this.sessionIdleMs = (opts.sessionIdleSeconds ?? 60) * 1000;
    this.deviceTokenTtlMs = (opts.deviceTokenTtlSeconds ?? 900) * 1000;
    const db = opts.db;
    const row = db.prepare('SELECT json, received_at FROM master_data WHERE id = 1').get() as { json: string; received_at: string } | undefined;
    if (row) {
      this.catalog = new Catalog(masterDataSnapshotSchema.parse(JSON.parse(row.json)));
      this.masterDataReceivedAt = row.received_at;
    }
    for (const r of db.prepare('SELECT product_id, sold_out FROM sold_out').all() as { product_id: string; sold_out: number }[]) this.soldOut.set(r.product_id, r.sold_out === 1);
    this.reloadJournal();
    this.spooler = new PrintSpooler(db, opts.clock, () => this.catalog?.md.printers ?? [], opts.transport, (e) => this.broadcast(e), () => this.catalog?.md.timeZone ?? 'Europe/Luxembourg');
    this.spooler.recover();
  }

  // ------------------------------------------------------------------ Zustand
  now(): Date {
    return this.opts.clock.now();
  }
  /** Datenbank der Bridge (Selbstprüfung und Sicherung, Modul 2.11) */
  get db(): Db {
    return this.opts.db;
  }
  get lastSeq(): number {
    return this.journal.lastSeq;
  }
  get state(): LocationState {
    return this.journal.state;
  }
  get masterData(): MasterDataSnapshot | null {
    return this.catalog?.md ?? null;
  }
  subscribe(fn: (m: BridgeMessage) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  entriesAfter(seq: number, limit?: number): JournalEntry[] {
    return this.journal.entriesAfter(seq, limit);
  }

  snapshot() {
    const md = this.requireMasterData();
    const now = this.opts.clock.now().getTime();
    return {
      locationId: this.opts.locationId,
      serverTime: new Date(now).toISOString(),
      lastSeq: this.lastSeq,
      state: this.state,
      masterDataVersion: md.version,
      masterDataAgeSeconds: this.masterDataReceivedAt ? Math.floor((now - Date.parse(this.masterDataReceivedAt)) / 1000) : null,
      soldOut: Object.fromEntries(md.products.map((p) => [p.id, this.soldOut.get(p.id) ?? p.soldOut])),
      cloud: this.cloud,
    };
  }

  /**
   * Katalog für die Kassenoberfläche (Modul 2.10, ARC-010): alles, was ein Tablet zum Anzeigen und
   * Vorbelegen von Bestellungen braucht, aber ohne PIN-Hashes, Geräteschlüssel und Druckeradressen
   * (SEC-003, Datenminimierung). Preise und Verfügbarkeit prüft die Bridge bei jedem Befehl erneut.
   */
  catalogView() {
    const md = this.requireMasterData();
    return {
      version: md.version,
      locationId: md.locationId,
      timeZone: md.timeZone,
      defaultLocale: md.defaultLocale,
      tables: md.tables,
      courses: md.courses,
      products: md.products,
      modifierGroups: md.modifierGroups,
      priceLists: md.priceLists,
      stations: md.stations.map((s) => ({ id: s.id, name: s.name })),
      display: md.display ?? null,
    };
  }

  // ------------------------------------------------------------------ Cloud-Abgleich (Modul 2.9)
  get cloudStatus(): CloudStatus {
    return this.cloud;
  }
  /** Vom Abgleich gemeldeter Zustand; Änderungen gehen an alle Geräte (OFF-010, OFF-004). */
  setCloudStatus(next: Omit<CloudStatus, 'since'>): void {
    const since = next.online === this.cloud.online && this.cloud.since ? this.cloud.since : this.opts.clock.now().toISOString();
    const changed = next.online !== this.cloud.online || next.cloudAckedSeq !== this.cloud.cloudAckedSeq || JSON.stringify(next.diverged) !== JSON.stringify(this.cloud.diverged);
    this.cloud = { ...next, since };
    if (changed) this.broadcast({ type: 'cloud', ...this.cloud });
  }
  /** Cloud erreicht, Stammdaten unverändert: zählt als Cloud-Kontakt für den Rechte-Schnappschuss (AUTH-014). */
  markCloudContact(): void {
    if (!this.catalog) return;
    const now = this.opts.clock.now().toISOString();
    this.opts.db.prepare('UPDATE master_data SET received_at = ? WHERE id = 1').run(now);
    this.masterDataReceivedAt = now;
  }
  journalRowsAfter(seq: number, limit: number): JournalRow[] {
    return (this.opts.db.prepare('SELECT location_seq, envelope, device_issued_at, accepted_at FROM journal WHERE location_seq > ? ORDER BY location_seq LIMIT ?').all(seq, limit) as { location_seq: number; envelope: string; device_issued_at: string; accepted_at: string }[]).map((r) => ({
      locationSeq: r.location_seq, envelope: JSON.parse(r.envelope) as Record<string, unknown>, deviceIssuedAt: r.device_issued_at, acceptedAt: r.accepted_at,
    }));
  }
  get lastAuditSeq(): number {
    return (this.opts.db.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM audit_local').get() as { n: number }).n;
  }
  auditRowsAfter(seq: number, limit: number): AuditRow[] {
    type R = { id: number; at: string; device_id: string | null; employee_id: string | null; approved_by: string | null; action: string; resource_type: string; resource_id: string | null; before: string | null; after: string | null; reason: string | null; location_seq: number | null };
    return (this.opts.db.prepare('SELECT * FROM audit_local WHERE id > ? ORDER BY id LIMIT ?').all(seq, limit) as R[]).map((r) => ({
      seq: r.id, at: r.at, deviceId: r.device_id, employeeId: r.employee_id, approvedBy: r.approved_by, action: r.action, resourceType: r.resource_type,
      resourceId: r.resource_id, before: r.before === null ? null : (JSON.parse(r.before) as unknown), after: r.after === null ? null : (JSON.parse(r.after) as unknown), reason: r.reason, locationSeq: r.location_seq,
    }));
  }
  /** Eigene „ausverkauft“-Änderungen ab einem Zeitpunkt (einschließlich), ohne aus der Cloud übernommene */
  soldOutChangesSince(at: string | null): SoldOutRow[] {
    return (this.opts.db.prepare('SELECT product_id, sold_out, changed_at, changed_by FROM sold_out WHERE changed_by != ? AND (? IS NULL OR changed_at >= ?) ORDER BY changed_at').all(CHANGED_BY_CLOUD, at, at) as { product_id: string; sold_out: number; changed_at: string; changed_by: string }[]).map((r) => ({
      productId: r.product_id, soldOut: r.sold_out === 1, changedAt: r.changed_at, changedBy: r.changed_by,
    }));
  }
  getMeta(key: string): string | null {
    return (this.opts.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null;
  }
  setMeta(key: string, value: string): void {
    this.opts.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value);
  }
  /** Druckerzustand für das Lebenszeichen (MON-006) */
  printerHealth(): { printerId: string; state: 'OK' | 'ERROR' | 'UNKNOWN'; queued: number; failed: number; lastError: string | null }[] {
    const failed = new Map((this.opts.db.prepare("SELECT printer_id, COUNT(*) AS n FROM print_jobs WHERE status = 'FAILED' GROUP BY printer_id").all() as { printer_id: string; n: number }[]).map((r) => [r.printer_id, r.n]));
    return this.spooler.status().map((p) => {
      const errorIsLatest = p.lastErrorAt !== null && (p.lastPrintedAt === null || p.lastErrorAt > p.lastPrintedAt);
      return { printerId: p.printerId, state: errorIsLatest ? 'ERROR' : p.lastPrintedAt ? 'OK' : 'UNKNOWN', queued: p.queued, failed: failed.get(p.printerId) ?? 0, lastError: p.lastError ? p.lastError.slice(0, 200) : null };
    });
  }

  // ------------------------------------------------------------------ Stammdaten (OFF-007)
  /** Übernimmt einen Stammdatenstand der Cloud; gilt zugleich als Cloud-Kontakt für AUTH-014. */
  applyMasterData(raw: unknown): void {
    const md = masterDataSnapshotSchema.parse(raw);
    if (md.tenantId !== this.opts.tenantId || md.locationId !== this.opts.locationId) throw new BridgeError(409, 'MASTER_DATA_WRONG_LOCATION');
    if (this.catalog && md.version < this.catalog.md.version) throw new BridgeError(409, 'MASTER_DATA_OUTDATED', { current: this.catalog.md.version });
    const now = this.opts.clock.now().toISOString();
    const db = this.opts.db;
    const cloudSoldOut: string[] = [];
    db.transaction(() => {
      db.prepare('INSERT INTO master_data (id, version, json, received_at) VALUES (1, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET version = excluded.version, json = excluded.json, received_at = excluded.received_at').run(md.version, JSON.stringify(md), now);
      const ins = db.prepare('INSERT OR IGNORE INTO known_tables (id) VALUES (?)');
      for (const t of md.tables) ins.run(t.id);
      // „ausverkauft“ aus der Cloud nur übernehmen, wenn fachlich neuer als der eigene Stand (OFFLINE_STRATEGY §5)
      const local = db.prepare('SELECT changed_at FROM sold_out WHERE product_id = ?');
      const up = db.prepare('INSERT INTO sold_out (product_id, sold_out, changed_at, changed_by) VALUES (?, ?, ?, ?) ON CONFLICT (product_id) DO UPDATE SET sold_out = excluded.sold_out, changed_at = excluded.changed_at, changed_by = excluded.changed_by');
      for (const p of md.products) {
        if (!p.soldOutChangedAt) continue;
        const row = local.get(p.id) as { changed_at: string } | undefined;
        if (row && Date.parse(row.changed_at) >= Date.parse(p.soldOutChangedAt)) continue;
        up.run(p.id, p.soldOut ? 1 : 0, new Date(p.soldOutChangedAt).toISOString(), CHANGED_BY_CLOUD);
        cloudSoldOut.push(p.id);
      }
    })();
    for (const id of cloudSoldOut) {
      const p = md.products.find((x) => x.id === id)!;
      this.soldOut.set(id, p.soldOut);
      this.broadcast({ type: 'soldOut', productId: id, soldOut: p.soldOut });
    }
    this.catalog = new Catalog(md);
    this.masterDataReceivedAt = now;
    this.reloadJournal(); // neue Tische in den Zustand übernehmen (deterministisch aus dem Journal)
    this.broadcast({ type: 'masterData', version: md.version });
  }

  // ------------------------------------------------------------------ Geräte und Mitarbeiter (SEC-003, AUTH-013/014/016)
  async deviceToken(deviceId: string, assertion: string): Promise<{ token: string; expiresIn: number }> {
    const md = this.requireMasterData();
    const device = md.devices.find((d) => d.id === deviceId && d.active && d.type !== 'BRIDGE');
    if (!device) throw new BridgeError(401, 'DEVICE_ASSERTION_INVALID');
    let jti: string;
    try {
      const payload = await verifyDeviceAssertion(assertion, device.publicKeyPem, deviceId, 120, `${BRIDGE_AUDIENCE}:${this.opts.locationId}`);
      jti = typeof payload.jti === 'string' ? payload.jti : assertion;
    } catch {
      throw new BridgeError(401, 'DEVICE_ASSERTION_INVALID');
    }
    const now = this.opts.clock.now().getTime();
    for (const [k, exp] of this.usedAssertions) if (exp < now) this.usedAssertions.delete(k);
    if (this.usedAssertions.has(jti)) throw new BridgeError(401, 'DEVICE_ASSERTION_INVALID');
    this.usedAssertions.set(jti, now + 180_000);
    const token = randomToken();
    this.deviceTokens.set(token, { deviceId, expiresAt: now + this.deviceTokenTtlMs });
    return { token, expiresIn: Math.floor(this.deviceTokenTtlMs / 1000) };
  }

  /** Prüft das Gerätetoken; ein inzwischen deaktiviertes Gerät verliert den Zugang sofort (AUTH-012). */
  authenticateDevice(token: string | undefined): string {
    const t = token ? this.deviceTokens.get(token) : undefined;
    const now = this.opts.clock.now().getTime();
    if (!t || t.expiresAt < now) throw new BridgeError(401, 'UNAUTHENTICATED');
    if (!this.catalog?.md.devices.some((d) => d.id === t.deviceId && d.active)) {
      this.deviceTokens.delete(token!);
      throw new BridgeError(401, 'DEVICE_REVOKED');
    }
    return t.deviceId;
  }

  staffList(): { employeeId: string; displayName: string }[] {
    return this.requireMasterData()
      .staff.filter((s) => s.pinHash !== null)
      .map((s) => ({ employeeId: s.employeeId, displayName: s.displayName }));
  }

  async pinLogin(deviceId: string, employeeId: string, pin: string) {
    const staff = await this.verifyPin(employeeId, pin, deviceId);
    const perms = this.permissionsOf(staff);
    if (perms.keys().length === 0) throw new BridgeError(403, 'FORBIDDEN');
    if (this.rightsExpired() && !perms.has('offline.extended')) throw new BridgeError(403, 'RIGHTS_SNAPSHOT_EXPIRED');
    const token = randomToken();
    this.sessions.set(token, { employeeId, deviceId, lastUsedAt: this.opts.clock.now().getTime() });
    this.audit({ deviceId, employeeId, action: 'auth.pin.login', resourceType: 'session', resourceId: null });
    return { sessionToken: token, employee: { employeeId, displayName: staff.displayName }, permissions: perms.keys(), grants: staff.grants, idleTimeoutSeconds: this.sessionIdleMs / 1000 };
  }

  authenticateSession(deviceId: string, token: string | undefined): EmployeeSession {
    const s = token ? this.sessions.get(token) : undefined;
    const now = this.opts.clock.now().getTime();
    if (!s || s.deviceId !== deviceId) throw new BridgeError(401, 'SESSION_REQUIRED');
    if (now - s.lastUsedAt > this.sessionIdleMs) {
      this.sessions.delete(token!);
      throw new BridgeError(401, 'SESSION_EXPIRED');
    }
    const staff = this.catalog?.md.staff.find((x) => x.employeeId === s.employeeId);
    if (!staff) {
      this.sessions.delete(token!);
      throw new BridgeError(401, 'SESSION_EXPIRED');
    }
    s.lastUsedAt = now;
    return s;
  }

  logout(token: string | undefined): void {
    if (token) this.sessions.delete(token);
  }

  hasPermission(employeeId: string, key: PermissionKey): boolean {
    const staff = this.catalog?.md.staff.find((s) => s.employeeId === employeeId);
    return staff ? this.permissionsOf(staff).has(key) : false;
  }

  // ------------------------------------------------------------------ Befehle (OFF-003…005, OFF-019, PERM-005)
  async submitCommand(session: EmployeeSession, raw: unknown, approval?: { employeeId: string; pin: string }): Promise<CommandResult> {
    this.requireMasterData();
    const eventId = typeof raw === 'object' && raw !== null && typeof (raw as { eventId?: unknown }).eventId === 'string' ? (raw as { eventId: string }).eventId : null;
    if (eventId !== null) {
      const dup = this.previousResult(eventId);
      if (dup) return dup;
    }
    const parsed = parseEnvelope(raw);
    if (!parsed.ok) return { status: 'rejected', eventId, duplicate: false, error: parsed.error };
    const env: CommandEnvelope = structuredClone(parsed.envelope);
    if (env.deviceId !== session.deviceId || env.actorId !== session.employeeId) return this.reject(env.eventId, { code: 'SESSION_MISMATCH' });
    // Statusmeldungen des Zahlungsanbieters erzeugt nur die Bridge selbst (PAY-005)
    if (SYSTEM_COMMAND_TYPES.has(env.command.type)) return this.reject(env.eventId, { code: 'COMMAND_NOT_ALLOWED' });
    // integrierte Karte braucht Internet; offline nur Bargeld und Notfallterminal (PAY-015, OFF-012)
    const needsCloud = env.command.type === 'payment.card.start' || (env.command.type === 'invoice.credit' && env.command.refund?.method === 'CARD');
    if (needsCloud && !this.cloud.online) return this.reject(env.eventId, { code: 'PAYMENT_OFFLINE' });
    env.approvedBy = null; // nur die Bridge setzt eine Freigabe, nach PIN-Prüfung
    if (approval) {
      if (approval.employeeId === session.employeeId) return this.reject(env.eventId, { code: 'APPROVAL_SELF' });
      await this.verifyPin(approval.employeeId, approval.pin, session.deviceId);
      env.approvedBy = approval.employeeId;
    }
    // fachliche Zeit setzt die Bridge (OFF-019); Gerätezeit bleibt im Journal erhalten (AUD-006)
    const now = this.opts.clock.now();
    const deviceIssuedAt = env.issuedAt;
    const skew = now.getTime() - Date.parse(deviceIssuedAt);
    env.issuedAt = now.toISOString();
    const catalogError = checkCommand(env.command, this.catalog!, this.journal.state, this.soldOut, now);
    if (catalogError) return this.reject(env.eventId, catalogError);
    // Fakten für Kassenbefehle (Steuersätze, Geschäftstag, Nummernkreis, Original), DEC-064
    try {
      const stamp = financeStamp(this.catalog!.md, this.journal.state, env, this.opts.db, now);
      if (stamp) env.stamp = stamp;
    } catch (e) {
      if (e instanceof FinanceError) return this.reject(env.eventId, { code: e.code, ...(e.details ? { details: e.details } : {}) });
      throw e;
    }

    return this.commit(env, deviceIssuedAt, now, skew);
  }

  /**
   * Ergebnis des Zahlungsanbieters als Systembefehl ins Journal (Modul 3.5). Absender ist die Bridge,
   * Akteur die Person, die die Zahlung gestartet hat; die Fakten stehen im Stempel (`cardStatus`).
   */
  submitCardStatus(paymentId: string, fact: CardStatusFact): CommandResult {
    const reg = this.journal.state.register;
    const payment = Object.values(reg?.bills ?? {}).flatMap((b) => b.payments).find((p) => p.paymentId === paymentId);
    const actorId = payment?.by ?? reg?.cardRefunds?.[paymentId]?.by;
    if (!actorId) return { status: 'rejected', eventId: null, duplicate: false, error: { code: 'PAYMENT_NOT_FOUND' } };
    const now = this.opts.clock.now();
    const env: CommandEnvelope = {
      eventId: randomUUID(), schemaVersion: ORDER_SCHEMA_VERSION, issuedAt: now.toISOString(), deviceId: this.opts.deviceId ?? LOCAL_BRIDGE_DEVICE_ID,
      actorId, approvedBy: null, command: { type: 'payment.card.status', paymentId },
    };
    try {
      const stamp = financeStamp(this.catalog!.md, this.journal.state, env, this.opts.db, now);
      if (stamp) env.stamp = { ...stamp, cardStatus: fact };
    } catch (e) {
      if (e instanceof FinanceError) return this.reject(env.eventId, { code: e.code });
      throw e;
    }
    return this.commit(env, env.issuedAt, now, 0);
  }

  /**
   * Gutscheinzahlung ins Journal (Modul 3.6b), nachdem die Cloud die Einlösung gebucht hat. Akteur ist
   * die angemeldete Person; die Fakten der Cloud stehen im Stempel (`voucher`), nie der Code.
   */
  submitVoucherPayment(session: EmployeeSession, cmd: { billId: string; paymentId: string; amountCents: number }, fact: VoucherRedemptionFact): CommandResult {
    return this.submitSystem(session.employeeId, session.deviceId, { type: 'payment.voucher', ...cmd }, { voucher: fact });
  }

  /** Anzahlungsverrechnung ins Journal (Modul 3.7), nachdem die Cloud sie gebucht hat */
  submitDepositPayment(session: EmployeeSession, cmd: { billId: string; paymentId: string; amountCents: number }, fact: DepositApplicationFact): CommandResult {
    return this.submitSystem(session.employeeId, session.deviceId, { type: 'payment.deposit', ...cmd }, { deposit: fact });
  }

  /** Rückbuchung einer stornierten Anzahlungsverrechnung in der Cloud bestätigt (Modul 3.7) */
  submitDepositReversed(paymentId: string): CommandResult {
    const payment = Object.values(this.journal.state.register?.bills ?? {}).flatMap((b) => b.payments).find((p) => p.paymentId === paymentId);
    if (!payment) return { status: 'rejected', eventId: null, duplicate: false, error: { code: 'PAYMENT_NOT_FOUND' } };
    return this.submitSystem(payment.by, this.opts.deviceId ?? LOCAL_BRIDGE_DEVICE_ID, { type: 'payment.deposit.reversed', paymentId }, {});
  }

  /** Rückbuchung in der Cloud bestätigt (Modul 3.6b) */
  submitVoucherReversed(paymentId: string): CommandResult {
    const payment = Object.values(this.journal.state.register?.bills ?? {}).flatMap((b) => b.payments).find((p) => p.paymentId === paymentId);
    if (!payment) return { status: 'rejected', eventId: null, duplicate: false, error: { code: 'PAYMENT_NOT_FOUND' } };
    return this.submitSystem(payment.by, this.opts.deviceId ?? LOCAL_BRIDGE_DEVICE_ID, { type: 'payment.voucher.reversed', paymentId }, {});
  }

  /**
   * Gutschein ausgegeben (Modul 3.6b): erst den Gutscheinbon in die Warteschlange (feste Auftrags-ID,
   * daher höchstens einmal), dann `voucher.issued` ins Journal. Der Code steht nur im Druckauftrag,
   * nie im Journal oder Audit (SEC-019).
   */
  submitVoucherIssued(saleKey: string, r: { voucherId: string; code: string; codeLast4: string; validUntil: string; amountCents: number }): CommandResult {
    const sale = this.journal.state.register?.voucherSales?.[saleKey];
    if (!sale || sale.status !== 'PENDING') return { status: 'rejected', eventId: null, duplicate: false, error: { code: 'VALIDATION', details: { saleKey } } };
    if (sale.amountCents !== r.amountCents) return { status: 'rejected', eventId: null, duplicate: false, error: { code: 'VOUCHER_IDEMPOTENCY_MISMATCH', details: { saleKey } } };
    const f = this.catalog!.md.finance;
    const reg = f?.registers.find((x) => x.id === sale.registerId) ?? null;
    const printerId = reg?.receiptPrinterId && this.catalog!.md.printers.some((p) => p.id === reg.receiptPrinterId && p.active) ? reg.receiptPrinterId : null;
    if (f && printerId) {
      const invoiceNumber = loadInvoice(this.opts.db, sale.invoiceId)?.snapshot.number ?? null;
      this.spooler.enqueueReceipts([{ id: `voucher:${saleKey}`, kind: 'RECEIPT', refId: sale.invoiceId, printerId, locale: f.receiptLocale, payload: { kind: 'VOUCHER', voucher: { code: r.code, amountCents: r.amountCents, validUntil: r.validUntil, invoiceNumber, issuedAt: this.opts.clock.now().toISOString(), issuer: f.issuer } } }]);
    }
    return this.submitSystem(sale.by, this.opts.deviceId ?? LOCAL_BRIDGE_DEVICE_ID, { type: 'voucher.issued', saleKey }, { voucherIssue: { voucherId: r.voucherId, codeLast4: r.codeLast4, validUntil: r.validUntil } });
  }

  private submitSystem(actorId: string, deviceId: string, command: CommandEnvelope['command'], extra: Partial<NonNullable<CommandEnvelope['stamp']>>): CommandResult {
    const now = this.opts.clock.now();
    const env: CommandEnvelope = { eventId: randomUUID(), schemaVersion: ORDER_SCHEMA_VERSION, issuedAt: now.toISOString(), deviceId, actorId, approvedBy: null, command };
    try {
      const stamp = financeStamp(this.catalog!.md, this.journal.state, env, this.opts.db, now);
      if (stamp) env.stamp = { ...stamp, ...extra };
    } catch (e) {
      if (e instanceof FinanceError) return this.reject(env.eventId, { code: e.code });
      throw e;
    }
    return this.commit(env, env.issuedAt, now, 0);
  }

  private commit(env: CommandEnvelope, deviceIssuedAt: string, now: Date, skew: number): CommandResult {
    const r = this.journal.submit(env);
    if (r.status === 'rejected') return this.reject(env.eventId, r.error);
    const md = this.catalog!.md;
    const jobs = r.events.flatMap((e) => (e.type === 'kitchen.ticket' ? planKitchenJobs(e.ticket, md) : []));
    const db = this.opts.db;
    const receipts = planReceiptJobs(md, this.journal.state, env.eventId, r.events, db);
    try {
      db.transaction(() => {
        db.prepare('INSERT INTO journal (location_seq, event_id, envelope, device_issued_at, accepted_at) VALUES (?, ?, ?, ?, ?)').run(r.locationSeq, env.eventId, JSON.stringify(env), deviceIssuedAt, now.toISOString());
        // Beleg, Druckauftrag und Journal entstehen gemeinsam oder gar nicht (INV-004: keine Nummer ohne Beleg)
        archiveInvoices(db, r.events, r.locationSeq);
        this.spooler.enqueueKitchen(jobs);
        this.spooler.enqueueReceipts(receipts);
        for (const e of r.events) {
          if (e.type !== 'audit') continue;
          this.audit({ deviceId: env.deviceId, employeeId: env.actorId, approvedBy: e.audit.approvedBy, action: e.audit.action, resourceType: e.audit.resourceType, resourceId: e.audit.resourceId, before: e.audit.before, after: e.audit.after, reason: e.audit.reason, locationSeq: r.locationSeq, at: now.toISOString() });
        }
      })();
    } catch (err) {
      this.reloadJournal(); // Speicher und Journal wieder in Einklang bringen; nichts wurde bestätigt
      throw err;
    }
    this.broadcast({ type: 'journal', locationSeq: r.locationSeq, eventId: env.eventId, events: r.events });
    return { status: 'accepted', eventId: env.eventId, locationSeq: r.locationSeq, duplicate: false, events: r.events, printJobIds: [...jobs.map((j) => j.id), ...receipts.map((j) => j.id)], clockSkewMs: skew, clockSkewWarning: Math.abs(skew) > CLOCK_SKEW_WARN_MS };
  }

  // ------------------------------------------------------------------ Ausverkauft (CAT-012)
  setSoldOut(session: EmployeeSession, productId: string, soldOut: boolean): void {
    if (!this.hasPermission(session.employeeId, 'product.soldout.toggle')) throw new BridgeError(403, 'FORBIDDEN', { permission: 'product.soldout.toggle' });
    if (!this.catalog!.products.has(productId)) throw new BridgeError(404, 'NOT_FOUND');
    const now = this.opts.clock.now().toISOString();
    const before = this.soldOut.get(productId) ?? this.catalog!.products.get(productId)!.soldOut;
    this.opts.db.transaction(() => {
      this.opts.db.prepare('INSERT INTO sold_out (product_id, sold_out, changed_at, changed_by) VALUES (?, ?, ?, ?) ON CONFLICT (product_id) DO UPDATE SET sold_out = excluded.sold_out, changed_at = excluded.changed_at, changed_by = excluded.changed_by').run(productId, soldOut ? 1 : 0, now, session.employeeId);
      this.audit({ deviceId: session.deviceId, employeeId: session.employeeId, action: 'product.soldout.changed', resourceType: 'product', resourceId: productId, before: { soldOut: before }, after: { soldOut } });
    })();
    this.soldOut.set(productId, soldOut);
    this.broadcast({ type: 'soldOut', productId, soldOut });
  }

  // ------------------------------------------------------------------ Druck (PRT-012, PRT-018)
  printTestPage(session: EmployeeSession, printerId: string, locale: Locale): string {
    if (!this.hasPermission(session.employeeId, 'device.manage')) throw new BridgeError(403, 'FORBIDDEN', { permission: 'device.manage' });
    const p = this.requireMasterData().printers.find((x) => x.id === printerId);
    if (!p) throw new BridgeError(404, 'NOT_FOUND');
    const id = `test:${randomUUID()}`;
    this.spooler.enqueueTestPage(id, p.id, locale, { printerName: p.name, host: p.host, port: p.port, codePage: p.codePage, paperWidthMm: p.paperWidthMm, printedAt: this.opts.clock.now().toISOString() });
    return id;
  }
  /** Beleg aus dem Archiv (Anzeige am POS, Duplikat); nur mit `invoice.view` */
  invoice(session: EmployeeSession, invoiceId: string): { invoice: unknown; hash: string } {
    if (!this.hasPermission(session.employeeId, 'invoice.view')) throw new BridgeError(403, 'FORBIDDEN', { permission: 'invoice.view' });
    const inv = loadInvoice(this.opts.db, invoiceId);
    if (!inv) throw new BridgeError(404, 'NOT_FOUND');
    // Service sieht nur Belege des laufenden Geschäftstags (Rechtematrix, SECURITY.md)
    if (this.viewLimitedToToday(session) && inv.snapshot.businessDate !== this.todayBusinessDate()) throw new BridgeError(403, 'FORBIDDEN', { permission: 'invoice.view', constraint: 'currentBusinessDayOnly' });
    return { invoice: inv.snapshot, hash: inv.hash };
  }

  /** Belege einer Bestellung (Kopfdaten) */
  invoicesOfOrder(session: EmployeeSession, orderId: string): { invoiceId: string; type: string; number: string | null; totalGrossCents: number; issuedAt: string }[] {
    if (!this.hasPermission(session.employeeId, 'invoice.view')) throw new BridgeError(403, 'FORBIDDEN', { permission: 'invoice.view' });
    const today = this.viewLimitedToToday(session) ? this.todayBusinessDate() : null;
    const rows = this.opts.db.prepare('SELECT invoice_id, type, number, total_gross_cents, issued_at FROM invoices WHERE order_id = ? AND (? IS NULL OR business_date = ?) ORDER BY location_seq').all(orderId, today, today) as { invoice_id: string; type: string; number: string | null; total_gross_cents: number; issued_at: string }[];
    return rows.map((r) => ({ invoiceId: r.invoice_id, type: r.type, number: r.number, totalGrossCents: r.total_gross_cents, issuedAt: r.issued_at }));
  }

  private viewLimitedToToday(session: EmployeeSession): boolean {
    const staff = this.requireMasterData().staff.find((x) => x.employeeId === session.employeeId);
    return staff ? this.permissionsOf(staff).constraintsFor('invoice.view')?.currentBusinessDayOnly === true : true;
  }
  private todayBusinessDate(): string {
    const md = this.requireMasterData();
    return businessDate(this.opts.clock.now(), md.timeZone, md.finance?.businessDayStart ?? '05:00');
  }

  printerStatus(): PrinterStatus[] {
    return this.spooler.status();
  }

  // ------------------------------------------------------------------ intern
  private reloadJournal(): void {
    const db = this.opts.db;
    const tableIds = (db.prepare('SELECT id FROM known_tables ORDER BY id').all() as { id: string }[]).map((r) => r.id);
    const entries = (db.prepare('SELECT location_seq, envelope FROM journal ORDER BY location_seq').all() as { location_seq: number; envelope: string }[]).map((r) => ({ locationSeq: r.location_seq, envelope: JSON.parse(r.envelope) as CommandEnvelope }));
    this.journal = Journal.replay(createLocationState(this.opts.locationId, tableIds), entries, this.resolver);
  }

  private readonly resolver: ContextResolver = (env) => {
    const staff = this.catalog?.md.staff;
    const actor = staff?.find((s) => s.employeeId === env.actorId);
    // Systembefehl der Bridge: braucht keine Rechte, auch wenn die Person inzwischen ausgeschieden ist
    if (!actor) return SYSTEM_COMMAND_TYPES.has(env.command.type) && env.stamp?.cardStatus ? { actor: new PermissionSet([]) } : null;
    const ctx: ApplyContext = { actor: this.permissionsOf(actor) };
    const approver = env.approvedBy ? staff?.find((s) => s.employeeId === env.approvedBy) : undefined;
    if (approver) ctx.approver = this.permissionsOf(approver);
    return ctx;
  };

  private permissionsOf(staff: Staff): PermissionSet {
    return new PermissionSet(staff.grants.map((g) => ({ key: g.key, constraints: g.constraints })));
  }

  private rightsExpired(): boolean {
    return !this.masterDataReceivedAt || this.opts.clock.now().getTime() - Date.parse(this.masterDataReceivedAt) > this.rightsMaxAgeMs;
  }

  /** PIN-Prüfung mit Sperre nach Fehlversuchen, auch offline (AUTH-013, AUTH-014). */
  private async verifyPin(employeeId: string, pin: string, deviceId: string): Promise<Staff> {
    const md = this.requireMasterData();
    const staff = md.staff.find((s) => s.employeeId === employeeId);
    const db = this.opts.db;
    const now = this.opts.clock.now();
    const row = db.prepare('SELECT failed_count, lock_count, locked_until FROM pin_failures WHERE employee_id = ?').get(employeeId) as { failed_count: number; lock_count: number; locked_until: string | null } | undefined;
    const state = { failedCount: row?.failed_count ?? 0, lockCount: row?.lock_count ?? 0, lockedUntil: row?.locked_until ? new Date(row.locked_until) : null };
    if (isLocked(state, now)) throw new BridgeError(423, 'AUTH_PIN_LOCKED');
    // unbekannter Mitarbeiter: gleiche Laufzeit, keine Auskunft (AUTH-010)
    const ok = await verifySecret(staff?.pinHash ?? (await getDummyHash()), pin).then((v) => v && Boolean(staff?.pinHash));
    if (!staff || !ok) {
      if (staff) {
        const next = registerFailure(state, DEFAULT_LOCKOUT_POLICY, now);
        db.prepare('INSERT INTO pin_failures (employee_id, failed_count, lock_count, locked_until) VALUES (?, ?, ?, ?) ON CONFLICT (employee_id) DO UPDATE SET failed_count = excluded.failed_count, lock_count = excluded.lock_count, locked_until = excluded.locked_until').run(employeeId, next.failedCount, next.lockCount, next.lockedUntil?.toISOString() ?? null);
        this.audit({ deviceId, employeeId, action: next.lockedNow ? 'auth.pin.locked' : 'auth.pin.failed', resourceType: 'employee', resourceId: employeeId, after: { failedCount: next.failedCount } });
      }
      throw new BridgeError(401, 'AUTH_PIN_INVALID');
    }
    if (row) db.prepare('DELETE FROM pin_failures WHERE employee_id = ?').run(employeeId);
    return staff;
  }

  private previousResult(eventId: string): CommandResult | null {
    if (this.journal.has(eventId)) {
      const r = this.journal.submit({ eventId });
      if (r.status === 'accepted') return { status: 'accepted', eventId, locationSeq: r.locationSeq, duplicate: true, events: r.events, printJobIds: [], clockSkewMs: null, clockSkewWarning: false };
    }
    const rej = this.opts.db.prepare('SELECT error FROM rejections WHERE event_id = ?').get(eventId) as { error: string } | undefined;
    return rej ? { status: 'rejected', eventId, duplicate: true, error: JSON.parse(rej.error) as { code: string } } : null;
  }

  private reject(eventId: string, error: { code: string; details?: unknown }): CommandResult {
    this.opts.db.prepare('INSERT OR IGNORE INTO rejections (event_id, error, rejected_at) VALUES (?, ?, ?)').run(eventId, JSON.stringify(error), this.opts.clock.now().toISOString());
    return { status: 'rejected', eventId, duplicate: false, error };
  }

  private audit(a: { deviceId: string | null; employeeId: string | null; approvedBy?: string | null; action: string; resourceType: string; resourceId: string | null; before?: unknown; after?: unknown; reason?: string | null; locationSeq?: number; at?: string }): void {
    this.opts.db
      .prepare('INSERT INTO audit_local (at, device_id, employee_id, approved_by, action, resource_type, resource_id, before, after, reason, location_seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(a.at ?? this.opts.clock.now().toISOString(), a.deviceId, a.employeeId, a.approvedBy ?? null, a.action, a.resourceType, a.resourceId, a.before === undefined ? null : JSON.stringify(a.before), a.after === undefined ? null : JSON.stringify(a.after), a.reason ?? null, a.locationSeq ?? null);
  }

  private requireMasterData(): MasterDataSnapshot {
    if (!this.catalog) throw new BridgeError(503, 'BRIDGE_NOT_PROVISIONED');
    return this.catalog.md;
  }

  private broadcast(m: BridgeMessage): void {
    for (const l of this.listeners) {
      try {
        l(m);
      } catch {
        // ein fehlerhafter Empfänger darf den Betrieb nicht stören
      }
    }
  }
}
