import { createHash } from 'node:crypto';
import { canonicalJson, type Tx } from '@boho/database';
import type { MasterDataSnapshot } from '@boho/validation';

type Locale = 'fr' | 'de' | 'en';
type I18n = Partial<Record<string, string>>;
type Content = Omit<MasterDataSnapshot, 'version' | 'generatedAt'>;

const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const pick = (t: unknown, locale: Locale): string => {
  const v = (t ?? {}) as I18n;
  return v[locale] ?? v.fr ?? Object.values(v).find((x): x is string => typeof x === 'string') ?? '';
};
/** vollständiger Übersetzungssatz fr/de/en; fehlende Sprachen fallen auf fr bzw. die erste vorhandene zurück (I18N-005) */
const i18n = (t: unknown) => {
  const v = (t ?? {}) as I18n;
  const any = v.fr ?? v.de ?? v.en ?? Object.values(v).find((x): x is string => typeof x === 'string') ?? '?';
  return { fr: v.fr || any, de: v.de || any, en: v.en || any };
};
const asLocale = (l: string | null | undefined): Locale | null => (l === 'fr' || l === 'de' || l === 'en' ? l : null);
const windowsOrNull = (w: unknown) => (Array.isArray(w) && w.length > 0 ? (w as MasterDataSnapshot['products'][number]['windows']) : null);
/** jüngste gültige Einstellung (Standort vor Mandant), sonst Standardwert (GEN-004) */
async function settingValue<T>(tx: Tx, key: string, locationId: string, fallback: T): Promise<T> {
  const now = new Date();
  for (const loc of [locationId, null]) {
    const row = await tx.setting.findFirst({ where: { key, locationId: loc, validFrom: { lte: now } }, orderBy: [{ validFrom: 'desc' }, { createdAt: 'desc' }] });
    if (row) return row.value as T;
  }
  return fallback;
}

type Finance = NonNullable<MasterDataSnapshot['finance']>;

/**
 * Kasseneinstellungen (Modul 3.4). Fehlen Aussteller oder einer der drei aktiven Nummernkreise,
 * entfällt der Abschnitt; die Bridge lehnt Kassenbefehle dann ab (FINANCE_NOT_CONFIGURED).
 */
async function buildFinance(tx: Tx, locationId: string, businessDayStart: string): Promise<Finance | undefined> {
  const issuer = await settingValue<Finance['issuer'] | null>(tx, 'finance.issuer', locationId, null);
  const seqs = await tx.numberSequence.findMany({ where: { locationId, archivedAt: null } });
  const seq = (t: 'RECEIPT' | 'INVOICE' | 'CREDIT_NOTE') => seqs.find((s) => s.type === t);
  const r = seq('RECEIPT'), i = seq('INVOICE'), c = seq('CREDIT_NOTE');
  if (!issuer || !r || !i || !c) return undefined;
  const [rates, registers, taxRounding, tableAfterClose, receiptLocale, trainingDeviceIds, voucherRange, invoiceRules, customers] = await Promise.all([
    tx.taxRate.findMany({ where: { archivedAt: null, taxClass: { archivedAt: null } }, orderBy: [{ taxClassId: 'asc' }, { saleContext: 'asc' }, { validFrom: 'asc' }] }),
    tx.cashRegister.findMany({ where: { locationId, archivedAt: null }, orderBy: { id: 'asc' } }),
    settingValue<Finance['taxRounding']>(tx, 'finance.taxRounding', locationId, 'PER_RATE'),
    settingValue<Finance['tableAfterClose']>(tx, 'finance.tableAfterClose', locationId, 'CLEANING'),
    settingValue<Finance['receiptLocale']>(tx, 'finance.receiptLocale', locationId, 'fr'),
    settingValue<string[]>(tx, 'finance.trainingDeviceIds', locationId, []),
    settingValue<{ minCents: number; maxCents: number }>(tx, 'voucher.openRange', locationId, { minCents: 1_000, maxCents: 50_000 }),
    settingValue<NonNullable<Finance['invoiceRules']>>(tx, 'finance.invoiceRules', locationId, { issuer: ['name', 'address', 'vatNumber'], customer: ['name', 'address'] }),
    // aktive Firmenkunden für die Auswahl an der Kasse (GST-008); ohne E-Mail und Notiz
    tx.businessCustomer.findMany({ where: { archivedAt: null }, orderBy: [{ name: 'asc' }, { id: 'asc' }], take: 5_000, select: { id: true, name: true, addressLines: true, vatNumber: true, extra: true, locale: true } }),
  ]);
  return {
    taxRates: rates.map((t) => ({ taxClassId: t.taxClassId, saleContext: t.saleContext, rateBp: t.rateBp, validFrom: isoDate(t.validFrom)!, validTo: isoDate(t.validTo) })),
    taxRounding,
    issuer,
    sequences: { RECEIPT: { sequenceId: r.id, prefix: r.prefix }, INVOICE: { sequenceId: i.id, prefix: i.prefix }, CREDIT_NOTE: { sequenceId: c.id, prefix: c.prefix } },
    registers: registers.map((g) => ({ id: g.id, name: g.name, deviceIds: [...g.deviceIds].sort(), receiptPrinterId: g.receiptPrinterId, drawerPrinterId: g.drawerPrinterId, terminalId: g.terminalId })),
    trainingDeviceIds: [...trainingDeviceIds].sort(),
    tableAfterClose,
    businessDayStart,
    receiptLocale,
    voucher: { openMinCents: voucherRange.minCents, openMaxCents: voucherRange.maxCents },
    invoiceRules,
    customers: customers.map((c) => ({
      id: c.id, name: c.name, addressLines: c.addressLines, vatNumber: c.vatNumber,
      extra: c.extra && typeof c.extra === 'object' && !Array.isArray(c.extra) ? Object.fromEntries(Object.entries(c.extra).filter((e): e is [string, string] => typeof e[1] === 'string')) : {},
      locale: c.locale === 'fr' || c.locale === 'de' || c.locale === 'en' ? c.locale : null,
    })),
  };
}

