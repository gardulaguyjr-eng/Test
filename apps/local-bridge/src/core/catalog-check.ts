import {
  checkAvailability,
  resolvePrice,
  validateModifierSelection,
  type Command,
  type LocationState,
  type ModifierGroupDef,
  type ModifierSnapshot,
  type PriceListDef,
} from '@boho/domain';
import type { MasterDataSnapshot } from '@boho/validation';

export type CatalogErrorCode = 'UNKNOWN_TABLE' | 'TABLE_INACTIVE' | 'UNKNOWN_PRODUCT' | 'PRODUCT_UNAVAILABLE' | 'SNAPSHOT_MISMATCH' | 'PRICE_MISMATCH' | 'MODIFIER_INVALID';
export interface CatalogError {
  code: CatalogErrorCode;
  details?: Record<string, unknown>;
}

type Product = MasterDataSnapshot['products'][number];

/** Vorbereitete Nachschlagetabellen eines Stammdatenstands */
export class Catalog {
  readonly products = new Map<string, Product>();
  readonly groups = new Map<string, ModifierGroupDef>();
  readonly tables = new Map<string, MasterDataSnapshot['tables'][number]>();
  readonly priceLists: PriceListDef[];

  constructor(readonly md: MasterDataSnapshot) {
    for (const p of md.products) this.products.set(p.id, p);
    for (const g of md.modifierGroups) this.groups.set(g.id, g);
    for (const t of md.tables) this.tables.set(t.id, t);
    this.priceLists = md.priceLists;
  }
}

/**
 * Prüft einen Befehl gegen die Stammdaten der Bridge, bevor die Domäne ihn anwendet (K-31):
 * Tische existieren und sind aktiv; Artikel existieren, sind verfügbar (inkl. „ausverkauft“) und der
 * vom Gerät mitgeschickte Snapshot (Preis, Preisliste, Steuerklasse, Station, Modifier-Aufpreise)
 * stimmt mit dem Katalog zum Zeitpunkt `at` überein. Offene Artikel und manuelle Preise prüft die
 * Domäne über das Recht `order.price.override`.
 */
