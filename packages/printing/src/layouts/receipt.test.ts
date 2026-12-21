import { describe, expect, it } from 'vitest';
import { renderEscPos } from '../document.js';
import { formatPrinted, parseEscPos } from '../parser.js';
import { buildCashClosing, buildInvoiceReceipt, buildVoucherReceipt, buildProvisionalReceipt, formatMoney, formatRate, type ReceiptInvoice } from './receipt.js';

// Fiktiver Beleg (keine echten BOHO-Daten)
const ISSUER = { name: 'Restaurant Démo SARL', addressLines: ['1, rue de l’Exemple', 'L-0000 Démoville'], vatNumber: 'LU00000000' };
const INV: ReceiptInvoice = {
  type: 'RECEIPT', number: 'R-000042', training: false, businessDate: '2026-12-21', issuedAt: '2026-12-21T20:15:00Z',
  order: { number: 17, serviceType: 'TABLE' }, splitPart: null, corrects: null, issuer: ISSUER, customer: null,
  lines: [
    { kind: 'ITEM', name: 'Burger Démo', details: ['Saignant'], quantity: { num: 2, den: 1 }, grossBeforeDiscountCents: 3_700, discountCents: 370, grossCents: 3_330 },
    { kind: 'ITEM', name: 'Bière', details: [], quantity: { num: 1, den: 2 }, grossBeforeDiscountCents: 225, discountCents: 0, grossCents: 225 },
  ],
  taxSummary: [
    { rateBp: 300, grossCents: 3_330, netCents: 3_233, taxCents: 97 },
    { rateBp: 1700, grossCents: 225, netCents: 192, taxCents: 33 },
  ],
  totalGrossCents: 3_555, totalNetCents: 3_425, totalTaxCents: 130,
  payments: [{ method: 'CASH', amountCents: 3_555, tipCents: 145 }], tipCents: 145,
};
const print = (doc: ReturnType<typeof buildInvoiceReceipt>, extra?: { drawerKick?: boolean }) => {
  const p = parseEscPos(renderEscPos(doc, { codePage: 'CP858', paperWidthMm: 80 }, extra));
  return { text: formatPrinted(p, 48), events: p.events };
};

