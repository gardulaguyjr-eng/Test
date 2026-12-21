/**
 * Zentraler Permission-Katalog (PERM-001). Prüfungen erfolgen ausschließlich über diese
 * Schlüssel, nie über Rollennamen. Beschreibungen liegen in den Übersetzungsdateien
 * unter `permissions.<key>`.
 */
export const PERMISSIONS = [
  'order.create',
  'order.edit',
  'order.cancel',
  'order.discount',
  'order.price.override',
  'order.transfer',
  'payment.create',
  'payment.refund',
  'cash.drawer.open',
  'cash.session.open',
  'cash.movement.create',
  'cash.session.close',
  'day.close',
  'invoice.view',
  'invoice.issue',
  'invoice.correct',
  'invoice.reprint',
  'report.financial.view',
  'report.operational.view',
  'export.accounting',
  'reservation.view',
  'reservation.create',
  'reservation.edit',
  'reservation.override',
  'guest.view',
  'guest.sensitive.view',
  'guest.export',
  'guest.anonymize',
  'guest.merge',
  'voucher.sell',
  'voucher.redeem',
  'voucher.extend',
  'voucher.cancel',
  'voucher.refund',
  /** Übernahme bestehender Gutscheine mit Originalcode (MIG-005) */
  'voucher.import',
  'deposit.manage',
  'deposit.refund',
  'product.edit',
  'price.edit',
  'product.soldout.toggle',
  'table.layout.edit',
  'kds.operate',
  'stock.view',
  'stock.count',
  'stock.adjust',
  'stock.purchase',
  'production.manage',
  'event.manage',
  'timeclock.self',
  'timeclock.manage',
  'user.manage',
  'role.manage',
  'device.manage',
  'settings.edit',
  'audit.view',
  'offline.extended',
  'tenant.manage',
] as const;

export type PermissionKey = (typeof PERMISSIONS)[number];

const PERMISSION_SET: ReadonlySet<string> = new Set(PERMISSIONS);

export function isPermissionKey(value: string): value is PermissionKey {
  return PERMISSION_SET.has(value);
}

/** Plattform-Permissions gelten nie innerhalb eines Mandanten. */
export const PLATFORM_PERMISSIONS: readonly PermissionKey[] = ['tenant.manage'];

/**
 * Einschränkungen je Permission (PERM-004). Werte in Basispunkten bzw. Cent bzw. Minuten.
 */
export interface PermissionConstraints {
  /** maximaler Rabatt in Basispunkten (order.discount) */
  maxDiscountBp?: number;
  /** maximaler Erstattungsbetrag in Cent (payment.refund, voucher.refund) */
  maxAmountCents?: number;
  /** nur eigene Datensätze (z. B. eigene Bestellungen) */
  ownOnly?: boolean;
  /** Frist in Minuten nach einem Ereignis (z. B. Storno nach Senden) */
  withinMinutes?: number;
  /** nur Belege des eigenen Geschäftstags */
  currentBusinessDayOnly?: boolean;
  /** nur Gäste der aktuellen eigenen Reservierung/Bestellung */
  currentContextOnly?: boolean;
}

export const CONSTRAINT_KEYS = [
  'maxDiscountBp',
  'maxAmountCents',
  'ownOnly',
  'withinMinutes',
  'currentBusinessDayOnly',
  'currentContextOnly',
] as const satisfies readonly (keyof PermissionConstraints)[];
