import { z } from 'zod';
import { i18nTextSchema, uuidSchema, versionSchema } from './common.js';

/**
 * Tischplan und Produktionsstationen (Phase 2, Modul 2.3): TBL-001…004, PRT-001, 006, 007, 016,
 * 017, 019, 021, CAT-013. Beziehungen über mehrere Datensätze (gleicher Standort, aktive Tische,
 * Routen je Bereich) prüft zusätzlich der Service.
 */
const archived = z.boolean().optional();
const listOf = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item) });
const coord = z.int().min(0).max(5000);
const size = z.int().min(10).max(1000);
const rotation = z.int().min(0).max(359);
const seats = z.int().min(1).max(100);
const tableName = z.string().trim().min(1).max(20);
const seatsOk = (v: { seatsMin?: number; seatsMax?: number }) => v.seatsMin === undefined || v.seatsMax === undefined || v.seatsMin <= v.seatsMax;

// --- Bereiche (TBL-001) ---------------------------------------------------------------------
export const areaTypeSchema = z.enum(['INDOOR', 'VERANDA', 'TERRACE', 'GARDEN', 'OTHER']);
const areaFields = {
  name: i18nTextSchema,
  type: areaTypeSchema,
  capacity: z.int().min(0).max(2000),
  weatherDependent: z.boolean(),
  planWidth: z.int().min(100).max(5000),
  planHeight: z.int().min(100).max(5000),
  sortOrder: z.int().min(0).max(10_000),
};
export const createAreaRequestSchema = z.strictObject({
  locationId: uuidSchema,
  ...areaFields,
  weatherDependent: areaFields.weatherDependent.default(false),
  planWidth: areaFields.planWidth.default(1000),
  planHeight: areaFields.planHeight.default(700),
  sortOrder: areaFields.sortOrder.default(0),
});
export const updateAreaRequestSchema = z.strictObject({
  version: versionSchema,
  ...Object.fromEntries(Object.entries(areaFields).map(([k, v]) => [k, v.optional()])) as { [K in keyof typeof areaFields]: z.ZodOptional<(typeof areaFields)[K]> },
  archived,
});
export const areaDtoSchema = z.object({
  id: uuidSchema,
  locationId: uuidSchema,
  name: i18nTextSchema,
  type: areaTypeSchema,
  capacity: z.int(),
  weatherDependent: z.boolean(),
  planWidth: z.int(),
  planHeight: z.int(),
  sortOrder: z.int(),
  /** Summe der Höchstplätze aktiver Tische (Kontrolle gegen `capacity`) */
  tableSeatsMax: z.int(),
  archived: z.boolean(),
  version: z.int(),
});
export const areaListSchema = listOf(areaDtoSchema);
export const floorQuerySchema = z.strictObject({ locationId: uuidSchema.optional(), includeArchived: z.enum(['true', 'false']).default('false') });

// --- Tische (TBL-002, TBL-003) ---------------------------------------------------------------
export const tableShapeSchema = z.enum(['ROUND', 'SQUARE', 'RECTANGLE']);
const tableFields = {
  areaId: uuidSchema,
  name: tableName,
  seatsMin: seats,
  seatsMax: seats,
  shape: tableShapeSchema,
  x: coord,
  y: coord,
  width: size,
  height: size,
  rotation,
  accessible: z.boolean(),
  strollerOk: z.boolean(),
  priority: z.int().min(-100).max(100),
  onlineBookable: z.boolean(),
  active: z.boolean(),
};
export const createTableRequestSchema = z
  .strictObject({
    ...tableFields,
    rotation: rotation.default(0),
    accessible: tableFields.accessible.default(false),
    strollerOk: tableFields.strollerOk.default(false),
    priority: tableFields.priority.default(0),
    onlineBookable: tableFields.onlineBookable.default(true),
    active: tableFields.active.default(true),
  })
  .refine(seatsOk, { message: 'seats_range', path: ['seatsMax'] });
export const updateTableRequestSchema = z
  .strictObject({
    version: versionSchema,
    ...Object.fromEntries(Object.entries(tableFields).map(([k, v]) => [k, v.optional()])) as { [K in keyof typeof tableFields]: z.ZodOptional<(typeof tableFields)[K]> },
    archived,
  })
  .refine(seatsOk, { message: 'seats_range', path: ['seatsMax'] });
export const tableDtoSchema = z.object({
  id: uuidSchema,
  locationId: uuidSchema,
  ...tableFields,
  archived: z.boolean(),
  version: z.int(),
});
export const tableListSchema = listOf(tableDtoSchema);
export const tableQuerySchema = z.strictObject({
  locationId: uuidSchema.optional(),
  areaId: uuidSchema.optional(),
  includeArchived: z.enum(['true', 'false']).default('false'),
});
/** Positionen aus dem grafischen Editor in einem Schritt speichern (TBL-002). */
export const putAreaLayoutRequestSchema = z.strictObject({
  tables: z
    .array(z.strictObject({ id: uuidSchema, version: versionSchema, x: coord, y: coord, width: size, height: size, rotation }))
    .min(1)
    .max(500),
});

// --- Kombinationen (TBL-004) -----------------------------------------------------------------
const comboFields = {
  name: z.string().trim().min(1).max(40),
  tableIds: z.array(uuidSchema).min(2).max(20),
  seatsMin: z.int().min(1).max(300),
  seatsMax: z.int().min(1).max(300),
  onlineBookable: z.boolean(),
};
export const createCombinationRequestSchema = z
  .strictObject({ locationId: uuidSchema, ...comboFields, onlineBookable: comboFields.onlineBookable.default(true) })
  .refine(seatsOk, { message: 'seats_range', path: ['seatsMax'] });
