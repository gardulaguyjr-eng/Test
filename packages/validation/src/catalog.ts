import { z } from 'zod';
import { ALLERGEN_KEYS } from '@boho/domain';
import { auditEntryDtoSchema } from './admin.js';
import { i18nTextSchema, uuidSchema, versionSchema } from './common.js';

/**
 * Katalog, Preise und Steuern (Phase 2, Modul 2.2): CAT-001…016, CAT-018, TAX-001, TAX-002, I18N-004, GEN-007.
 * Fachliche Prüfungen, die mehrere Felder oder Datensätze betreffen (Überschneidung von Steuersätzen,
 * Modifier-Mindestauswahl, Menü-Slots), erfolgen zusätzlich im Service über `@boho/domain`.
 */

export const allergenKeySchema = z.enum(ALLERGEN_KEYS);
export const catalogKeySchema = z.string().regex(/^[a-z][a-z0-9-]{1,39}$/);
export const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const skuSchema = z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9._-]+$/);
export const barcodeSchema = z.string().regex(/^\d{8,14}$/);
export const isoDateSchema = z.iso.date();
export const centsSchema = z.int().min(0).max(100_000_000);
export const deltaCentsSchema = z.int().min(-10_000_000).max(10_000_000);
export const sortOrderSchema = z.int().min(0).max(100_000);
export const saleContextSchema = z.enum(['DINE_IN', 'TAKEAWAY']);
export const saleContextRuleSchema = z.enum(['DINE_IN', 'TAKEAWAY', 'ANY']);

/** Optional übersetzbarer langer Text (Beschreibung, Zusatzinformationen). */
export const i18nLongTextSchema = z.strictObject({
  fr: z.string().trim().max(2000).optional(),
  de: z.string().trim().max(2000).optional(),
  en: z.string().trim().max(2000).optional(),
  lb: z.string().trim().max(2000).optional(),
});

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const timeWindowSchema = z
  .strictObject({
    days: z.array(z.int().min(1).max(7)).min(1).max(7),
    from: hhmm,
    to: hhmm,
  })
  .refine((w) => w.from !== w.to, { message: 'empty_window' })
  .refine((w) => new Set(w.days).size === w.days.length, { message: 'duplicate_day' });
export const windowsSchema = z.array(timeWindowSchema).max(20);

function dateRangeOk(v: { validFrom?: string | null; validTo?: string | null }): boolean {
  return !v.validFrom || !v.validTo || v.validFrom <= v.validTo;
}

const archived = z.boolean().optional();
const listOf = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item) });

// --- Steuern (TAX-001, TAX-002) -------------------------------------------------------------
export const taxRateInputSchema = z
  .strictObject({
    saleContext: saleContextRuleSchema,
    rateBp: z.int().min(0).max(10_000),
    validFrom: isoDateSchema,
    validTo: isoDateSchema.nullable().default(null),
  })
  .refine(dateRangeOk, { message: 'invalid_range' });
export const createTaxClassRequestSchema = z.strictObject({
  key: catalogKeySchema,
  name: i18nTextSchema,
  rates: z.array(taxRateInputSchema).max(50).default([]),
});
export const updateTaxClassRequestSchema = z.strictObject({ version: versionSchema, name: i18nTextSchema.optional(), archived });
export const taxRateDtoSchema = z.object({
  id: uuidSchema,
  saleContext: saleContextRuleSchema,
  rateBp: z.int(),
  validFrom: isoDateSchema,
  validTo: isoDateSchema.nullable(),
  archived: z.boolean(),
});
export const taxClassDtoSchema = z.object({
  id: uuidSchema,
  key: z.string(),
  name: i18nTextSchema,
  archived: z.boolean(),
  version: z.int(),
  rates: z.array(taxRateDtoSchema),
});
export const taxClassListSchema = listOf(taxClassDtoSchema);

