import { z } from 'zod';
import { constraintsSchema } from './admin.js';
import { isoDateSchema, saleContextRuleSchema, windowsSchema } from './catalog.js';
import { i18nTextSchema, uuidSchema } from './common.js';
import { printerHostSchema, stationOutputSchema, ticketModeSchema } from './floor.js';
import { invoiceRulesSchema, partySnapshotSchema, providerRef } from './commands.js';

/**
 * Stammdaten-Schnappschuss eines Standorts für die Local Bridge (OFF-007, AUTH-014, PERM-007).
 * Die Cloud erzeugt ihn (`/sync/pull`, Modul 2.9), die Bridge speichert ihn und arbeitet bei
 * Internetausfall mit dem letzten Stand weiter. Feldnamen folgen den Domänentypen
 * (`PriceListDef`, `AvailabilityDef`, `ModifierGroupDef`), damit die Bridge dieselbe Logik nutzt.
 * Enthält PIN-Hashes (Argon2id), nie PINs im Klartext; nur aktive Mitarbeiter des Standorts.
 */
const name = z.string().trim().min(1).max(200);

export const masterDataSnapshotSchema = z.strictObject({
  schemaVersion: z.literal(1),
  /** steigt bei jeder Änderung in der Cloud; Cursor für inkrementelles Laden */
  version: z.int().min(0),
  generatedAt: z.iso.datetime({ offset: true }),
  tenantId: uuidSchema,
  locationId: uuidSchema,
  timeZone: z.string().min(1).max(64),
  /** Standardsprache der Bons, falls die Station keine eigene hat (K-28) */
  defaultLocale: z.enum(['fr', 'de', 'en']),
  tables: z.array(z.strictObject({ id: uuidSchema, name: z.string().trim().min(1).max(20), areaId: uuidSchema.nullable(), seats: z.int().min(0).max(500), active: z.boolean() })).max(1000),
  courses: z.array(z.strictObject({ id: uuidSchema, name: i18nTextSchema, sortOrder: z.int() })).max(50),
  products: z
    .array(
      z.strictObject({
        id: uuidSchema,
        kind: z.enum(['SIMPLE', 'OPEN', 'MENU']),
        name,
        kitchenName: name,
        taxClassId: uuidSchema,
        stationId: uuidSchema.nullable(),
        allergenKeys: z.array(z.string().max(40)).max(14),
        active: z.boolean(),
        soldOut: z.boolean(),
        /** letzte Änderung von „ausverkauft“ in der Cloud; die Bridge übernimmt nur Neueres (OFFLINE_STRATEGY §5) */
        soldOutChangedAt: z.iso.datetime({ offset: true }).nullable().optional(),
        windows: windowsSchema.nullable(),
        validFrom: isoDateSchema.nullable(),
        validTo: isoDateSchema.nullable(),
        variantIds: z.array(uuidSchema).max(50),
        modifierGroupIds: z.array(uuidSchema).max(30),
        /** Gutscheinartikel (Modul 3.6b); fehlt in älteren Stammdaten */
        voucher: z.boolean().default(false),
      }),
    )
    .max(10_000),
  modifierGroups: z
    .array(
      z.strictObject({
        id: uuidSchema,
        minSelect: z.int().min(0).max(50),
        maxSelect: z.int().min(1).max(50),
        options: z.array(z.strictObject({ id: uuidSchema, priceDeltaCents: z.int().min(-100_000_00).max(100_000_00), maxQuantity: z.int().min(1).max(99) })).max(100),
      }),
    )
    .max(2000),
  priceLists: z
    .array(
      z.strictObject({
        id: uuidSchema,
        areaIds: z.array(uuidSchema).max(50).nullable(),
        saleContext: saleContextRuleSchema,
        windows: windowsSchema.nullable(),
        validFrom: isoDateSchema.nullable(),
        validTo: isoDateSchema.nullable(),
        priority: z.int(),
        prices: z.array(z.strictObject({ productId: uuidSchema, variantId: uuidSchema.nullable(), priceCents: z.int().min(0).max(100_000_00) })).max(20_000),
      }),
    )
    .max(200),
  stations: z
    .array(
      z.strictObject({
        id: uuidSchema,
        name: i18nTextSchema,
        output: stationOutputSchema,
        ticketMode: ticketModeSchema,
        /** Bonsprache der Station (K-28); null = defaultLocale */
        locale: z.enum(['fr', 'de', 'en']).nullable(),
        routes: z.array(z.strictObject({ printerId: uuidSchema, areaId: uuidSchema.nullable() })).max(50),
      }),
    )
    .max(100),
  printers: z
    .array(
      z.strictObject({
        id: uuidSchema,
        name: z.string().trim().min(1).max(60),
        host: printerHostSchema,
        port: z.int().min(1).max(65_535),
        codePage: z.enum(['CP858', 'CP850', 'CP437', 'CP1252', 'ISO-8859-15']),
        paperWidthMm: z.union([z.literal(80), z.literal(58)]),
        fallbackPrinterId: uuidSchema.nullable(),
        /** Vorab-Statusabfrage (PRT-022); aus für Modelle ohne Rückkanal (K-27) */
        statusQuery: z.boolean(),
        active: z.boolean(),
      }),
    )
    .max(100),
  staff: z
    .array(
      z.strictObject({
        employeeId: uuidSchema,
        displayName: name,
        pinHash: z.string().min(20).max(300).nullable(),
        grants: z.array(z.strictObject({ key: z.string().max(80), constraints: constraintsSchema.nullable() })).max(200),
      }),
    )
    .max(2000),
  devices: z.array(z.strictObject({ id: uuidSchema, type: z.enum(['POS', 'KDS', 'BRIDGE']), publicKeyPem: z.string().min(1).max(4000), active: z.boolean() })).max(500),
  /**
   * Anzeigedaten für die Kassenoberfläche (Modul 2.10, ARC-010): übersetzte Namen, Kategorien,
   * Bereiche, Sortierung. Optional, damit ältere Schnappschüsse gültig bleiben; die Bridge reicht
   * sie über `GET /lan/v1/catalog` an die Tablets weiter (ohne PIN-Hashes und Geräteschlüssel).
   */
  display: z
    .strictObject({
      categories: z.array(z.strictObject({ id: uuidSchema, parentId: uuidSchema.nullable(), name: i18nTextSchema, sortOrder: z.int(), color: z.string().max(20).nullable() })).max(500),
      areas: z.array(z.strictObject({ id: uuidSchema, name: i18nTextSchema, sortOrder: z.int(), planWidth: z.int().min(1).max(10_000), planHeight: z.int().min(1).max(10_000) })).max(100),
      tables: z
        .array(z.strictObject({ id: uuidSchema, shape: z.enum(['ROUND', 'SQUARE', 'RECTANGLE']), x: z.int(), y: z.int(), width: z.int().min(1), height: z.int().min(1), rotation: z.int() }))
        .max(1000),
      products: z.array(z.strictObject({ id: uuidSchema, categoryId: uuidSchema, name: i18nTextSchema, sortOrder: z.int(), defaultCourseId: uuidSchema.nullable() })).max(10_000),
      variants: z.array(z.strictObject({ id: uuidSchema, productId: uuidSchema, name: i18nTextSchema, sortOrder: z.int() })).max(20_000),
      modifierGroups: z.array(z.strictObject({ id: uuidSchema, name: i18nTextSchema })).max(2000),
      modifierOptions: z.array(z.strictObject({ id: uuidSchema, groupId: uuidSchema, name: i18nTextSchema, kitchenName: z.string().max(200).nullable() })).max(20_000),
    })
    .optional(),
  /**
   * Kasseneinstellungen des Standorts (Modul 3.3, DEC-064/065): Steuersätze mit Gültigkeit, Aussteller,
   * Nummernkreise, Kassen mit Belegdrucker und Schublade, Schulungsgeräte. Optional, damit Schnappschüsse
   * ohne Kasse gültig bleiben; ohne diesen Teil lehnt die Bridge Kassenbefehle ab (FINANCE_NOT_CONFIGURED).
   */
  finance: z
    .strictObject({
      taxRates: z.array(z.strictObject({ taxClassId: uuidSchema, saleContext: saleContextRuleSchema, rateBp: z.int().min(0).max(10_000), validFrom: isoDateSchema, validTo: isoDateSchema.nullable() })).max(500),
      taxRounding: z.enum(['PER_RATE', 'PER_LINE']),
      issuer: partySnapshotSchema,
      sequences: z.strictObject({
        RECEIPT: z.strictObject({ sequenceId: uuidSchema, prefix: z.string().regex(/^[A-Z0-9-]{0,12}$/) }),
        INVOICE: z.strictObject({ sequenceId: uuidSchema, prefix: z.string().regex(/^[A-Z0-9-]{0,12}$/) }),
        CREDIT_NOTE: z.strictObject({ sequenceId: uuidSchema, prefix: z.string().regex(/^[A-Z0-9-]{0,12}$/) }),
      }),
      registers: z.array(z.strictObject({ id: uuidSchema, name: name, deviceIds: z.array(uuidSchema).max(50), receiptPrinterId: uuidSchema.nullable(), drawerPrinterId: uuidSchema.nullable(), terminalId: providerRef.nullable().default(null) })).max(50),
      trainingDeviceIds: z.array(uuidSchema).max(50),
      /** Tisch nach dem Schließen: „zu reinigen“ (Standard) oder direkt „frei“ (POS-024) */
      tableAfterClose: z.enum(['CLEANING', 'FREE']),
      /** Beginn des Geschäftstags in Ortszeit, z. B. 05:00 (Nachtbetrieb zählt zum Vortag) */
      businessDayStart: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/),
      receiptLocale: z.enum(['fr', 'de', 'en']),
      /** Pflichtangaben der Belegvorlage (INV-006, PRT-015); ohne Angabe der vorläufige Standard (DEC-067) */
      invoiceRules: invoiceRulesSchema.optional(),
      /** aktive Firmenkunden für die Auswahl an der Kasse (GST-008); ohne E-Mail und Notiz (Datenminimierung) */
      customers: z
        .array(z.strictObject({ id: uuidSchema, name: z.string().max(200), addressLines: z.array(z.string().max(200)).max(6), vatNumber: z.string().max(30).nullable(), extra: z.record(z.string(), z.string().max(200)), locale: z.enum(['fr', 'de', 'en']).nullable() }))
        .max(5000)
        .optional(),
      /** Gutscheine (Modul 3.6b): Spanne für frei wählbaren Wert */
      voucher: z.strictObject({ openMinCents: z.int().min(1), openMaxCents: z.int().min(1) }).optional(),
    })
    .optional(),
});
export type MasterDataSnapshot = z.infer<typeof masterDataSnapshotSchema>;