const KIND = { SIMPLE: 'SIMPLE', OPEN_ITEM: 'OPEN', MENU: 'MENU' } as const;

/**
 * Baut den Stammdaten-Schnappschuss eines Standorts für die Local Bridge (OFF-007, PERM-007,
 * AUTH-014) aus der Datenbank. Läuft in der Mandanten-Transaktion (RLS). Archivierte Datensätze
 * fehlen; die Bridge lehnt Befehle mit ihnen ab, bereits erfasste Positionen behalten ihren
 * Snapshot (OFF-020).
 */
export async function buildMasterDataContent(tx: Tx, tenantId: string, locationId: string): Promise<Content | null> {
  const location = await tx.location.findFirst({ where: { id: locationId, archivedAt: null } });
  if (!location) return null;
  const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { defaultLocale: true } });
  const defaultLocale = asLocale(tenant.defaultLocale) ?? 'fr';

  const [tables, courses, products, groups, priceLists, availability, stations, printers, employees, devices, categories, areas] = await Promise.all([
    tx.diningTable.findMany({ where: { locationId, archivedAt: null }, orderBy: { name: 'asc' } }),
    tx.course.findMany({ where: { archivedAt: null }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }),
    tx.product.findMany({
      where: { archivedAt: null },
      orderBy: { id: 'asc' },
      include: { variants: { where: { archivedAt: null }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], select: { id: true, name: true, sortOrder: true } }, modifierGroups: { orderBy: { sortOrder: 'asc' }, select: { groupId: true } } },
    }),
    tx.modifierGroup.findMany({ where: { archivedAt: null }, orderBy: { id: 'asc' }, include: { options: { where: { archivedAt: null }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } } }),
    tx.priceList.findMany({ where: { archivedAt: null }, orderBy: { id: 'asc' }, include: { items: { orderBy: [{ productId: 'asc' }, { variantId: 'asc' }] } } }),
    tx.productAvailability.findMany({ where: { locationId } }),
    tx.productionStation.findMany({ where: { archivedAt: null }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], include: { routes: { where: { printer: { locationId } }, orderBy: { id: 'asc' } } } }),
    tx.printer.findMany({ where: { locationId, archivedAt: null }, orderBy: { id: 'asc' } }),
    tx.employee.findMany({
      where: { active: true, archivedAt: null },
      orderBy: { id: 'asc' },
      include: {
        roleAssignments: {
          where: { OR: [{ locationId: null }, { locationId }], role: { archivedAt: null } },
          include: { role: { include: { permissions: { orderBy: { permissionKey: 'asc' } } } } },
        },
      },
    }),
    tx.device.findMany({ where: { locationId }, orderBy: { id: 'asc' } }),
    tx.category.findMany({ where: { archivedAt: null }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }),
    tx.area.findMany({ where: { locationId, archivedAt: null }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }),
  ]);

  const groupIds = new Set(groups.map((g) => g.id));
  const productIds = new Set(products.map((p) => p.id));
  const soldOut = new Map(availability.map((a) => [a.productId, a]));
  const locationAreaIds = new Set(tables.map((t) => t.areaId));
  const finance = await buildFinance(tx, locationId, location.businessDayCutoff);

  return {
    schemaVersion: 1,
    tenantId,
    locationId,
    timeZone: location.timezone,
    defaultLocale,
    tables: tables.map((t) => ({ id: t.id, name: t.name, areaId: t.areaId, seats: t.seatsMax, active: t.active })),
    courses: courses.map((c) => ({ id: c.id, name: c.name as MasterDataSnapshot['courses'][number]['name'], sortOrder: c.sortOrder })),
    products: products.map((p) => {
      const a = soldOut.get(p.id);
      return {
        id: p.id,
        kind: KIND[p.type],
        name: pick(p.name, defaultLocale),
        kitchenName: p.kitchenName,
        taxClassId: p.taxClassId,
        stationId: p.productionStationId,
        allergenKeys: p.allergenKeys,
        active: p.active,
        soldOut: a?.soldOut ?? false,
        soldOutChangedAt: a ? a.updatedAt.toISOString() : null,
        windows: windowsOrNull(p.availabilityWindows),
        validFrom: isoDate(p.availableFrom),
        validTo: isoDate(p.availableTo),
        variantIds: p.variants.map((v) => v.id),
        modifierGroupIds: p.modifierGroups.map((g) => g.groupId).filter((id) => groupIds.has(id)),
        voucher: p.voucher,
      };
    }),
    modifierGroups: groups.map((g) => ({
      id: g.id,
      minSelect: g.minSelect,
      maxSelect: g.maxSelect,
      options: g.options.map((o) => ({ id: o.id, priceDeltaCents: o.priceDeltaCents, maxQuantity: o.maxQuantity })),
    })),
    priceLists: priceLists
      // Bereichspreislisten anderer Standorte sind hier wirkungslos und werden weggelassen
      .filter((l) => l.areaIds.length === 0 || l.areaIds.some((id) => locationAreaIds.has(id)))
      .map((l) => ({
        id: l.id,
        areaIds: l.areaIds.length === 0 ? null : l.areaIds,
        saleContext: l.saleContext,
        windows: windowsOrNull(l.windows),
        validFrom: isoDate(l.validFrom),
        validTo: isoDate(l.validTo),
        priority: l.priority,
        prices: l.items.filter((i) => productIds.has(i.productId)).map((i) => ({ productId: i.productId, variantId: i.variantId, priceCents: i.priceCents })),
      })),
    stations: stations.map((s) => ({
      id: s.id,
      name: s.name as MasterDataSnapshot['stations'][number]['name'],
      output: s.output,
      ticketMode: s.ticketMode,
      locale: asLocale(s.locale),
      routes: s.routes.map((r) => ({ printerId: r.printerId, areaId: r.areaId })),
    })),
    printers: printers.map((p) => ({
      id: p.id,
      name: p.name,
      host: p.host,
      port: p.port,
      codePage: p.codePage as MasterDataSnapshot['printers'][number]['codePage'],
      paperWidthMm: p.paperWidthMm === 58 ? 58 : 80,
      fallbackPrinterId: p.fallbackPrinterId,
      statusQuery: p.statusQuery,
      active: p.active,
    })),
    staff: employees
      .map((e) => {
        const seen = new Set<string>();
        const grants = e.roleAssignments.flatMap((ra) =>
          ra.role.permissions
            .filter((rp) => {
              const k = `${rp.permissionKey}|${JSON.stringify(rp.constraints ?? null)}`;
              if (seen.has(k)) return false;
              seen.add(k);
              return true;
            })
            .map((rp) => ({ key: rp.permissionKey, constraints: (rp.constraints ?? null) as MasterDataSnapshot['staff'][number]['grants'][number]['constraints'] })),
        );
        return { employeeId: e.id, displayName: e.displayName, pinHash: e.pinHash, grants };
      })
      // nur Mitarbeiter mit Rechten an diesem Standort (Datenminimierung, PRV-…)
      .filter((s) => s.grants.length > 0),
    devices: devices.map((d) => ({ id: d.id, type: d.type, publicKeyPem: d.publicKeyPem, active: d.status === 'ACTIVE' })),
    display: {
      categories: categories.map((c) => ({ id: c.id, parentId: c.parentId, name: i18n(c.name), sortOrder: c.sortOrder, color: c.color })),
      areas: areas.map((a) => ({ id: a.id, name: i18n(a.name), sortOrder: a.sortOrder, planWidth: a.planWidth, planHeight: a.planHeight })),
      tables: tables.map((t) => ({ id: t.id, shape: t.shape, x: t.x, y: t.y, width: t.width, height: t.height, rotation: t.rotation })),
      products: products.map((p) => ({ id: p.id, categoryId: p.categoryId, name: i18n(p.name), sortOrder: p.sortOrder, defaultCourseId: p.defaultCourseId })),
      variants: products.flatMap((p) => p.variants.map((v) => ({ id: v.id, productId: p.id, name: i18n(v.name), sortOrder: v.sortOrder }))),
      modifierGroups: groups.map((g) => ({ id: g.id, name: i18n(g.name) })),
      modifierOptions: groups.flatMap((g) => g.options.map((o) => ({ id: o.id, groupId: g.id, name: i18n(o.name), kitchenName: o.kitchenName }))),
    },
    ...(finance ? { finance } : {}),
  };
}

/** Inhalts-Hash ohne Version und Zeitstempel: gleiche Stammdaten ⇒ gleicher Hash ⇒ keine neue Version. */
export function contentHash(content: Content): string {
  return createHash('sha256').update(canonicalJson(content)).digest('hex');
}