// --- Kategorien, Gänge, Kennzeichnungen (CAT-001, CAT-007, POS-009) --------------------------
export const createCategoryRequestSchema = z.strictObject({
  name: i18nTextSchema,
  parentId: uuidSchema.nullable().default(null),
  sortOrder: sortOrderSchema.default(0),
  color: colorSchema.nullable().default(null),
});
export const updateCategoryRequestSchema = z.strictObject({
  version: versionSchema,
  name: i18nTextSchema.optional(),
  parentId: uuidSchema.nullable().optional(),
  sortOrder: sortOrderSchema.optional(),
  color: colorSchema.nullable().optional(),
  archived,
});
export const categoryDtoSchema = z.object({
  id: uuidSchema,
  name: i18nTextSchema,
  parentId: uuidSchema.nullable(),
  sortOrder: z.int(),
  color: z.string().nullable(),
  archived: z.boolean(),
  version: z.int(),
});
export const categoryListSchema = listOf(categoryDtoSchema);

export const createCourseRequestSchema = z.strictObject({ name: i18nTextSchema, sortOrder: sortOrderSchema.default(0) });
export const updateCourseRequestSchema = z.strictObject({ version: versionSchema, name: i18nTextSchema.optional(), sortOrder: sortOrderSchema.optional(), archived });
export const courseDtoSchema = z.object({ id: uuidSchema, name: i18nTextSchema, sortOrder: z.int(), archived: z.boolean(), version: z.int() });
export const courseListSchema = listOf(courseDtoSchema);

export const createLabelRequestSchema = z.strictObject({ key: catalogKeySchema, name: i18nTextSchema, color: colorSchema.nullable().default(null) });
export const updateLabelRequestSchema = z.strictObject({ version: versionSchema, name: i18nTextSchema.optional(), color: colorSchema.nullable().optional(), archived });
export const labelDtoSchema = z.object({ id: uuidSchema, key: z.string(), name: i18nTextSchema, color: z.string().nullable(), archived: z.boolean(), version: z.int() });
export const labelListSchema = listOf(labelDtoSchema);

// --- Modifier (CAT-004, CAT-005) -----------------------------------------------------------
export const modifierOptionInputSchema = z.strictObject({
  /** vorhandene Option ändern; ohne id wird sie neu angelegt, fehlende Optionen werden archiviert */
  id: uuidSchema.optional(),
  name: i18nTextSchema,
  kitchenName: z.string().trim().max(40).nullable().default(null),
  priceDeltaCents: deltaCentsSchema.default(0),
  maxQuantity: z.int().min(1).max(20).default(1),
  /** Verweis auf einen Artikel (Beilagenwechsel, Lager und Routing) */
  productId: uuidSchema.nullable().default(null),
  allergenKeys: z.array(allergenKeySchema).max(14).default([]),
  sortOrder: sortOrderSchema.default(0),
});
export const createModifierGroupRequestSchema = z.strictObject({
  name: i18nTextSchema,
  minSelect: z.int().min(0).max(50),
  maxSelect: z.int().min(1).max(50),
  options: z.array(modifierOptionInputSchema).min(1).max(100),
});
export const updateModifierGroupRequestSchema = z.strictObject({
  version: versionSchema,
  name: i18nTextSchema.optional(),
  minSelect: z.int().min(0).max(50).optional(),
  maxSelect: z.int().min(1).max(50).optional(),
  options: z.array(modifierOptionInputSchema).min(1).max(100).optional(),
  archived,
});
export const modifierOptionDtoSchema = z.object({
  id: uuidSchema,
  name: i18nTextSchema,
  kitchenName: z.string().nullable(),
  priceDeltaCents: z.int(),
  maxQuantity: z.int(),
  productId: uuidSchema.nullable(),
  allergenKeys: z.array(allergenKeySchema),
  sortOrder: z.int(),
  archived: z.boolean(),
});
export const modifierGroupDtoSchema = z.object({
  id: uuidSchema,
  name: i18nTextSchema,
  minSelect: z.int(),
  maxSelect: z.int(),
  options: z.array(modifierOptionDtoSchema),
  archived: z.boolean(),
  version: z.int(),
});
export const modifierGroupListSchema = listOf(modifierGroupDtoSchema);

