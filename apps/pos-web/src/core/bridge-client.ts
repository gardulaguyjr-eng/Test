import type { CommandEnvelope, DomainEvent, LocationState } from '@boho/domain';
import type { MasterDataSnapshot } from '@boho/validation';

/** Katalog ohne Geheimnisse, wie ihn `GET /lan/v1/catalog` liefert (Modul 2.10) */
/** Druckerzustand an der Bridge (ohne Adressen) */
export interface PrinterInfo {
  printerId: string;
  name: string;
  queued: number;
  lastPrintedAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
}

export type PosCatalog = Pick<MasterDataSnapshot, 'version' | 'locationId' | 'timeZone' | 'defaultLocale' | 'tables' | 'courses' | 'products' | 'modifierGroups' | 'priceLists'> & {
  stations: { id: string; name: Record<'fr' | 'de' | 'en', string> }[];
  display: NonNullable<MasterDataSnapshot['display']> | null;
};
export interface CloudStatus {
  online: boolean;
  since: string | null;
  lastContactAt: string | null;
  cloudAckedSeq: number;
  diverged: { atSeq: number; code: string } | null;
}
export interface BridgeState {
  locationId: string;
  serverTime: string;
  lastSeq: number;
  state: LocationState;
  masterDataVersion: number;
  masterDataAgeSeconds: number | null;
  soldOut: Record<string, boolean>;
  cloud: CloudStatus;
}
export type CommandResult =
  | { status: 'accepted'; eventId: string; locationSeq: number; duplicate: boolean; events: DomainEvent[]; clockSkewMs: number | null; clockSkewWarning: boolean }
  | { status: 'rejected'; eventId: string | null; duplicate: boolean; error: { code: string; details?: unknown } };
export interface Grant {
  key: string;
  constraints: { maxDiscountBp?: number; ownOnly?: boolean; withinMinutes?: number } | null;
}
export interface PinSession {
  sessionToken: string;
  employee: { employeeId: string; displayName: string };
  permissions: string[];
  grants: Grant[];
  idleTimeoutSeconds: number;
}
export type BridgeMessage =
  | { type: 'hello'; lastSeq: number }
  | { type: 'journal'; locationSeq: number; eventId: string }
  | { type: 'soldOut'; productId: string; soldOut: boolean }
  | { type: 'cloud' }
  | { type: 'masterData' }
  | { type: string };

/** Antwort der Bridge mit Fehlercode (4xx/5xx) */
export class BridgeError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details?: unknown,
  ) {
    super(`bridge ${status} ${code}`);
  }
}
/** Bridge nicht erreichbar (WLAN, Neustart): Befehle bleiben in der Warteschlange (OFF-004) */
export class NetworkError extends Error {}

export interface BridgeClientOptions {
  /** leer = gleicher Ursprung (die Bridge liefert die App selbst aus) */
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
  /** signiert eine Gerätebehauptung für die Bridge */
  sign?: (audience: string, nowMs: number) => Promise<string>;
  deviceId?: string;
  locationId?: string;
}

/**
 * HTTP- und WebSocket-Client der Kassen-App für die LAN-Schnittstelle der Bridge (OFF-023).
 * Gerätetoken und PIN-Sitzung liegen nur im Speicher. Die Uhr des Tablets wird für die
 * Gerätebehauptung an die Bridge angeglichen (OFF-019), Befehle tragen weiterhin die Gerätezeit.
 */
export class BridgeClient {
  private token: { value: string; expiresAt: number } | null = null;
  private session: string | null = null;
  /** Bridge-Zeit minus Gerätezeit in ms */
  clockOffsetMs: number | null = null;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;

  constructor(private readonly opts: BridgeClientOptions = {}) {
    this.fetchImpl = opts.fetchImpl ?? ((...a) => fetch(...a));
    this.now = opts.now ?? Date.now;
  }

  get hasSession() {
    return this.session !== null;
  }
  get paired() {
    return Boolean(this.opts.deviceId && this.opts.locationId && this.opts.sign);
  }

  async health(): Promise<{ status: string; provisioned: boolean; serverTime: string }> {
    const t0 = this.now();
    const r = (await this.raw('GET', '/lan/v1/health', undefined, false)) as { status: string; provisioned: boolean; serverTime: string };
    const t1 = this.now();
    this.clockOffsetMs = Date.parse(r.serverTime) - Math.round((t0 + t1) / 2);
    return r;
  }

  /** Kopplung über die Bridge mit dem Code aus dem Backoffice (AUTH-010) */
  pair(code: string, publicKeyPem: string, appVersion?: string): Promise<{ deviceId: string; locationId: string }> {
    return this.raw('POST', '/lan/v1/device/pair', { code, publicKeyPem, ...(appVersion ? { appVersion } : {}) }, false) as Promise<{ deviceId: string; locationId: string }>;
  }

