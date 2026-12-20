import { describe, expect, it } from 'vitest';
import { type CODE_PAGES, decodeByte, encodeText, printedLength } from './codepage.js';
import { TEST_CHARACTERS } from './layouts/test-page.js';

const roundTrip = (text: string, cp: (typeof CODE_PAGES)[number]) => encodeText(text, cp).map((b) => decodeByte(b, cp)).join('');

describe('[TST-013] [PRT-016] Zeichensätze', () => {
  it('[PRT-016] Euro-Zeichen je Codepage richtig kodiert, sonst lesbarer Ersatz', () => {
    expect(encodeText('€', 'CP858')).toEqual([0xd5]);
    expect(encodeText('€', 'CP1252')).toEqual([0x80]);
    expect(encodeText('€', 'ISO-8859-15')).toEqual([0xa4]);
    expect(roundTrip('12,50 €', 'CP850')).toBe('12,50 EUR');
    expect(roundTrip('12,50 €', 'CP437')).toBe('12,50 EUR');
  });

  it('[PRT-016] französische, deutsche und luxemburgische Zeichen bleiben erhalten', () => {
    for (const line of TEST_CHARACTERS) expect(roundTrip(line, 'CP1252')).toBe(line);
    // ISO-8859-15 hat Œ/œ/Ÿ und €, dafür kein ½/¼
    expect(roundTrip(TEST_CHARACTERS.join(''), 'ISO-8859-15')).toBe(TEST_CHARACTERS.join('').replace('½', '?').replace('¼', '?'));
    // CP858: alle Zeichen außer Œ/œ und Ÿ/ÿ (nicht in der Tabelle) → Ersatz
    expect(roundTrip('Œufs, Bœuf, Ÿ', 'CP858')).toBe('OEufs, Boeuf, Y');
    expect(roundTrip('Gromperekichelcher mat Äppelzooss, Kéisschmier, Rieslingspaschtéit, Straße', 'CP858')).toBe('Gromperekichelcher mat Äppelzooss, Kéisschmier, Rieslingspaschtéit, Straße');
  });

  it('[PRT-016] typografische Zeichen und schmale Leerzeichen werden ersetzt; Unbekanntes wird ?', () => {
    expect(roundTrip('l’entrée “chaude” – 2\u202f€…', 'CP850')).toBe('l\'entrée "chaude" - 2 EUR...');
    expect(roundTrip('Łódź', 'CP858')).toBe('?ódz');
    expect(roundTrip('寿司', 'CP858')).toBe('??');
  });

  it('[PRT-016] [SEC-006] Steuerzeichen aus Freitext werden entfernt (keine Befehlsinjektion über Notizen)', () => {
    expect(encodeText('A\x1b@\x1dV\x00B\n', 'CP858')).toEqual([0x41, 0x40, 0x56, 0x42]);
  });

  it('[PRT-016] Länge nach Ersatz (für Umbruch)', () => {
    expect(printedLength('5 €', 'CP858')).toBe(3);
    expect(printedLength('5 €', 'CP437')).toBe(5);
  });
});
