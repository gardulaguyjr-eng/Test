import { Inject, Injectable } from '@nestjs/common';
import { Prisma, type Tx } from '@boho/database';
import { ApiError, conflict, notFound } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { actorId, archiveData, assertActive, assertVersion, fromDbDate, mapUnique, missingTranslations, toDbDate, type I18n } from './util.js';

type Window = { days: number[]; from: string; to: string };
type MenuPriceRule = { kind: 'FIXED'; priceCents: number } | { kind: 'SUM_OF_COMPONENTS'; adjustmentCents: number };
interface SlotInput {
  id?: string;
  name: I18n;
  courseId: string | null;
  minSelect: number;
  maxSelect: number;
  sortOrder: number;
  options: { productId: string; surchargeCents: number }[];
}
interface MenuInput {
  priceRule: MenuPriceRule;
  taxSplit: 'PROPORTIONAL_REFERENCE_PRICE' | 'MENU_TAX_CLASS';
  slots: SlotInput[];
}
interface VariantInput {
  id?: string;
  name: I18n;
  sku: string;
  sortOrder: number;
}
export interface ProductFields {
  categoryId: string;
  name: I18n;
  description: Partial<I18n> | null;
  kitchenName: string;
  sku: string;
  barcode: string | null;
  taxClassId: string;
  defaultCourseId: string | null;
  productionStationId: string | null;
  imageFileId: string | null;
  allergenKeys: string[];
  labelKeys: string[];
  costPriceCents: number | null;
  availability: { windows: Window[]; validFrom: string | null; validTo: string | null };
  active: boolean;
  sortOrder: number;
  modifierGroupIds: string[];
  variants: VariantInput[];
  menu: MenuInput | null;
  /** Gutscheinartikel (Modul 3.6b) */
  voucher: boolean;
}

const include = {
  variants: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
  modifierGroups: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
  menuSlots: { where: { archivedAt: null }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], include: { options: { orderBy: { createdAt: 'asc' } } } },
} satisfies Prisma.ProductInclude;
type ProductRow = Prisma.ProductGetPayload<{ include: typeof include }>;

function toDto(p: ProductRow) {
  return {
    id: p.id,
    type: p.type,
    categoryId: p.categoryId,
    name: p.name as I18n,
    description: (p.description ?? null) as Partial<I18n> | null,
    kitchenName: p.kitchenName,
    sku: p.sku,
    barcode: p.barcode,
    taxClassId: p.taxClassId,
    defaultCourseId: p.defaultCourseId,
    productionStationId: p.productionStationId,
    imageFileId: p.imageFileId,
    allergenKeys: p.allergenKeys as never,
    labelKeys: p.labelKeys,
    costPriceCents: p.costPriceCents,
    availability: { windows: p.availabilityWindows as Window[], validFrom: fromDbDate(p.availableFrom), validTo: fromDbDate(p.availableTo) },
    active: p.active,
    sortOrder: p.sortOrder,
    modifierGroupIds: p.modifierGroups.map((m) => m.groupId),
    variants: p.variants.map((v) => ({ id: v.id, name: v.name as I18n, sku: v.sku, sortOrder: v.sortOrder, archived: v.archivedAt !== null })),
    menu:
      p.type === 'MENU' && p.menuPriceRule
        ? {
            priceRule: p.menuPriceRule as MenuPriceRule,
            taxSplit: p.menuTaxSplit ?? 'PROPORTIONAL_REFERENCE_PRICE',
            slots: p.menuSlots.map((s) => ({
              id: s.id, name: s.name as I18n, courseId: s.courseId, minSelect: s.minSelect, maxSelect: s.maxSelect, sortOrder: s.sortOrder,
              options: s.options.map((o) => ({ productId: o.productId, surchargeCents: o.surchargeCents })),
            })),
          }
        : null,
    voucher: p.voucher,
    missingTranslations: [
      ...missingTranslations('name', p.name),
      // Beschreibung ist optional; ist sie in einer Sprache gepflegt, fehlen die übrigen (I18N-005)
      ...(hasAnyText(p.description) ? missingTranslations('description', p.description) : []),
    ],
    archived: p.archivedAt !== null,
    version: p.version,
  };
}

