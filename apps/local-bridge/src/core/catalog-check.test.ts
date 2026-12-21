import { describe, expect, it } from 'vitest';
import { createLocationState, type Command } from '@boho/domain';
import { Catalog, checkCommand } from './catalog-check.js';
import { AREA_IN, G_COOK, O_RARE, O_WELL, P_BEER, P_BURGER, T1, T2, TAX_DRINK, TAX_FOOD, ST_BAR, ST_KITCHEN, U, beerLine, burgerLine, masterData } from '../test/fixtures.js';

const AT = new Date('2026-12-21T11:00:00Z');
async function setup() {
  const md = await masterData({});
  const P_MENU = U(64);
  const P_LUNCH = U(65);
  md.products.push(
    { id: P_MENU, kind: 'MENU', name: 'Menu Démo', kitchenName: 'MENU', taxClassId: TAX_FOOD, stationId: null, allergenKeys: [], active: true, soldOut: false, windows: null, validFrom: null, validTo: null, variantIds: [], modifierGroupIds: [], voucher: false },
    { id: P_LUNCH, kind: 'SIMPLE', name: 'Plat midi', kitchenName: 'MIDI', taxClassId: TAX_FOOD, stationId: ST_KITCHEN, allergenKeys: [], active: true, soldOut: false, windows: [{ days: [1, 2, 3, 4, 5], from: '11:30', to: '14:00' }], validFrom: null, validTo: null, variantIds: [U(66)], modifierGroupIds: [], voucher: false },
  );
  md.priceLists[0]!.prices.push({ productId: P_MENU, variantId: null, priceCents: 3200 }, { productId: P_LUNCH, variantId: null, priceCents: 1400 });
  const catalog = new Catalog(md);
  const state = createLocationState(md.locationId, [T1, T2]);
  state.orders[U(500)] = { orderId: U(500), number: 1, serviceType: 'TAKEAWAY', tableIds: [], guestCount: null, customerName: null, pickupAt: null, status: 'OPEN', ownerId: U(100), openedAt: AT.toISOString(), lastActivityAt: AT.toISOString(), lines: [{ ...burgerLine(U(600)), kitchen: 'PENDING', components: null, voidedQuantity: 0, returnedQuantity: 0, discount: null, addedBy: U(100), addedAt: AT.toISOString(), sentAt: null }], discount: null, allergyNotes: [], sends: [], version: 1 } as never;
  const check = (cmd: Command, soldOut = new Map<string, boolean>(), at = AT) => checkCommand(cmd, catalog, state, soldOut, at);
  return { check, P_MENU, P_LUNCH };
}
const component = (componentId: string, productId: string, o: Record<string, unknown> = {}) => ({ componentId, slotId: U(67), product: { productId, variantId: null, name: 'x', kitchenName: 'X', taxClassId: TAX_FOOD, stationId: ST_KITCHEN, allergenKeys: [] }, surchargeCents: 0, modifiers: [], courseId: null, ...o });

