import { Injectable, Inject } from '@nestjs/common';
import { PERMISSIONS, PLATFORM_PERMISSIONS, isPermissionKey, type PermissionKey } from '@boho/permissions';
import { Prisma, type Tx } from '@boho/database';
import { ApiError, conflict, notFound } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { assertCanGrantKeys } from './grants.js';

type Grant = { key: string; constraints?: Record<string, unknown> };
type I18n = { fr: string; de: string; en: string; lb?: string };

/** Rollen je Mandant: Systemrollen unveränderlich, eigene Rollen frei (PERM-001, PERM-004, PERM-010). */
@Injectable()
export class RolesService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  catalog() {
    return { items: PERMISSIONS.map((key) => ({ key, platform: PLATFORM_PERMISSIONS.includes(key) })) };
  }

  private validateGrants(ctx: RequestContext, grants: Grant[]) {
    const keys = new Set<string>();
    for (const g of grants) {
      if (!isPermissionKey(g.key)) throw new ApiError(400, 'ROLE_UNKNOWN_PERMISSION', { key: g.key });
      if (PLATFORM_PERMISSIONS.includes(g.key as PermissionKey)) throw new ApiError(400, 'ROLE_PLATFORM_PERMISSION', { key: g.key });
      if (keys.has(g.key)) throw new ApiError(400, 'VALIDATION_FAILED', [{ path: 'permissions', code: 'duplicate' }]);
      keys.add(g.key);
    }
    assertCanGrantKeys(ctx.permissions, keys);
  }

  private async dto(tx: Tx, id: string) {
    const r = await tx.role.findUniqueOrThrow({ where: { id }, include: { permissions: { orderBy: { permissionKey: 'asc' } } } });
    return {
      id: r.id, key: r.key, name: r.name as I18n, isSystem: r.isSystem, requiresMfa: r.requiresMfa, version: r.version,
      permissions: r.permissions.map((p) => ({ key: p.permissionKey, constraints: (p.constraints ?? null) as Record<string, number | boolean> | null })),
    };
  }

  async list(tenantId: string) {
    return this.db.tenant(tenantId, async (tx) => {
      const roles = await tx.role.findMany({ where: { archivedAt: null }, orderBy: [{ isSystem: 'desc' }, { key: 'asc' }], select: { id: true } });
      return { items: await Promise.all(roles.map((r) => this.dto(tx, r.id))) };
    });
  }

  async create(ctx: RequestContext, tenantId: string, input: { key: string; name: I18n; requiresMfa: boolean; permissions: Grant[] }) {
    this.validateGrants(ctx, input.permissions);
    const actor = ctx.principal?.type === 'user' ? ctx.principal.userId : null;
    try {
      return await this.db.tenant(tenantId, async (tx) => {
        const role = await tx.role.create({ data: { tenantId, key: input.key, name: input.name, requiresMfa: input.requiresMfa, createdBy: actor, updatedBy: actor } });
        if (input.permissions.length > 0) {
          await tx.rolePermission.createMany({
            data: input.permissions.map((g) => ({ tenantId, roleId: role.id, permissionKey: g.key, constraints: g.constraints ? (g.constraints as Prisma.InputJsonValue) : Prisma.DbNull, createdBy: actor })),
          });
        }
        const after = await this.dto(tx, role.id);
        await this.audit.fromContext(tx, ctx, tenantId, { action: 'role.created', resourceType: 'role', resourceId: role.id, after });
        return after;
      });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new ApiError(409, 'ROLE_KEY_TAKEN');
      throw e;
    }
  }

  /** Änderungen widerrufen die Sitzungen aller Inhaber der Rolle (PERM-008, SEC-017). */
  async update(ctx: RequestContext, tenantId: string, id: string, input: { version: number; name?: I18n; requiresMfa?: boolean; permissions?: Grant[] }) {
    if (input.permissions) this.validateGrants(ctx, input.permissions);
    const actor = ctx.principal?.type === 'user' ? ctx.principal.userId : null;
    return this.db.tenant(tenantId, async (tx) => {
      const role = await tx.role.findFirst({ where: { id, archivedAt: null } });
      if (!role) throw notFound();
      if (role.isSystem) throw new ApiError(403, 'ROLE_SYSTEM_IMMUTABLE');
      if (role.version !== input.version) throw conflict('CONFLICT_VERSION', { currentVersion: role.version });
      const before = await this.dto(tx, id);
      // Wer eine Rolle ändert, muss auch die bisherigen Rechte selbst besitzen
      assertCanGrantKeys(ctx.permissions, before.permissions.map((p) => p.key));
      const r = await tx.role.updateMany({
        where: { id, version: input.version },
        data: { ...(input.name ? { name: input.name } : {}), ...(input.requiresMfa !== undefined ? { requiresMfa: input.requiresMfa } : {}), updatedBy: actor, version: { increment: 1 } },
      });
      if (r.count !== 1) throw conflict();
      if (input.permissions) {
        await tx.rolePermission.deleteMany({ where: { roleId: id } });
        if (input.permissions.length > 0) {
          await tx.rolePermission.createMany({
            data: input.permissions.map((g) => ({ tenantId, roleId: id, permissionKey: g.key, constraints: g.constraints ? (g.constraints as Prisma.InputJsonValue) : Prisma.DbNull, createdBy: actor })),
          });
        }
      }
      const holders = await tx.roleAssignment.findMany({ where: { roleId: id }, select: { membership: { select: { userId: true } }, employeeId: true } });
      const userIds = holders.map((h) => h.membership?.userId).filter((x): x is string => Boolean(x));
      const employeeIds = holders.map((h) => h.employeeId).filter((x): x is string => Boolean(x));
      const revoked = await tx.session.updateMany({
        where: { tenantId, revokedAt: null, OR: [{ userId: { in: userIds } }, { employeeId: { in: employeeIds } }] },
        data: { revokedAt: new Date(), revokedReason: 'role_changed' },
      });
      const after = await this.dto(tx, id);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'role.updated', resourceType: 'role', resourceId: id, before, after: { ...after, sessionsRevoked: revoked.count } });
      return after;
    });
  }
}
