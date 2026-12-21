import {
  checkAvailability,
  resolvePrice,
  validateModifierSelection,
  type ModifierIssue,
  type ModifierSelection,
  type NewLine,
  type Order,
  type ResolvedPrice,
  type UnavailableReason,
} from '@boho/domain';
import type { PosCatalog } from './bridge-client.js';

type Locale = 'fr' | 'de' | 'en';
type Product = PosCatalog['products'][number];
export interface NamedOption {
  id: string;
  /** Anzeige in der Sprache der Oberfläche */
  name: string;
  /** Beleg (Standardsprache des Mandanten) */
  receiptName: string;
  kitchenName: string;
  priceDeltaCents: number;
  maxQuantity: number;
}
export interface NamedGroup {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  options: NamedOption[];
}
export interface CategoryNode {
  id: string;
  name: string;
  color: string | null;
  productIds: string[];
}

/**
 * Sicht der Kasse auf den Katalog (Modul 2.10): Anzeigenamen in der Sprache der Oberfläche,
 * Kategorien, Preise und Verfügbarkeit mit derselben Domänenlogik wie die Bridge (ARC-011), damit
 * Vorschau und spätere Prüfung übereinstimmen. Bon- und Belegtexte bleiben in der Standardsprache
 * des Mandanten (Snapshot `name`/`kitchenName`).
 */
export class CatalogView {
  readonly products = new Map<string, Product>();
  private readonly displayNames = new Map<string, Record<Locale, string>>();
  private readonly tableArea = new Map<string, string | null>();

  constructor(
    readonly catalog: PosCatalog,
    readonly locale: Locale,
  ) {
    for (const p of catalog.products) this.products.set(p.id, p);
    for (const d of [...(catalog.display?.products ?? []), ...(catalog.display?.variants ?? []), ...(catalog.display?.modifierGroups ?? []), ...(catalog.display?.modifierOptions ?? []), ...(catalog.display?.areas ?? []), ...(catalog.display?.categories ?? [])]) {
      this.displayNames.set(d.id, d.name);
    }
    for (const t of catalog.tables) this.tableArea.set(t.id, t.areaId);
  }

  private label(id: string, fallback: string): string {
    return this.displayNames.get(id)?.[this.locale] ?? fallback;
  }
  productName(id: string): string {
    return this.label(id, this.products.get(id)?.name ?? '?');
  }
  /** Anzeigename einer Modifier-Option; Rückfall auf den Namen im Positions-Snapshot */
  optionName(id: string, fallback: string): string {
    return this.label(id, fallback);
  }
  areaName(id: string | null): string {
    return id ? this.label(id, '') : '';
  }
  courseName(id: string | null): string {
    const c = id ? this.catalog.courses.find((x) => x.id === id) : undefined;
    return c ? c.name[this.locale] : '';
  }
  variants(productId: string): { id: string; name: string }[] {
    const p = this.products.get(productId);
    if (!p) return [];
    const names = new Map((this.catalog.display?.variants ?? []).map((v) => [v.id, v]));
    return p.variantIds.map((id) => ({ id, name: names.get(id)?.name[this.locale] ?? id.slice(0, 8), sort: names.get(id)?.sortOrder ?? 0 })).sort((a, b) => a.sort - b.sort).map(({ id, name }) => ({ id, name }));
  }

  /** Kategorien mit verkaufbaren Artikeln in Anzeigereihenfolge; Menüs und offene Artikel folgen (K-31, K-39) */
  categories(): CategoryNode[] {
    const d = this.catalog.display;
    const sortOf = new Map((d?.products ?? []).map((p) => [p.id, p]));
    const sellable = this.catalog.products.filter((p) => p.active && p.kind === 'SIMPLE');
    if (!d) return [{ id: 'all', name: '', color: null, productIds: sellable.map((p) => p.id) }];
    return [...d.categories]
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
      .map((c) => ({
        id: c.id,
        name: c.name[this.locale],
        color: c.color,
        productIds: sellable
          .filter((p) => sortOf.get(p.id)?.categoryId === c.id)
          .sort((a, b) => (sortOf.get(a.id)?.sortOrder ?? 0) - (sortOf.get(b.id)?.sortOrder ?? 0) || this.productName(a.id).localeCompare(this.productName(b.id)))
          .map((p) => p.id),
      }))
      .filter((c) => c.productIds.length > 0);
  }

  defaultCourse(productId: string): string | null {
    return this.catalog.display?.products.find((p) => p.id === productId)?.defaultCourseId ?? null;
  }

  availability(productId: string, soldOut: Readonly<Record<string, boolean>>, at: Date): { available: boolean; reason?: UnavailableReason } {
    const p = this.products.get(productId);
    if (!p) return { available: false, reason: 'INACTIVE' };
    return checkAvailability({ active: p.active, soldOut: soldOut[p.id] ?? p.soldOut, windows: p.windows, validFrom: p.validFrom, validTo: p.validTo }, at, this.catalog.timeZone);
  }

