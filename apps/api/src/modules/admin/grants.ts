import type { PermissionKey, PermissionSet } from '@boho/permissions';
import type { Tx } from '@boho/database';
import { ApiError, forbidden } from '../../common/api-error.js';

/**
 * Schutz gegen Rechteausweitung: Wer Rollen zuweist oder Rollen bearbeitet, darf nur Permissions
 * vergeben, die er am aktuellen Standort selbst besitzt (PERM-008, SEC-025).
 */
export function assertCanGrantKeys(own: PermissionSet | undefined, keys: Iterable<string>): void {
  if (!own) throw forbidden();
  for (const k of keys) if (!own.has(k as PermissionKey)) throw forbidden();
}

/** Prüft, dass alle Rollen im Mandanten existieren (RLS) und vom Zuweisenden vergeben werden dürfen. */
export async function loadAssignableRoles(tx: Tx, own: PermissionSet | undefined, roleIds: string[]) {
  const unique = [...new Set(roleIds)];
  const roles = await tx.role.findMany({ where: { id: { in: unique }, archivedAt: null }, include: { permissions: true } });
  if (roles.length !== unique.length) throw new ApiError(400, 'VALIDATION_FAILED', [{ path: 'roleAssignments', code: 'unknown_role' }]);
  assertCanGrantKeys(own, roles.flatMap((r) => r.permissions.map((p) => p.permissionKey)));
  return roles;
}

/** Standorte müssen zum Mandanten gehören. */
export async function assertLocations(tx: Tx, locationIds: (string | null)[]) {
  const ids = [...new Set(locationIds.filter((x): x is string => x !== null))];
  if (ids.length === 0) return;
  const n = await tx.location.count({ where: { id: { in: ids }, archivedAt: null } });
  if (n !== ids.length) throw new ApiError(400, 'LOCATION_NOT_FOUND');
}
