import type { Prisma } from '../generated/prisma/client.js';
import type { CatalogSeedResult } from './catalog.js';

/**
 * Fiktiver Tischplan und Druckkonfiguration für die Demo-Mandanten (OPS-011, DEC-054, Q-OPS-02).
 * Kein Bezug zum echten Plan von BOHO: Bereiche, Tische, Kapazitäten und IP-Adressen sind erfunden;
 * die Drucker liegen im Dokumentationsnetz 192.0.2.0/24 (RFC 5737) und sind nie erreichbar.
 */
type Tx = Prisma.TransactionClient;
type T3 = { fr: string; de: string; en: string };
const t = (fr: string, de: string, en: string): T3 => ({ fr, de, en });

export interface FloorSeedResult {
  areaIds: Record<string, string>;
  tableIds: Record<string, string>;
  combinationIds: Record<string, string>;
  stationIds: Record<string, string>;
  printerIds: Record<string, string>;
}

type Shape = 'ROUND' | 'SQUARE' | 'RECTANGLE';
const table = (name: string, seats: [number, number], shape: Shape, x: number, y: number, extra: { w?: number; h?: number; accessible?: boolean; stroller?: boolean; priority?: number } = {}) => ({
  name, seatsMin: seats[0], seatsMax: seats[1], shape, x, y,
  width: extra.w ?? (shape === 'RECTANGLE' ? 140 : 80), height: extra.h ?? 80,
  accessible: extra.accessible ?? false, strollerOk: extra.stroller ?? false, priority: extra.priority ?? 0,
});