  staff(): Promise<{ items: { employeeId: string; displayName: string }[] }> {
    return this.call('GET', '/lan/v1/staff') as Promise<{ items: { employeeId: string; displayName: string }[] }>;
  }
  async pinLogin(employeeId: string, pin: string): Promise<PinSession> {
    const r = (await this.call('POST', '/lan/v1/session/pin', { employeeId, pin })) as PinSession;
    this.session = r.sessionToken;
    return r;
  }
  async logout(): Promise<void> {
    const s = this.session;
    this.session = null;
    if (s) await this.call('POST', '/lan/v1/session/logout', undefined, s).catch(() => undefined);
  }
  state(): Promise<BridgeState> {
    return this.call('GET', '/lan/v1/state') as Promise<BridgeState>;
  }
  catalog(): Promise<PosCatalog> {
    return this.call('GET', '/lan/v1/catalog') as Promise<PosCatalog>;
  }
  command(envelope: CommandEnvelope, approval?: { employeeId: string; pin: string }): Promise<CommandResult> {
    return this.call('POST', '/lan/v1/commands', approval ? { command: envelope, approval } : { command: envelope }, this.requireSession()) as Promise<CommandResult>;
  }
  /** Druckerzustand (POS-023): nur mit PIN-Sitzung */
  async printers(): Promise<PrinterInfo[]> {
    return ((await this.call('GET', '/lan/v1/printers', undefined, this.requireSession())) as { items: PrinterInfo[] }).items;
  }
  async setSoldOut(productId: string, soldOut: boolean): Promise<void> {
    await this.call('POST', '/lan/v1/sold-out', { productId, soldOut }, this.requireSession());
  }

  /**
   * Echtzeitverbindung (`/lan/v1/ws`) mit automatischem Wiederaufbau (0,5 s bis 10 s). Nach jedem
   * Aufbau meldet `onOpen`, damit die App den vollständigen Zustand neu lädt (verpasste Nachrichten).
   */
  connect(handlers: { onOpen(): void; onMessage(m: BridgeMessage): void; onClose(): void }, wsImpl: typeof WebSocket = WebSocket): () => void {
    let stopped = false;
    let attempt = 0;
    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (stopped) return;
      timer = setTimeout(() => void open(), reconnectDelay(attempt++));
    };
    const open = async () => {
      let token: string;
      try {
        token = await this.deviceToken();
      } catch {
        handlers.onClose();
        return schedule();
      }
      if (stopped) return;
      const base = this.opts.baseUrl || location.origin;
      ws = new wsImpl(`${base.replace(/^http/, 'ws')}/lan/v1/ws`, ['boho-v1', token]);
      ws.onopen = () => {
        attempt = 0;
        handlers.onOpen();
      };
      ws.onmessage = (e) => {
        try {
          handlers.onMessage(JSON.parse(String(e.data)) as BridgeMessage);
        } catch {
          /* fehlerhafte Nachricht ignorieren */
        }
      };
      ws.onclose = () => {
        ws = null;
        this.token = null; // abgelehnte Verbindung kann ein abgelaufenes Token bedeuten
        handlers.onClose();
        schedule();
      };
    };
    void open();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    };
  }

  private requireSession(): string {
    if (!this.session) throw new BridgeError(401, 'SESSION_REQUIRED');
    return this.session;
  }

  async deviceToken(): Promise<string> {
    if (this.token && this.token.expiresAt - 30_000 > this.now()) return this.token.value;
    const { deviceId, locationId, sign } = this.opts;
    if (!deviceId || !locationId || !sign) throw new BridgeError(401, 'DEVICE_NOT_PAIRED');
    if (this.clockOffsetMs === null) await this.health();
    const assertion = await sign(`boho-bridge:${locationId}`, this.now() + (this.clockOffsetMs ?? 0));
    const r = (await this.raw('POST', '/lan/v1/device/token', { deviceId, assertion }, false)) as { token: string; expiresIn: number };
    this.token = { value: r.token, expiresAt: this.now() + r.expiresIn * 1000 };
    return r.token;
  }

  private async call(method: 'GET' | 'POST', path: string, body?: unknown, session?: string): Promise<unknown> {
    try {
      return await this.raw(method, path, body, true, session);
    } catch (e) {
      if (e instanceof BridgeError && e.status === 401 && e.code === 'UNAUTHENTICATED') {
        this.token = null; // Bridge neu gestartet oder Token abgelaufen: einmal neu anmelden
        return this.raw(method, path, body, true, session);
      }
      if (e instanceof BridgeError && e.status === 401 && (e.code === 'SESSION_EXPIRED' || e.code === 'SESSION_REQUIRED')) this.session = null;
      throw e;
    }
  }

  private async raw(method: 'GET' | 'POST', path: string, body: unknown, withToken: boolean, session?: string): Promise<unknown> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (withToken) headers.authorization = `Bearer ${await this.deviceToken()}`;
    if (session) headers['x-boho-session'] = session;
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.opts.baseUrl ?? ''}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(this.opts.timeoutMs ?? 8000) });
    } catch {
      throw new NetworkError('bridge unreachable');
    }
    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      throw new BridgeError(res.status, 'INVALID_RESPONSE');
    }
    if (!res.ok) {
      const err = (json as { error?: { code?: unknown; details?: unknown } } | null)?.error;
      throw new BridgeError(res.status, typeof err?.code === 'string' ? err.code : 'HTTP_ERROR', err?.details);
    }
    return json;
  }
}

/** Wartezeit vor dem nächsten Verbindungs- bzw. Sendeversuch: 0,5 s, verdoppelt, höchstens 10 s */
export function reconnectDelay(attempt: number): number {
  return Math.min(10_000, 500 * 2 ** Math.max(0, attempt));
}
