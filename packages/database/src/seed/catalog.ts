import type { Prisma } from '../generated/prisma/client.js';

/**
 * Fiktiver Katalog für die Demo-Mandanten (OPS-011, DEC-054). Steuersätze, Preise und Artikel sind
 * frei erfunden und ausdrücklich KEINE bestätigten Luxemburger Sätze (TAX-001: die echten Sätze
 * bestätigt der Fiduciaire und trägt der Betreiber im Backoffice ein).
 */
type Tx = Prisma.TransactionClient;
type T3 = { fr: string; de: string; en: string };
const t = (fr: string, de: string, en: string): T3 => ({ fr, de, en });

export interface CatalogSeedResult {
  taxClassIds: Record<string, string>;
  categoryIds: Record<string, string>;
  courseIds: Record<string, string>;
  productIds: Record<string, string>;
  priceListIds: Record<string, string>;
  modifierGroupIds: Record<string, string>;
  labelIds: Record<string, string>;
  posLayoutId: string;
}

const VALID_FROM = new Date('2026-01-01T00:00:00Z');

/** `minimal` legt nur je einen Datensatz pro Tabelle an (Mandant für Isolationstests). */
export async function seedCatalog(tx: Tx, tenantId: string, locationId: string, opts: { minimal?: boolean } = {}): Promise<CatalogSeedResult> {
  const r: CatalogSeedResult = { taxClassIds: {}, categoryIds: {}, courseIds: {}, productIds: {}, priceListIds: {}, modifierGroupIds: {}, labelIds: {}, posLayoutId: '' };

  // --- Steuerklassen mit fiktiven Sätzen --------------------------------------------------------
  const taxClasses: { key: string; name: T3; rates: { ctx: 'DINE_IN' | 'TAKEAWAY' | 'ANY'; bp: number }[] }[] = [
    { key: 'FOOD', name: t('Nourriture (fictif)', 'Speisen (fiktiv)', 'Food (fictitious)'), rates: [{ ctx: 'DINE_IN', bp: 900 }, { ctx: 'TAKEAWAY', bp: 450 }] },
    { key: 'SOFT', name: t('Boissons sans alcool (fictif)', 'Alkoholfreie Getränke (fiktiv)', 'Soft drinks (fictitious)'), rates: [{ ctx: 'ANY', bp: 900 }] },
    { key: 'ALCOHOL', name: t('Boissons alcoolisées (fictif)', 'Alkoholische Getränke (fiktiv)', 'Alcoholic drinks (fictitious)'), rates: [{ ctx: 'ANY', bp: 1950 }] },
    // Mehrzweckgutschein: Verkauf ohne Steuer, Steuer erst bei Einlösung (DEC-065, vom Fiduciaire zu bestätigen)
    { key: 'VOUCHER', name: t('Bon d’achat (fictif)', 'Gutschein (fiktiv)', 'Gift voucher (fictitious)'), rates: [{ ctx: 'ANY', bp: 0 }] },
  ];
  for (const c of opts.minimal ? taxClasses.slice(0, 1) : taxClasses) {
    const tc = await tx.taxClass.create({ data: { tenantId, key: c.key.toLowerCase(), name: c.name } });
    r.taxClassIds[c.key] = tc.id;
    for (const rate of c.rates) {
      await tx.taxRate.create({ data: { tenantId, taxClassId: tc.id, saleContext: rate.ctx, rateBp: rate.bp, validFrom: VALID_FROM } });
    }
  }

  // --- Gänge, Kennzeichnungen, Kategorien --------------------------------------------------------
  const courses: [string, T3][] = [
    ['STARTER', t('Entrée', 'Vorspeise', 'Starter')],
    ['MAIN', t('Plat', 'Hauptgang', 'Main course')],
    ['DESSERT', t('Dessert', 'Dessert', 'Dessert')],
  ];
  for (const [i, [key, name]] of (opts.minimal ? courses.slice(0, 1) : courses).entries()) {
    r.courseIds[key] = (await tx.course.create({ data: { tenantId, name, sortOrder: i * 10 } })).id;
  }
  const labels: [string, T3, string][] = [
    ['vegan', t('Végan', 'Vegan', 'Vegan'), '#2E7D32'],
    ['vegetarian', t('Végétarien', 'Vegetarisch', 'Vegetarian'), '#558B2F'],
    ['spicy', t('Épicé', 'Scharf', 'Spicy'), '#C62828'],
  ];
  for (const [key, name, color] of opts.minimal ? labels.slice(0, 1) : labels) {
    r.labelIds[key] = (await tx.productLabel.create({ data: { tenantId, key, name, color } })).id;
  }
  const categories: [string, T3, string][] = [
    ['FOOD', t('Cuisine', 'Küche', 'Kitchen'), '#8D6E63'],
    ['DRINKS', t('Boissons', 'Getränke', 'Drinks'), '#1565C0'],
    ['MENUS', t('Formules', 'Menüs', 'Set menus'), '#6A1B9A'],
  ];
  for (const [i, [key, name, color]] of (opts.minimal ? categories.slice(0, 1) : categories).entries()) {
    r.categoryIds[key] = (await tx.category.create({ data: { tenantId, name, color, sortOrder: i * 10 } })).id;
  }

  // --- Artikel --------------------------------------------------------------------------------
  type P = { key: string; name: T3; kitchen: string; sku: string; cat: string; tax: string; voucher?: boolean; course?: string; allergens?: string[]; labels?: string[]; dineIn: number; takeaway?: number; happyHour?: number };
  const products: P[] = [
    { key: 'SOUP', name: t('Soupe du jour', 'Tagessuppe', 'Soup of the day'), kitchen: 'SOUPE', sku: 'DEMO-SOUP', cat: 'FOOD', tax: 'FOOD', course: 'STARTER', allergens: ['celery'], labels: ['vegan'], dineIn: 750, takeaway: 650 },
    { key: 'BURGER', name: t('Burger Démo', 'Demo-Burger', 'Demo burger'), kitchen: 'BURGER', sku: 'DEMO-BURGER', cat: 'FOOD', tax: 'FOOD', course: 'MAIN', allergens: ['gluten', 'milk', 'sesame', 'mustard'], dineIn: 1850, takeaway: 1650 },
    { key: 'CURRY', name: t('Curry de légumes', 'Gemüsecurry', 'Vegetable curry'), kitchen: 'CURRY', sku: 'DEMO-CURRY', cat: 'FOOD', tax: 'FOOD', course: 'MAIN', allergens: ['peanuts'], labels: ['vegan', 'spicy'], dineIn: 1690 },
    { key: 'FRIES', name: t('Frites', 'Pommes frites', 'Fries'), kitchen: 'FRITES', sku: 'DEMO-FRIES', cat: 'FOOD', tax: 'FOOD', labels: ['vegan'], dineIn: 450 },
    { key: 'MOUSSE', name: t('Mousse au chocolat', 'Schokoladenmousse', 'Chocolate mousse'), kitchen: 'MOUSSE', sku: 'DEMO-MOUSSE', cat: 'FOOD', tax: 'FOOD', course: 'DESSERT', allergens: ['eggs', 'milk'], labels: ['vegetarian'], dineIn: 790 },
    { key: 'WATER', name: t('Eau plate 50 cl', 'Stilles Wasser 50 cl', 'Still water 50 cl'), kitchen: 'EAU', sku: 'DEMO-WATER', cat: 'DRINKS', tax: 'SOFT', dineIn: 450 },
    { key: 'BEER', name: t('Bière pression', 'Bier vom Fass', 'Draught beer'), kitchen: 'BIERE', sku: 'DEMO-BEER', cat: 'DRINKS', tax: 'ALCOHOL', allergens: ['gluten'], dineIn: 400, happyHour: 300 },
    // Gutschein mit festem Wert (Modul 3.6b, VOU-002)
    { key: 'GIFT_50', name: t('Bon cadeau 50 €', 'Gutschein 50 €', 'Gift voucher €50'), kitchen: 'BON CADEAU', sku: 'DEMO-GIFT-50', cat: 'MENUS', tax: 'VOUCHER', dineIn: 5000, voucher: true },
  ];
  for (const p of opts.minimal ? products.slice(0, 1) : products) {
    const created = await tx.product.create({
      data: {
        tenantId, name: p.name, kitchenName: p.kitchen, sku: p.sku, categoryId: r.categoryIds[p.cat]!, taxClassId: r.taxClassIds[p.tax]!,
        defaultCourseId: p.course ? r.courseIds[p.course]! : null, allergenKeys: p.allergens ?? [], labelKeys: p.labels ?? [], voucher: p.voucher ?? false,
      },
    });
    r.productIds[p.key] = created.id;
  }
  if (!opts.minimal) {
    // Variante (CAT-003)
    const beerXl = await tx.productVariant.create({ data: { tenantId, productId: r.productIds.BEER!, name: t('Bière 50 cl', 'Bier 50 cl', 'Beer 50 cl'), sku: 'DEMO-BEER-50' } });
    // Modifier (CAT-004/005): Garstufe Pflicht, Beilage optional mit Aufpreis
    const doneness = await tx.modifierGroup.create({ data: { tenantId, name: t('Cuisson', 'Garstufe', 'Doneness'), minSelect: 1, maxSelect: 1 } });
    for (const [i, [name, kitchen]] of ([[t('Saignant', 'Blutig', 'Rare'), 'SAIGNANT'], [t('À point', 'Medium', 'Medium'), 'A POINT'], [t('Bien cuit', 'Durch', 'Well done'), 'BIEN CUIT']] as const).entries()) {
      await tx.modifierOption.create({ data: { tenantId, groupId: doneness.id, name, kitchenName: kitchen, sortOrder: i } });
    }
    const extras = await tx.modifierGroup.create({ data: { tenantId, name: t('Suppléments', 'Extras', 'Extras'), minSelect: 0, maxSelect: 3 } });
    await tx.modifierOption.create({ data: { tenantId, groupId: extras.id, name: t('Cheddar', 'Cheddar', 'Cheddar'), kitchenName: '+CHEDDAR', priceDeltaCents: 150, allergenKeys: ['milk'] } });
    await tx.modifierOption.create({ data: { tenantId, groupId: extras.id, name: t('Frites', 'Pommes frites', 'Fries'), kitchenName: '+FRITES', priceDeltaCents: 350, productId: r.productIds.FRIES! } });
    r.modifierGroupIds.DONENESS = doneness.id;
    r.modifierGroupIds.EXTRAS = extras.id;
    await tx.productModifierGroup.create({ data: { tenantId, productId: r.productIds.BURGER!, groupId: doneness.id, sortOrder: 0 } });
    await tx.productModifierGroup.create({ data: { tenantId, productId: r.productIds.BURGER!, groupId: extras.id, sortOrder: 1 } });
    // Menü (CAT-006) mit Festpreis und anteiliger Steueraufteilung (DEC-054)
    const menu = await tx.product.create({
      data: {
        tenantId, type: 'MENU', name: t('Formule midi', 'Mittagsmenü', 'Lunch menu'), kitchenName: 'FORMULE', sku: 'DEMO-MENU-LUNCH',
        categoryId: r.categoryIds.MENUS!, taxClassId: r.taxClassIds.FOOD!, menuPriceRule: { kind: 'FIXED', priceCents: 2400 }, menuTaxSplit: 'PROPORTIONAL_REFERENCE_PRICE',
        availabilityWindows: [{ days: [1, 2, 3, 4, 5], from: '11:30', to: '14:30' }],
      },
    });
    r.productIds.MENU = menu.id;
    const slots: [T3, string, [string, number][]][] = [
      [t('Entrée', 'Vorspeise', 'Starter'), 'STARTER', [['SOUP', 0]]],
      [t('Plat', 'Hauptgang', 'Main'), 'MAIN', [['BURGER', 0], ['CURRY', 0]]],
      [t('Boisson', 'Getränk', 'Drink'), 'MAIN', [['WATER', 0], ['BEER', 150]]],
    ];
    for (const [i, [name, course, options]] of slots.entries()) {
      const slot = await tx.menuSlot.create({ data: { tenantId, menuProductId: menu.id, name, courseId: r.courseIds[course]!, sortOrder: i } });
      for (const [key, surcharge] of options) {
        await tx.menuSlotOption.create({ data: { tenantId, slotId: slot.id, productId: r.productIds[key]!, surchargeCents: surcharge } });
      }
    }
    // Preislisten (CAT-009/010): Standard, Take-away, Happy Hour. Bereichspreise (z. B. Terrasse) folgen
    // mit den Bereichen in Modul 2.3 – eine Liste ohne Bereich gälte sonst überall.
    const std = await tx.priceList.create({ data: { tenantId, name: 'Standard' } });
    const ta = await tx.priceList.create({ data: { tenantId, name: 'Take-away', saleContext: 'TAKEAWAY', priority: 10 } });
    const hh = await tx.priceList.create({ data: { tenantId, name: 'Happy Hour', priority: 20, windows: [{ days: [1, 2, 3, 4, 5], from: '17:00', to: '19:00' }] } });
    r.priceListIds = { STANDARD: std.id, TAKEAWAY: ta.id, HAPPY_HOUR: hh.id };
    for (const p of products) {
      const productId = r.productIds[p.key]!;
      await tx.priceListItem.create({ data: { tenantId, priceListId: std.id, productId, priceCents: p.dineIn } });
      if (p.takeaway) await tx.priceListItem.create({ data: { tenantId, priceListId: ta.id, productId, priceCents: p.takeaway } });
      if (p.happyHour) await tx.priceListItem.create({ data: { tenantId, priceListId: hh.id, productId, priceCents: p.happyHour } });
    }
    await tx.priceListItem.create({ data: { tenantId, priceListId: std.id, productId: r.productIds.BEER!, variantId: beerXl.id, priceCents: 650 } });
  } else {
    const g = await tx.modifierGroup.create({ data: { tenantId, name: t('Option', 'Option', 'Option'), minSelect: 0, maxSelect: 1 } });
    r.modifierGroupIds.DEFAULT = g.id;
    const std = await tx.priceList.create({ data: { tenantId, name: 'Standard' } });
    r.priceListIds.STANDARD = std.id;
    await tx.priceListItem.create({ data: { tenantId, priceListId: std.id, productId: Object.values(r.productIds)[0]!, priceCents: 500 } });
  }

  // --- POS-Tastenlayout (CAT-016) -----------------------------------------------------------
  const tiles = Object.values(r.productIds).map((refId, i) => ({ kind: 'PRODUCT' as const, refId, color: null, row: Math.floor(i / 4), col: i % 4 }));
  r.posLayoutId = (await tx.posLayout.create({ data: { tenantId, name: 'Standard', locationId, pages: [{ name: t('Carte', 'Karte', 'Menu'), tiles }] } })).id;
  return r;
}
