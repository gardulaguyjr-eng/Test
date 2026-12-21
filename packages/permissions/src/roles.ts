import type { PermissionConstraints, PermissionKey } from './catalog.js';

/** Standardrollen (PERM-002). SUPER_ADMIN ist eine Plattformrolle ohne Mandantenzugriff. */
export const SYSTEM_ROLE_KEYS = [
  'SUPER_ADMIN',
  'OWNER',
  'MANAGER',
  'ACCOUNTING',
  'SERVICE',
  'BAR',
  'KITCHEN',
  'HOST',
  'TEMPORARY_STAFF',
] as const;
export type SystemRoleKey = (typeof SYSTEM_ROLE_KEYS)[number];

export interface RoleGrant {
  key: PermissionKey;
  constraints?: PermissionConstraints;
}

export interface RoleTemplate {
  key: SystemRoleKey;
  /** 2FA-Pflicht für Inhaber dieser Rolle (AUTH-006) */
  requiresMfa: boolean;
  /** Plattformrolle: wird nicht in Mandanten angelegt */
  platform: boolean;
  grants: RoleGrant[];
}

const g = (key: PermissionKey, constraints?: PermissionConstraints): RoleGrant =>
  constraints ? { key, constraints } : { key };

const ORDER_STAFF: RoleGrant[] = [g('order.create'), g('order.edit'), g('payment.create'), g('invoice.issue')];

/**
 * Vorschlag aus docs/SECURITY.md §2.1 (Q-OPS-06 bestätigt die endgültige Matrix).
 * Fußnoten der Matrix sind als Constraints abgebildet.
 */
