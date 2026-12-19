import type { PermissionConstraints, PermissionKey } from './catalog.js';
import { isPermissionKey } from './catalog.js';

/** Eine konkrete Zuweisung aus einer Rolle (z. B. aus der Datenbank geladen). */
export interface GrantedPermission {
  key: string;
  constraints?: PermissionConstraints | null;
}

/** Effektive Permissions eines Prinzipals für einen Standort. */
export class PermissionSet {
  private readonly grants = new Map<PermissionKey, PermissionConstraints[]>();

  constructor(granted: Iterable<GrantedPermission>) {
    for (const gr of granted) {
      if (!isPermissionKey(gr.key)) continue; // unbekannte Schlüssel werden ignoriert, nie erlaubt
      const list = this.grants.get(gr.key) ?? [];
      list.push(gr.constraints ?? {});
      this.grants.set(gr.key, list);
    }
  }

  has(key: PermissionKey): boolean {
    return this.grants.has(key);
  }

  /**
   * Zusammengeführte Einschränkungen über alle Rollen: eine uneingeschränkte Zuweisung gewinnt
   * (Vereinigung der Rechte). Liefert `null`, wenn die Permission fehlt.
   */
  constraintsFor(key: PermissionKey): PermissionConstraints | null {
    const list = this.grants.get(key);
    if (!list) return null;
    if (list.some((c) => Object.keys(c).length === 0)) return {};
    const merged: PermissionConstraints = {};
    const maxOf = (field: 'maxDiscountBp' | 'maxAmountCents' | 'withinMinutes'): void => {
      const values = list.map((c) => c[field]);
      if (values.some((v) => v === undefined)) return; // eine Rolle ohne Grenze → keine Grenze
      merged[field] = Math.max(...(values as number[]));
    };
    maxOf('maxDiscountBp');
    maxOf('maxAmountCents');
    maxOf('withinMinutes');
    for (const flag of ['ownOnly', 'currentBusinessDayOnly', 'currentContextOnly'] as const) {
      if (list.every((c) => c[flag] === true)) merged[flag] = true;
    }
    return merged;
  }

  keys(): PermissionKey[] {
    return [...this.grants.keys()].sort();
  }
}

/** Prüft eine Rabatt-Anfrage gegen die Einschränkung (Beispiel für PERM-004). */
export function isDiscountAllowed(set: PermissionSet, discountBp: number): boolean {
  const c = set.constraintsFor('order.discount');
  if (!c) return false;
  return c.maxDiscountBp === undefined || discountBp <= c.maxDiscountBp;
}
