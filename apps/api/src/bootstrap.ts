import type { PaymentProviders } from './modules/payments/providers.js';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { raw, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import * as Sentry from '@sentry/node';
import type { FileScanner, NotificationProvider } from '@boho/integrations';
import { AppModule } from './app.module.js';
import { contextMiddleware } from './common/context.middleware.js';
import { ROUTES } from './common/endpoint.js';
import { setErrorLogger } from './common/exception.filter.js';
import type { ContextRequest } from './common/context.js';
import type { AppConfig } from './config.js';
import { createLogger, maskEmail } from './logger.js';

export interface CreateAppOptions {
  config: AppConfig;
  logger?: Logger;
  notifications?: NotificationProvider;
  fileScanner?: FileScanner;
  /** Zahlungsanbieter; ohne Angabe aus der Konfiguration (Simulator nur außerhalb der Produktion) */
  paymentProviders?: PaymentProviders;
}

/** Baut die Anwendung (auch für Tests). Präfix /api/v1. */
export async function createApp(opts: CreateAppOptions): Promise<NestExpressApplication> {
  const { config } = opts;
  const logger = opts.logger ?? createLogger(config.LOG_LEVEL);
  setErrorLogger(logger);

  if (config.SENTRY_DSN) {
    Sentry.init({
      dsn: config.SENTRY_DSN,
      environment: config.APP_ENV,
      release: config.APP_VERSION,
      // Keine IPs, Cookies, Header oder Request-Bodies an das Monitoring (PRV-016, MON-014)
      beforeSend(event) {
        if (event.request) {
          delete event.request.cookies;
          delete event.request.headers;
          delete event.request.data;
        }
        if (event.message) event.message = maskEmail(event.message);
        return event;
      },
    });
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule.register({ config, notifications: opts.notifications, fileScanner: opts.fileScanner, paymentProviders: opts.paymentProviders }), {
    logger: false,
    bodyParser: false,
    // Startfehler (z. B. fehlende Abhängigkeit) als Exception werfen statt den Prozess still zu beenden
    abortOnError: false,
  });
  app.set('trust proxy', config.TRUST_PROXY);
  app.disable('x-powered-by');
  app.setGlobalPrefix('api/v1');

  // Security-Header (SEC-004); HSTS nur, wenn ausschließlich HTTPS verwendet wird (SEC-002)
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] } },
      hsts: config.COOKIE_SECURE ? { maxAge: 31_536_000, includeSubDomains: true } : false,
      referrerPolicy: { policy: 'no-referrer' },
      crossOriginResourcePolicy: { policy: 'same-origin' },
    }),
  );
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use(contextMiddleware);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req as unknown as ContextRequest).ctx.correlationId,
      customProps: (req) => ({ correlationId: (req as unknown as ContextRequest).ctx?.correlationId }),
      serializers: {
        req: (req: { method: string; url: string }) => ({ method: req.method, url: req.url.split('?')[0] }),
        // Nur Statuscode, keine Antwort-Header (Set-Cookie enthält Tokens, SEC-012)
        res: (res: { statusCode: number | null; raw?: { statusCode: number } }) => ({ statusCode: res.raw?.statusCode ?? res.statusCode }),
      },
    }),
  );
  // Binäre Uploads nur auf den dafür vorgesehenen Pfaden und mit deren Limit (SEC-011)
  for (const r of ROUTES) {
    if (r.rawBody) app.use(`/api/v1${r.path}`, raw({ type: r.rawBody.contentType ?? 'application/octet-stream', limit: r.rawBody.maxBytes }));
  }
  app.useBodyParser('json', { limit: '100kb' });
  app.enableShutdownHooks();
  return app;
}
