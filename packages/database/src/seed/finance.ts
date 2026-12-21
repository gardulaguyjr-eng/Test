import type { Tx } from '../client.js';
import type { FloorSeedResult } from './floor.js';

export interface FinanceSeedResult {
  sequenceIds: Record<'RECEIPT' | 'INVOICE' | 'CREDIT_NOTE', string>;
  registerId: string;
}

/**
 * Fiktive Kasseneinstellungen für das Testrestaurant (Modul 3.4): drei Nummernkreise, ein
 * fiktiver Aussteller (keine echte Firma, keine echte MwSt.-Nummer) und eine Kasse am Bardrucker.
 * Geräte werden erst beim Koppeln bekannt und daher hier nicht zugeordnet.
 */
export async function seedFinance(tx: Tx, tenantId: string, locationId: string, floor: FloorSeedResult): Promise<FinanceSeedResult> {
  const prefixes = { RECEIPT: 'T', INVOICE: 'F', CREDIT_NOTE: 'G' } as const;
  const sequenceIds = {} as FinanceSeedResult['sequenceIds'];
  for (const type of ['RECEIPT', 'INVOICE', 'CREDIT_NOTE'] as const) {
    sequenceIds[type] = (await tx.numberSequence.create({ data: { tenantId, locationId, type, prefix: prefixes[type] } })).id;
  }
  await tx.setting.create({
    data: {
      tenantId, locationId, key: 'finance.issuer', validFrom: new Date(0),
      value: { name: 'Restaurant Démo SARL (fictif)', addressLines: ['1, rue de l’Exemple', 'L-0000 Démo'], vatNumber: 'LU00000000', extra: {} },
    },
  });
  const bar = floor.printerIds.BAR ?? Object.values(floor.printerIds)[0] ?? null;
  const registerId = (await tx.cashRegister.create({ data: { tenantId, locationId, name: 'Caisse bar', deviceIds: [], receiptPrinterId: bar, drawerPrinterId: bar } })).id;
  return { sequenceIds, registerId };
}
