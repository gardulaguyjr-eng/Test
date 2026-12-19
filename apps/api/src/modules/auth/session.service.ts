import { Inject, Injectable } from '@nestjs/common';
import type { Response } from 'express';
import { randomToken, sha256, safeEqual } from '@boho/auth';
import type { NotificationProvider } from '@boho/integrations';
import type { Tx } from '@boho/database';
import { ApiError } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { clearSessionCookies, setSessionCookies } from '../../common/cookies.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { NOTIFICATION_PROVIDER } from '../../infra/notifications.js';
import { PermissionService } from '../../infra/permission.service.js';
import {
  ACCESS_TTL_SECONDS,
  SecurityService,
  WEB_SESSION_IDLE_SECONDS,
  WEB_SESSION_TTL_SECONDS,
} from '../../infra/security.service.js';

export interface SessionInfo {
  principal: { type: 'user' | 'employee' | 'platform' | 'device'; id: string; email: string | null; displayName: string | null; locale: string };
  tenant: { id: string; slug: string; name: string } | null;
  locationId: string | null;
  permissions: string[];
  mfaEnabled: boolean;
}

/** Refresh-Token: "<sessionId>.<zähler>.<zufall>" – gespeichert wird nur der SHA-256-Hash (AUTH-004). */
function buildRefreshToken(sessionId: string, counter: number): string {
  return `${sessionId}.${counter}.${randomToken(32)}`;
}

function parseRefreshToken(token: string): { sessionId: string; counter: number } | null {
  const m = /^([0-9a-f-]{36})\.(\d{1,9})\.([A-Za-z0-9_-]{40,})$/.exec(token);
  return m ? { sessionId: m[1]!, counter: Number(m[2]) } : null;
}

