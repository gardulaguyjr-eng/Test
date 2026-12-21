import type { PosCatalog } from './bridge-client.js';

/** Fiktiver Katalog für Unit-Tests der Kasse (keine echten BOHO-Daten) */
export const U = (n: number) => `0190f3a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
export const LOC = U(2);
export const AREA_IN = U(10);
export const AREA_TERRACE = U(11);
export const T1 = U(21);
export const T_TERRACE = U(23);
export const P_BURGER = U(60);
export const P_BEER = U(61);
export const P_SOLD_OUT = U(62);
export const P_OPEN = U(63);
export const P_HH = U(64);
export const V_LARGE = U(65);
export const G_COOK = U(70);
export const O_RARE = U(71);
export const O_WELL = U(72);
export const G_EXTRA = U(73);
export const O_CHEESE = U(74);
export const PL_STD = U(80);
export const PL_TERRACE = U(81);
export const PL_TAKEAWAY = U(82);
export const COURSE_MAIN = U(90);
export const CAT_FOOD = U(91);
export const CAT_DRINKS = U(92);
const i18n = (fr: string, de: string, en: string) => ({ fr, de, en });
const product = (id: string, name: string, o: Partial<PosCatalog['products'][number]> = {}): PosCatalog['products'][number] => ({
  id, kind: 'SIMPLE', name, kitchenName: name.toUpperCase(), taxClassId: U(30), stationId: U(40), allergenKeys: [], active: true, soldOut: false, soldOutChangedAt: null, windows: null, validFrom: null, validTo: null, variantIds: [], modifierGroupIds: [], voucher: false, ...o,
});

export const catalog: PosCatalog = {
  version: 3,
  locationId: LOC,
  timeZone: 'Europe/Luxembourg',
  defaultLocale: 'fr',
  tables: [
    { id: T1, name: '1', areaId: AREA_IN, seats: 4, active: true },
    { id: T_TERRACE, name: 'T1', areaId: AREA_TERRACE, seats: 4, active: true },
  ],
  courses: [{ id: COURSE_MAIN, name: i18n('Plat', 'Hauptgang', 'Main'), sortOrder: 2 }],
  products: [
    product(P_BURGER, 'Burger Démo', { allergenKeys: ['gluten'], modifierGroupIds: [G_COOK, G_EXTRA] }),
    product(P_BEER, 'Bière Démo', { stationId: U(41), variantIds: [V_LARGE] }),
    product(P_SOLD_OUT, 'Tarte Démo', { soldOut: true }),
    product(P_OPEN, 'Divers', { kind: 'OPEN' }),
    product(P_HH, 'Cocktail Démo', { windows: [{ days: [1, 2, 3, 4, 5, 6, 7], from: '17:00', to: '23:00' }] }),
  ],
  modifierGroups: [
    { id: G_COOK, minSelect: 1, maxSelect: 1, options: [{ id: O_RARE, priceDeltaCents: 0, maxQuantity: 1 }, { id: O_WELL, priceDeltaCents: 0, maxQuantity: 1 }] },
    { id: G_EXTRA, minSelect: 0, maxSelect: 3, options: [{ id: O_CHEESE, priceDeltaCents: 150, maxQuantity: 2 }] },
  ],
  priceLists: [
    { id: PL_STD, areaIds: null, saleContext: 'ANY', windows: null, validFrom: null, validTo: null, priority: 0, prices: [{ productId: P_BURGER, variantId: null, priceCents: 1850 }, { productId: P_BEER, variantId: null, priceCents: 450 }, { productId: P_BEER, variantId: V_LARGE, priceCents: 650 }, { productId: P_HH, variantId: null, priceCents: 900 }] },
    { id: PL_TERRACE, areaIds: [AREA_TERRACE], saleContext: 'ANY', windows: null, validFrom: null, validTo: null, priority: 10, prices: [{ productId: P_BEER, variantId: null, priceCents: 500 }] },
    { id: PL_TAKEAWAY, areaIds: null, saleContext: 'TAKEAWAY', windows: null, validFrom: null, validTo: null, priority: 5, prices: [{ productId: P_BURGER, variantId: null, priceCents: 1700 }] },
  ],
  stations: [{ id: U(40), name: i18n('Cuisine', 'Küche', 'Kitchen') }],
  display: {
    categories: [
      { id: CAT_DRINKS, parentId: null, name: i18n('Boissons', 'Getränke', 'Drinks'), sortOrder: 2, color: null },
      { id: CAT_FOOD, parentId: null, name: i18n('Plats', 'Speisen', 'Food'), sortOrder: 1, color: null },
      { id: U(93), parentId: null, name: i18n('Vide', 'Leer', 'Empty'), sortOrder: 3, color: null },
    ],
    areas: [{ id: AREA_IN, name: i18n('Salle', 'Innen', 'Inside'), sortOrder: 1, planWidth: 1000, planHeight: 700 }],
    tables: [{ id: T1, shape: 'SQUARE', x: 100, y: 100, width: 120, height: 120, rotation: 0 }],
    products: [
      { id: P_BURGER, categoryId: CAT_FOOD, name: i18n('Burger Démo', 'Demo-Burger', 'Demo burger'), sortOrder: 2, defaultCourseId: COURSE_MAIN },
      { id: P_SOLD_OUT, categoryId: CAT_FOOD, name: i18n('Tarte Démo', 'Demo-Tarte', 'Demo tart'), sortOrder: 1, defaultCourseId: null },
      { id: P_OPEN, categoryId: CAT_FOOD, name: i18n('Divers', 'Diverses', 'Misc'), sortOrder: 3, defaultCourseId: null },
      { id: P_BEER, categoryId: CAT_DRINKS, name: i18n('Bière Démo', 'Demo-Bier', 'Demo beer'), sortOrder: 1, defaultCourseId: null },
      { id: P_HH, categoryId: CAT_DRINKS, name: i18n('Cocktail Démo', 'Demo-Cocktail', 'Demo cocktail'), sortOrder: 2, defaultCourseId: null },
    ],
    variants: [{ id: V_LARGE, productId: P_BEER, name: i18n('Grande', 'Groß', 'Large'), sortOrder: 1 }],
    modifierGroups: [
      { id: G_COOK, name: i18n('Cuisson', 'Garstufe', 'Doneness') },
      { id: G_EXTRA, name: i18n('Suppléments', 'Extras', 'Extras') },
    ],
    modifierOptions: [
      { id: O_RARE, groupId: G_COOK, name: i18n('Saignant', 'Blutig', 'Rare'), kitchenName: 'SAIGNANT' },
      { id: O_WELL, groupId: G_COOK, name: i18n('Bien cuit', 'Durch', 'Well done'), kitchenName: null },
      { id: O_CHEESE, groupId: G_EXTRA, name: i18n('Fromage', 'Käse', 'Cheese'), kitchenName: 'FROMAGE' },
    ],
  },
};
