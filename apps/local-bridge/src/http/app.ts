import 'reflect-metadata';
import type { Server as HttpServer } from 'node:http';
import { Catch, Module, type ArgumentsHost, type DynamicModule, type ExceptionFilter, HttpException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocketServer, type WebSocket } from 'ws';
import type { BridgeCore, BridgeMessage } from '../core/bridge.js';
import { BridgeError } from '../core/errors.js';
import { bridgeMetrics, tokenMatches, WsStats } from '../ops/metrics.js';
import { selfCheck } from '../ops/self-check.js';
import type { SnapshotService } from '../ops/snapshots.js';
import { BRIDGE, CARD, DEPOSIT, VOUCHER, LanController, OPS, PAIRING, type OpsHandler, type PairingHandler } from './lan.controller.js';
import type { CardCoordinator } from '../core/card.js';
import type { VoucherCoordinator } from '../core/voucher.js';
import type { DepositCoordinator } from '../core/deposit.js';
import { findCardData } from '@boho/validation';

@Catch()
class ErrorFilter implements ExceptionFilter {
  catch(err: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (err instanceof BridgeError) return res.status(err.status).json({ error: { code: err.code, details: err.details } });
    if (err instanceof HttpException) {
      const status = err.getStatus();
      return res.status(status).json({ error: { code: status === 404 ? 'NOT_FOUND' : status === 413 ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST' } });
    }
    // keine internen Details an Geräte (SEC-015)
    return res.status(500).json({ error: { code: 'INTERNAL' } });
  }
}

@Module({})
class LanModule {
  static register(bridge: BridgeCore, pairing: PairingHandler | null, ops: OpsHandler, card: CardCoordinator | null, voucher: VoucherCoordinator | null, deposit: DepositCoordinator | null): DynamicModule {
    return {
      module: LanModule,
      controllers: [LanController],
      providers: [
        { provide: BRIDGE, useValue: bridge },
        { provide: PAIRING, useValue: pairing },
        { provide: OPS, useValue: ops },
        { provide: CARD, useValue: card },
        { provide: VOUCHER, useValue: voucher },
        { provide: DEPOSIT, useValue: deposit },
      ],
    };
  }
}

export interface BridgeApp {
  app: NestExpressApplication;
  ws: WsStats;
  close(): Promise<void>;
}

export interface BridgeAppOptions {
  https?: { cert: Buffer; key: Buffer };
  /** Verzeichnis der gebauten Kassen-App (`apps/pos-web/dist`); ohne Angabe wird keine Oberfläche ausgeliefert */
  posDir?: string;
  /** Kopplung über die Cloud; ohne Cloud-Verbindung null (503) */
  pairing?: PairingHandler | null;
  /** stündliche Sicherung (BAK-008); fließt in Selbstprüfung und Metriken ein */
  snapshots?: SnapshotService | null;
  /** Token für `GET /lan/v1/metrics` (mindestens 32 Zeichen); ohne Angabe ist der Endpunkt abgeschaltet */
  metricsToken?: string | null;
  /** Kartenzahlung über die Cloud (Modul 3.5); ohne Cloud null */
  card?: CardCoordinator | null;
  voucher?: VoucherCoordinator | null;
  /** Anzahlungen über die Cloud (Modul 3.7); ohne Cloud null */
  deposit?: DepositCoordinator | null;
}

/**
 * Strenge Content-Security-Policy der Kassen-App (SEC-012): nur eigene Skripte und Stile, keine
 * Inline-Skripte, Verbindungen nur zur Bridge selbst (HTTP und WebSocket).
 */
export const POS_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** Baut die LAN-Anwendung (auch für Tests). HTTPS stellt `main.ts` über `options.https` bereit. */
export async function createBridgeApp(bridge: BridgeCore, options: BridgeAppOptions = {}): Promise<BridgeApp> {
  const ws = new WsStats();
  const snapshots = options.snapshots ?? null;
  const check = () => selfCheck(bridge, bridge.db, snapshots, bridge.now());
  const ops: OpsHandler = {
    ready: () => check().ok,
    metricsAuthorized: (token) => (options.metricsToken ? tokenMatches(options.metricsToken, token) : null),
    metrics: () => bridgeMetrics({ bridge, ws, snapshots, check: check(), now: bridge.now(), auditBacklog: Math.max(0, bridge.lastAuditSeq - Number(bridge.getMeta('cloud_audit_seq') ?? 0)) }),
  };
  const app = await NestFactory.create<NestExpressApplication>(LanModule.register(bridge, options.pairing ?? null, ops, options.card ?? null, options.voucher ?? null, options.deposit ?? null), { logger: false, bodyParser: false, abortOnError: false, httpsOptions: options.https });
  app.disable('x-powered-by');
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });
  app.use(express.json({ limit: '256kb' }));
  // keine Kartendaten über die Bridge (PAY-001): abgelehnt vor jeder Verarbeitung, gemeldet nur der Pfad
  app.use((req: Request, res: Response, next: NextFunction) => {
    const path = findCardData(req.body, 'body');
    if (!path) return next();
    process.stdout.write(`${JSON.stringify({ msg: 'security.card_data_rejected', route: req.path, path })}\n`);
    res.status(400).json({ error: { code: 'CARD_DATA_REJECTED', details: { path } } });
  });
  if (options.posDir) servePos(app, options.posDir);
  app.useGlobalFilters(new ErrorFilter());
  await app.init();
  const wss = attachWebSocket(app.getHttpServer() as HttpServer, bridge, ws);
  return {
    app,
    ws,
    async close() {
      for (const c of wss.clients) c.terminate();
      wss.close();
      await app.close();
    },
  };
}

/**
 * Liefert die Kassen-App aus (Modul 2.10, ARC-010): Dateien mit Inhalts-Hash im Namen (`/assets/`)
 * dürfen dauerhaft im Cache liegen, `index.html` und der Service Worker nie. Unbekannte Pfade außerhalb
 * von `/lan/` erhalten `index.html` (Einzelseitenanwendung).
 */
function servePos(app: NestExpressApplication, dir: string) {
  const root = resolve(dir);
  const index = join(root, 'index.html');
  if (!existsSync(index)) throw new Error(`Kassen-App nicht gefunden: ${index}`);
  const setCsp = (res: Response) => res.setHeader('Content-Security-Policy', POS_CSP);
  app.use(
    express.static(root, {
      index: false,
      dotfiles: 'deny',
      redirect: false,
      setHeaders: (res, path) => {
        setCsp(res);
        if (path.startsWith(join(root, 'assets'))) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      },
    }),
  );
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' || req.path.startsWith('/lan/')) return next();
    setCsp(res);
    res.sendFile(index);
  });
}

