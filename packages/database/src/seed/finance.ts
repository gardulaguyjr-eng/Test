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
 * Kartenzahlung (Modul 3.5): Simulator als Anbieter und ein fiktives Terminal an der Kasse;
 * die API registriert den Simulator nur außerhalb der Produktion (PAY-023).
 * Anzahlung (Modul 3.7): eine bezahlte, fiktive Anzahlung über 50 €.
 */
export async function seedFinance(tx: Tx, tenantId: string, locationId: string, floor: FloorSeedResult, opts: { cardSimulator?: boolean } = {}): Promise<FinanceSeedResult> {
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
  if (opts.cardSimulator) await tx.setting.create({ data: { tenantId, locationId: null, key: 'payment.provider', validFrom: new Date(0), value: 'SIMULATOR' } });
  const bar = floor.printerIds.BAR ?? Object.values(floor.printerIds)[0] ?? null;
  const registerId = (await tx.cashRegister.create({ data: { tenantId, locationId, name: 'Caisse bar', deviceIds: [], receiptPrinterId: bar, drawerPrinterId: bar, terminalId: opts.cardSimulator ? 'SIM-TERM-1' : null } })).id;
  // Anzahlung (Modul 3.7): fiktiver Gast, Eingang per Überweisung, an der Kasse verrechenbar
  if (opts.cardSimulator) {
    const dep = await tx.deposit.create({ data: { tenantId, locationId, reference: DEMO_DEPOSIT_REFERENCE, requiredCents: 5_000, guestName: 'Gast Démo', guestEmail: 'gast@example.com', note: 'fiktiv', createKey: '01900000-0000-7000-8000-00000000de01' } });
    await tx.depositEntry.create({ data: { tenantId, depositId: dep.id, type: 'RECEIVE', amountCents: 5_000, method: 'TRANSFER', externalReference: 'DEMO-VIR-1', idempotencyKey: 'seed-receive' } });
  }
  // Firmenkunde (Modul 3.8a): fiktiv, reservierte Beispieldomäne, Platzhalter-MwSt.-Nummer
  if (opts.cardSimulator) {
    await tx.businessCustomer.create({ data: { tenantId, name: 'Entreprise Démo SA', addressLines: ['10, avenue de l’Exemple', 'L-0000 Démoville'], vatNumber: 'LU11111111', extra: { rcs: 'B000000' }, email: 'factures@entreprise-demo.example.com', locale: 'fr', note: 'fiktiv' } });
  }
  return { sequenceIds, registerId };
}

/** Referenz der fiktiven Anzahlung im Testrestaurant (gültiges Prüfzeichen) */
export const DEMO_DEPOSIT_REFERENCE = 'AZ-DEMX-AZ2Q';
