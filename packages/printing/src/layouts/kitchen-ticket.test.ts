import { describe, expect, it } from 'vitest';
import { columnsFor, renderEscPos, type PaperWidthMm } from '../document.js';
import type { CodePage } from '../codepage.js';
import { formatPrinted, parseEscPos } from '../parser.js';
import { buildKitchenTicket, splitTickets, type KitchenTicketInput } from './kitchen-ticket.js';
import { buildTestPage } from './test-page.js';

// Fiktiver Bon (keine echten BOHO-Daten)
const BASE: KitchenTicketInput = {
  stationName: 'Cuisine',
  serviceType: 'TABLE',
  tableNames: ['4', '5'],
  guestCount: 6,
  staffName: 'Alex D.',
  createdAt: '2026-12-20T18:42:10Z', // Winterzeit: 19:42 in Luxemburg
  orderNumber: '1042',
  ticketNumber: '17',
  flags: [],
  courses: [
    { key: 'MAIN', name: 'Plat', sortOrder: 2 },
    { key: 'STARTER', name: 'Entrée', sortOrder: 1 },
  ],
  items: [
    { quantity: 2, name: 'BURGER', modifiers: ['Saignant', 'Sans oignons'], note: 'Frites à part', seat: 2, allergenKeys: ['gluten', 'milk'], courseKey: 'MAIN' },
    { quantity: 1, name: 'SOUPE', modifiers: [], allergenKeys: ['celery'], courseKey: 'STARTER' },
    { quantity: 1, name: 'ŒUF COCOTTE', modifiers: [], allergenKeys: [], courseKey: 'STARTER' },
  ],
  orderAllergyNote: 'Table : allergie aux fruits à coque (réservation)',
};

const print = (input: KitchenTicketInput, locale: 'fr' | 'de' | 'en' = 'fr', codePage: CodePage = 'CP858', paperWidthMm: PaperWidthMm = 80) => {
  const p = parseEscPos(renderEscPos(buildKitchenTicket(input, { locale, timeZone: 'Europe/Luxembourg' }), { codePage, paperWidthMm }));
  expect(p.events.filter((e) => e.type === 'unknown')).toEqual([]);
  return formatPrinted(p, columnsFor(paperWidthMm));
};