/**
 * Echtzeitverteilung im Restaurant (ARC-006, CAT-012): `/lan/v1/ws`. Das Gerätetoken kommt als
 * Subprotokoll (`boho-v1`, `<token>`), nicht in der URL, damit es in keinem Zugriffsprotokoll landet.
 */
export function attachWebSocket(server: HttpServer, bridge: BridgeCore, stats: WsStats = new WsStats()): WebSocketServer {
  const wss = new WebSocketServer({
    server,
    path: '/lan/v1/ws',
    maxPayload: 4096,
    handleProtocols: (protocols) => (protocols.has('boho-v1') ? 'boho-v1' : false),
    verifyClient: (info, cb) => {
      const protocols = String(info.req.headers['sec-websocket-protocol'] ?? '').split(',').map((s) => s.trim());
      const token = protocols.find((p) => p !== 'boho-v1');
      try {
        (info.req as { deviceId?: string }).deviceId = bridge.authenticateDevice(token);
        cb(true);
      } catch {
        stats.rejectedTotal++;
        cb(false, 401, 'Unauthorized');
      }
    },
  });
  wss.on('connection', (ws: WebSocket) => {
    stats.connected++;
    stats.connectionsTotal++;
    ws.once('close', () => {
      stats.connected--;
      stats.disconnectsTotal++;
    });
    ws.send(JSON.stringify({ type: 'hello', lastSeq: bridge.lastSeq }));
    const unsubscribe = bridge.subscribe((m: BridgeMessage) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
    });
    ws.on('close', unsubscribe);
    ws.on('message', () => undefined); // Geräte senden Befehle über HTTP, nicht über den Socket
  });
  return wss;
}
