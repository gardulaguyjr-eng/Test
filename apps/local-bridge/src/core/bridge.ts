import { randomUUID } from 'node:crypto';
import { DEFAULT_LOCKOUT_POLICY, getDummyHash, isLocked, randomToken, registerFailure, verifyDeviceAssertion, verifySecret } from '@boho/auth';
import { createLocationState, type ApplyContext, type CommandEnvelope, type DomainEvent, type LocationState } from '@boho/domain';
import { Journal, parseEnvelope, type ContextResolver, type JournalEntry } from '@boho/offline-sync';
import { PermissionSet, type PermissionKey } from '@boho/permissions';
import type { Locale } from '@boho/translations';
import { masterDataSnapshotSchema, type MasterDataSnapshot } from '@boho/validation';
import { planKitchenJobs } from '../print/routing.js';
import { PrintSpooler, type PrintEvent, type PrintTransport, type PrinterStatus } from '../print/spooler.js';
import type { Db } from '../store/database.js';
import { Catalog, checkCommand } from './catalog-check.js';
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
}

export const BRIDGE_AUDIENCE = 'boho-bridge';
const CLOCK_SKEW_WARN_MS = 2 * 60_000; // OFF-019

export type BridgeMessage =
  | { type: 'journal'; locationSeq: number; eventId: string; events: DomainEvent[] }
  | { type: 'soldOut'; productId: string; soldOut: boolean }
  | { type: 'masterData'; version: number }
  | PrintEvent;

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
    };
  }

  // ------------------------------------------------------------------ Stammdaten (OFF-007)
  /** Übernimmt einen Stammdatenstand der Cloud; gilt zugleich als Cloud-Kontakt für AUTH-014. */
  applyMasterData(raw: unknown): void {
    const md = masterDataSnapshotSchema.parse(raw);
    if (md.tenantId !== this.opts.tenantId || md.locationId !== this.opts.locationId) throw new BridgeError(409, 'MASTER_DATA_WRONG_LOCATION');
    if (this.catalog && md.version < this.catalog.md.version) throw new BridgeError(409, 'MASTER_DATA_OUTDATED', { current: this.catalog.md.version });
    const now = this.opts.clock.now().toISOString();
    const db = this.opts.db;
    db.transaction(() => {
      db.prepare('INSERT INTO master_data (id, version, json, received_at) VALUES (1, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET version = excluded.version, json = excluded.json, received_at = excluded.received_at').run(md.version, JSON.stringify(md), now);
      const ins = db.prepare('INSERT OR IGNORE INTO known_tables (id) VALUES (?)');
      for (const t of md.tables) ins.run(t.id);
    })();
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
    return { sessionToken: token, employee: { employeeId, displayName: staff.displayName }, permissions: perms.keys(), idleTimeoutSeconds: this.sessionIdleMs / 1000 };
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

    const r = this.journal.submit(env);
    if (r.status === 'rejected') return this.reject(env.eventId, r.error);
    const md = this.catalog!.md;
    const jobs = r.events.flatMap((e) => (e.type === 'kitchen.ticket' ? planKitchenJobs(e.ticket, md) : []));
    const db = this.opts.db;
    try {
      db.transaction(() => {
        db.prepare('INSERT INTO journal (location_seq, event_id, envelope, device_issued_at, accepted_at) VALUES (?, ?, ?, ?, ?)').run(r.locationSeq, env.eventId, JSON.stringify(env), deviceIssuedAt, now.toISOString());
        this.spooler.enqueueKitchen(jobs);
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
    return { status: 'accepted', eventId: env.eventId, locationSeq: r.locationSeq, duplicate: false, events: r.events, printJobIds: jobs.map((j) => j.id), clockSkewMs: skew, clockSkewWarning: Math.abs(skew) > CLOCK_SKEW_WARN_MS };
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
    if (!actor) return null;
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