describe('[TST-030] [TST-013] [PRT-008] [PRT-009] [PRT-010] Küchenbon', () => {
  it('[PRT-024] [PRT-008] [PRT-009] Sammelbon FR, 80 mm, CP858 (Snapshot)', async () => {
    await expect(print(BASE)).toMatchFileSnapshot('./__snapshots__/kitchen-fr-80.txt');
  });

  it('[PRT-024] [PRT-010] [PRT-011] Nachsendung mit Wiederholungskennzeichen DE, 58 mm (Snapshot)', async () => {
    await expect(print({ ...BASE, flags: ['RESEND', 'RETRY'], items: BASE.items.slice(0, 1), orderAllergyNote: null }, 'de', 'CP858', 58)).toMatchFileSnapshot('./__snapshots__/kitchen-de-58-retry.txt');
  });

  it('[PRT-024] [PRT-010] Storno EN, CP1252 (Snapshot)', async () => {
    await expect(print({ ...BASE, flags: ['VOID'], serviceType: 'TAKEAWAY', tableNames: [], customerName: 'Martin', guestCount: null, items: [BASE.items[1]!], orderAllergyNote: null }, 'en', 'CP1252')).toMatchFileSnapshot('./__snapshots__/kitchen-en-void.txt');
  });

  it('[PRT-009] Allergien oben als invertierter Block und an der Position', () => {
    const out = print(BASE).split('\n');
    const block = out.findIndex((l) => l.includes('ALLERGIES'));
    const firstItem = out.findIndex((l) => l.includes('x SOUPE'));
    expect(block).toBeGreaterThan(0);
    expect(block).toBeLessThan(firstItem);
    expect(out[block]).toMatch(/^BIW/);
    expect(out[block + 1]).toMatch(/^BI .*Céleri, Céréales contenant du gluten, Lait/);
    expect(out.some((l) => /^BI .*! ALLERGIE : Céréales contenant du gluten, Lait/.test(l))).toBe(true);
    expect(out.some((l) => /^BI .*fruits à coque/.test(l))).toBe(true);
  });

  it('[PRT-008] Gänge in Reihenfolge, Zeit in Europe/Luxembourg auch bei Sommerzeit', () => {
    const out = print({ ...BASE, createdAt: '2026-07-01T10:05:00Z' });
    expect(out.indexOf('-- Entrée --')).toBeLessThan(out.indexOf('-- Plat --'));
    expect(out).toMatch(/Tables 4\+5 +12:05/);
    expect(out).toContain('01.07.2026');
  });

  it('[PRT-010] Kennzeichnungen stehen vor allem anderen, in fester Reihenfolge', () => {
    const out = print({ ...BASE, flags: ['RESEND', 'REPRINT', 'EMERGENCY'] }).split('\n');
    expect(out.slice(0, 3).map((l) => l.replace(/^\S+\s*\|\s*/, ''))).toEqual(['SECOURS', 'RÉIMPRESSION', 'SUITE']);
    expect(out[0]).toMatch(/^BIWH/);
  });

  it('[PRT-008] ohne Allergien kein Allergieblock; Theke ohne Tisch', () => {
    const out = print({ ...BASE, serviceType: 'COUNTER', tableNames: [], items: [{ ...BASE.items[2]!, courseKey: null }], orderAllergyNote: null });
    expect(out).not.toContain('-- '); // ohne Gangzuordnung keine Gangzeile
    expect(out).not.toContain('ALLERGIE');
    expect(out).toMatch(/Comptoir/);
  });

  it('[PRT-007] Einzelbon: ein Bon je Position mit eigener Bonnummer', () => {
    const single = splitTickets(BASE, 'SINGLE');
    expect(single.map((t) => [t.ticketNumber, t.items.length])).toEqual([['17-1', 1], ['17-2', 1], ['17-3', 1]]);
    expect(splitTickets(BASE, 'COLLECTIVE')).toEqual([BASE]);
  });

  it('[PRT-024] gleiche Eingabe → identische Bytes', () => {
    const r = () => renderEscPos(buildKitchenTicket(BASE, { locale: 'fr', timeZone: 'Europe/Luxembourg' }), { codePage: 'CP858', paperWidthMm: 80 });
    expect(r()).toEqual(r());
  });
});

describe('[TST-030] [PRT-012] [PRT-016] Testseite', () => {
  it('[PRT-012] [PRT-016] Testseite mit Konfiguration, allen Sonderzeichen und Lineal (Snapshot)', async () => {
    const doc = buildTestPage({ printerName: 'Cuisine (fictif)', host: '192.0.2.10', port: 9100, codePage: 'CP858', paperWidthMm: 80, printedAt: '2026-12-20T09:00:00Z' }, { locale: 'fr', timeZone: 'Europe/Luxembourg' });
    await expect(formatPrinted(parseEscPos(renderEscPos(doc, { codePage: 'CP858', paperWidthMm: 80 })), 48)).toMatchFileSnapshot('./__snapshots__/test-page-fr-80.txt');
    const de58 = formatPrinted(parseEscPos(renderEscPos(buildTestPage({ printerName: 'Bar', host: 'bar.local', port: 9100, codePage: 'CP1252', paperWidthMm: 58, printedAt: '2026-12-20T09:00:00Z' }, { locale: 'de', timeZone: 'Europe/Luxembourg' }), { codePage: 'CP1252', paperWidthMm: 58 })), 32);
    expect(de58).toContain('TESTSEITE');
    expect(de58).toContain('ÀÂÄÆÇÉÈÊËÎÏÔÖŒÙÛÜŸ'); // CP1252 kennt alle Zeichen
    expect(de58).toContain('12345678901234567890123456789012');
  });
});