const UNIQUE_CODES = { barcode: 'CATALOG_BARCODE_TAKEN', sku: 'CATALOG_SKU_TAKEN' } as const;
const hasAnyText = (v: unknown) => !!v && typeof v === 'object' && Object.values(v as Record<string, unknown>).some((x) => typeof x === 'string' && x.trim() !== '');

/** Artikel, Varianten, Modifier-Zuordnung und Menüs (CAT-002, CAT-003, CAT-005…008, CAT-011, CAT-013, CAT-018). */
@Injectable()
export class ProductsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async load(tx: Tx, id: string) {
    return toDto(await tx.product.findUniqueOrThrow({ where: { id }, include }));
  }

  /** Artikel nach SKU in einer bestehenden Transaktion (Import, Export). */
  async findBySkusTx(tx: Tx, skus: string[]) {
    const rows = await tx.product.findMany({ where: { sku: { in: skus } }, include });
    return new Map(rows.map((r) => [r.sku, { ...toDto(r), type: r.type }]));
  }

  /** Alle Artikel in einer bestehenden Transaktion (Export). */
  async allTx(tx: Tx) {
    const rows = await tx.product.findMany({ where: { archivedAt: null }, include, orderBy: [{ sortOrder: 'asc' }, { sku: 'asc' }] });
    return rows.map((r) => ({ ...toDto(r), type: r.type }));
  }

  list(tenantId: string, q: { categoryId?: string; q?: string; includeArchived: 'true' | 'false' }) {
    return this.db.tenant(tenantId, async (tx) => {
      const where: Prisma.ProductWhereInput = {
        ...(q.includeArchived === 'true' ? {} : { archivedAt: null }),
        ...(q.categoryId ? { categoryId: q.categoryId } : {}),
        ...(q.q
          ? {
              OR: [
                { sku: { contains: q.q, mode: 'insensitive' } },
                { kitchenName: { contains: q.q, mode: 'insensitive' } },
                { barcode: q.q },
                ...(['fr', 'de', 'en'] as const).map((l) => ({ name: { path: [l], string_contains: q.q } })),
              ],
            }
          : {}),
      };
      const rows = await tx.product.findMany({ where, include, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], take: 1000 });
      return { items: rows.map(toDto) };
    });
  }

  get(tenantId: string, id: string) {
    return this.db.tenant(tenantId, async (tx) => {
      const p = await tx.product.findUnique({ where: { id }, include });
      if (!p) throw notFound();
      return toDto(p);
    });
  }

  /** Prüft Verweise, Kennzeichnungen, SKU-Eindeutigkeit über Artikel und Varianten sowie die Menüdefinition. */
  private async validate(tx: Tx, productId: string | null, type: 'SIMPLE' | 'MENU' | 'OPEN_ITEM', f: ProductFields) {
    const active = <T extends { id: string; archivedAt: Date | null }>(load: (ids: string[]) => Promise<T[]>) => (ids: (string | null | undefined)[]) => assertActive(ids, load);
    await active((ids) => tx.category.findMany({ where: { id: { in: ids } }, select: { id: true, archivedAt: true } }))([f.categoryId]);
    await active((ids) => tx.taxClass.findMany({ where: { id: { in: ids } }, select: { id: true, archivedAt: true } }))([f.taxClassId]);
    await active((ids) => tx.course.findMany({ where: { id: { in: ids } }, select: { id: true, archivedAt: true } }))([f.defaultCourseId, ...(f.menu?.slots.map((s) => s.courseId) ?? [])]);
    await active((ids) => tx.productionStation.findMany({ where: { id: { in: ids } }, select: { id: true, archivedAt: true } }))([f.productionStationId]);
    if (f.imageFileId) {
      // nur geprüfte, aktive Artikelbilder desselben Mandanten (SEC-011)
      const file = await tx.storedFile.findUnique({ where: { id: f.imageFileId }, select: { status: true, purpose: true, archivedAt: true } });
      if (!file || file.status !== 'CLEAN' || file.purpose !== 'PRODUCT_IMAGE' || file.archivedAt) throw new ApiError(400, 'CATALOG_REFERENCE_INVALID');
    }
    await active((ids) => tx.modifierGroup.findMany({ where: { id: { in: ids } }, select: { id: true, archivedAt: true } }))(f.modifierGroupIds);
    if (new Set(f.modifierGroupIds).size !== f.modifierGroupIds.length) throw new ApiError(400, 'CATALOG_REFERENCE_INVALID');
    if (f.labelKeys.length > 0) {
      const labels = await tx.productLabel.findMany({ where: { key: { in: f.labelKeys }, archivedAt: null }, select: { key: true } });
      if (labels.length !== new Set(f.labelKeys).size) throw new ApiError(400, 'CATALOG_REFERENCE_INVALID');
    }
    // SKU über Artikel und Varianten eindeutig
    const skus = [f.sku, ...f.variants.map((v) => v.sku)];
    if (new Set(skus).size !== skus.length) throw new ApiError(409, 'CATALOG_SKU_TAKEN');
    const ownVariantIds = f.variants.map((v) => v.id).filter((x): x is string => Boolean(x));
    const clash =
      (await tx.product.count({ where: { sku: { in: skus }, ...(productId ? { id: { not: productId } } : {}) } })) +
      (await tx.productVariant.count({ where: { sku: { in: skus }, ...(productId ? { NOT: { productId, id: { in: ownVariantIds } } } : {}) } }));
    if (clash > 0) throw new ApiError(409, 'CATALOG_SKU_TAKEN');
    // Gutscheinartikel (Modul 3.6b): Wert = Preis, daher kein Menü, keine Varianten, keine Modifier
    if (f.voucher && (type === 'MENU' || f.variants.length > 0 || f.modifierGroupIds.length > 0)) throw new ApiError(400, 'CATALOG_VOUCHER_INVALID');
    // Menü (CAT-006): nur bei Typ MENU, keine verschachtelten Menüs, Mindestauswahl erfüllbar
    if ((type === 'MENU') !== (f.menu !== null)) throw new ApiError(400, 'CATALOG_MENU_INVALID');
    if (f.menu) {
      for (const s of f.menu.slots) {
        const ids = s.options.map((o) => o.productId);
        if (s.minSelect > s.maxSelect || new Set(ids).size !== ids.length || ids.length < s.minSelect) throw new ApiError(400, 'CATALOG_MENU_INVALID');
        if (productId && ids.includes(productId)) throw new ApiError(400, 'CATALOG_MENU_INVALID');
      }
      const ids = [...new Set(f.menu.slots.flatMap((s) => s.options.map((o) => o.productId)))];
      const comps = await tx.product.findMany({ where: { id: { in: ids } }, select: { id: true, type: true, archivedAt: true, voucher: true } });
      if (comps.length !== ids.length || comps.some((c) => c.archivedAt)) throw new ApiError(400, 'CATALOG_REFERENCE_INVALID');
      if (comps.some((c) => c.type === 'MENU' || c.voucher)) throw new ApiError(400, 'CATALOG_MENU_INVALID');
    }
  }

  private scalarData(f: Partial<ProductFields>) {
    return {
      ...(f.categoryId !== undefined ? { categoryId: f.categoryId } : {}),
      ...(f.name !== undefined ? { name: f.name } : {}),
      ...(f.description !== undefined ? { description: f.description ?? Prisma.DbNull } : {}),
      ...(f.kitchenName !== undefined ? { kitchenName: f.kitchenName } : {}),
      ...(f.sku !== undefined ? { sku: f.sku } : {}),
      ...(f.barcode !== undefined ? { barcode: f.barcode } : {}),
      ...(f.taxClassId !== undefined ? { taxClassId: f.taxClassId } : {}),
      ...(f.defaultCourseId !== undefined ? { defaultCourseId: f.defaultCourseId } : {}),
      ...(f.productionStationId !== undefined ? { productionStationId: f.productionStationId } : {}),
      ...(f.imageFileId !== undefined ? { imageFileId: f.imageFileId } : {}),
      ...(f.allergenKeys !== undefined ? { allergenKeys: f.allergenKeys } : {}),
      ...(f.labelKeys !== undefined ? { labelKeys: f.labelKeys } : {}),
      ...(f.costPriceCents !== undefined ? { costPriceCents: f.costPriceCents } : {}),
      ...(f.availability !== undefined
        ? { availabilityWindows: f.availability.windows, availableFrom: toDbDate(f.availability.validFrom), availableTo: toDbDate(f.availability.validTo) }
        : {}),
      ...(f.active !== undefined ? { active: f.active } : {}),
      ...(f.sortOrder !== undefined ? { sortOrder: f.sortOrder } : {}),
      ...(f.voucher !== undefined ? { voucher: f.voucher } : {}),
      ...(f.menu !== undefined ? { menuPriceRule: f.menu ? f.menu.priceRule : Prisma.DbNull, menuTaxSplit: f.menu ? f.menu.taxSplit : null } : {}),
    };
  }

  private async syncChildren(tx: Tx, tenantId: string, productId: string, f: Partial<ProductFields>, actor: string | null) {
    if (f.variants) {
      const existing = await tx.productVariant.findMany({ where: { productId } });
      const keep = new Set<string>();
      for (const v of f.variants) {
        if (v.id) {
          if (!existing.some((x) => x.id === v.id)) throw new ApiError(400, 'CATALOG_REFERENCE_INVALID');
          keep.add(v.id);
          await tx.productVariant.update({ where: { id: v.id }, data: { name: v.name, sku: v.sku, sortOrder: v.sortOrder, archivedAt: null, updatedBy: actor, version: { increment: 1 } } });
        } else {
          await tx.productVariant.create({ data: { tenantId, productId, name: v.name, sku: v.sku, sortOrder: v.sortOrder, createdBy: actor, updatedBy: actor } });
        }
      }
      const archive = existing.filter((x) => !keep.has(x.id) && !x.archivedAt).map((x) => x.id);
      if (archive.length) await tx.productVariant.updateMany({ where: { id: { in: archive } }, data: { archivedAt: new Date(), updatedBy: actor } });
    }
    if (f.modifierGroupIds) {
      await tx.productModifierGroup.deleteMany({ where: { productId } });
      if (f.modifierGroupIds.length) {
        await tx.productModifierGroup.createMany({ data: f.modifierGroupIds.map((groupId, sortOrder) => ({ tenantId, productId, groupId, sortOrder, createdBy: actor })) });
      }
    }
    if (f.menu !== undefined) {
      const existing = await tx.menuSlot.findMany({ where: { menuProductId: productId } });
      const keep = new Set<string>();
      for (const s of f.menu?.slots ?? []) {
        const data = { name: s.name, courseId: s.courseId, minSelect: s.minSelect, maxSelect: s.maxSelect, sortOrder: s.sortOrder };
        let slotId: string;
        if (s.id) {
          if (!existing.some((x) => x.id === s.id)) throw new ApiError(400, 'CATALOG_REFERENCE_INVALID');
          slotId = s.id;
          await tx.menuSlot.update({ where: { id: slotId }, data: { ...data, archivedAt: null, updatedBy: actor, version: { increment: 1 } } });
          await tx.menuSlotOption.deleteMany({ where: { slotId } });
        } else {
          slotId = (await tx.menuSlot.create({ data: { tenantId, menuProductId: productId, ...data, createdBy: actor, updatedBy: actor } })).id;
        }
        keep.add(slotId);
        await tx.menuSlotOption.createMany({ data: s.options.map((o) => ({ tenantId, slotId, productId: o.productId, surchargeCents: o.surchargeCents, createdBy: actor })) });
      }
      const archive = existing.filter((x) => !keep.has(x.id) && !x.archivedAt).map((x) => x.id);
      if (archive.length) await tx.menuSlot.updateMany({ where: { id: { in: archive } }, data: { archivedAt: new Date(), updatedBy: actor } });
    }
  }

  create(ctx: RequestContext, tenantId: string, input: ProductFields & { type: 'SIMPLE' | 'MENU' | 'OPEN_ITEM' }) {
    return mapUnique(() => this.db.tenant(tenantId, (tx) => this.createTx(tx, ctx, tenantId, input)), UNIQUE_CODES);
  }

  /** Anlage innerhalb einer bestehenden Transaktion (auch vom Import genutzt, gleiche Prüfungen und Audit). */
  async createTx(tx: Tx, ctx: RequestContext, tenantId: string, input: ProductFields & { type: 'SIMPLE' | 'MENU' | 'OPEN_ITEM' }, reason?: string) {
    if (input.variants.some((v) => v.id) || input.menu?.slots.some((s) => s.id)) throw new ApiError(400, 'CATALOG_REFERENCE_INVALID');
    const actor = actorId(ctx);
    await this.validate(tx, null, input.type, input);
    const p = await tx.product.create({
      data: { tenantId, type: input.type, ...this.scalarData(input), createdBy: actor, updatedBy: actor } as Prisma.ProductUncheckedCreateInput,
    });
    await this.syncChildren(tx, tenantId, p.id, input, actor);
    const after = await this.load(tx, p.id);
    await this.audit.fromContext(tx, ctx, tenantId, { action: 'product.created', resourceType: 'product', resourceId: p.id, after, ...(reason ? { reason } : {}) });
    return after;
  }

  update(ctx: RequestContext, tenantId: string, id: string, input: Partial<ProductFields> & { version: number; archived?: boolean }) {
    return mapUnique(() => this.db.tenant(tenantId, (tx) => this.updateTx(tx, ctx, tenantId, id, input)), UNIQUE_CODES);
  }

  /** Änderung innerhalb einer bestehenden Transaktion (auch vom Import genutzt). */
  async updateTx(tx: Tx, ctx: RequestContext, tenantId: string, id: string, input: Partial<ProductFields> & { version: number; archived?: boolean }, reason?: string) {
    const actor = actorId(ctx);
    const row = await tx.product.findUnique({ where: { id }, include });
    if (!row) throw notFound();
    assertVersion(row.version, input.version);
    const before = toDto(row);
    const { version, archived, ...fields } = input;
    const merged: ProductFields = {
      ...before,
      variants: before.variants.filter((v) => !v.archived),
      menu: before.menu,
      ...fields,
    };
    await this.validate(tx, id, row.type, merged);
    const r = await tx.product.updateMany({
      where: { id, version },
      data: { ...this.scalarData(fields), ...archiveData(archived), updatedBy: actor, version: { increment: 1 } } as Prisma.ProductUncheckedUpdateManyInput,
    });
    if (r.count !== 1) throw conflict();
    await this.syncChildren(tx, tenantId, id, fields, actor);
    const after = await this.load(tx, id);
    await this.audit.fromContext(tx, ctx, tenantId, { action: 'product.updated', resourceType: 'product', resourceId: id, before, after, ...(reason ? { reason } : {}) });
    return after;
  }

  /** „Ausverkauft“ je Standort (CAT-012); letzter Schreiber gewinnt (OFFLINE_STRATEGY §5). */
  setSoldOut(ctx: RequestContext, tenantId: string, productId: string, input: { locationId: string; soldOut: boolean }) {
    const actor = actorId(ctx);
    return this.db.tenant(tenantId, async (tx) => {
      const p = await tx.product.findUnique({ where: { id: productId }, select: { id: true } });
      if (!p) throw notFound();
      const loc = await tx.location.findUnique({ where: { id: input.locationId }, select: { id: true } });
      if (!loc) throw new ApiError(400, 'LOCATION_NOT_FOUND');
      const before = await tx.productAvailability.findUnique({ where: { productId_locationId: { productId, locationId: input.locationId } } });
      const data = { soldOut: input.soldOut, soldOutAt: input.soldOut ? new Date() : null, soldOutBy: input.soldOut ? actor : null, updatedBy: actor };
      const s = await tx.productAvailability.upsert({
        where: { productId_locationId: { productId, locationId: input.locationId } },
        create: { tenantId, productId, locationId: input.locationId, ...data },
        update: { ...data, version: { increment: 1 } },
      });
      const after = { productId, locationId: s.locationId, soldOut: s.soldOut, soldOutAt: s.soldOutAt?.toISOString() ?? null };
      await this.audit.fromContext(tx, ctx, tenantId, {
        action: input.soldOut ? 'product.sold_out' : 'product.back_in_stock',
        resourceType: 'product',
        resourceId: productId,
        before: before ? { soldOut: before.soldOut } : null,
        after,
      });
      return after;
    });
  }
}