export function checkCommand(cmd: Command, catalog: Catalog, state: LocationState, soldOut: ReadonlyMap<string, boolean>, at: Date): CatalogError | null {
  const tz = catalog.md.timeZone;
  const tableOk = (ids: readonly string[]): CatalogError | null => {
    for (const id of ids) {
      const t = catalog.tables.get(id);
      if (!t) return { code: 'UNKNOWN_TABLE', details: { tableId: id } };
      if (!t.active) return { code: 'TABLE_INACTIVE', details: { tableId: id } };
    }
    return null;
  };
  const available = (p: Product): CatalogError | null => {
    const r = checkAvailability({ active: p.active, soldOut: soldOut.get(p.id) ?? p.soldOut, windows: p.windows, validFrom: p.validFrom, validTo: p.validTo }, at, tz);
    return r.available ? null : { code: 'PRODUCT_UNAVAILABLE', details: { productId: p.id, reason: r.reason } };
  };
  const modifiersOk = (p: Product, mods: readonly ModifierSnapshot[]): CatalogError | null => {
    const groups = p.modifierGroupIds.map((id) => catalog.groups.get(id)).filter((g): g is ModifierGroupDef => g !== undefined);
    for (const m of mods) {
      const g = groups.find((x) => x.id === m.groupId);
      const o = g?.options.find((x) => x.id === m.optionId);
      if (!g || !o) return { code: 'MODIFIER_INVALID', details: { optionId: m.optionId } };
      if (o.priceDeltaCents !== m.priceDeltaCents) return { code: 'PRICE_MISMATCH', details: { optionId: m.optionId, expected: o.priceDeltaCents } };
    }
    const issues = validateModifierSelection(groups, mods.map((m) => ({ groupId: m.groupId, optionId: m.optionId, quantity: m.quantity })));
    return issues.length > 0 ? { code: 'MODIFIER_INVALID', details: { issues } } : null;
  };

  switch (cmd.type) {
    case 'order.open':
      return tableOk(cmd.tableIds);
    case 'order.move':
      return tableOk(cmd.toTableIds);
    case 'table.setStatus':
      return catalog.tables.has(cmd.tableId) ? null : { code: 'UNKNOWN_TABLE', details: { tableId: cmd.tableId } };
    case 'order.updateLine': {
      if (!cmd.changes.modifiers) return null;
      const line = state.orders[cmd.orderId]?.lines.find((l) => l.lineId === cmd.lineId);
      const p = line?.product.productId ? catalog.products.get(line.product.productId) : undefined;
      return p ? modifiersOk(p, cmd.changes.modifiers) : null; // unbekannte Position: Domäne lehnt ab
    }
    case 'order.addLine': {
      const order = state.orders[cmd.orderId];
      if (!order) return null; // Domäne meldet ORDER_NOT_FOUND
      const s = cmd.line.product;
      // auch offene Artikel brauchen eine Katalogvorlage, damit Steuerklasse und Station feststehen
      if (s.productId === null) return { code: 'SNAPSHOT_MISMATCH', details: { field: 'productId' } };
      const p = catalog.products.get(s.productId);
      if (!p) return { code: 'UNKNOWN_PRODUCT', details: { productId: s.productId } };
      const unavailable = available(p);
      if (unavailable) return unavailable;
      if (s.taxClassId !== p.taxClassId || s.stationId !== p.stationId || s.openItem !== (p.kind === 'OPEN') || (s.variantId !== null && !p.variantIds.includes(s.variantId))) {
        return { code: 'SNAPSHOT_MISMATCH', details: { productId: p.id } };
      }
      const modErr = modifiersOk(p, cmd.line.modifiers);
      if (modErr) return modErr;
      for (const c of cmd.line.components ?? []) {
        const cp = catalog.products.get(c.product.productId);
        if (!cp) return { code: 'UNKNOWN_PRODUCT', details: { productId: c.product.productId } };
        const err = available(cp) ?? (c.product.taxClassId !== cp.taxClassId || c.product.stationId !== cp.stationId ? { code: 'SNAPSHOT_MISMATCH' as const, details: { productId: cp.id } } : null) ?? modifiersOk(cp, c.modifiers);
        if (err) return err;
      }
      if (p.kind === 'MENU' && !cmd.line.components) return { code: 'SNAPSHOT_MISMATCH', details: { productId: p.id, field: 'components' } };
      // Gutscheinartikel (Modul 3.6b): Kennzeichen wie im Katalog; frei wählbarer Wert in der Spanne der Einstellung
      if (!!s.voucher !== p.voucher) return { code: 'SNAPSHOT_MISMATCH', details: { productId: p.id, field: 'voucher' } };
      if (p.voucher && s.openItem && !s.manualPrice) {
        const range = catalog.md.finance?.voucher;
        if (!range || s.unitPriceCents < range.openMinCents || s.unitPriceCents > range.openMaxCents) return { code: 'PRICE_MISMATCH', details: { productId: p.id, min: range?.openMinCents ?? null, max: range?.openMaxCents ?? null } };
      }
      if (s.openItem || s.manualPrice) return null; // Preis frei, Recht prüft die Domäne
      const areaId = order.tableIds.length > 0 ? (catalog.tables.get(order.tableIds[0]!)?.areaId ?? null) : null;
      const price = resolvePrice(catalog.priceLists, { productId: p.id, variantId: s.variantId, areaId, saleContext: order.serviceType === 'TAKEAWAY' ? 'TAKEAWAY' : 'DINE_IN', at, timeZone: tz });
      if (!price) return { code: 'PRODUCT_UNAVAILABLE', details: { productId: p.id, reason: 'NO_PRICE' } };
      if (price.priceCents !== s.unitPriceCents || price.priceListId !== s.priceListId) {
        return { code: 'PRICE_MISMATCH', details: { productId: p.id, expected: price.priceCents, priceListId: price.priceListId } };
      }
      return null;
    }
    default:
      return null;
  }
}