// --- Artikel (CAT-002, CAT-003, CAT-006…008, CAT-011, CAT-013, CAT-018) ---------------------
export const productTypeSchema = z.enum(['SIMPLE', 'MENU', 'OPEN_ITEM']);
export const menuPriceRuleSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('FIXED'), priceCents: centsSchema }),
  z.strictObject({ kind: z.literal('SUM_OF_COMPONENTS'), adjustmentCents: deltaCentsSchema.default(0) }),
]);
export const menuTaxSplitSchema = z.enum(['PROPORTIONAL_REFERENCE_PRICE', 'MENU_TAX_CLASS']);
export const menuSlotInputSchema = z.strictObject({
  id: uuidSchema.optional(),
  name: i18nTextSchema,
  courseId: uuidSchema.nullable().default(null),
  minSelect: z.int().min(0).max(20),
  maxSelect: z.int().min(1).max(20),
  sortOrder: sortOrderSchema.default(0),
  options: z.array(z.strictObject({ productId: uuidSchema, surchargeCents: deltaCentsSchema.default(0) })).min(1).max(100),
});
export const menuDefinitionSchema = z.strictObject({
  priceRule: menuPriceRuleSchema,
  taxSplit: menuTaxSplitSchema.default('PROPORTIONAL_REFERENCE_PRICE'),
  slots: z.array(menuSlotInputSchema).min(1).max(20),
});
export const variantInputSchema = z.strictObject({
  id: uuidSchema.optional(),
  name: i18nTextSchema,
  sku: skuSchema,
  sortOrder: sortOrderSchema.default(0),
});
export const availabilityInputSchema = z
  .strictObject({
    windows: windowsSchema.default([]),
    validFrom: isoDateSchema.nullable().default(null),
    validTo: isoDateSchema.nullable().default(null),
  })
  .refine(dateRangeOk, { message: 'invalid_range' });

