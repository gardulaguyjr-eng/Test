import { ORDER_SCHEMA_VERSION, uuidv7, type Command, type CommandEnvelope, type LocationState } from '@boho/domain';
import { BridgeClient, BridgeError, NetworkError, type BridgeMessage, type BridgeState, type PinSession, type PosCatalog, type PrinterInfo } from './bridge-client.js';
import { createDeviceKeys, publicKeyPem, signDeviceAssertion, type DeviceIdentity } from './device-key.js';
import type { KeyValueStore } from './kv.js';
import { Outbox, type FlushOutcome, type OutboxEntry } from './outbox.js';
import { authorizerFor, optimisticState, precheck } from './view.js';

export type Phase = 'loading' | 'unpaired' | 'login' | 'ready';
export interface PosSnapshot {
  phase: Phase;
  catalog: PosCatalog | null;
  bridge: BridgeState | null;
  /** bestätigter Zustand plus ausstehende Befehle (vorläufige Anzeige) */
  view: LocationState | null;
  session: PinSession | null;
  /** Drucker mit Fehlern bzw. Warteschlange (POS-023); leer ohne Anmeldung */
  printers: PrinterInfo[];
  staff: { employeeId: string; displayName: string }[];
  outbox: readonly OutboxEntry[];
  /** Echtzeitverbindung zur Bridge steht */
  connected: boolean;
  blocked: FlushOutcome['blocked'];
  clockOffsetMs: number | null;
  error: string | null;
}
export type IssueResult = { status: 'queued'; envelope: CommandEnvelope } | { status: 'approval'; envelope: CommandEnvelope } | { status: 'error'; code: string };

/** Abweichung der Tablet-Uhr, ab der die Statusleiste warnt (OFF-010) */
export const CLOCK_WARN_MS = 120_000;

/**
 * Steuerung der Kassen-App ohne Oberfläche (Modul 2.10): Kopplung, Anmeldung, Warteschlange,
 * Echtzeitverbindung und vorläufige Anzeige. React liest nur `getSnapshot()`.
 */