describe('[TST-057] [PRT-013] Kassenbelege', () => {
  it('[PRT-013] [TAX-006] [INV-018] Kassenbeleg mit Steuerzusammenfassung, Trinkgeld, Prüfwert (FR, Winterzeit)', () => {
    const { text } = print(buildInvoiceReceipt(INV, { locale: 'fr', timeZone: 'Europe/Luxembourg', tableNames: ['4'], hash: 'ab'.repeat(32) }));
    expect(text).toContain('TICKET DE CAISSE');
    expect(text).toContain('N° R-000042');
    expect(text).toContain('21.12.2026 21:15');
    expect(text).toContain('Table : 4');
    expect(text).toMatch(/2 × Burger Démo\s+37,00 €/);
    expect(text).toMatch(/Remise\s+-3,70 €/);
    expect(text).toMatch(/1\/2 × Bière\s+2,25 €/);
    expect(text).toContain('3 % : HT 32,33 € TVA 0,97 € TTC 33,30 €');
    expect(text).toMatch(/Pourboire\s+1,45 €/);
    expect(text).toContain('Contrôle : abababababababab');
    expect(text).not.toContain('FORMATION');
  });

  it('[INV-017] [INV-009] Schulungsbeleg und Duplikat sind gekennzeichnet; Gutschrift mit Verweis (DE)', () => {
    const training = print(buildInvoiceReceipt({ ...INV, training: true, number: null }, { locale: 'de', timeZone: 'Europe/Luxembourg' })).text;
    expect(training.match(/TRAINING [–-] KEIN BELEG/g)).toHaveLength(2);
    const dup = print(buildInvoiceReceipt(INV, { locale: 'de', timeZone: 'Europe/Luxembourg', duplicate: { copyNo: 2 } })).text;
    expect(dup).toContain('DUPLIKAT NR. 2');
    const cn = print(buildInvoiceReceipt({ ...INV, type: 'CREDIT_NOTE', number: 'G-000001', corrects: { number: 'R-000042' }, totalGrossCents: -3_555, customer: { name: 'Firma Beispiel SA', addressLines: ['2, place Démo'], vatNumber: 'LU11111111' } }, { locale: 'de', timeZone: 'Europe/Luxembourg' })).text;
    expect(cn).toContain('GUTSCHRIFT');
    expect(cn).toContain('Korrektur zu Beleg R-000042');
    expect(cn).toMatch(/SUMME\s+-35,55 €/);
    expect(cn).toContain('USt-IdNr.: LU11111111');
  });

  it('[PRT-014] Schubladenimpuls vor dem Druck', () => {
    const { events } = print(buildInvoiceReceipt(INV, { locale: 'en', timeZone: 'Europe/Luxembourg' }), { drawerKick: true });
    expect(events[0]).toEqual({ type: 'drawer', pin: 0 });
    expect(events.filter((e) => e.type === 'unknown')).toEqual([]);
  });

  it('[PRT-013] Zwischenrechnung ohne Nummer, Kassenabschluss mit Differenz (EN)', () => {
    const prov = print(buildProvisionalReceipt({ orderNumber: 17, tableNames: ['4'], count: 2, totalCents: 4_600, openCents: 2_750, lines: [{ name: 'Burger Démo', quantity: 2, grossCents: 3_700 }], at: '2026-07-01T19:00:00Z', issuer: ISSUER }, { locale: 'en', timeZone: 'Europe/Luxembourg' })).text;
    expect(prov.match(/PROVISIONAL BILL [–-] NOT AN INVOICE/g)).toHaveLength(2);
    expect(prov).toContain('01.07.2026 21:00'); // Sommerzeit
    expect(prov).toMatch(/Still open\s+€27.50/);
    const closing = print(buildCashClosing({ registerName: 'Bar', openedAt: '2026-12-21T09:00:00Z', closedAt: '2026-12-21T23:00:00Z', totals: { openingFloatCents: 10_000, salesCents: 4_800, refundsCents: 0, payInCents: 2_000, payOutCents: 500, tipOutCents: 0, safeDropCents: 10_000, correctionsCents: 0, drawerOpensWithoutSale: 1, expectedCents: 6_300 }, countedCents: 6_250, differenceCents: -50 }, { locale: 'en', timeZone: 'Europe/Luxembourg' })).text;
    expect(closing).toContain('CASH CLOSING');
    expect(closing).toMatch(/Expected\s+€63.00/);
    expect(closing).toMatch(/Difference\s+-€0.50/);
  });

  it('[VOU-001] Gutscheinbon mit Wert, Code in Vierergruppen, Gültigkeit und Belegverweis; Nachdruck als Duplikat (DE, FR)', () => {
    const input = { code: 'ABCD2345EFGH6789', amountCents: 5_000, validUntil: '2029-12-21', invoiceNumber: 'R-000043', issuedAt: '2026-12-21T19:30:00Z', issuer: ISSUER };
    const de = print(buildVoucherReceipt(input, { locale: 'de', timeZone: 'Europe/Luxembourg' })).text;
    expect(de).toContain('GUTSCHEIN');
    expect(de).toContain('ABCD-2345-EFGH-6789');
    expect(de).toContain('Gültig bis 21.12.2029');
    expect(de).toContain('Verkauft mit Beleg R-000043');
    expect(de).toContain('21.12.2026');
    expect(de).not.toMatch(/DUPLIKAT/);
    const fr = print(buildVoucherReceipt({ ...input, duplicate: true }, { locale: 'fr', timeZone: 'Europe/Luxembourg' })).text;
    expect(fr).toContain('BON CADEAU');
    expect(fr).toMatch(/DUPLICATA/);
  });

  it('Beträge und Sätze werden deterministisch formatiert', () => {
    expect(formatMoney(123_456, 'fr')).toBe('1234,56 €');
    expect(formatMoney(-5, 'de')).toBe('-0,05 €');
    expect(formatMoney(0, 'en')).toBe('€0.00');
    expect(formatRate(1700, 'de')).toBe('17 %');
    expect(formatRate(1550, 'fr')).toBe('15,5 %');
    expect(formatRate(825, 'en')).toBe('8.25%');
  });
});