const productFields = {
  categoryId: uuidSchema,
  name: i18nTextSchema,
  description: i18nLongTextSchema.nullable(),
  /** Name auf dem Küchenbon (CAT-002), kurz wegen 80-mm-Papier */
  kitchenName: z.string().trim().min(1).max(40),
  sku: skuSchema,
  barcode: barcodeSchema.nullable(),
  taxClassId: uuidSchema,
  defaultCourseId: uuidSchema.nullable(),
  /** Produktionsstation für Küchenbon/KDS (CAT-013); null = kein Bon */
  productionStationId: uuidSchema.nullable(),
  /** Artikelbild: geprüfte Datei mit Zweck PRODUCT_IMAGE (SEC-011) */
  imageFileId: uuidSchema.nullable(),
  allergenKeys: z.array(allergenKeySchema).max(14),
  labelKeys: z.array(catalogKeySchema).max(20),
  costPriceCents: centsSchema.nullable(),
  availability: availabilityInputSchema,
  active: z.boolean(),
  sortOrder: sortOrderSchema,
  modifierGroupIds: z.array(uuidSchema).max(20),
  variants: z.array(variantInputSchema).max(30),
  menu: menuDefinitionSchema.nullable(),
  /** Verkauf gibt einen Gutschein aus (Modul 3.6b); nur einfache und offene Artikel */
  voucher: z.boolean(),
};
export const createProductRequestSchema = z.strictObject({
  type: productTypeSchema.default('SIMPLE'),
  ...productFields,
  description: productFields.description.default(null),
  barcode: productFields.barcode.default(null),
  defaultCourseId: productFields.defaultCourseId.default(null),
  productionStationId: productFields.productionStationId.default(null),
  imageFileId: productFields.imageFileId.default(null),
  allergenKeys: productFields.allergenKeys.default([]),
  labelKeys: productFields.labelKeys.default([]),
  costPriceCents: productFields.costPriceCents.default(null),
  availability: productFields.availability.default({ windows: [], validFrom: null, validTo: null }),
  active: productFields.active.default(true),
  sortOrder: productFields.sortOrder.default(0),
  modifierGroupIds: productFields.modifierGroupIds.default([]),
  variants: productFields.variants.default([]),
  menu: productFields.menu.default(null),
  voucher: productFields.voucher.default(false),
});
export const updateProductRequestSchema = z.strictObject({
  version: versionSchema,
  ...Object.fromEntries(Object.entries(productFields).map(([k, v]) => [k, v.optional()])) as {
    [K in keyof typeof productFields]: z.ZodOptional<(typeof productFields)[K]>;
  },
  archived,
});
export const productQuerySchema = z.strictObject({
  categoryId: uuidSchema.optional(),
  q: z.string().trim().max(80).optional(),
  includeArchived: z.enum(['true', 'false']).default('false'),
});
export const variantDtoSchema = z.object({ id: uuidSchema, name: i18nTextSchema, sku: z.string(), sortOrder: z.int(), archived: z.boolean() });
export const menuSlotDtoSchema = z.object({
  id: uuidSchema,
  name: i18nTextSchema,
  courseId: uuidSchema.nullable(),
  minSelect: z.int(),
  maxSelect: z.int(),
  sortOrder: z.int(),
  options: z.array(z.object({ productId: uuidSchema, surchargeCents: z.int() })),
});
export const productDtoSchema = z.object({
  id: uuidSchema,
  type: productTypeSchema,
  categoryId: uuidSchema,
  name: i18nTextSchema,
  description: i18nLongTextSchema.nullable(),
  kitchenName: z.string(),
  sku: z.string(),
  barcode: z.string().nullable(),
  taxClassId: uuidSchema,
  defaultCourseId: uuidSchema.nullable(),
  productionStationId: uuidSchema.nullable(),
  imageFileId: uuidSchema.nullable(),
  allergenKeys: z.array(allergenKeySchema),
  labelKeys: z.array(z.string()),
  costPriceCents: z.int().nullable(),
  availability: z.object({ windows: windowsSchema, validFrom: isoDateSchema.nullable(), validTo: isoDateSchema.nullable() }),
  active: z.boolean(),
  sortOrder: z.int(),
  modifierGroupIds: z.array(uuidSchema),
  variants: z.array(variantDtoSchema),
  menu: z
    .object({ priceRule: menuPriceRuleSchema, taxSplit: menuTaxSplitSchema, slots: z.array(menuSlotDtoSchema) })
    .nullable(),
  voucher: z.boolean(),
  /** fehlende Übersetzungen (I18N-005) */
  missingTranslations: z.array(z.string()),
  archived: z.boolean(),
  version: z.int(),
});
export const productListSchema = listOf(productDtoSchema);

export const setSoldOutRequestSchema = z.strictObject({ locationId: uuidSchema, soldOut: z.boolean() });
export const productAvailabilityDtoSchema = z.object({
  productId: uuidSchema,
  locationId: uuidSchema,
  soldOut: z.boolean(),
  soldOutAt: z.iso.datetime().nullable(),
});

// --- Preislisten (CAT-009, CAT-010, CAT-015) ------------------------------------------------
const priceListFields = {
  name: z.string().trim().min(1).max(80),
  areaIds: z.array(uuidSchema).max(50),
  saleContext: saleContextRuleSchema,
  windows: windowsSchema,
  validFrom: isoDateSchema.nullable(),
  validTo: isoDateSchema.nullable(),
  priority: z.int().min(-1000).max(1000),
};
export const createPriceListRequestSchema = z
  .strictObject({
    ...priceListFields,
    areaIds: priceListFields.areaIds.default([]),
    saleContext: priceListFields.saleContext.default('ANY'),
    windows: priceListFields.windows.default([]),
    validFrom: priceListFields.validFrom.default(null),
    validTo: priceListFields.validTo.default(null),
    priority: priceListFields.priority.default(0),
  })
  .refine(dateRangeOk, { message: 'invalid_range' });
export const updatePriceListRequestSchema = z
  .strictObject({
    version: versionSchema,
    ...Object.fromEntries(Object.entries(priceListFields).map(([k, v]) => [k, v.optional()])) as {
      [K in keyof typeof priceListFields]: z.ZodOptional<(typeof priceListFields)[K]>;
    },
    archived,
  })
  .refine(dateRangeOk, { message: 'invalid_range' });
