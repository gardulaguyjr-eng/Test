import { z } from 'zod';
import { ORDER_SCHEMA_VERSION, type Command, type CommandEnvelope } from '@boho/domain';
import { allergenKeySchema } from './catalog.js';
import { uuidSchema } from './common.js';

/**
 * Bestellbefehle (OFF-003, OFF-021): Schema für alles, was Kasse → Bridge → Cloud überträgt.
 * Die fachlichen Regeln (Mengen, Zustände, Rechte) prüft zusätzlich `applyCommand` in `@boho/domain`.
 * Unbekannte Felder werden abgelehnt (strictObject), damit kein Gerät stillschweigend Daten verliert.
 */
const MAX_TEXT = 200;
const text = z.string().trim().min(1).max(MAX_TEXT);
const optText = text.nullable();
const reason = z.string().trim().min(1).max(MAX_TEXT);
const qty = z.int().min(1).max(999);
const cents = z.int().min(-1_000_000_00).max(1_000_000_00);
const nonNegCents = z.int().min(0).max(1_000_000_00);
const seat = z.int().min(1).max(99).nullable();
const ids = (max: number) => z.array(uuidSchema).min(1).max(max);
const timestamp = z.iso.datetime({ offset: true });

export const discountSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('PERCENT'), bp: z.int().min(1).max(10_000) }),
  z.strictObject({ kind: z.literal('AMOUNT'), cents: z.int().min(1).max(1_000_000_00) }),
]);

export const modifierSnapshotSchema = z.strictObject({
  optionId: uuidSchema,
  groupId: uuidSchema,
  name: text,
  kitchenName: text,
  priceDeltaCents: cents,
  quantity: z.int().min(1).max(99),
  allergenKeys: z.array(allergenKeySchema).max(14),
});

export const productSnapshotSchema = z.strictObject({
  productId: uuidSchema.nullable(),
  variantId: uuidSchema.nullable(),
  sku: z.string().max(64).nullable(),
  name: text,
  kitchenName: text,
  taxClassId: uuidSchema,
  stationId: uuidSchema.nullable(),
  allergenKeys: z.array(allergenKeySchema).max(14),
  unitPriceCents: nonNegCents,
  priceListId: uuidSchema.nullable(),
  openItem: z.boolean(),
  manualPrice: z.boolean(),
  /** nur bei Menüs: Verfahren der Steueraufteilung (TAX-005); fehlt es, gilt der Standard (DEC-063) */
  menuTaxSplit: z.enum(['PROPORTIONAL_REFERENCE_PRICE', 'MENU_TAX_CLASS']).optional(),
});

export const componentSnapshotSchema = z.strictObject({
  productId: uuidSchema,
  variantId: uuidSchema.nullable(),
  name: text,
  kitchenName: text,
  taxClassId: uuidSchema,
  stationId: uuidSchema.nullable(),
  allergenKeys: z.array(allergenKeySchema).max(14),
  /** Einzelpreis des Bestandteils als Gewicht der Steueraufteilung (TAX-005) */
  referencePriceCents: nonNegCents.optional(),
});

const modifiers = z.array(modifierSnapshotSchema).max(50);

export const newLineSchema = z.strictObject({
  lineId: uuidSchema,
  product: productSnapshotSchema,
  quantity: qty,
  modifiers,
  note: optText,
  kitchenNote: optText,
  seat,
  courseId: uuidSchema.nullable(),
  hold: z.boolean(),
  components: z
    .array(
      z.strictObject({
        componentId: uuidSchema,
        slotId: uuidSchema,
        product: componentSnapshotSchema,
        surchargeCents: cents,
        modifiers,
        courseId: uuidSchema.nullable(),
      }),
    )
    .min(1)
    .max(20)
    .nullable(),
});

const order = { orderId: uuidSchema };
export const commandSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('order.open'),
    ...order,
    serviceType: z.enum(['TABLE', 'COUNTER', 'TAKEAWAY']),
    tableIds: z.array(uuidSchema).max(20),
    guestCount: z.int().min(1).max(500).nullable(),
    customerName: optText,
    pickupAt: timestamp.nullable(),
  }),
  z.strictObject({ type: z.literal('order.setGuests'), ...order, guestCount: z.int().min(1).max(500) }),
  z.strictObject({ type: z.literal('order.addLine'), ...order, line: newLineSchema }),
  z.strictObject({
    type: z.literal('order.updateLine'),
    ...order,
    lineId: uuidSchema,
    changes: z.strictObject({ quantity: qty.optional(), note: optText.optional(), kitchenNote: optText.optional(), seat: seat.optional(), courseId: uuidSchema.nullable().optional(), modifiers: modifiers.optional() }),
  }),
  z.strictObject({ type: z.literal('order.removeLine'), ...order, lineId: uuidSchema }),
  z.strictObject({ type: z.literal('order.holdLines'), ...order, lineIds: ids(200), held: z.boolean() }),
  z.strictObject({ type: z.literal('order.send'), ...order, sendId: uuidSchema, lineIds: ids(200).nullable() }),
  z.strictObject({ type: z.literal('order.fireCourse'), ...order, sendId: uuidSchema, courseId: uuidSchema }),
  z.strictObject({ type: z.literal('order.resend'), ...order, sendId: uuidSchema, ofSendId: uuidSchema }),
  z.strictObject({ type: z.literal('order.voidLine'), ...order, lineId: uuidSchema, quantity: qty, reason }),
  z.strictObject({ type: z.literal('order.returnLine'), ...order, lineId: uuidSchema, quantity: qty, reason }),
  z.strictObject({ type: z.literal('order.setLineDiscount'), ...order, lineId: uuidSchema, discount: discountSchema.nullable(), reason }),
  z.strictObject({ type: z.literal('order.setDiscount'), ...order, discount: discountSchema.nullable(), reason }),
  z.strictObject({ type: z.literal('order.setAllergyNote'), ...order, seat, note: optText }),
  z.strictObject({ type: z.literal('order.move'), ...order, toTableIds: ids(20) }),
  z.strictObject({ type: z.literal('order.moveLines'), ...order, lineIds: ids(200), toOrderId: uuidSchema }),
  z.strictObject({ type: z.literal('order.merge'), ...order, intoOrderId: uuidSchema }),
  z.strictObject({ type: z.literal('order.transfer'), ...order, toEmployeeId: uuidSchema }),
  z.strictObject({ type: z.literal('order.cancel'), ...order, reason }),
  z.strictObject({ type: z.literal('table.setStatus'), tableId: uuidSchema, status: z.enum(['FREE', 'CLEANING']) }),
]);

export const commandEnvelopeSchema = z.strictObject({
  eventId: uuidSchema,
  schemaVersion: z.literal(ORDER_SCHEMA_VERSION),
  issuedAt: timestamp,
  deviceId: uuidSchema,
  actorId: uuidSchema,
  approvedBy: uuidSchema.nullable(),
  command: commandSchema,
});

// Typprüfung Schema ↔ Domäne: Was das Schema durchlässt, versteht `applyCommand` (Schema darf strenger sein,
// z. B. Allergen-Schlüssel als Enum), und jeder Befehlstyp der Domäne hat ein Schema. Bricht beim Kompilieren.
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const parsedIsCommand: Command = {} as z.output<typeof commandSchema>;
const parsedIsEnvelope: CommandEnvelope = {} as z.output<typeof commandEnvelopeSchema>;
const allTypesCovered: Equals<z.output<typeof commandSchema>['type'], Command['type']> = true;
void parsedIsCommand;
void parsedIsEnvelope;
void allTypesCovered;