export class PosController {
  private snap: PosSnapshot = { phase: 'loading', catalog: null, bridge: null, view: null, session: null, printers: [], staff: [], outbox: [], connected: false, blocked: null, clockOffsetMs: null, error: null };
  private readonly listeners = new Set<() => void>();
  private client: BridgeClient | null = null;
  private outbox: Outbox | null = null;
  private identity: DeviceIdentity | null = null;
  private disconnect: (() => void) | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly store: KeyValueStore,
    private readonly opts: { baseUrl?: string; appVersion?: string; fetchImpl?: typeof fetch; wsImpl?: typeof WebSocket } = {},
  ) {}

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = () => this.snap;
  private set(patch: Partial<PosSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    if (patch.bridge !== undefined || patch.outbox !== undefined || patch.session !== undefined) this.snap = { ...this.snap, view: this.computeView() };
    for (const l of this.listeners) l();
  }

  async start(): Promise<void> {
    this.identity = (await this.store.get<DeviceIdentity>('identity')) ?? null;
    if (!this.identity) {
      this.client = new BridgeClient({ baseUrl: this.opts.baseUrl, fetchImpl: this.opts.fetchImpl });
      return this.set({ phase: 'unpaired' });
    }
    const id = this.identity;
    this.client = new BridgeClient({ baseUrl: this.opts.baseUrl, fetchImpl: this.opts.fetchImpl, deviceId: id.deviceId, locationId: id.locationId, sign: (aud, now) => signDeviceAssertion(id.deviceId, id.keys.privateKey, aud, now) });
    const client = this.client;
    this.outbox = new Outbox(this.store, (env) => client.command(env), (entries) => this.set({ outbox: entries }));
    await this.outbox.load();
    this.set({ phase: 'login' });
    this.disconnect = client.connect(
      {
        onOpen: () => {
          this.set({ connected: true });
          void this.refresh(true);
        },
        onMessage: (m) => this.onMessage(m),
        onClose: () => this.set({ connected: false }),
      },
      this.opts.wsImpl,
    );
  }

  stop() {
    this.disconnect?.();
    this.outbox?.stop();
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
  }

  /** Kopplung mit dem Code aus dem Backoffice (AUTH-010) */
  async pair(code: string): Promise<string | null> {
    try {
      const keys = await createDeviceKeys();
      const r = await this.client!.pair(code.trim().toUpperCase(), await publicKeyPem(keys.publicKey), this.opts.appVersion);
      await this.store.set('identity', { deviceId: r.deviceId, locationId: r.locationId, keys } satisfies DeviceIdentity);
      await this.start();
      return null;
    } catch (e) {
      return codeOf(e);
    }
  }

  async login(employeeId: string, pin: string): Promise<string | null> {
    try {
      const session = await this.client!.pinLogin(employeeId, pin);
      this.set({ session, phase: 'ready', error: null });
      void this.flush();
      void this.refresh(false);
      return null;
    } catch (e) {
      return codeOf(e);
    }
  }

  async logout(): Promise<void> {
    await this.flush(); // ausstehende Befehle möglichst vor dem Abmelden senden
    await this.client?.logout();
    this.set({ session: null, printers: [], phase: this.identity ? 'login' : 'unpaired' });
  }

  /** baut einen Befehl, prüft ihn vorab und reiht ihn dauerhaft ein (OFF-003, NFR-007) */
  async issue(command: Command): Promise<IssueResult> {
    const s = this.snap;
    if (!s.session || !this.identity || !s.view) return { status: 'error', code: 'SESSION_REQUIRED' };
    const envelope: CommandEnvelope = { eventId: uuidv7(), schemaVersion: ORDER_SCHEMA_VERSION, issuedAt: new Date().toISOString(), deviceId: this.identity.deviceId, actorId: s.session.employee.employeeId, approvedBy: null, command };
    const err = precheck(s.view, envelope, authorizerFor(s.session.grants));
    if (err?.code === 'APPROVAL_REQUIRED') return { status: 'approval', envelope };
    if (err) return { status: 'error', code: err.code };
    await this.outbox!.enqueue(envelope);
    void this.flush();
    return { status: 'queued', envelope };
  }

  /**
   * Manager-Freigabe (POS-016): wird direkt gesendet, nie in der Warteschlange gespeichert, damit
   * keine fremde PIN auf dem Gerät liegt. Ohne Bridge-Verbindung nicht möglich.
   */
  async approve(envelope: CommandEnvelope, employeeId: string, pin: string): Promise<string | null> {
    try {
      const inOutbox = this.snap.outbox.some((e) => e.envelope.eventId === envelope.eventId);
      const r = await this.client!.command(envelope, { employeeId, pin });
      if (inOutbox) await this.outbox!.resolve(envelope.eventId, r);
      void this.refresh(false);
      return r.status === 'accepted' ? null : r.error.code;
    } catch (e) {
      return codeOf(e);
    }
  }

  async dismiss(eventId: string) {
    await this.outbox?.dismiss(eventId);
  }

  async setSoldOut(productId: string, soldOut: boolean): Promise<string | null> {
    try {
      await this.client!.setSoldOut(productId, soldOut);
      return null;
    } catch (e) {
      return codeOf(e);
    }
  }

  /** Bedienung zählt als Aktivität; die Sitzung der Bridge läuft sonst ab (AUTH-013) */
  sessionExpired() {
    this.set({ session: null, printers: [], phase: 'login', error: 'SESSION_EXPIRED' });
  }

  private async flush() {
    if (!this.outbox) return;
    await this.outbox.flushWithRetry(
      () => this.snap.session?.employee.employeeId ?? null,
      (blocked) => {
        if (blocked === 'session' && this.snap.session) this.sessionExpired();
        if (blocked === 'device') void this.forget();
        this.set({ blocked });
      },
    );
    void this.refresh(false);
  }

  /** Gerät wurde widerrufen (AUTH-012): Identität löschen, neu koppeln */
  private async forget() {
    this.stop();
    await this.store.delete('identity');
    this.identity = null;
    this.set({ phase: 'unpaired', session: null, catalog: null, bridge: null, error: 'DEVICE_REVOKED' });
    await this.start();
  }

  private onMessage(m: BridgeMessage) {
    if (m.type === 'masterData') void this.refresh(true);
    else if (m.type === 'journal' || m.type === 'soldOut' || m.type === 'cloud' || m.type === 'hello' || m.type === 'print.status') this.scheduleRefresh();
  }
  private scheduleRefresh() {
    if (this.refreshTimer) return;
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      void this.refresh(false);
    }, 50);
  }

  private async refresh(withCatalog: boolean) {
    const client = this.client;
    if (!client || !this.identity) return;
    try {
      const [bridge, catalog, staff] = await Promise.all([client.state(), withCatalog || !this.snap.catalog ? client.catalog() : Promise.resolve(this.snap.catalog), withCatalog || this.snap.staff.length === 0 ? client.staff().then((r) => r.items) : Promise.resolve(this.snap.staff)]);
      const printers = this.snap.session ? await client.printers().catch(() => this.snap.printers) : [];
      this.set({ bridge, catalog, staff, printers, clockOffsetMs: client.clockOffsetMs });
      await this.outbox?.prune(bridge.cloud.cloudAckedSeq);
    } catch (e) {
      if (e instanceof BridgeError && (e.code === 'DEVICE_REVOKED' || e.code === 'DEVICE_ASSERTION_INVALID')) return this.forget();
      if (!(e instanceof NetworkError)) this.set({ error: codeOf(e) });
    }
  }

  private computeView(): LocationState | null {
    const base = this.snap.bridge?.state;
    if (!base || !this.outbox) return base ?? null;
    const grants = this.snap.session?.grants ?? [];
    return optimisticState(base, this.outbox.pending(), authorizerFor(grants)).state;
  }
}

export function codeOf(e: unknown): string {
  if (e instanceof BridgeError) return e.code;
  if (e instanceof NetworkError) return 'BRIDGE_UNREACHABLE';
  return 'UNKNOWN';
}