/** Anmeldesitzungen (Systemrolle: läuft vor bzw. außerhalb des Mandantenkontexts). */
@Injectable()
export class SessionService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(SecurityService) private readonly security: SecurityService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(PermissionService) private readonly permissions: PermissionService,
    @Inject(NOTIFICATION_PROVIDER) private readonly notifications: NotificationProvider,
  ) {}

  get cookieSettings() {
    return { secure: this.security.config.COOKIE_SECURE };
  }

  /**
   * Neue Web- oder Plattformsitzung nach vollständiger Anmeldung (inkl. 2FA). Eine neue Sitzung
   * bei jeder Anmeldung ist die Sitzungsrotation nach SEC-017.
   */
  async createWebSession(
    res: Response,
    ctx: RequestContext,
    user: { id: string; email: string; locale: string; totpEnabledAt: Date | null },
    tenantId: string | null,
    mfaVerified: boolean,
  ): Promise<SessionInfo> {
    const now = new Date();
    const kind = tenantId ? 'WEB' : 'PLATFORM';
    const known = await this.db.system.session.count({ where: { userId: user.id, userAgent: ctx.userAgent } });
    const session = await this.db.system.$transaction(async (tx) => {
      const s = await tx.session.create({
        data: {
          tenantId,
          kind,
          userId: user.id,
          mfaVerifiedAt: mfaVerified ? now : null,
          userAgent: ctx.userAgent,
          ipTruncated: ctx.ipTruncated,
          lastUsedAt: now,
          expiresAt: new Date(now.getTime() + WEB_SESSION_TTL_SECONDS * 1000),
        },
      });
      await tx.user.update({ where: { id: user.id }, data: { lastLoginAt: now, failedLoginCount: 0, lockCount: 0, lockedUntil: null } });
      await this.audit.write(tx, {
        tenantId,
        action: 'auth.login.succeeded',
        resourceType: 'session',
        resourceId: s.id,
        actorUserId: user.id,
        after: { kind, mfa: mfaVerified },
        ip: ctx.ipTruncated,
        correlationId: ctx.correlationId,
      });
      return s;
    });
    const refreshToken = buildRefreshToken(session.id, 0);
    await this.db.system.session.update({ where: { id: session.id }, data: { refreshTokenHash: sha256(refreshToken) } });
    await this.issueCookies(res, session.id, user.id, tenantId, refreshToken);
    // Hinweis bei Anmeldung von einem neuen Browser/Gerät (AUTH-018)
    if (known === 0) {
      await this.notifications
        .send({
          channel: 'email',
          to: user.email,
          templateKey: 'auth.newDeviceLogin',
          locale: user.locale,
          variables: { time: now.toISOString() },
          idempotencyKey: `new-device:${session.id}`,
        })
        .catch(() => undefined);
    }
    return this.sessionInfo(user.id, tenantId, null);
  }

  private async issueCookies(res: Response, sessionId: string, userId: string, tenantId: string | null, refreshToken: string) {
    const accessToken = await this.security.tokens.sign(
      tenantId ? { typ: 'user', sub: userId, sid: sessionId, tid: tenantId } : { typ: 'platform', sub: userId, sid: sessionId },
      ACCESS_TTL_SECONDS,
    );
    setSessionCookies(res, this.cookieSettings, {
      accessToken,
      refreshToken,
      csrfToken: randomToken(24),
      accessTtl: ACCESS_TTL_SECONDS,
      refreshTtl: WEB_SESSION_TTL_SECONDS,
    });
  }

  /** Token-Rotation; Wiederverwendung eines alten Tokens widerruft die Sitzung (AUTH-004). */
  async refresh(res: Response, ctx: RequestContext, token: string | undefined): Promise<SessionInfo> {
    const parsed = token ? parseRefreshToken(token) : null;
    if (!token || !parsed) throw new ApiError(401, 'AUTH_REFRESH_INVALID');
    const now = new Date();
    const s = await this.db.system.session.findUnique({ where: { id: parsed.sessionId } });
    if (!s || s.kind === 'EMPLOYEE' || !s.userId || s.revokedAt || s.expiresAt <= now) {
      clearSessionCookies(res, this.cookieSettings);
      throw new ApiError(401, 'AUTH_REFRESH_INVALID');
    }
    const idleLimit = new Date((s.lastUsedAt ?? s.createdAt).getTime() + WEB_SESSION_IDLE_SECONDS * 1000);
    const matches = s.refreshTokenHash !== null && safeEqual(s.refreshTokenHash, sha256(token)) && parsed.counter === s.refreshCounter;
    if (!matches) {
      if (parsed.counter < s.refreshCounter) await this.revoke(s.id, 'refresh_reuse', ctx, s.tenantId, s.userId, 'auth.refresh.reuse_detected');
      clearSessionCookies(res, this.cookieSettings);
      throw new ApiError(401, 'AUTH_REFRESH_INVALID');
    }
    if (idleLimit <= now) {
      await this.revoke(s.id, 'idle_timeout', ctx, s.tenantId, s.userId, 'auth.session.expired');
      clearSessionCookies(res, this.cookieSettings);
      throw new ApiError(401, 'AUTH_REFRESH_INVALID');
    }
    const user = await this.db.system.user.findUnique({ where: { id: s.userId } });
    if (!user || user.status !== 'ACTIVE') throw new ApiError(401, 'AUTH_REFRESH_INVALID');
    if (s.tenantId) {
      const m = await this.db.system.membership.findUnique({ where: { tenantId_userId: { tenantId: s.tenantId, userId: user.id } } });
      if (!m || !m.active || (m.expiresAt && m.expiresAt <= now)) throw new ApiError(401, 'AUTH_REFRESH_INVALID');
    }
    const next = buildRefreshToken(s.id, s.refreshCounter + 1);
    // Bedingtes Update: parallele Verwendung desselben Tokens gewinnt nur einmal
    const updated = await this.db.system.session.updateMany({
      where: { id: s.id, refreshCounter: s.refreshCounter, revokedAt: null },
      data: { refreshCounter: s.refreshCounter + 1, refreshTokenHash: sha256(next), lastUsedAt: now },
    });
    if (updated.count !== 1) {
      await this.revoke(s.id, 'refresh_reuse', ctx, s.tenantId, s.userId, 'auth.refresh.reuse_detected');
      throw new ApiError(401, 'AUTH_REFRESH_INVALID');
    }
    await this.issueCookies(res, s.id, user.id, s.tenantId, next);
    return this.sessionInfo(user.id, s.tenantId, null);
  }

  async revoke(sessionId: string, reason: string, ctx: RequestContext, tenantId: string | null, userId: string | null, action = 'auth.session.revoked') {
    await this.db.system.$transaction(async (tx) => {
      const r = await tx.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason } });
      if (r.count > 0) {
        await this.audit.write(tx, {
          tenantId, action, resourceType: 'session', resourceId: sessionId, actorUserId: userId,
          after: { reason }, ip: ctx.ipTruncated, correlationId: ctx.correlationId,
        });
      }
    });
  }

  /** Widerruft alle Sitzungen eines Benutzers (optional nur in einem Mandanten), z. B. nach Rechteänderung (SEC-017). */
  async revokeAllForUser(tx: Tx | null, userId: string, reason: string, tenantId?: string, exceptSessionId?: string): Promise<number> {
    const client = tx ?? this.db.system;
    const r = await client.session.updateMany({
      where: { userId, revokedAt: null, ...(tenantId ? { tenantId } : {}), ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    return r.count;
  }

  async sessionInfo(userId: string, tenantId: string | null, locationId: string | null): Promise<SessionInfo> {
    const user = await this.db.system.user.findUniqueOrThrow({ where: { id: userId } });
    if (!tenantId) {
      return {
        principal: { type: 'platform', id: user.id, email: user.email, displayName: null, locale: user.locale },
        tenant: null,
        locationId: null,
        permissions: this.permissions.platform().keys,
        mfaEnabled: user.totpEnabledAt !== null,
      };
    }
    const tenant = await this.db.system.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    const membership = await this.db.system.membership.findUniqueOrThrow({ where: { tenantId_userId: { tenantId, userId } } });
    const perms = await this.db.tenant(tenantId, async (tx) => {
      let loc = locationId;
      if (!loc) {
        const locs = await tx.location.findMany({ where: { archivedAt: null }, select: { id: true }, take: 2 });
        loc = locs.length === 1 ? locs[0]!.id : null;
      }
      const p = await this.permissions.forMembership(tx, membership.id, loc);
      return { keys: p.keys, loc };
    });
    return {
      principal: { type: 'user', id: user.id, email: user.email, displayName: null, locale: user.locale },
      tenant: { id: tenant.id, slug: tenant.slug, name: tenant.name },
      locationId: perms.loc,
      permissions: perms.keys,
      mfaEnabled: user.totpEnabledAt !== null,
    };
  }
}
