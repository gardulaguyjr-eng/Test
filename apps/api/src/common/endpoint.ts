import { applyDecorators, Delete, Get, HttpCode, Patch, Post, Put, SetMetadata } from '@nestjs/common';
import type { PermissionKey } from '@boho/permissions';
import type { z } from 'zod';
import type { PrincipalType } from './context.js';

export interface RateLimitRule {
  /** Schlüsselbestandteile: IP, ein Feld des Bodys (z. B. email) oder das Gerät */
  by: 'ip' | 'principal' | `body.${string}`;
  limit: number;
  windowSeconds: number;
}

export interface RouteDef {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  /** Pfad relativ zu /api/v1, Parameter als :name */
  path: string;
  /**
   * 'public' ist eine abschließend aufgezählte Ausnahme (PUBLIC_ROUTES, Regel 25 / SEC-016);
   * sonst die zulässigen Prinzipal-Typen.
   */
  auth: 'public' | PrincipalType[];
  /** Erforderliche Permission (eine davon genügt) – geprüft serverseitig (PERM-006) */
  permission?: PermissionKey | PermissionKey[];
  body?: z.ZodType;
  query?: z.ZodType;
  params?: z.ZodType;
  response: z.ZodType | null;
  status?: number;
  summary: string;
  tags: string[];
  /** Anforderungs-IDs (TST-001) */
  requirements: string[];
  rateLimits?: RateLimitRule[];
  /** CSRF-Prüfung auch für öffentliche Routen mit Cookie (refresh) */
  csrf?: boolean;
  /**
   * Binärer Request-Body (`application/octet-stream`) statt JSON, z. B. Datei-Upload (SEC-011).
   * Der Parser wird nur für diesen Pfad mit diesem Limit eingehängt; `@Body()` liefert einen Buffer.
   */
  rawBody?: { maxBytes: number; contentType?: string };
  /** Antwort ist eine Datei (Controller schreibt selbst); Inhaltstypen für OpenAPI. */
  fileResponse?: { contentTypes: string[] };
}

export const ROUTE_META = 'boho:route';
export const ROUTES: RouteDef[] = [];

/** Öffentliche Endpunkte (Ausnahme von Regel 25, siehe docs/SECURITY.md): Anmeldung, Gerätekopplung, Health. */
export const PUBLIC_ROUTES = [
  'GET /health/live',
  'GET /health/ready',
  'POST /auth/login',
  'POST /auth/mfa/verify',
  'POST /auth/mfa/setup',
  'POST /auth/mfa/activate',
  'POST /auth/refresh',
  'POST /auth/password/forgot',
  'POST /auth/password/reset',
  'POST /devices/pair',
  'POST /devices/token',
  // Zahlungsanbieter: nur mit gültiger Signatur (SEC-015, Modul 3.5)
  'POST /payments/webhooks/:provider/:tenantId',
] as const;

export const routeKey = (d: Pick<RouteDef, 'method' | 'path'>) => `${d.method.toUpperCase()} ${d.path}`;

const METHOD = { get: Get, post: Post, put: Put, patch: Patch, delete: Delete } as const;

/**
 * Eine einzige Quelle je Endpunkt: Route, Authentifizierung, Permission, Zod-Schemata,
 * OpenAPI-Beschreibung und Anforderungs-IDs (ARC-005).
 */
export function Endpoint(def: RouteDef): MethodDecorator {
  if (def.auth === 'public' && !(PUBLIC_ROUTES as readonly string[]).includes(routeKey(def))) {
    throw new Error(`route ${routeKey(def)} is not in PUBLIC_ROUTES`);
  }
  if (def.permission && def.auth === 'public') throw new Error('public route cannot require a permission');
  if (def.rawBody && def.body) throw new Error('route cannot have both rawBody and a JSON body');
  ROUTES.push(def);
  return applyDecorators(
    SetMetadata(ROUTE_META, def),
    METHOD[def.method](def.path.replace(/^\//, '')),
    HttpCode(def.status ?? (def.method === 'post' ? 201 : 200)),
  );
}
