import { Injectable, Inject } from '@nestjs/common';
import { checkPasswordPolicy, hashSecret } from '@boho/auth';
import { uuidv7 } from '@boho/domain';
import type { Tx } from '@boho/database';
import { ApiError, conflict, notFound } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { assertLocations, loadAssignableRoles } from './grants.js';

type Assignment = { roleId: string; locationId: string | null };

/** Benutzerverwaltung im Mandanten (TEN-004, PERM-003, PERM-008, PERM-009). */
@Injectable()
export class UsersService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async dto(tx: Tx, membershipId: string) {
    const m = await tx.membership.findUniqueOrThrow({
      where: { id: membershipId },
      include: { user: { select: { id: true, email: true, status: true, locale: true, totpEnabledAt: true, lockedUntil: true } }, roleAssignments: { include: { role: { select: { key: true } } } } },
    });
    return {
      id: m.user.id,
      membershipId: m.id,
      email: m.user.email,
      status: m.user.status,
      membershipActive: m.active,
      membershipExpiresAt: m.expiresAt?.toISOString() ?? null,
      locale: m.user.locale as 'fr' | 'de' | 'en' | 'lb',
      mfaEnabled: m.user.totpEnabledAt !== null,
      lockedUntil: m.user.lockedUntil && m.user.lockedUntil > new Date() ? m.user.lockedUntil.toISOString() : null,
      roleAssignments: m.roleAssignments.map((a) => ({ roleId: a.roleId, roleKey: a.role.key, locationId: a.locationId })),
      version: m.version,
    };
  }

  async list(tenantId: string) {
    return this.db.tenant(tenantId, async (tx) => {
      const ms = await tx.membership.findMany({ where: { archivedAt: null }, orderBy: { createdAt: 'asc' }, select: { id: true } });
      return { items: await Promise.all(ms.map((m) => this.dto(tx, m.id))) };
    });
  }

  private async membershipOf(tx: Tx, userId: string) {
    const m = await tx.membership.findFirst({ where: { userId, archivedAt: null } });
    if (!m) throw notFound();
    return m;
  }

  async create(ctx: RequestContext, tenantId: string, input: { email: string; initialPassword: string; locale: string; roleAssignments: Assignment[] }) {
    const violations = checkPasswordPolicy(input.initialPassword, { email: input.email });
    if (violations.length > 0) throw new ApiError(400, 'AUTH_PASSWORD_POLICY', { violations });
    const passwordHash = await hashSecret(input.initialPassword);
    const userId = uuidv7();
    try {
      return await this.db.tenant(tenantId, async (tx) => {
        const roles = await loadAssignableRoles(tx, ctx.permissions, input.roleAssignments.map((a) => a.roleId));
        await assertLocations(tx, input.roleAssignments.map((a) => a.locationId));
        const actor = ctx.principal?.type === 'user' ? ctx.principal.userId : null;
        // createMany ohne RETURNING: der Benutzer wird erst mit der Mitgliedschaft sichtbar (RLS)
        await tx.user.createMany({ data: [{ id: userId, email: input.email, passwordHash, locale: input.locale, createdBy: actor, updatedBy: actor }] });
        const m = await tx.membership.create({ data: { tenantId, userId, createdBy: actor, updatedBy: actor } });
        if (input.roleAssignments.length > 0) {
          await tx.roleAssignment.createMany({ data: input.roleAssignments.map((a) => ({ tenantId, roleId: a.roleId, locationId: a.locationId, membershipId: m.id, createdBy: actor })) });
        }
        await this.audit.fromContext(tx, ctx, tenantId, {
          action: 'user.created', resourceType: 'user', resourceId: userId,
          after: { email: input.email, locale: input.locale, roles: input.roleAssignments.map((a) => ({ role: roles.find((r) => r.id === a.roleId)?.key, locationId: a.locationId })) },
        });
        return this.dto(tx, m.id);
      });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new ApiError(409, 'USER_EMAIL_TAKEN');
      throw e;
    }
  }

  async update(ctx: RequestContext, tenantId: string, userId: string, input: { version: number; active?: boolean; locale?: string; expiresAt?: string | null }) {
    if (ctx.principal?.type === 'user' && ctx.principal.userId === userId && input.active === false) throw new ApiError(403, 'USER_CANNOT_MODIFY_SELF');
    return this.db.tenant(tenantId, async (tx) => {
      const m = await this.membershipOf(tx, userId);
      if (m.version !== input.version) throw conflict('CONFLICT_VERSION', { currentVersion: m.version });
      const before = await this.dto(tx, m.id);
      const actor = ctx.principal?.type === 'user' ? ctx.principal.userId : null;
      const data: { active?: boolean; expiresAt?: Date | null } = {};
      if (input.active !== undefined) data.active = input.active;
      if (input.expiresAt !== undefined) data.expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
      const r = await tx.membership.updateMany({ where: { id: m.id, version: input.version }, data: { ...data, updatedBy: actor, version: { increment: 1 } } });
      if (r.count !== 1) throw conflict();
      if (input.locale) await tx.user.update({ where: { id: userId }, data: { locale: input.locale, updatedBy: actor, version: { increment: 1 } }, select: { id: true } });
      if (input.active === false) {
        await tx.session.updateMany({ where: { userId, tenantId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: 'membership_disabled' } });
      }
      const after = await this.dto(tx, m.id);
      await this.audit.fromContext(tx, ctx, tenantId, {
        action: 'user.updated', resourceType: 'user', resourceId: userId,
        before: { active: before.membershipActive, locale: before.locale, expiresAt: before.membershipExpiresAt },
        after: { active: after.membershipActive, locale: after.locale, expiresAt: after.membershipExpiresAt },
      });
      return after;
    });
  }

  /** Ersetzt die Rollenzuweisungen; der Benutzer muss sich danach neu anmelden (PERM-008, SEC-017). */
  async setRoles(ctx: RequestContext, tenantId: string, userId: string, assignments: Assignment[]) {
    if (ctx.principal?.type === 'user' && ctx.principal.userId === userId) throw new ApiError(403, 'USER_CANNOT_MODIFY_SELF');
    return this.db.tenant(tenantId, async (tx) => {
      const m = await this.membershipOf(tx, userId);
      const before = await this.dto(tx, m.id);
      // Auch die bisherigen Rollen müssen entziehbar sein (keine Herabstufung eines Höhergestellten)
      await loadAssignableRoles(tx, ctx.permissions, [...before.roleAssignments.map((a) => a.roleId), ...assignments.map((a) => a.roleId)]);
      await assertLocations(tx, assignments.map((a) => a.locationId));
      const actor = ctx.principal?.type === 'user' ? ctx.principal.userId : null;
      await tx.roleAssignment.deleteMany({ where: { membershipId: m.id } });
      if (assignments.length > 0) {
        await tx.roleAssignment.createMany({ data: assignments.map((a) => ({ tenantId, roleId: a.roleId, locationId: a.locationId, membershipId: m.id, createdBy: actor })) });
      }
      await tx.membership.update({ where: { id: m.id }, data: { version: { increment: 1 }, updatedBy: actor } });
      const revoked = await tx.session.updateMany({ where: { userId, tenantId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: 'roles_changed' } });
      const after = await this.dto(tx, m.id);
      await this.audit.fromContext(tx, ctx, tenantId, {
        action: 'user.roles.changed', resourceType: 'user', resourceId: userId,
        before: { roles: before.roleAssignments }, after: { roles: after.roleAssignments, sessionsRevoked: revoked.count },
      });
      return after;
    });
  }

  /** Entsperren durch berechtigte Person (AUTH-008). */
  async unlock(ctx: RequestContext, tenantId: string, userId: string) {
    return this.db.tenant(tenantId, async (tx) => {
      const m = await this.membershipOf(tx, userId);
      const before = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { lockedUntil: true, failedLoginCount: true } });
      await tx.user.update({ where: { id: userId }, data: { lockedUntil: null, failedLoginCount: 0 }, select: { id: true } });
      await this.audit.fromContext(tx, ctx, tenantId, {
        action: 'auth.account.unlocked', resourceType: 'user', resourceId: userId,
        before: { lockedUntil: before.lockedUntil?.toISOString() ?? null }, after: { lockedUntil: null },
      });
      return this.dto(tx, m.id);
    });
  }
}
