import { z } from 'zod';
import { uuidSchema } from '@boho/validation';

export const deviceTokenBody = z.strictObject({ deviceId: uuidSchema, assertion: z.string().min(1).max(4000) });
export const pinBody = z.strictObject({ employeeId: uuidSchema, pin: z.string().regex(/^\d{4,6}$/) });
export const commandBody = z.strictObject({ command: z.unknown(), approval: pinBody.optional() });
export const soldOutBody = z.strictObject({ productId: uuidSchema, soldOut: z.boolean() });
export const testPageBody = z.strictObject({ locale: z.enum(['fr', 'de', 'en']).default('fr') });
export const idParams = z.strictObject({ id: uuidSchema });
/** Gutschein einlösen (Modul 3.6b); der Code geht nur an die Cloud, nie ins Journal */
export const depositLookupBody = z.strictObject({ reference: z.string().trim().min(8).max(20) });
export const depositApplyBody = z.strictObject({ billId: uuidSchema, paymentId: uuidSchema, reference: z.string().trim().min(8).max(20), amountCents: z.int().min(1).max(10_000_000) });
export const voucherRedeemBody = z.strictObject({ billId: uuidSchema, paymentId: uuidSchema, code: z.string().trim().min(4).max(60), amountCents: z.int().min(1).max(10_000_000) });
/** Kopplung über die Bridge: wie `POST /devices/pair` der Cloud, nur Kassen- und Küchengeräte */
export const pairBody = z.strictObject({ code: z.string().trim().min(4).max(20), publicKeyPem: z.string().min(1).max(2000), appVersion: z.string().max(40).optional() });