export const updateCombinationRequestSchema = z
  .strictObject({
    version: versionSchema,
    ...Object.fromEntries(Object.entries(comboFields).map(([k, v]) => [k, v.optional()])) as { [K in keyof typeof comboFields]: z.ZodOptional<(typeof comboFields)[K]> },
    archived,
  })
  .refine(seatsOk, { message: 'seats_range', path: ['seatsMax'] });
export const combinationDtoSchema = z.object({ id: uuidSchema, locationId: uuidSchema, ...comboFields, archived: z.boolean(), version: z.int() });
export const combinationListSchema = listOf(combinationDtoSchema);

// --- Produktionsstationen (PRT-006, PRT-007, PRT-019) ------------------------------------------
export const stationTypeSchema = z.enum(['KITCHEN', 'COLD', 'BAR', 'DESSERT', 'PASS', 'OTHER']);
export const stationOutputSchema = z.enum(['PRINTER', 'KDS', 'BOTH']);
export const ticketModeSchema = z.enum(['SINGLE', 'COLLECTIVE']);
const stationFields = {
  name: i18nTextSchema,
  type: stationTypeSchema,
  output: stationOutputSchema,
  ticketMode: ticketModeSchema,
  /** Bonsprache der Station (K-28); null = Standardsprache des Mandanten */
  locale: z.enum(['fr', 'de', 'en']).nullable(),
  sortOrder: z.int().min(0).max(10_000),
};
export const createStationRequestSchema = z.strictObject({
  key: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/),
  ...stationFields,
  output: stationFields.output.default('PRINTER'),
  ticketMode: stationFields.ticketMode.default('COLLECTIVE'),
  locale: stationFields.locale.default(null),
  sortOrder: stationFields.sortOrder.default(0),
});
export const updateStationRequestSchema = z.strictObject({
  version: versionSchema,
  ...Object.fromEntries(Object.entries(stationFields).map(([k, v]) => [k, v.optional()])) as { [K in keyof typeof stationFields]: z.ZodOptional<(typeof stationFields)[K]> },
  archived,
});
export const stationRouteSchema = z.strictObject({ printerId: uuidSchema, areaId: uuidSchema.nullable().default(null) });
export const stationDtoSchema = z.object({
  id: uuidSchema,
  key: z.string(),
  ...stationFields,
  routes: z.array(z.object({ printerId: uuidSchema, areaId: uuidSchema.nullable(), locationId: uuidSchema })),
  archived: z.boolean(),
  version: z.int(),
});
export const stationListSchema = listOf(stationDtoSchema);
/** Ersetzt alle Routen der Station; je Standort höchstens eine Standardroute und eine je Bereich. */
export const putStationRoutesRequestSchema = z.strictObject({ version: versionSchema, routes: z.array(stationRouteSchema).max(100) });

// --- Drucker (PRT-001, PRT-016, PRT-017, PRT-021) -----------------------------------------------
/** IPv4-Adresse oder Hostname im LAN; keine URL, kein Pfad. */
export const printerHostSchema = z
  .string()
  .trim()
  .min(1)
  .max(253)
  .regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}|[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*)$/);
const printerFields = {
  name: z.string().trim().min(1).max(60),
  host: printerHostSchema,
  port: z.int().min(1).max(65_535),
  model: z.string().trim().max(60).nullable(),
  codePage: z.enum(['CP858', 'CP850', 'CP437', 'CP1252', 'ISO-8859-15']),
  paperWidthMm: z.union([z.literal(80), z.literal(58)]),
  fallbackPrinterId: uuidSchema.nullable(),
  /** Vorab-Statusabfrage (PRT-022); aus für Modelle ohne Rückkanal (K-27) */
  statusQuery: z.boolean(),
  active: z.boolean(),
};
export const createPrinterRequestSchema = z.strictObject({
  locationId: uuidSchema,
  ...printerFields,
  port: printerFields.port.default(9100),
  model: printerFields.model.default(null),
  codePage: printerFields.codePage.default('CP858'),
  paperWidthMm: printerFields.paperWidthMm.default(80),
  fallbackPrinterId: printerFields.fallbackPrinterId.default(null),
  statusQuery: printerFields.statusQuery.default(true),
  active: printerFields.active.default(true),
});
export const updatePrinterRequestSchema = z.strictObject({
  version: versionSchema,
  ...Object.fromEntries(Object.entries(printerFields).map(([k, v]) => [k, v.optional()])) as { [K in keyof typeof printerFields]: z.ZodOptional<(typeof printerFields)[K]> },
  archived,
});
export const printerDtoSchema = z.object({ id: uuidSchema, locationId: uuidSchema, ...printerFields, archived: z.boolean(), version: z.int() });
export const printerListSchema = listOf(printerDtoSchema);
/** Vorschau der Testseite (PRT-012); gedruckt wird über die Bridge (Modul 2.8) */
export const testPageQuerySchema = z.strictObject({ locale: z.enum(['fr', 'de', 'en']).optional() });
export const testPagePreviewSchema = z.object({ printerId: uuidSchema, codePage: printerFields.codePage, paperWidthMm: printerFields.paperWidthMm, columns: z.int(), preview: z.string() });
export const locationQuerySchema = z.strictObject({ locationId: uuidSchema.optional() });
