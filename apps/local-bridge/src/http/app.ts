import 'reflect-metadata';
import type { Server as HttpServer } from 'node:http';
import { Catch, Module, type ArgumentsHost, type DynamicModule, type ExceptionFilter, HttpException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocketServer, type WebSocket } from 'ws';
import type { BridgeCore, BridgeMessage } from '../core/bridge.js';
import { BridgeError } from '../core/errors.js';
import { BRIDGE, LanController } from './lan.controller.js';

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
  static register(bridge: BridgeCore): DynamicModule {
    return { module: LanModule, controllers: [LanController], providers: [{ provide: BRIDGE, useValue: bridge }] };
  }
}

export interface BridgeApp {
  app: NestExpressApplication;
  close(): Promise<void>;
}

/** Baut die LAN-Anwendung (auch für Tests). HTTPS stellt `main.ts` über `httpsOptions` bereit. */
export async function createBridgeApp(bridge: BridgeCore, httpsOptions?: { cert: Buffer; key: Buffer }): Promise<BridgeApp> {
  const app = await NestFactory.create<NestExpressApplication>(LanModule.register(bridge), { logger: false, bodyParser: false, abortOnError: false, httpsOptions });
  app.disable('x-powered-by');
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });
  app.use(express.json({ limit: '256kb' }));
  app.useGlobalFilters(new ErrorFilter());
  await app.init();
  const wss = attachWebSocket(app.getHttpServer() as HttpServer, bridge);
  return {
    app,
    async close() {
      for (const c of wss.clients) c.terminate();
      wss.close();
      await app.close();
    },
  };
}

/**
 * Echtzeitverteilung im Restaurant (ARC-006, CAT-012): `/lan/v1/ws`. Das Gerätetoken kommt als
 * Subprotokoll (`boho-v1`, `<token>`), nicht in der URL, damit es in keinem Zugriffsprotokoll landet.
 */
export function attachWebSocket(server: HttpServer, bridge: BridgeCore): WebSocketServer {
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
        cb(false, 401, 'Unauthorized');
      }
    },
  });
  wss.on('connection', (ws: WebSocket) => {
    ws.send(JSON.stringify({ type: 'hello', lastSeq: bridge.lastSeq }));
    const unsubscribe = bridge.subscribe((m: BridgeMessage) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
    });
    ws.on('close', unsubscribe);
    ws.on('message', () => undefined); // Geräte senden Befehle über HTTP, nicht über den Socket
  });
  return wss;
}
