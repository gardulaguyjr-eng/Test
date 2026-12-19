import { describe, expect, it } from 'vitest';
import {
  PERMISSIONS,
  PermissionSet,
  ROLE_TEMPLATES,
  SYSTEM_ROLE_KEYS,
  TENANT_ROLE_TEMPLATES,
  getRoleTemplate,
  isDiscountAllowed,
  isPermissionKey,
} from './index.js';

describe('[PERM-001] Permission-Katalog', () => {
  it('[PERM-001] enthält eindeutige Schlüssel im Format bereich.aktion', () => {
    expect(new Set(PERMISSIONS).size).toBe(PERMISSIONS.length);
    for (const p of PERMISSIONS) expect(p).toMatch(/^[a-z]+(\.[a-z]+)+$/);
  });

  it('[PERM-001] enthält die in der Vorgabe genannten Permissions', () => {
    for (const p of [
      'order.create', 'order.edit', 'order.cancel', 'order.discount', 'payment.create', 'payment.refund',
      'cash.drawer.open', 'cash.session.close', 'invoice.view', 'invoice.issue', 'report.financial.view',
      'reservation.create', 'reservation.edit', 'guest.sensitive.view', 'product.edit', 'user.manage', 'audit.view',
    ]) {
      expect(isPermissionKey(p)).toBe(true);
    }
    expect(isPermissionKey('admin')).toBe(false);
  });
});

describe('[PERM-002] Rollenvorlagen', () => {
  it('[PERM-002] alle neun Standardrollen existieren', () => {
    expect(ROLE_TEMPLATES.map((r) => r.key).sort()).toEqual([...SYSTEM_ROLE_KEYS].sort());
  });

  it('[PERM-002] SUPER_ADMIN hat keine Mandanten-Permissions', () => {
    const sa = getRoleTemplate('SUPER_ADMIN');
    expect(sa.platform).toBe(true);
    expect(sa.grants.map((x) => x.key)).toEqual(['tenant.manage']);
    expect(TENANT_ROLE_TEMPLATES.some((t) => t.key === 'SUPER_ADMIN')).toBe(false);
  });

  it('[PERM-002] tenant.manage ist in keiner Mandantenrolle enthalten', () => {
    for (const t of TENANT_ROLE_TEMPLATES) expect(t.grants.some((x) => x.key === 'tenant.manage')).toBe(false);
  });

  it('[AUTH-006] 2FA-Pflicht für OWNER, MANAGER und SUPER_ADMIN', () => {
    const mfa = ROLE_TEMPLATES.filter((r) => r.requiresMfa).map((r) => r.key).sort();
    expect(mfa).toEqual(['MANAGER', 'OWNER', 'SUPER_ADMIN']);
  });

  it('[PERM-002] keine Vorlage verwendet unbekannte Permissions', () => {
    for (const t of ROLE_TEMPLATES) for (const gr of t.grants) expect(isPermissionKey(gr.key)).toBe(true);
  });
});

describe('[PERM-004] Einschränkungen', () => {
  it('[PERM-004] Rabattgrenze wird erzwungen', () => {
    const service = new PermissionSet(getRoleTemplate('SERVICE').grants);
    expect(isDiscountAllowed(service, 1000)).toBe(true);
    expect(isDiscountAllowed(service, 1001)).toBe(false);
  });

  it('[PERM-004] uneingeschränkte Zuweisung gewinnt bei mehreren Rollen', () => {
    const set = new PermissionSet([...getRoleTemplate('SERVICE').grants, ...getRoleTemplate('MANAGER').grants]);
    expect(set.constraintsFor('order.discount')).toEqual({});
    expect(isDiscountAllowed(set, 10_000)).toBe(true);
  });

  it('[PERM-004] bei mehreren eingeschränkten Rollen gilt die großzügigere Grenze', () => {
    const set = new PermissionSet([
      { key: 'order.discount', constraints: { maxDiscountBp: 500, ownOnly: true } },
      { key: 'order.discount', constraints: { maxDiscountBp: 1500 } },
    ]);
    expect(set.constraintsFor('order.discount')).toEqual({ maxDiscountBp: 1500 });
  });

  it('[PERM-001] fehlende Permission und unbekannte Schlüssel werden verweigert', () => {
    const set = new PermissionSet([{ key: 'does.not.exist' }, { key: 'order.create' }]);
    expect(set.has('order.create')).toBe(true);
    expect(set.has('order.cancel')).toBe(false);
    expect(set.constraintsFor('order.cancel')).toBeNull();
    expect(set.keys()).toEqual(['order.create']);
  });
});
