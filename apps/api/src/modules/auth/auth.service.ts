import { Inject, Injectable } from '@nestjs/common';
import type { Response } from 'express';
import {
  DEFAULT_LOCKOUT_POLICY,
  checkPasswordPolicy,
  generateRecoveryCodes,
  generateTotpSecret,
  getDummyHash,
  hashSecret,
  isLocked,
  needsRehash,
  normalizeCode,
  randomToken,
  registerFailure,
  sha256,
  totpUri,
  verifySecret,
  verifyTotp,
} from '@boho/auth';
import type { NotificationProvider } from '@boho/integrations';
import type { UserModel as User } from '@boho/database';
import { ApiError } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { NOTIFICATION_PROVIDER } from '../../infra/notifications.js';
import { PermissionService } from '../../infra/permission.service.js';
import { RedisService } from '../../infra/redis.service.js';
import { CHALLENGE_TTL_SECONDS, RESET_TOKEN_TTL_SECONDS, SecurityService } from '../../infra/security.service.js';
import { SessionService, type SessionInfo } from './session.service.js';

export type LoginResult =
  | { status: 'AUTHENTICATED'; session: SessionInfo }
  | { status: 'MFA_REQUIRED' | 'MFA_SETUP_REQUIRED'; challengeToken: string }
  | { status: 'TENANT_SELECTION_REQUIRED'; tenants: { slug: string; name: string }[] };

interface Challenge {
  userId: string;
  tenantId: string | null;
  purpose: 'verify' | 'setup';
  jti: string;
}