export const priceListDtoSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  areaIds: z.array(uuidSchema),
  saleContext: saleContextRuleSchema,
  windows: windowsSchema,
  validFrom: isoDateSchema.nullable(),
  validTo: isoDateSchema.nullable(),
  priority: z.int(),
  itemCount: z.int(),
  archived: z.boolean(),
  version: z.int(),
});
export const priceListListSchema = listOf(priceListDtoSchema);
export const priceItemSchema = z.strictObject({ productId: uuidSchema, variantId: uuidSchema.nullable().default(null), priceCents: centsSchema });
/** Ersetzt die Preise der Liste vollständig; die Version der Liste schützt vor gleichzeitiger Änderung. */
export const putPriceItemsRequestSchema = z.strictObject({ version: versionSchema, items: z.array(priceItemSchema).max(5000) });
export const priceItemListSchema = z.object({
  priceListId: uuidSchema,
  version: z.int(),
  items: z.array(z.object({ productId: uuidSchema, variantId: uuidSchema.nullable(), priceCents: z.int() })),
});

export const pricePreviewQuerySchema = z.strictObject({
  productId: uuidSchema,
  variantId: uuidSchema.optional(),
  locationId: uuidSchema,
  areaId: uuidSchema.optional(),
  saleContext: saleContextSchema.default('DINE_IN'),
  at: z.iso.datetime().optional(),
});
export const pricePreviewDtoSchema = z.object({
  priceCents: z.int().nullable(),
  priceListId: uuidSchema.nullable(),
  taxRateBp: z.int().nullable(),
  taxError: z.enum(['TAX_RATE_MISSING', 'TAX_RATE_AMBIGUOUS']).nullable(),
  available: z.boolean(),
  unavailableReason: z.enum(['INACTIVE', 'SOLD_OUT', 'OUT_OF_PERIOD', 'OUT_OF_HOURS']).nullable(),
  businessDate: isoDateSchema,
});

// --- POS-Tastenlayout (CAT-016) ---------------------------------------------------------------
export const posTileSchema = z.strictObject({
  kind: z.enum(['PRODUCT', 'CATEGORY']),
  refId: uuidSchema,
  color: colorSchema.nullable().default(null),
  row: z.int().min(0).max(19),
  col: z.int().min(0).max(19),
});
export const posPageSchema = z.strictObject({ name: i18nTextSchema, tiles: z.array(posTileSchema).max(200) });
export const createPosLayoutRequestSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  locationId: uuidSchema.nullable().default(null),
  deviceId: uuidSchema.nullable().default(null),
  areaId: uuidSchema.nullable().default(null),
  pages: z.array(posPageSchema).min(1).max(20),
});
export const updatePosLayoutRequestSchema = z.strictObject({
  version: versionSchema,
  name: z.string().trim().min(1).max(80).optional(),
  locationId: uuidSchema.nullable().optional(),
  deviceId: uuidSchema.nullable().optional(),
  areaId: uuidSchema.nullable().optional(),
  pages: z.array(posPageSchema).min(1).max(20).optional(),
  archived,
});
export const posLayoutDtoSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  locationId: uuidSchema.nullable(),
  deviceId: uuidSchema.nullable(),
  areaId: uuidSchema.nullable(),
  pages: z.array(posPageSchema),
  archived: z.boolean(),
  version: z.int(),
});
export const posLayoutListSchema = listOf(posLayoutDtoSchema);

// --- Katalog-Metadaten und Änderungsverlauf (CAT-007, GEN-007) --------------------------------
export const catalogMetaDtoSchema = z.object({ allergenKeys: z.array(allergenKeySchema) });

export const HISTORY_RESOURCE_TYPES = [
  'tax_class',
  'category',
  'course',
  'label',
  'modifier_group',
  'product',
  'price_list',
  'pos_layout',
  'area',
  'table',
  'table_combination',
  'production_station',
  'printer',
] as const;
export const historyParamsSchema = z.strictObject({ resourceType: z.enum(HISTORY_RESOURCE_TYPES), id: uuidSchema });
export const historyListSchema = z.object({ items: z.array(auditEntryDtoSchema) });