describe('[TST-048] [K-31] Katalogprüfung der Bridge', () => {
  it('Mitnahme nutzt die Take-away-Preise; Zeitfenster und Varianten werden geprüft', async () => {
    const { check, P_LUNCH } = await setup();
    expect(check({ type: 'order.addLine', orderId: U(500), line: beerLine(U(601)) } as Command)).toBeNull();
    const lunch = { ...beerLine(U(602)), product: { ...beerLine(U(0)).product, productId: P_LUNCH, taxClassId: TAX_FOOD, stationId: ST_KITCHEN, unitPriceCents: 1400 } };
    expect(check({ type: 'order.addLine', orderId: U(500), line: lunch } as Command, new Map(), new Date('2026-12-21T08:00:00Z'))).toMatchObject({ code: 'PRODUCT_UNAVAILABLE', details: { reason: 'OUT_OF_HOURS' } }); // 09:00 Ortszeit
    expect(check({ type: 'order.addLine', orderId: U(500), line: { ...lunch, product: { ...lunch.product, variantId: U(66) } } } as Command, new Map(), new Date('2026-12-21T12:00:00Z'))).toBeNull();
    expect(check({ type: 'order.addLine', orderId: U(500), line: { ...lunch, product: { ...lunch.product, variantId: U(99) } } } as Command, new Map(), new Date('2026-12-21T12:00:00Z'))).toMatchObject({ code: 'SNAPSHOT_MISMATCH' });
    expect(check({ type: 'order.addLine', orderId: U(999), line: beerLine(U(603)) } as Command)).toBeNull(); // Domäne meldet ORDER_NOT_FOUND
  });

  it('Menüs: Bestandteile müssen existieren, verfügbar sein und zur Steuerklasse passen', async () => {
    const { check, P_MENU } = await setup();
    const menu = (components: unknown) => ({ type: 'order.addLine', orderId: U(500), line: { ...beerLine(U(610)), product: { ...beerLine(U(0)).product, productId: P_MENU, taxClassId: TAX_FOOD, stationId: null, unitPriceCents: 3200 }, components } }) as Command;
    expect(check(menu(null))).toMatchObject({ code: 'SNAPSHOT_MISMATCH', details: { field: 'components' } });
    expect(check(menu([component(U(1), P_BURGER, { modifiers: [{ optionId: O_RARE, groupId: G_COOK, name: 's', kitchenName: 'S', priceDeltaCents: 0, quantity: 1, allergenKeys: [] }] })]))).toBeNull();
    expect(check(menu([component(U(1), U(998))]))).toMatchObject({ code: 'UNKNOWN_PRODUCT' });
    expect(check(menu([component(U(1), P_BEER)]))).toMatchObject({ code: 'SNAPSHOT_MISMATCH' }); // Bier ist Getränke-Steuerklasse
    expect(check(menu([component(U(1), P_BURGER, { product: { productId: P_BURGER, variantId: null, name: 'x', kitchenName: 'X', taxClassId: TAX_FOOD, stationId: ST_KITCHEN, allergenKeys: [] } })]), new Map([[P_BURGER, true]]))).toMatchObject({ code: 'PRODUCT_UNAVAILABLE' });
    void TAX_DRINK;
    void ST_BAR;
  });

  it('Modifier-Änderung, Tischwechsel und Tischstatus', async () => {
    const { check } = await setup();
    const mods = (optionId: string, priceDeltaCents = 0) => [{ optionId, groupId: G_COOK, name: 'x', kitchenName: 'X', priceDeltaCents, quantity: 1, allergenKeys: [] }];
    expect(check({ type: 'order.updateLine', orderId: U(500), lineId: U(600), changes: { modifiers: mods(O_WELL) } })).toBeNull();
    expect(check({ type: 'order.updateLine', orderId: U(500), lineId: U(600), changes: { modifiers: mods(O_WELL, 100) } })).toMatchObject({ code: 'PRICE_MISMATCH' });
    expect(check({ type: 'order.updateLine', orderId: U(500), lineId: U(600), changes: { modifiers: mods(U(999)) } })).toMatchObject({ code: 'MODIFIER_INVALID' });
    expect(check({ type: 'order.updateLine', orderId: U(500), lineId: U(600), changes: { quantity: 2 } })).toBeNull();
    expect(check({ type: 'order.updateLine', orderId: U(500), lineId: U(999), changes: { modifiers: [] } })).toBeNull();
    expect(check({ type: 'order.move', orderId: U(500), toTableIds: [U(998)] })).toMatchObject({ code: 'UNKNOWN_TABLE' });
    expect(check({ type: 'order.move', orderId: U(500), toTableIds: [T2] })).toBeNull();
    expect(check({ type: 'table.setStatus', tableId: U(998), status: 'FREE' })).toMatchObject({ code: 'UNKNOWN_TABLE' });
    expect(check({ type: 'table.setStatus', tableId: T1, status: 'FREE' })).toBeNull();
    expect(check({ type: 'order.cancel', orderId: U(500), reason: 'x' })).toBeNull();
    void AREA_IN;
  });
});
