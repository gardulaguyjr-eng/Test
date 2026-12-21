import { Injectable, type CanActivate, type ExecutionContext, Inject } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { TokenError, safeEqual, type TokenType } from '@boho/auth';
import type { PermissionKey } from '@boho/permissions';
import { appendAudit } from '@boho/database';
import { findCardData, uuidSchema } from '@boho/validation';
import { actorOf } from './context.js';
import { DatabaseService } from '../infra/database.service.js';
import { PermissionService } from '../infra/permission.service.js';
import { RateLimitService } from '../infra/rate-limit.service.js';
import { SecurityService } from '../infra/security.service.js';
import { ApiError, forbidden, unauthenticated } from './api-error.js';
import type { ContextRequest, Principal, PrincipalType, RequestContext } from './context.js';
import { cookiesOf } from './context.middleware.js';
import { ACCESS_COOKIE, CSRF_COOKIE, CSRF_HEADER } from './cookies.js';
import { ROUTE_META, type RouteDef } from './endpoint.js';

const PRINCIPAL_OF: Partial<Record<TokenType, PrincipalType>> = { user: 'user', platform: 'platform', employee: 'employee', device: 'device' };
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Globaler Wächter (Regel 25, PERM-006): jede Route braucht eine @Endpoint-Definition.
 * Reihenfolge: Rate Limit → Authentifizierung → CSRF → Standort → Permission → Eingabevalidierung.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(SecurityService) private readonly security: SecurityService,
    @Inject(PermissionService) private readonly permissions: PermissionService,
    @Inject(RateLimitService) private readonly rateLimit: RateLimitService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const def = this.reflector.get<RouteDef | undefined>(ROUTE_META, context.getHandler());
    const req = context.switchToHttp().getRequest<ContextRequest>();
    if (!def) throw forbidden(); // Endpunkte ohne Definition sind nie erreichbar
    const ctx = req.ctx;

    await this.applyRateLimits(def, req, 'pre');

    if (def.auth !== 'public') {
      ctx.principal = await this.authenticate(req, def.auth);
      if (ctx.authViaCookie && !SAFE_METHODS.has(req.method)) this.checkCsrf(req);
      await this.resolveLocationAndPermissions(req, def);
      await this.applyRateLimits(def, req, 'post');
    } else if (def.csrf) {
      this.checkCsrf(req);
    }

    // keine Kartendaten in BOHO OS (PAY-001): vor jeder fachlichen Prüfung, gemeldet wird nur der Pfad
    const hit = Buffer.isBuffer(req.body) ? null : findCardData(req.body, 'body') ?? findCardData(req.query, 'query');
    if (hit) await this.rejectCardData(req, def, hit);

    ctx.input = {
      params: def.params ? def.params.parse(req.params) : req.params,
      query: def.query ? def.query.parse(req.query) : {},
      body: def.body ? def.body.parse(req.body ?? {}) : def.rawBody ? rawBody(req.body, def.rawBody.maxBytes) : undefined,
    };
    return true;
  }

  private async applyRateLimits(def: RouteDef, req: ContextRequest, phase: 'pre' | 'post') {
    for (const rule of def.rateLimits ?? []) {
      const isPrincipal = rule.by === 'principal';
      if ((phase === 'post') !== isPrincipal) continue;
      let subject: string | undefined;
      if (rule.by === 'ip') subject = req.ctx.ip;
      else if (isPrincipal) {
        const p = req.ctx.principal;
        subject = p ? (p.type === 'device' || p.type === 'employee' ? p.deviceId : p.type === 'platform' ? p.userId : p.userId) : undefined;
      } else {
        const field = rule.by.slice(5);
        const v = (req.body as Record<string, unknown> | undefined)?.[field];
        subject = typeof v === 'string' ? v.trim().toLowerCase() : undefined;
      }
      if (subject) await this.rateLimit.hit(`${def.method}:${def.path}:${rule.by}`, subject, rule.limit, rule.windowSeconds);
    }
  }

  private async rejectCardData(req: ContextRequest, def: RouteDef, path: string): Promise<never> {
    const ctx = req.ctx;
    const tenantId = ctx.principal && ctx.principal.type !== 'platform' ? ctx.principal.tenantId : null;
    req.log?.warn({ event: 'security.card_data_rejected', route: `${def.method.toUpperCase()} ${def.path}`, path }, 'card data rejected');
    if (tenantId) {
      await this.db.tenant(tenantId, (tx) => appendAudit(tx, { ...actorOf(ctx), tenantId, action: 'security.card_data_rejected', resourceType: 'request', resourceId: null, after: { route: `${def.method.toUpperCase()} ${def.path}`, path } }));
    }
    throw new ApiError(400, 'CARD_DATA_REJECTED', [{ path, code: 'card_data' }]);
  }

  private checkCsrf(req: ContextRequest) {
    const cookie = cookiesOf(req)[CSRF_COOKIE];
    const header = req.header(CSRF_HEADER);
    if (!cookie || !header || !safeEqual(cookie, header)) throw new ApiError(403, 'CSRF_INVALID');
  }

  private async authenticate(req: ContextRequest, allowed: PrincipalType[]): Promise<Principal> {
    const authz = req.header('authorization');
    let token: string | undefined;
    if (authz?.startsWith('Bearer ')) token = authz.slice(7).trim();
    else {
      token = cookiesOf(req)[ACCESS_COOKIE];
      req.ctx.authViaCookie = Boolean(token);
    }
    if (!token) throw unauthenticated();

    let claims;
    try {
      claims = await this.security.tokens.verify(token, ['user', 'platform', 'employee', 'device']);
    } catch (e) {
      if (e instanceof TokenError || (e as Error).name?.startsWith('JW')) throw unauthenticated();
      throw unauthenticated();
    }
    const type = PRINCIPAL_OF[claims.typ];
    if (!type) throw unauthenticated();
    // Cookies tragen nur Web-Sitzungen; Geräte- und Mitarbeitertokens nur als Bearer
    if (req.ctx.authViaCookie && (type === 'device' || type === 'employee')) throw unauthenticated();
    if (!allowed.includes(type)) throw forbidden();
    return this.loadPrincipal(type, claims);
  }

  /** Prüft je Anfrage, ob Sitzung, Gerät, Benutzer und Mandant noch gültig sind (AUTH-012, AUTH-015). */
  private async loadPrincipal(type: PrincipalType, c: { sub: string; sid?: string; tid?: string; did?: string; lid?: string }): Promise<Principal> {
    const now = new Date();
    const sys = this.db.system;
    if (type === 'device') {
      const d = await sys.device.findUnique({ where: { id: c.sub }, include: { location: { select: { archivedAt: true } } } });
      if (!d || d.tenantId !== c.tid) throw unauthenticated();
      if (d.status !== 'ACTIVE') throw new ApiError(401, 'DEVICE_REVOKED');
      await this.assertTenantActive(d.tenantId);
      return { type, deviceId: d.id, tenantId: d.tenantId, locationId: d.locationId };
    }
    if (!c.sid) throw unauthenticated();
    const s = await sys.session.findUnique({ where: { id: c.sid } });
    if (!s || s.revokedAt || s.expiresAt <= now) throw new ApiError(401, 'AUTH_SESSION_REVOKED');
    if (type === 'employee') {
      if (s.kind !== 'EMPLOYEE' || s.employeeId !== c.sub || !s.deviceId || !s.tenantId) throw unauthenticated();
      const [emp, dev] = await Promise.all([
        sys.employee.findUnique({ where: { id: c.sub } }),
        sys.device.findUnique({ where: { id: s.deviceId } }),
      ]);
      if (!emp || !emp.active || emp.archivedAt) throw unauthenticated();
      if (!dev || dev.status !== 'ACTIVE') throw new ApiError(401, 'DEVICE_REVOKED');
      await this.assertTenantActive(s.tenantId);
      return { type, employeeId: emp.id, tenantId: s.tenantId, deviceId: dev.id, locationId: dev.locationId, sessionId: s.id };
    }
    const user = s.userId ? await sys.user.findUnique({ where: { id: s.userId } }) : null;
    if (!user || user.id !== c.sub || user.status !== 'ACTIVE' || user.archivedAt) throw unauthenticated();
    if (type === 'platform') {
      if (s.kind !== 'PLATFORM' || !user.isPlatformAdmin) throw unauthenticated();
      return { type, userId: user.id, sessionId: s.id, email: user.email, locale: user.locale };
    }
    if (s.kind !== 'WEB' || !s.tenantId || s.tenantId !== c.tid) throw unauthenticated();
    const m = await sys.membership.findUnique({ where: { tenantId_userId: { tenantId: s.tenantId, userId: user.id } } });
    if (!m || !m.active || m.archivedAt || (m.expiresAt && m.expiresAt <= now)) throw unauthenticated();
    await this.assertTenantActive(s.tenantId);
    return { type, userId: user.id, tenantId: s.tenantId, membershipId: m.id, sessionId: s.id, email: user.email, locale: user.locale };
  }

  private async assertTenantActive(tenantId: string) {
    const t = await this.db.system.tenant.findUnique({ where: { id: tenantId }, select: { status: true, archivedAt: true } });
    if (!t || t.status !== 'ACTIVE' || t.archivedAt) throw unauthenticated();
  }

  private async resolveLocationAndPermissions(req: ContextRequest, def: RouteDef) {
    const ctx: RequestContext = req.ctx;
    const p = ctx.principal!;
    const required = def.permission ? (Array.isArray(def.permission) ? def.permission : [def.permission]) : [];

    if (p.type === 'platform') {
      const perms = this.permissions.platform();
      ctx.permissions = perms.set;
      ctx.permissionKeys = perms.keys;
      ctx.locationId = null;
    } else if (p.type === 'device') {
      ctx.locationId = p.locationId;
      ctx.permissionKeys = [];
      if (required.length > 0) throw forbidden(); // Geräte selbst haben keine fachlichen Rechte
      return;
    } else {
      const header = req.header('x-boho-location');
      await this.db.tenant(p.tenantId, async (tx) => {
        if (p.type === 'employee') ctx.locationId = p.locationId;
        else if (header) {
          const parsed = uuidSchema.safeParse(header);
          const loc = parsed.success ? await tx.location.findFirst({ where: { id: parsed.data, archivedAt: null }, select: { id: true } }) : null;
          if (!loc) throw new ApiError(400, 'LOCATION_NOT_FOUND');
          ctx.locationId = loc.id;
        } else {
          const locs = await tx.location.findMany({ where: { archivedAt: null }, select: { id: true }, take: 2 });
          ctx.locationId = locs.length === 1 ? locs[0]!.id : null;
        }
        const perms =
          p.type === 'employee'
            ? await this.permissions.forEmployee(tx, p.employeeId, ctx.locationId)
            : await this.permissions.forMembership(tx, p.membershipId, ctx.locationId);
        ctx.permissions = perms.set;
        ctx.permissionKeys = perms.keys;
      });
    }
    if (required.length > 0 && !required.some((k) => ctx.permissions!.has(k as PermissionKey))) throw forbidden();
  }
}

/** Binärer Body: nur ein nicht leerer Buffer innerhalb des Limits (falscher Content-Type → kein Buffer). */
function rawBody(body: unknown, maxBytes: number): Buffer {
  if (!Buffer.isBuffer(body) || body.length === 0) throw new ApiError(400, 'VALIDATION_FAILED', [{ path: 'body', code: 'binary_required' }]);
  if (body.length > maxBytes) throw new ApiError(413, 'VALIDATION_FAILED', [{ path: 'body', code: 'too_big' }]);
  return body;
}
