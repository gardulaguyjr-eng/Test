import { hashSecret } from '@boho/auth';
import type { Command, CommandEnvelope } from '@boho/domain';
import { ROLE_TEMPLATES, type SystemRoleKey } from '@boho/permissions';
import { createTestDevice, type TestDevice } from '@boho/test-utils/device';
import type { MasterDataSnapshot } from '@boho/validation';
import { decodeByte, type AttemptOutcome } from '@boho/printing';
import { BridgeCore, BRIDGE_AUDIENCE } from '../core/bridge.js';
import { ManualClock } from '../core/clock.js';
import { openDatabase, type Db } from '../store/database.js';
import type { PrintTransport } from '../print/spooler.js';

/** Fiktives Testrestaurant (keine echten BOHO-Daten). Adressen aus 192.0.2.0/24 (RFC 5737). */
export const U = (n: number) => `0190f3a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
export const TENANT = U(1);
export const LOC = U(2);
export const AREA_IN = U(10);
export const AREA_TERRACE = U(11);
export const T1 = U(21);
export const T2 = U(22);
export const T_TERRACE = U(23);
export const T_INACTIVE = U(24);
export const TAX_FOOD = U(30);
export const TAX_DRINK = U(31);
export const ST_KITCHEN = U(40);
export const ST_BAR = U(41);
export const ST_KDS = U(42);
export const PR_KITCHEN = U(50);
export const PR_BAR = U(51);
export const PR_TERRACE = U(52);
export const P_BURGER = U(60);
export const P_BEER = U(61);
export const P_SOLD_OUT = U(62);
export const P_OPEN = U(63);
export const G_COOK = U(70);
export const O_RARE = U(71);
export const O_WELL = U(72);
export const G_EXTRA = U(73);
export const O_CHEESE = U(74);
export const PL_STD = U(80);
export const PL_TERRACE = U(81);
export const COURSE_MAIN = U(90);
export const CAT_FOOD = U(91);
export const CAT_DRINKS = U(92);
export const ANNA = U(100); // Service
export const BEN = U(101); // Service
export const CHEF = U(102); // Manager
export const KARL = U(103); // Küche
export const DEV_A = U(200);
export const DEV_B = U(201);
export const DEV_TRAIN = U(202);
export const REG_1 = U(310);
export const SEQ_R = U(300);
export const SEQ_F = U(301);
export const SEQ_G = U(302);
export const PINS: Record<string, string> = { [ANNA]: '2580', [BEN]: '1397', [CHEF]: '8642', [KARL]: '5173' };

const grants = (role: SystemRoleKey) => ROLE_TEMPLATES.find((r) => r.key === role)!.grants.map((g) => ({ key: g.key, constraints: g.constraints ?? null }));

export async function masterData(devices: Record<string, TestDevice>, o: Partial<MasterDataSnapshot> = {}): Promise<MasterDataSnapshot> {
  const pin = (id: string) => hashSecret(PINS[id]!);
  const i18n = (fr: string, de: string, en: string) => ({ fr, de, en });
  const printer = (id: string, name: string, n: number, fallbackPrinterId: string | null) => ({ id, name, host: `192.0.2.${n}`, port: 9100, codePage: 'CP858' as const, paperWidthMm: 80 as const, fallbackPrinterId, statusQuery: true, active: true });
  const product = (id: string, name: string, tax: string, station: string | null, extra: Partial<MasterDataSnapshot['products'][number]> = {}) => ({
    id, kind: 'SIMPLE' as const, name, kitchenName: name.toUpperCase(), taxClassId: tax, stationId: station, allergenKeys: [], active: true, soldOut: false, windows: null, validFrom: null, validTo: null, variantIds: [], modifierGroupIds: [], voucher: false, ...extra,
  });
  return {
    schemaVersion: 1,
    version: 1,
    generatedAt: '2026-12-21T08:00:00.000Z',
    tenantId: TENANT,
    locationId: LOC,
    timeZone: 'Europe/Luxembourg',
    defaultLocale: 'fr',
    tables: [
      { id: T1, name: '1', areaId: AREA_IN, seats: 4, active: true },
      { id: T2, name: '2', areaId: AREA_IN, seats: 2, active: true },
      { id: T_TERRACE, name: 'T1', areaId: AREA_TERRACE, seats: 4, active: true },
      { id: T_INACTIVE, name: '99', areaId: AREA_IN, seats: 2, active: false },
    ],
    courses: [{ id: COURSE_MAIN, name: i18n('Plat', 'Hauptgang', 'Main'), sortOrder: 2 }],
    products: [
      product(P_BURGER, 'Burger Démo', TAX_FOOD, ST_KITCHEN, { allergenKeys: ['gluten', 'milk'], modifierGroupIds: [G_COOK, G_EXTRA] }),
      product(P_BEER, 'Bière Démo', TAX_DRINK, ST_BAR, { allergenKeys: ['gluten'] }),
      product(P_SOLD_OUT, 'Tarte Démo', TAX_FOOD, ST_KITCHEN, { soldOut: true }),
      product(P_OPEN, 'Divers', TAX_FOOD, ST_KITCHEN, { kind: 'OPEN' }),
    ],
    modifierGroups: [
      { id: G_COOK, minSelect: 1, maxSelect: 1, options: [{ id: O_RARE, priceDeltaCents: 0, maxQuantity: 1 }, { id: O_WELL, priceDeltaCents: 0, maxQuantity: 1 }] },
      { id: G_EXTRA, minSelect: 0, maxSelect: 3, options: [{ id: O_CHEESE, priceDeltaCents: 150, maxQuantity: 2 }] },
    ],
    priceLists: [
      { id: PL_STD, areaIds: null, saleContext: 'ANY', windows: null, validFrom: null, validTo: null, priority: 0, prices: [{ productId: P_BURGER, variantId: null, priceCents: 1850 }, { productId: P_BEER, variantId: null, priceCents: 450 }, { productId: P_SOLD_OUT, variantId: null, priceCents: 700 }] },
      { id: PL_TERRACE, areaIds: [AREA_TERRACE], saleContext: 'ANY', windows: null, validFrom: null, validTo: null, priority: 10, prices: [{ productId: P_BEER, variantId: null, priceCents: 500 }] },
    ],
    stations: [
      { id: ST_KITCHEN, name: i18n('Cuisine', 'Küche', 'Kitchen'), output: 'PRINTER', ticketMode: 'COLLECTIVE', locale: null, routes: [{ printerId: PR_KITCHEN, areaId: null }] },
      { id: ST_BAR, name: i18n('Bar', 'Bar', 'Bar'), output: 'PRINTER', ticketMode: 'SINGLE', locale: 'de', routes: [{ printerId: PR_BAR, areaId: null }, { printerId: PR_TERRACE, areaId: AREA_TERRACE }] },
      { id: ST_KDS, name: i18n('Écran', 'Bildschirm', 'Screen'), output: 'KDS', ticketMode: 'COLLECTIVE', locale: null, routes: [] },
    ],
    printers: [printer(PR_KITCHEN, 'Cuisine', 10, PR_BAR), printer(PR_BAR, 'Bar', 11, null), printer(PR_TERRACE, 'Terrasse', 12, PR_BAR)],
    staff: [
      { employeeId: ANNA, displayName: 'Anna', pinHash: await pin(ANNA), grants: grants('SERVICE') },
      { employeeId: BEN, displayName: 'Ben', pinHash: await pin(BEN), grants: grants('SERVICE') },
      { employeeId: CHEF, displayName: 'Chef', pinHash: await pin(CHEF), grants: grants('MANAGER') },
      { employeeId: KARL, displayName: 'Karl', pinHash: await pin(KARL), grants: grants('KITCHEN') },
    ],
    devices: Object.entries(devices).map(([id, d]) => ({ id, type: 'POS' as const, publicKeyPem: d.publicKeyPem, active: true })),
    display: {
      categories: [
        { id: CAT_FOOD, parentId: null, name: i18n('Plats', 'Speisen', 'Food'), sortOrder: 1, color: null },
        { id: CAT_DRINKS, parentId: null, name: i18n('Boissons', 'Getränke', 'Drinks'), sortOrder: 2, color: null },
      ],
      areas: [
        { id: AREA_IN, name: i18n('Salle', 'Innen', 'Inside'), sortOrder: 1, planWidth: 1000, planHeight: 700 },
        { id: AREA_TERRACE, name: i18n('Terrasse', 'Terrasse', 'Terrace'), sortOrder: 2, planWidth: 1000, planHeight: 700 },
      ],
      tables: [
        { id: T1, shape: 'SQUARE', x: 100, y: 100, width: 120, height: 120, rotation: 0 },
        { id: T2, shape: 'ROUND', x: 300, y: 100, width: 100, height: 100, rotation: 0 },
        { id: T_TERRACE, shape: 'RECTANGLE', x: 100, y: 100, width: 200, height: 100, rotation: 0 },
        { id: T_INACTIVE, shape: 'SQUARE', x: 500, y: 100, width: 100, height: 100, rotation: 0 },
      ],
      products: [
        { id: P_BURGER, categoryId: CAT_FOOD, name: i18n('Burger Démo', 'Demo-Burger', 'Demo burger'), sortOrder: 1, defaultCourseId: COURSE_MAIN },
        { id: P_SOLD_OUT, categoryId: CAT_FOOD, name: i18n('Tarte Démo', 'Demo-Tarte', 'Demo tart'), sortOrder: 2, defaultCourseId: null },
        { id: P_OPEN, categoryId: CAT_FOOD, name: i18n('Divers', 'Diverses', 'Misc'), sortOrder: 3, defaultCourseId: null },
        { id: P_BEER, categoryId: CAT_DRINKS, name: i18n('Bière Démo', 'Demo-Bier', 'Demo beer'), sortOrder: 1, defaultCourseId: null },
      ],
      variants: [],
      modifierGroups: [
        { id: G_COOK, name: i18n('Cuisson', 'Garstufe', 'Doneness') },
        { id: G_EXTRA, name: i18n('Suppléments', 'Extras', 'Extras') },
      ],
      modifierOptions: [
        { id: O_RARE, groupId: G_COOK, name: i18n('Saignant', 'Blutig', 'Rare'), kitchenName: 'SAIGNANT' },
        { id: O_WELL, groupId: G_COOK, name: i18n('Bien cuit', 'Durch', 'Well done'), kitchenName: 'BIEN CUIT' },
        { id: O_CHEESE, groupId: G_EXTRA, name: i18n('Fromage', 'Käse', 'Cheese'), kitchenName: 'FROMAGE' },
      ],
    },
    finance: {
      taxRates: [
        // fiktive Sätze zum Testen der Rechenregeln, nicht die Luxemburger Sätze (Q-LEG-03)
        { taxClassId: TAX_FOOD, saleContext: 'DINE_IN', rateBp: 300, validFrom: '2020-01-01', validTo: null },
        { taxClassId: TAX_FOOD, saleContext: 'TAKEAWAY', rateBp: 800, validFrom: '2020-01-01', validTo: null },
        { taxClassId: TAX_DRINK, saleContext: 'ANY', rateBp: 1700, validFrom: '2020-01-01', validTo: null },
      ],
      taxRounding: 'PER_RATE',
      issuer: { name: 'Restaurant Démo SARL', addressLines: ['1, rue de l’Exemple', 'L-0000 Démoville'], vatNumber: 'LU00000000', extra: {} },
      sequences: { RECEIPT: { sequenceId: SEQ_R, prefix: 'R-' }, INVOICE: { sequenceId: SEQ_F, prefix: 'F-' }, CREDIT_NOTE: { sequenceId: SEQ_G, prefix: 'G-' } },
      registers: [{ id: REG_1, name: 'Bar', deviceIds: [DEV_A, DEV_TRAIN], receiptPrinterId: PR_BAR, drawerPrinterId: PR_BAR, terminalId: 'SIM-TERM-1' }],
      trainingDeviceIds: [DEV_TRAIN],
      tableAfterClose: 'CLEANING',
      businessDayStart: '05:00',
      receiptLocale: 'fr',
    },
    ...o,
  };
}

/** Steuerbarer Drucker: liefert vorgegebene Ergebnisse und merkt sich den Ausdruck. */
export class FakePrinters {
  readonly printed: { printerId: string; text: string }[] = [];
  private readonly outcomes = new Map<string, AttemptOutcome[]>();
  fail(printerId: string, ...outcomes: AttemptOutcome[]): void {
    this.outcomes.set(printerId, outcomes);
  }
  readonly transport: PrintTransport = async (data, printer) => {
    const queue = this.outcomes.get(printer.id);
    const o = queue && queue.length > 0 ? queue.shift()! : { kind: 'PRINTED' as const };
    if (o.kind !== 'NOT_PRINTED') this.printed.push({ printerId: printer.id, text: Array.from(data, (b) => decodeByte(b, printer.codePage)).join('') });
    return o;
  };
}

export interface Harness {
  db: Db;
  clock: ManualClock;
  bridge: BridgeCore;
  printers: FakePrinters;
  devices: Record<string, TestDevice>;
  md: MasterDataSnapshot;
  reopen(): BridgeCore;
}

export async function harness(path = ':memory:'): Promise<Harness> {
  const devices = { [DEV_A]: createTestDevice(), [DEV_B]: createTestDevice(), [DEV_TRAIN]: createTestDevice() };
  const db = openDatabase(path);
  const clock = new ManualClock(Date.parse('2026-12-21T11:00:00Z'));
  const printers = new FakePrinters();
  const make = () => new BridgeCore({ db, clock, tenantId: TENANT, locationId: LOC, transport: printers.transport });
  const bridge = make();
  const md = await masterData(devices);
  bridge.applyMasterData(md);
  return { db, clock, bridge, printers, devices, md, reopen: make };
}

export const assertionFor = (h: Harness, deviceId: string) => h.devices[deviceId]!.assertion(deviceId, `${BRIDGE_AUDIENCE}:${LOC}`);

let n = 5000;
export function envelope(command: Command, o: Partial<CommandEnvelope> = {}): CommandEnvelope {
  n++;
  return { eventId: U(n), schemaVersion: 1, issuedAt: '2026-12-21T11:00:00.000Z', deviceId: DEV_A, actorId: ANNA, approvedBy: null, command, ...o };
}
export const burgerLine = (lineId: string, o: Record<string, unknown> = {}) => ({
  lineId,
  product: { productId: P_BURGER, variantId: null, sku: null, name: 'Burger Démo', kitchenName: 'BURGER DÉMO', taxClassId: TAX_FOOD, stationId: ST_KITCHEN, allergenKeys: ['gluten', 'milk'], unitPriceCents: 1850, priceListId: PL_STD, openItem: false, manualPrice: false },
  quantity: 1,
  modifiers: [{ optionId: O_RARE, groupId: G_COOK, name: 'Saignant', kitchenName: 'SAIGNANT', priceDeltaCents: 0, quantity: 1, allergenKeys: [] }],
  note: null, kitchenNote: null, seat: null, courseId: COURSE_MAIN, hold: false, components: null,
  ...o,
});
export const beerLine = (lineId: string, priceCents = 450, priceListId = PL_STD) => ({
  lineId,
  product: { productId: P_BEER, variantId: null, sku: null, name: 'Bière Démo', kitchenName: 'BIÈRE DÉMO', taxClassId: TAX_DRINK, stationId: ST_BAR, allergenKeys: ['gluten'], unitPriceCents: priceCents, priceListId, openItem: false, manualPrice: false },
  quantity: 2, modifiers: [], note: null, kitchenNote: null, seat: null, courseId: null, hold: false, components: null,
});
