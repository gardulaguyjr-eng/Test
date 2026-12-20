import { HIGH_HALF } from './codepage-tables.js';

/** Unterstützte Codepages; identisch mit der Auswahl im Backoffice (printers.codePage). */
export const CODE_PAGES = ['CP858', 'CP850', 'CP437', 'CP1252', 'ISO-8859-15'] as const;
export type CodePage = (typeof CODE_PAGES)[number];

/**
 * Nummer für `ESC t n` nach der Epson-Tabelle. Andere Hersteller weichen teilweise ab;
 * deshalb ist die Codepage je Drucker konfigurierbar und die Testseite prüft sie (PRT-016).
 */
export const ESC_T_NUMBER: Record<CodePage, number> = { CP437: 0, CP850: 2, CP858: 19, CP1252: 16, 'ISO-8859-15': 40 };

/**
 * Ersatz für Zeichen, die eine Codepage nicht kennt (z. B. Œ in CP858, € in CP850).
 * Lieber lesbarer Ersatz als ein Fragezeichen auf dem Küchenbon.
 */
const TRANSLITERATION: Record<string, string> = {
  'Œ': 'OE', 'œ': 'oe', 'Æ': 'AE', 'æ': 'ae', 'Ÿ': 'Y', 'ÿ': 'y', '€': 'EUR', 'ß': 'ss',
  '\u2018': "'", '\u2019': "'", '\u201a': "'", '\u201c': '"', '\u201d': '"', '\u201e': '"', '«': '"', '»': '"',
  '\u2013': '-', '\u2014': '-', '\u2212': '-', '\u2026': '...', '\u00a0': ' ', '\u202f': ' ', '\u2009': ' ', '\u2007': ' ',
  '\u2022': '*', '\u00b7': '.', '\u2192': '->', '\u00d7': 'x',
};

const REVERSE = new Map<CodePage, Map<string, number>>();
function reverse(cp: CodePage): Map<string, number> {
  let m = REVERSE.get(cp);
  if (!m) {
    m = new Map();
    const table = HIGH_HALF[cp];
    for (let i = 0; i < table.length; i++) if (table[i] !== '\ufffd') m.set(table[i]!, 0x80 + i);
    REVERSE.set(cp, m);
  }
  return m;
}

/** Kodiert Text für den Drucker: ASCII direkt, sonst Codepage, sonst Ersatz, sonst `?`. Steuerzeichen werden entfernt. */
export function encodeText(text: string, cp: CodePage): number[] {
  const table = reverse(cp);
  const out: number[] = [];
  const push = (ch: string): void => {
    const code = ch.codePointAt(0)!;
    if (code >= 0x20 && code < 0x7f) out.push(code);
    else if (code < 0x20 || code === 0x7f) return; // keine Steuerzeichen aus Freitext (z. B. ESC in Notizen)
    else {
      const b = table.get(ch);
      if (b !== undefined) out.push(b);
      else if (TRANSLITERATION[ch] !== undefined) for (const c of TRANSLITERATION[ch]) push(c);
      else {
        const base = ch.normalize('NFD')[0]!;
        out.push(base !== ch && base.codePointAt(0)! < 0x7f ? base.codePointAt(0)! : 0x3f);
      }
    }
  };
  for (const ch of text.normalize('NFC')) push(ch);
  return out;
}

/** Dekodiert Druckerbytes (für Simulator und Vorschau). */
export function decodeByte(b: number, cp: CodePage): string {
  if (b < 0x80) return String.fromCharCode(b);
  const ch = HIGH_HALF[cp][b - 0x80]!;
  return ch === '\ufffd' ? '?' : ch;
}

/** Anzahl Druckspalten nach dem Ersatz (z. B. € → EUR in CP850). */
export function printedLength(text: string, cp: CodePage): number {
  return encodeText(text, cp).length;
}
