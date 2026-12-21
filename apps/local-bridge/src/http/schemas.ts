import { z } from 'zod';
import { uuidSchema } from '@boho/validation';

export const deviceTokenBody = z.strictObject({ deviceId: uuidSchema, assertion: z.string().min(1).max(4000) });
export const pinBody = z.strictObject({ employeeId: uuidSchema, pin: z.string().regex(/^\d{4,6}$/) });
export const commandBody = z.strictObject({ command: z.unknown(), approval: pinBody.optional() });
export const soldOutBody = z.strictObject({ productId: uuidSchema, soldOut: z.boolean() });
export const testPageBody = z.strictObject({ locale: z.enum(['fr', 'de', 'en']).default('fr') });
export const idParams = z.strictObject({ id: uuidSchema });