export const ROLE_TEMPLATES: readonly RoleTemplate[] = [
  {
    key: 'SUPER_ADMIN',
    requiresMfa: true,
    platform: true,
    grants: [g('tenant.manage')],
  },
  {
    key: 'OWNER',
    requiresMfa: true,
    platform: false,
    grants: [
      ...ORDER_STAFF,
      g('order.cancel'), g('order.discount'), g('order.price.override'), g('order.transfer'),
      g('payment.refund'), g('cash.drawer.open'), g('cash.session.open'), g('cash.movement.create'),
      g('cash.session.close'), g('day.close'), g('invoice.view'), g('invoice.correct'), g('invoice.reprint'),
      g('report.financial.view'), g('report.operational.view'), g('export.accounting'),
      g('reservation.view'), g('reservation.create'), g('reservation.edit'), g('reservation.override'),
      g('guest.view'), g('guest.sensitive.view'), g('guest.export'), g('guest.anonymize'), g('guest.merge'),
      g('voucher.sell'), g('voucher.redeem'), g('voucher.extend'), g('voucher.cancel'), g('voucher.refund'), g('voucher.import'),
      g('deposit.manage'), g('deposit.refund'), g('product.edit'), g('price.edit'), g('product.soldout.toggle'),
      g('table.layout.edit'), g('kds.operate'), g('stock.view'), g('stock.count'), g('stock.adjust'),
      g('stock.purchase'), g('production.manage'), g('event.manage'), g('timeclock.self'), g('timeclock.manage'),
      g('user.manage'), g('role.manage'), g('device.manage'), g('settings.edit'), g('audit.view'),
      g('offline.extended'),
    ],
  },
  {
    key: 'MANAGER',
    requiresMfa: true,
    platform: false,
    grants: [
      ...ORDER_STAFF,
      g('order.cancel'), g('order.discount'), g('order.price.override'), g('order.transfer'),
      g('payment.refund'), g('cash.drawer.open'), g('cash.session.open'), g('cash.movement.create'),
      g('cash.session.close'), g('day.close'), g('invoice.view'), g('invoice.correct'), g('invoice.reprint'),
      g('report.financial.view'), g('report.operational.view'),
      g('reservation.view'), g('reservation.create'), g('reservation.edit'), g('reservation.override'),
      g('guest.view'), g('guest.sensitive.view'),
      g('voucher.sell'), g('voucher.redeem'), g('voucher.extend'), g('voucher.cancel'), g('voucher.refund'), g('voucher.import'),
      g('deposit.manage'), g('deposit.refund'), g('product.edit'), g('price.edit'), g('product.soldout.toggle'),
      g('table.layout.edit'), g('kds.operate'), g('stock.view'), g('stock.count'), g('stock.adjust'),
      g('stock.purchase'), g('production.manage'), g('event.manage'), g('timeclock.self'), g('timeclock.manage'),
      g('user.manage'), g('device.manage'), g('offline.extended'),
    ],
  },
  {
    key: 'ACCOUNTING',
    requiresMfa: false, // DEC-017: empfohlen, nicht Pflicht
    platform: false,
    grants: [
      g('payment.refund', { maxAmountCents: 50_000 }), g('invoice.view'), g('invoice.correct'), g('invoice.reprint'),
      g('report.financial.view'), g('report.operational.view'), g('export.accounting'),
      g('voucher.extend'), g('voucher.cancel'), g('voucher.refund', { maxAmountCents: 50_000 }),
      g('deposit.manage'), g('deposit.refund', { maxAmountCents: 50_000 }), g('stock.view'), g('stock.count'),
      g('timeclock.self'), g('audit.view'),
    ],
  },
  {
    key: 'SERVICE',
    requiresMfa: false,
    platform: false,
    grants: [
      ...ORDER_STAFF,
      g('order.cancel', { ownOnly: true, withinMinutes: 5 }),
      g('order.discount', { maxDiscountBp: 1000 }),
      g('order.transfer'), g('cash.session.open', { ownOnly: true }), g('cash.movement.create', { ownOnly: true }),
      g('invoice.view', { currentBusinessDayOnly: true }), g('invoice.reprint'),
      g('reservation.view'), g('reservation.create'), g('reservation.edit'),
      g('guest.view'), g('guest.sensitive.view', { currentContextOnly: true }),
      g('voucher.sell'), g('voucher.redeem'), g('product.soldout.toggle'), g('timeclock.self'),
    ],
  },
  {
    key: 'BAR',
    requiresMfa: false,
    platform: false,
    grants: [
      ...ORDER_STAFF,
      g('order.cancel', { ownOnly: true, withinMinutes: 5 }),
      g('order.discount', { maxDiscountBp: 1000 }),
      g('order.transfer'), g('cash.drawer.open'), g('cash.session.open'), g('cash.movement.create'),
      g('cash.session.close'), g('invoice.view', { currentBusinessDayOnly: true }), g('invoice.reprint'),
      g('reservation.view'), g('voucher.sell'), g('voucher.redeem'), g('product.soldout.toggle'),
      g('kds.operate'), g('stock.view'), g('stock.count'), g('timeclock.self'),
    ],
  },
  {
    key: 'KITCHEN',
    requiresMfa: false,
    platform: false,
    grants: [
      g('report.operational.view'), g('reservation.view'), g('guest.sensitive.view', { currentContextOnly: true }),
      g('product.soldout.toggle'), g('kds.operate'), g('stock.view'), g('stock.count'),
      g('stock.adjust'), g('production.manage'), g('timeclock.self'),
    ],
  },
  {
    key: 'HOST',
    requiresMfa: false,
    platform: false,
    grants: [
      g('report.operational.view'), g('reservation.view'), g('reservation.create'), g('reservation.edit'),
      g('reservation.override'), g('guest.view'), g('guest.sensitive.view', { currentContextOnly: true }),
      g('voucher.sell'), g('voucher.redeem'), g('deposit.manage'), g('event.manage'), g('timeclock.self'),
    ],
  },
  {
    key: 'TEMPORARY_STAFF',
    requiresMfa: false,
    platform: false,
    grants: [
      ...ORDER_STAFF,
      g('order.transfer', { ownOnly: true }),
      g('invoice.view', { currentBusinessDayOnly: true }),
      g('reservation.view'), g('kds.operate'), g('timeclock.self'),
    ],
  },
];

export function getRoleTemplate(key: SystemRoleKey): RoleTemplate {
  const tpl = ROLE_TEMPLATES.find((t) => t.key === key);
  if (!tpl) throw new Error(`unknown role template ${key}`);
  return tpl;
}

/** Rollen, die in jedem Mandanten als unveränderliche Systemrollen angelegt werden. */
export const TENANT_ROLE_TEMPLATES = ROLE_TEMPLATES.filter((t) => !t.platform);