/** Anmeldung, 2FA und Passwortverwaltung (AUTH-001…010, AUTH-017). Systemrolle, da vor dem Mandantenkontext. */
@Injectable()
export class AuthService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(SecurityService) private readonly security: SecurityService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(PermissionService) private readonly permissions: PermissionService,
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(NOTIFICATION_PROVIDER) private readonly notifications: NotificationProvider,
  ) {}

  private auditSys(ctx: RequestContext, tenantId: string | null, entry: { action: string; resourceType: string; resourceId?: string | null; actorUserId?: string | null; after?: unknown; reason?: string }) {
    return this.db.system.$transaction((tx) =>
      this.audit.write(tx, { ...entry, tenantId, ip: ctx.ipTruncated, correlationId: ctx.correlationId }),
    );
  }

  async login(res: Response, ctx: RequestContext, input: { email: string; password: string; tenantSlug?: string }): Promise<LoginResult> {
    const user = await this.db.system.user.findUnique({ where: { email: input.email } });
    const tenantForAudit = input.tenantSlug
      ? await this.db.system.tenant.findUnique({ where: { slug: input.tenantSlug }, select: { id: true } })
      : null;

    if (!user) {
      await verifySecret(await getDummyHash(), input.password); // gleiche Laufzeit, keine Auskunft (AUTH-010)
      await this.auditSys(ctx, null, { action: 'auth.login.failed', resourceType: 'user', after: { reason: 'unknown_account' } });
      throw new ApiError(401, 'AUTH_INVALID_CREDENTIALS');
    }
    const passwordOk = await verifySecret(user.passwordHash, input.password);
    const auditTenant = tenantForAudit?.id ?? null;

    if (!passwordOk) {
      // Während einer Sperre zählen Fehlversuche nicht weiter (keine Verlängerung durch Dritte)
      if (isLocked(user)) await this.auditSys(ctx, auditTenant, { action: 'auth.login.failed', resourceType: 'user', resourceId: user.id, actorUserId: user.id, after: { reason: 'wrong_password_while_locked' } });
      else await this.registerLoginFailure(ctx, user, auditTenant, 'wrong_password');
      throw new ApiError(401, 'AUTH_INVALID_CREDENTIALS');
    }
    if (isLocked(user)) {
      await this.auditSys(ctx, auditTenant, { action: 'auth.login.blocked', resourceType: 'user', resourceId: user.id, actorUserId: user.id, after: { reason: 'locked' } });
      throw new ApiError(423, 'AUTH_ACCOUNT_LOCKED', { lockedUntil: user.lockedUntil?.toISOString() });
    }
    if (user.status !== 'ACTIVE' || user.archivedAt) {
      await this.auditSys(ctx, auditTenant, { action: 'auth.login.blocked', resourceType: 'user', resourceId: user.id, actorUserId: user.id, after: { reason: 'disabled' } });
      throw new ApiError(403, 'AUTH_ACCOUNT_DISABLED');
    }
    if (needsRehash(user.passwordHash)) {
      await this.db.system.user.update({ where: { id: user.id }, data: { passwordHash: await hashSecret(input.password) } });
    }

    const now = new Date();
    const memberships = await this.db.system.membership.findMany({
      where: { userId: user.id, active: true, archivedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }], tenant: { status: 'ACTIVE', archivedAt: null } },
      include: { tenant: { select: { id: true, slug: true, name: true } } },
      orderBy: { createdAt: 'asc' },
    });

    let tenantId: string | null;
    if (input.tenantSlug) {
      const m = memberships.find((x) => x.tenant.slug === input.tenantSlug);
      if (!m) {
        await this.auditSys(ctx, null, { action: 'auth.login.failed', resourceType: 'user', resourceId: user.id, actorUserId: user.id, after: { reason: 'no_membership' } });
        throw new ApiError(403, 'AUTH_NO_MEMBERSHIP');
      }
      tenantId = m.tenantId;
    } else if (memberships.length === 1) {
      tenantId = memberships[0]!.tenantId;
    } else if (memberships.length > 1) {
      return { status: 'TENANT_SELECTION_REQUIRED', tenants: memberships.map((m) => ({ slug: m.tenant.slug, name: m.tenant.name })) };
    } else if (user.isPlatformAdmin) {
      tenantId = null;
    } else {
      throw new ApiError(403, 'AUTH_NO_MEMBERSHIP');
    }

    // 2FA-Pflicht für Rollen mit requiresMfa und für die Plattform (AUTH-006)
    const mfaRequired =
      tenantId === null ||
      user.totpEnabledAt !== null ||
      (await this.db.tenant(tenantId, (tx) => this.permissions.membershipRequiresMfa(tx, memberships.find((m) => m.tenantId === tenantId)!.id)));

    if (mfaRequired) {
      const purpose = user.totpEnabledAt ? 'verify' : 'setup';
      const challengeToken = await this.security.tokens.sign(
        { typ: 'mfa_challenge', sub: user.id, ...(tenantId ? { tid: tenantId } : {}), purpose },
        CHALLENGE_TTL_SECONDS,
      );
      return { status: purpose === 'verify' ? 'MFA_REQUIRED' : 'MFA_SETUP_REQUIRED', challengeToken };
    }
    const session = await this.sessions.createWebSession(res, ctx, user, tenantId, false);
    return { status: 'AUTHENTICATED', session };
  }

  private async registerLoginFailure(ctx: RequestContext, user: User, tenantId: string | null, reason: string) {
    const next = registerFailure({ failedCount: user.failedLoginCount, lockCount: user.lockCount, lockedUntil: user.lockedUntil }, DEFAULT_LOCKOUT_POLICY);
    await this.db.system.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { failedLoginCount: next.failedCount, lockCount: next.lockCount, lockedUntil: next.lockedUntil } });
      await this.audit.write(tx, {
        tenantId, action: 'auth.login.failed', resourceType: 'user', resourceId: user.id, actorUserId: user.id,
        after: { reason, failedCount: next.failedCount }, ip: ctx.ipTruncated, correlationId: ctx.correlationId,
      });
      if (next.lockedNow) {
        await this.audit.write(tx, {
          tenantId, action: 'auth.account.locked', resourceType: 'user', resourceId: user.id, actorUserId: user.id,
          after: { lockedUntil: next.lockedUntil?.toISOString(), lockCount: next.lockCount }, ip: ctx.ipTruncated, correlationId: ctx.correlationId,
        });
      }
    });
  }

  private async readChallenge(token: string, purpose: 'verify' | 'setup', consume: boolean): Promise<Challenge> {
    let claims;
    try {
      claims = await this.security.tokens.verify(token, 'mfa_challenge');
    } catch {
      throw new ApiError(401, 'AUTH_CHALLENGE_INVALID');
    }
    if (claims.purpose !== purpose) throw new ApiError(401, 'AUTH_CHALLENGE_INVALID');
    const jti = typeof claims.jti === 'string' ? claims.jti : sha256(token);
    if (consume && !(await this.redis.claimOnce(`challenge:${jti}`, CHALLENGE_TTL_SECONDS + 60))) {
      throw new ApiError(401, 'AUTH_CHALLENGE_INVALID');
    }
    return { userId: claims.sub, tenantId: claims.tid ?? null, purpose, jti };
  }

  private async loadActiveUser(userId: string): Promise<User> {
    const user = await this.db.system.user.findUnique({ where: { id: userId } });
    if (!user || user.status !== 'ACTIVE') throw new ApiError(401, 'AUTH_CHALLENGE_INVALID');
    if (isLocked(user)) throw new ApiError(423, 'AUTH_ACCOUNT_LOCKED', { lockedUntil: user.lockedUntil?.toISOString() });
    return user;
  }

  async verifyMfa(res: Response, ctx: RequestContext, input: { challengeToken: string; code?: string; recoveryCode?: string }) {
    const ch = await this.readChallenge(input.challengeToken, 'verify', false);
    const user = await this.loadActiveUser(ch.userId);
    if (!user.totpSecretEnc || !user.totpEnabledAt) throw new ApiError(401, 'AUTH_CHALLENGE_INVALID');

    let ok = false;
    if (input.code) {
      const secret = this.security.cipher.decrypt(user.totpSecretEnc, `totp:${user.id}`);
      const step = verifyTotp(secret, input.code, { lastUsedStep: user.totpLastStep !== null ? BigInt(user.totpLastStep) : null });
      if (step !== null) {
        const r = await this.db.system.user.updateMany({
          where: { id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: Number(step) } }] },
          data: { totpLastStep: Number(step) },
        });
        ok = r.count === 1;
      }
    } else if (input.recoveryCode) {
      const codes = await this.db.system.recoveryCode.findMany({ where: { userId: user.id, usedAt: null } });
      const normalized = normalizeCode(input.recoveryCode);
      for (const c of codes) {
        if (await verifySecret(c.codeHash, normalized)) {
          const r = await this.db.system.recoveryCode.updateMany({ where: { id: c.id, usedAt: null }, data: { usedAt: new Date() } });
          ok = r.count === 1;
          if (ok) await this.auditSys(ctx, ch.tenantId, { action: 'auth.mfa.recovery_code_used', resourceType: 'user', resourceId: user.id, actorUserId: user.id, after: { remaining: codes.length - 1 } });
          break;
        }
      }
    }
    if (!ok) {
      await this.registerLoginFailure(ctx, user, ch.tenantId, 'wrong_mfa_code');
      throw new ApiError(401, 'AUTH_MFA_INVALID');
    }
    await this.readChallenge(input.challengeToken, 'verify', true);
    const session = await this.sessions.createWebSession(res, ctx, user, ch.tenantId, true);
    return { status: 'AUTHENTICATED' as const, session };
  }

  async setupMfa(_ctx: RequestContext, input: { challengeToken: string }) {
    const ch = await this.readChallenge(input.challengeToken, 'setup', false);
    const user = await this.loadActiveUser(ch.userId);
    if (user.totpEnabledAt) throw new ApiError(409, 'AUTH_MFA_ALREADY_ENABLED');
    const secret = generateTotpSecret();
    await this.db.system.user.update({ where: { id: user.id }, data: { totpSecretEnc: this.security.cipher.encrypt(secret, `totp:${user.id}`) } });
    return { secret, otpauthUri: totpUri({ secret, accountName: user.email, issuer: 'BOHO OS' }) };
  }

  async activateMfa(res: Response, ctx: RequestContext, input: { challengeToken: string; code: string }) {
    const ch = await this.readChallenge(input.challengeToken, 'setup', false);
    const user = await this.loadActiveUser(ch.userId);
    if (user.totpEnabledAt) throw new ApiError(409, 'AUTH_MFA_ALREADY_ENABLED');
    if (!user.totpSecretEnc) throw new ApiError(401, 'AUTH_CHALLENGE_INVALID');
    const secret = this.security.cipher.decrypt(user.totpSecretEnc, `totp:${user.id}`);
    const step = verifyTotp(secret, input.code);
    if (step === null) {
      await this.registerLoginFailure(ctx, user, ch.tenantId, 'wrong_mfa_setup_code');
      throw new ApiError(401, 'AUTH_MFA_INVALID');
    }
    await this.readChallenge(input.challengeToken, 'setup', true);
    const recoveryCodes = generateRecoveryCodes(10);
    const hashes = await Promise.all(recoveryCodes.map((c) => hashSecret(normalizeCode(c))));
    await this.db.system.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { totpEnabledAt: new Date(), totpLastStep: Number(step) } });
      await tx.recoveryCode.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } });
      await tx.recoveryCode.createMany({ data: hashes.map((codeHash) => ({ userId: user.id, codeHash })) });
      await this.audit.write(tx, {
        tenantId: ch.tenantId, action: 'auth.mfa.enabled', resourceType: 'user', resourceId: user.id, actorUserId: user.id,
        ip: ctx.ipTruncated, correlationId: ctx.correlationId,
      });
    });
    const session = await this.sessions.createWebSession(res, ctx, { ...user, totpEnabledAt: new Date() }, ch.tenantId, true);
    return { recoveryCodes, session };
  }

  async changePassword(res: Response, ctx: RequestContext, userId: string, tenantId: string | null, input: { currentPassword: string; newPassword: string }) {
    const user = await this.db.system.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await verifySecret(user.passwordHash, input.currentPassword))) {
      await this.registerLoginFailure(ctx, user, tenantId, 'wrong_password_on_change');
      throw new ApiError(401, 'AUTH_INVALID_CREDENTIALS');
    }
    const violations = checkPasswordPolicy(input.newPassword, { email: user.email });
    if (violations.length > 0) throw new ApiError(400, 'AUTH_PASSWORD_POLICY', { violations });
    const hash = await hashSecret(input.newPassword);
    await this.db.system.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash: hash, passwordChangedAt: new Date(), version: { increment: 1 } } });
      await this.sessions.revokeAllForUser(tx, user.id, 'password_changed');
      await this.audit.write(tx, { tenantId, action: 'auth.password.changed', resourceType: 'user', resourceId: user.id, actorUserId: user.id, ip: ctx.ipTruncated, correlationId: ctx.correlationId });
    });
    // Neue Sitzung für das aktuelle Gerät, alle anderen sind abgemeldet (SEC-017)
    return this.sessions.createWebSession(res, ctx, user, tenantId, user.totpEnabledAt !== null);
  }

  /** Antwortet immer gleich, unabhängig davon, ob das Konto existiert (AUTH-010). */
  async forgotPassword(ctx: RequestContext, email: string): Promise<void> {
    const user = await this.db.system.user.findUnique({ where: { email } });
    if (!user || user.status !== 'ACTIVE') {
      await getDummyHash();
      return;
    }
    const token = randomToken(32);
    await this.db.system.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } });
      await tx.passwordResetToken.create({ data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_SECONDS * 1000) } });
      await this.audit.write(tx, { tenantId: null, action: 'auth.password.reset_requested', resourceType: 'user', resourceId: user.id, ip: ctx.ipTruncated, correlationId: ctx.correlationId });
    });
    await this.notifications.send({
      channel: 'email', to: user.email, templateKey: 'auth.passwordReset', locale: user.locale,
      variables: { token }, idempotencyKey: `reset:${sha256(token)}`,
    });
  }

  async resetPassword(ctx: RequestContext, input: { token: string; newPassword: string }): Promise<void> {
    const rec = await this.db.system.passwordResetToken.findUnique({ where: { tokenHash: sha256(input.token) }, include: { user: true } });
    if (!rec || rec.usedAt || rec.expiresAt <= new Date() || rec.user.status !== 'ACTIVE') throw new ApiError(400, 'AUTH_RESET_TOKEN_INVALID');
    const violations = checkPasswordPolicy(input.newPassword, { email: rec.user.email });
    if (violations.length > 0) throw new ApiError(400, 'AUTH_PASSWORD_POLICY', { violations });
    const hash = await hashSecret(input.newPassword);
    await this.db.system.$transaction(async (tx) => {
      const used = await tx.passwordResetToken.updateMany({ where: { id: rec.id, usedAt: null }, data: { usedAt: new Date() } });
      if (used.count !== 1) throw new ApiError(400, 'AUTH_RESET_TOKEN_INVALID');
      await tx.user.update({
        where: { id: rec.userId },
        data: { passwordHash: hash, passwordChangedAt: new Date(), failedLoginCount: 0, lockCount: 0, lockedUntil: null, version: { increment: 1 } },
      });
      await this.sessions.revokeAllForUser(tx, rec.userId, 'password_reset');
      await this.audit.write(tx, { tenantId: null, action: 'auth.password.reset', resourceType: 'user', resourceId: rec.userId, actorUserId: rec.userId, ip: ctx.ipTruncated, correlationId: ctx.correlationId });
    });
  }

  async listSessions(userId: string, currentSessionId: string) {
    const rows = await this.db.system.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    return {
      items: rows.map((s) => ({
        id: s.id,
        kind: s.kind,
        createdAt: s.createdAt.toISOString(),
        lastUsedAt: s.lastUsedAt?.toISOString() ?? null,
        expiresAt: s.expiresAt.toISOString(),
        userAgent: s.userAgent,
        ipTruncated: s.ipTruncated,
        current: s.id === currentSessionId,
      })),
    };
  }

  async revokeOwnSession(ctx: RequestContext, userId: string, tenantId: string | null, sessionId: string) {
    const s = await this.db.system.session.findUnique({ where: { id: sessionId } });
    if (!s || s.userId !== userId) throw new ApiError(404, 'NOT_FOUND');
    await this.sessions.revoke(sessionId, 'user_revoked', ctx, tenantId, userId);
  }

  async logoutAll(ctx: RequestContext, userId: string, tenantId: string | null) {
    await this.db.system.$transaction(async (tx) => {
      const n = await this.sessions.revokeAllForUser(tx, userId, 'logout_all');
      await this.audit.write(tx, { tenantId, action: 'auth.logout_all', resourceType: 'user', resourceId: userId, actorUserId: userId, after: { revoked: n }, ip: ctx.ipTruncated, correlationId: ctx.correlationId });
    });
  }
}
