import { Injectable } from '@nestjs/common';
import { PLATFORM_PERMISSIONS, PermissionSet, type PermissionConstraints } from '@boho/permissions';
import type { Tx } from '@boho/database';

/**
 * Effektive Permissions eines Prinzipals an einem Standort (PERM-001, PERM-003):
 * Zuweisungen ohne Standort gelten überall, sonst nur am genannten Standort.
 */
@Injectable()
export class PermissionService {
  async forMembership(tx: Tx, membershipId: string, locationId: string | null) {
    return this.load(tx, { membershipId }, locationId);
  }

  async forEmployee(tx: Tx, employeeId: string, locationId: string | null) {
    return this.load(tx, { employeeId }, locationId);
  }

  platform(): { set: PermissionSet; keys: string[]; requiresMfa: boolean } {
    return { set: new PermissionSet(PLATFORM_PERMISSIONS.map((key) => ({ key }))), keys: [...PLATFORM_PERMISSIONS], requiresMfa: true };
  }

  private async load(tx: Tx, who: { membershipId?: string; employeeId?: string }, locationId: string | null) {
    const assignments = await tx.roleAssignment.findMany({
      where: {
        ...who,
        OR: [{ locationId: null }, ...(locationId ? [{ locationId }] : [])],
        role: { archivedAt: null },
      },
      include: { role: { include: { permissions: true } } },
    });
    const grants = assignments.flatMap((a) =>
      a.role.permissions.map((p) => ({ key: p.permissionKey, constraints: (p.constraints ?? null) as PermissionConstraints | null })),
    );
    const set = new PermissionSet(grants);
    const keys = [...new Set(grants.map((g) => g.key))].sort();
    const requiresMfa = assignments.some((a) => a.role.requiresMfa);
    return { set, keys, requiresMfa };
  }

  /** Alle Zuweisungen über alle Standorte – für die MFA-Pflicht bei der Anmeldung (AUTH-006). */
  async membershipRequiresMfa(tx: Tx, membershipId: string): Promise<boolean> {
    const n = await tx.roleAssignment.count({ where: { membershipId, role: { requiresMfa: true, archivedAt: null } } });
    return n > 0;
  }
}
