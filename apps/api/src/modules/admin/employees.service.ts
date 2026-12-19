import { Injectable, Inject } from '@nestjs/common';
import { checkPinPolicy, hashSecret } from '@boho/auth';
import type { Tx } from '@boho/database';
import { ApiError, conflict, notFound } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { assertLocations, loadAssignableRoles } from './grants.js';

type Assignment = { roleId: string; locationId: string | null };

/** Mitarbeiterprofile für die Kasse (STF-001, STF-002, AUTH-013). */
@Injectable()
export class EmployeesService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async dto(tx: Tx, id: string) {
    const e = await tx.employee.findUniqueOrThrow({ where: { id }, include: { roleAssignments: { include: { role: { select: { key: true } } } } } });
    return {
      id: e.id, displayName: e.displayName, active: e.active, membershipId: e.membershipId,
      pinLockedUntil: e.pinLockedUntil && e.pinLockedUntil > new Date() ? e.pinLockedUntil.toISOString() : null,
      roleAssignments: e.roleAssignments.map((a) => ({ roleId: a.roleId, roleKey: a.role.key, locationId: a.locationId })),
      version: e.version,
    };
  }

  private actor(ctx: RequestContext) {
    return ctx.principal?.type === 'user' ? ctx.principal.userId : null;
  }

  async list(tenantId: string) {
    return this.db.tenant(tenantId, async (tx) => {
      const rows = await tx.employee.findMany({ where: { archivedAt: null }, orderBy: { displayName: 'asc' }, select: { id: true } });
      return { items: await Promise.all(rows.map((r) => this.dto(tx, r.id))) };
    });
  }

  async create(ctx: RequestContext, tenantId: string, input: { displayName: string; pin: string; membershipId: string | null; roleAssignments: Assignment[] }) {
    if (checkPinPolicy(input.pin).length > 0) throw new ApiError(400, 'AUTH_PIN_POLICY');
    const pinHash = await hashSecret(input.pin);
    return this.db.tenant(tenantId, async (tx) => {
      if (input.membershipId && !(await tx.membership.findUnique({ where: { id: input.membershipId } }))) throw new ApiError(400, 'EMPLOYEE_INVALID_MEMBERSHIP');
      await loadAssignableRoles(tx, ctx.permissions, input.roleAssignments.map((a) => a.roleId));
      await assertLocations(tx, input.roleAssignments.map((a) => a.locationId));
      const actor = this.actor(ctx);
      const e = await tx.employee.create({ data: { tenantId, displayName: input.displayName, membershipId: input.membershipId, pinHash, createdBy: actor, updatedBy: actor } });
      if (input.roleAssignments.length > 0) {
        await tx.roleAssignment.createMany({ data: input.roleAssignments.map((a) => ({ tenantId, roleId: a.roleId, locationId: a.locationId, employeeId: e.id, createdBy: actor })) });
      }
      const after = await this.dto(tx, e.id);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'employee.created', resourceType: 'employee', resourceId: e.id, after });
      return after;
    });
  }

  async update(ctx: RequestContext, tenantId: string, id: string, input: { version: number; displayName?: string; active?: boolean }) {
    return this.db.tenant(tenantId, async (tx) => {
      const e = await tx.employee.findFirst({ where: { id, archivedAt: null } });
      if (!e) throw notFound();
      if (e.version !== input.version) throw conflict('CONFLICT_VERSION', { currentVersion: e.version });
      const r = await tx.employee.updateMany({
        where: { id, version: input.version },
        data: { ...(input.displayName ? { displayName: input.displayName } : {}), ...(input.active !== undefined ? { active: input.active } : {}), updatedBy: this.actor(ctx), version: { increment: 1 } },
      });
      if (r.count !== 1) throw conflict();
      if (input.active === false) await tx.session.updateMany({ where: { employeeId: id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: 'employee_disabled' } });
      const after = await this.dto(tx, id);
      await this.audit.fromContext(tx, ctx, tenantId, {
        action: 'employee.updated', resourceType: 'employee', resourceId: id,
        before: { displayName: e.displayName, active: e.active }, after: { displayName: after.displayName, active: after.active },
      });
      return after;
    });
  }

  /** PIN durch berechtigte Person neu setzen; hebt eine PIN-Sperre auf. */
  async setPin(ctx: RequestContext, tenantId: string, id: string, pin: string) {
    if (checkPinPolicy(pin).length > 0) throw new ApiError(400, 'AUTH_PIN_POLICY');
    const pinHash = await hashSecret(pin);
    return this.db.tenant(tenantId, async (tx) => {
      const e = await tx.employee.findFirst({ where: { id, archivedAt: null } });
      if (!e) throw notFound();
      await tx.employee.update({ where: { id }, data: { pinHash, pinFailedCount: 0, pinLockCount: 0, pinLockedUntil: null, updatedBy: this.actor(ctx), version: { increment: 1 } } });
      await tx.session.updateMany({ where: { employeeId: id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: 'pin_reset' } });
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'employee.pin.reset', resourceType: 'employee', resourceId: id });
      return this.dto(tx, id);
    });
  }

  async setRoles(ctx: RequestContext, tenantId: string, id: string, assignments: Assignment[]) {
    return this.db.tenant(tenantId, async (tx) => {
      const e = await tx.employee.findFirst({ where: { id, archivedAt: null } });
      if (!e) throw notFound();
      const before = await this.dto(tx, id);
      await loadAssignableRoles(tx, ctx.permissions, [...before.roleAssignments.map((a) => a.roleId), ...assignments.map((a) => a.roleId)]);
      await assertLocations(tx, assignments.map((a) => a.locationId));
      await tx.roleAssignment.deleteMany({ where: { employeeId: id } });
      if (assignments.length > 0) {
        await tx.roleAssignment.createMany({ data: assignments.map((a) => ({ tenantId, roleId: a.roleId, locationId: a.locationId, employeeId: id, createdBy: this.actor(ctx) })) });
      }
      await tx.employee.update({ where: { id }, data: { version: { increment: 1 }, updatedBy: this.actor(ctx) } });
      await tx.session.updateMany({ where: { employeeId: id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: 'roles_changed' } });
      const after = await this.dto(tx, id);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'employee.roles.changed', resourceType: 'employee', resourceId: id, before: { roles: before.roleAssignments }, after: { roles: after.roleAssignments } });
      return after;
    });
  }
}