export async function seedFloor(tx: Tx, tenantId: string, locationId: string, catalog: CatalogSeedResult, opts: { minimal?: boolean } = {}): Promise<FloorSeedResult> {
  const r: FloorSeedResult = { areaIds: {}, tableIds: {}, combinationIds: {}, stationIds: {}, printerIds: {} };

  // --- Bereiche und Tische (TBL-001…004) ------------------------------------------------------
  const areas = [
    { key: 'HALL', name: t('Salle', 'Saal', 'Dining room'), type: 'INDOOR' as const, capacity: 24, weather: false, tables: [
      table('1', [1, 2], 'SQUARE', 60, 60, { accessible: true }), table('2', [1, 2], 'SQUARE', 200, 60), table('3', [2, 4], 'ROUND', 340, 60, { stroller: true }),
      table('4', [2, 4], 'RECTANGLE', 60, 260, { priority: 5 }), table('5', [2, 4], 'RECTANGLE', 260, 260, { priority: 5 }), table('6', [4, 8], 'RECTANGLE', 500, 260, { w: 220, accessible: true, stroller: true }),
    ] },
    { key: 'VERANDA', name: t('Véranda', 'Veranda', 'Veranda'), type: 'VERANDA' as const, capacity: 12, weather: false, tables: [
      table('V1', [2, 4], 'SQUARE', 60, 60), table('V2', [2, 4], 'SQUARE', 220, 60), table('V3', [2, 4], 'SQUARE', 380, 60),
    ] },
    { key: 'TERRACE', name: t('Terrasse', 'Terrasse', 'Terrace'), type: 'TERRACE' as const, capacity: 16, weather: true, tables: [
      table('T1', [2, 4], 'ROUND', 60, 60), table('T2', [2, 4], 'ROUND', 220, 60), table('T3', [2, 4], 'ROUND', 380, 60), table('T4', [2, 4], 'ROUND', 540, 60),
    ] },
  ];
  for (const [i, a] of (opts.minimal ? areas.slice(0, 1) : areas).entries()) {
    const area = await tx.area.create({ data: { tenantId, locationId, name: a.name, type: a.type, capacity: a.capacity, weatherDependent: a.weather, sortOrder: i * 10 } });
    r.areaIds[a.key] = area.id;
    for (const tb of opts.minimal ? a.tables.slice(0, 2) : a.tables) {
      r.tableIds[tb.name] = (await tx.diningTable.create({ data: { tenantId, locationId, areaId: area.id, ...tb } })).id;
    }
  }
  const combos: [string, string[], [number, number]][] = opts.minimal ? [['1+2', ['1', '2'], [3, 4]]] : [['4+5', ['4', '5'], [5, 8]], ['V1+V2+V3', ['V1', 'V2', 'V3'], [8, 12]]];
  for (const [name, tables, [min, max]] of combos) {
    const c = await tx.tableCombination.create({ data: { tenantId, locationId, name, seatsMin: min, seatsMax: max } });
    await tx.tableCombinationTable.createMany({ data: tables.map((n) => ({ tenantId, combinationId: c.id, tableId: r.tableIds[n]! })) });
    r.combinationIds[name] = c.id;
  }

  // --- Stationen, Drucker, Routen (PRT-006/007/019/021) ---------------------------------------
  const stations: [string, T3, 'KITCHEN' | 'BAR' | 'DESSERT', 'SINGLE' | 'COLLECTIVE'][] = [
    ['kitchen', t('Cuisine', 'Küche', 'Kitchen'), 'KITCHEN', 'COLLECTIVE'],
    ['bar', t('Bar', 'Bar', 'Bar'), 'BAR', 'COLLECTIVE'],
    ['dessert', t('Desserts', 'Dessert', 'Desserts'), 'DESSERT', 'SINGLE'],
  ];
  for (const [i, [key, name, type, mode]] of (opts.minimal ? stations.slice(0, 1) : stations).entries()) {
    r.stationIds[key] = (await tx.productionStation.create({ data: { tenantId, key, name, type, ticketMode: mode, sortOrder: i * 10 } })).id;
  }
  const printers: [string, string, string][] = opts.minimal ? [['KITCHEN', 'Cuisine (fictif)', '192.0.2.10']] : [
    ['KITCHEN', 'Cuisine (fictif)', '192.0.2.10'], ['BAR', 'Bar (fictif)', '192.0.2.11'], ['TERRACE_BAR', 'Bar terrasse (fictif)', '192.0.2.12'],
  ];
  for (const [key, name, host] of printers) {
    r.printerIds[key] = (await tx.printer.create({ data: { tenantId, locationId, name, host, model: 'ESC/POS 80 mm (fictif)' } })).id;
  }
  if (!opts.minimal) {
    // Ersatzdrucker: Bar ↔ Küche nur in eine Richtung (PRT-005)
    await tx.printer.update({ where: { id: r.printerIds.BAR! }, data: { fallbackPrinterId: r.printerIds.KITCHEN! } });
    await tx.printer.update({ where: { id: r.printerIds.TERRACE_BAR! }, data: { fallbackPrinterId: r.printerIds.BAR! } });
  }
  const routes: [string, string, string | null][] = opts.minimal ? [['kitchen', 'KITCHEN', null]] : [
    ['kitchen', 'KITCHEN', null], ['dessert', 'KITCHEN', null], ['bar', 'BAR', null], ['bar', 'TERRACE_BAR', 'TERRACE'],
  ];
  for (const [station, printer, area] of routes) {
    await tx.stationRoute.create({ data: { tenantId, stationId: r.stationIds[station]!, printerId: r.printerIds[printer]!, areaId: area ? r.areaIds[area]! : null } });
  }

  // --- Artikel den Stationen zuordnen (CAT-013) -------------------------------------------------
  const assign: [string, string][] = opts.minimal
    ? Object.keys(catalog.productIds).map((k) => [k, 'kitchen'])
    : [['SOUP', 'kitchen'], ['BURGER', 'kitchen'], ['CURRY', 'kitchen'], ['FRIES', 'kitchen'], ['MOUSSE', 'dessert'], ['WATER', 'bar'], ['BEER', 'bar']];
  for (const [product, station] of assign) {
    await tx.product.update({ where: { id: catalog.productIds[product]! }, data: { productionStationId: r.stationIds[station]! } });
  }

  // --- Bereichspreise: Terrasse (CAT-010) -------------------------------------------------------
  if (!opts.minimal) {
    const terrace = await tx.priceList.create({ data: { tenantId, name: 'Terrasse', areaIds: [r.areaIds.TERRACE!], priority: 5 } });
    catalog.priceListIds.TERRACE = terrace.id;
    await tx.priceListItem.create({ data: { tenantId, priceListId: terrace.id, productId: catalog.productIds.WATER!, priceCents: 500 } });
    await tx.priceListItem.create({ data: { tenantId, priceListId: terrace.id, productId: catalog.productIds.BEER!, priceCents: 450 } });
  }
  return r;
}