  /** Preis wie auf der Bridge: Bereich des ersten Tisches, Verkaufsart, Zeitpunkt (CAT-009, CAT-010) */
  price(productId: string, variantId: string | null, order: Pick<Order, 'tableIds' | 'serviceType'>, at: Date): ResolvedPrice | null {
    const areaId = order.tableIds.length > 0 ? (this.tableArea.get(order.tableIds[0]!) ?? null) : null;
    return resolvePrice(this.catalog.priceLists, { productId, variantId, areaId, saleContext: order.serviceType === 'TAKEAWAY' ? 'TAKEAWAY' : 'DINE_IN', at, timeZone: this.catalog.timeZone });
  }

  groups(productId: string): NamedGroup[] {
    const p = this.products.get(productId);
    if (!p) return [];
    const optionInfo = new Map((this.catalog.display?.modifierOptions ?? []).map((o) => [o.id, o]));
    return p.modifierGroupIds
      .map((gid) => this.catalog.modifierGroups.find((g) => g.id === gid))
      .filter((g): g is PosCatalog['modifierGroups'][number] => g !== undefined)
      .map((g) => ({
        id: g.id,
        name: this.label(g.id, ''),
        minSelect: g.minSelect,
        maxSelect: g.maxSelect,
        options: g.options.map((o) => {
          const info = optionInfo.get(o.id);
          const receipt = info?.name[this.catalog.defaultLocale] ?? o.id.slice(0, 8);
          return { id: o.id, name: this.label(o.id, receipt), receiptName: receipt, kitchenName: info?.kitchenName ?? receipt, priceDeltaCents: o.priceDeltaCents, maxQuantity: o.maxQuantity };
        }),
      }));
  }

  validateModifiers(productId: string, selections: readonly ModifierSelection[]): ModifierIssue[] {
    return validateModifierSelection(this.groups(productId), selections);
  }

  /**
   * Baut eine neue Position mit Snapshot (OFF-020). Liefert einen Fehlercode, wenn der Artikel nicht
   * verkaufbar ist; die Bridge prüft denselben Snapshot erneut (K-31).
   */
  buildLine(input: {
    lineId: string;
    productId: string;
    variantId: string | null;
    quantity: number;
    selections: readonly ModifierSelection[];
    courseId: string | null;
    order: Pick<Order, 'tableIds' | 'serviceType'>;
    soldOut: Readonly<Record<string, boolean>>;
    at: Date;
  }): { ok: true; line: NewLine } | { ok: false; code: 'UNKNOWN_PRODUCT' | 'PRODUCT_UNAVAILABLE' | 'NO_PRICE' | 'MODIFIER_INVALID' | 'OPEN_ITEM'; details?: unknown } {
    const p = this.products.get(input.productId);
    if (!p) return { ok: false, code: 'UNKNOWN_PRODUCT' };
    // offene Artikel brauchen eine Preiseingabe mit Recht (CAT-014): eigener Dialog folgt (K-39)
    if (p.kind === 'OPEN') return { ok: false, code: 'OPEN_ITEM' };
    const avail = this.availability(p.id, input.soldOut, input.at);
    if (!avail.available) return { ok: false, code: 'PRODUCT_UNAVAILABLE', details: { reason: avail.reason } };
    const issues = this.validateModifiers(p.id, input.selections);
    if (issues.length > 0) return { ok: false, code: 'MODIFIER_INVALID', details: issues };
    const price = this.price(p.id, input.variantId, input.order, input.at);
    if (!price) return { ok: false, code: 'NO_PRICE' };
    const groups = this.groups(p.id);
    return {
      ok: true,
      line: {
        lineId: input.lineId,
        product: {
          productId: p.id,
          variantId: input.variantId,
          sku: null,
          name: p.name,
          kitchenName: p.kitchenName,
          taxClassId: p.taxClassId,
          stationId: p.stationId,
          allergenKeys: [...p.allergenKeys],
          unitPriceCents: price.priceCents,
          priceListId: price.priceListId,
          openItem: false,
          manualPrice: false,
          // Gutscheinartikel (Modul 3.6b): Kennzeichen aus dem Katalog; die Bridge prüft es
          ...(p.voucher ? { voucher: true } : {}),
        },
        quantity: input.quantity,
        modifiers: input.selections.map((s) => {
          const o = groups.find((g) => g.id === s.groupId)!.options.find((x) => x.id === s.optionId)!;
          return { optionId: o.id, groupId: s.groupId, name: o.receiptName, kitchenName: o.kitchenName, priceDeltaCents: o.priceDeltaCents, quantity: s.quantity ?? 1, allergenKeys: [] };
        }),
        note: null,
        kitchenNote: null,
        seat: null,
        courseId: input.courseId ?? this.defaultCourse(p.id),
        hold: false,
        components: null,
      },
    };
  }
}
