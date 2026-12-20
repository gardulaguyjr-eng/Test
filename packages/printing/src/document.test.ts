import { describe, expect, it } from 'vitest';
import { columnsFor, layoutLines, renderEscPos, wrap, type PrintDocument } from './document.js';
import { formatPrinted, parseEscPos } from './parser.js';

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex').replace(/(..)/g, '$1 ').trim();

describe('[TST-030] [PRT-024] [PRT-017] Dokument und Renderer', () => {
  it('[PRT-017] Spalten je Papierbreite', () => {
    expect(columnsFor(80)).toBe(48);
    expect(columnsFor(58)).toBe(32);
  });

  it('[PRT-024] Umbruch an Wortgrenzen, lange Wörter hart getrennt, Breite nach Ersatz gemessen', () => {
    expect(wrap('Entrecôte grillée sauce béarnaise', 12, 'CP858')).toEqual(['Entrecôte', 'grillée', 'sauce', 'béarnaise']);
    expect(wrap('Rindfleischsuppenterrine', 10, 'CP858')).toEqual(['Rindfleisc', 'hsuppenter', 'rine']);
    expect(wrap('Prix 10 €', 8, 'CP850')).toEqual(['Prix 10', '€']);
    expect(wrap('', 10, 'CP858')).toEqual(['']);
    expect(wrap('   + sauce au poivre vert', 14, 'CP858')).toEqual(['   + sauce au', '   poivre vert']);
  });

  it('[PRT-024] Spaltenzeile: rechts bündig, linke Seite umbrochen', () => {
    const lines = layoutLines({ blocks: [{ kind: 'columns', left: 'Table 12', right: '19:42' }, { kind: 'columns', left: 'Un nom de table vraiment beaucoup trop long pour une ligne', right: '19:42' }] }, { codePage: 'CP858', paperWidthMm: 58 });
    expect(lines.map((l) => l.text)).toEqual(['Table 12                   19:42', 'Un nom de table vraiment', 'beaucoup trop long pour', 'une ligne                  19:42']);
  });

  it('[PRT-024] Bytes sind deterministisch und exakt wie erwartet', () => {
    const doc: PrintDocument = { blocks: [{ kind: 'text', text: 'Café 2 €' }, { kind: 'text', text: 'X', style: { bold: true, align: 'center' } }] };
    const a = renderEscPos(doc, { codePage: 'CP858', paperWidthMm: 80 });
    expect(renderEscPos(doc, { codePage: 'CP858', paperWidthMm: 80 })).toEqual(a);
    expect(hex(a)).toBe(
      '1b 40 1b 74 13 ' + // Init, Codepage 19 (CP858)
        '43 61 66 82 20 32 20 d5 0a ' + // „Café 2 €“
        '1b 61 01 1b 45 01 1d 21 00 1d 42 00 58 0a 1b 61 00 1b 45 00 1d 21 00 1d 42 00 ' + // zentriert, fett, zurückgesetzt
        '1b 64 03 1d 56 42 03', // Vorschub und Schnitt
    );
  });

  it('[PRT-024] invertierte Zeilen werden auf volle Breite aufgefüllt (geschlossener Block)', () => {
    const p = parseEscPos(renderEscPos({ blocks: [{ kind: 'text', text: 'ALLERGIE', style: { invert: true } }] }, { codePage: 'CP858', paperWidthMm: 58 }));
    expect(p.lines[0]).toMatchObject({ invert: true, text: 'ALLERGIE'.padEnd(32) });
    expect(p.events.filter((e) => e.type === 'unknown')).toEqual([]);
  });

  it('[PRT-024] Vorschau zeigt Stile und Ausrichtung', () => {
    const p = parseEscPos(renderEscPos({ blocks: [{ kind: 'text', text: 'TITRE', style: { size: 'large', bold: true, align: 'center' } }, { kind: 'rule', char: '=' }, { kind: 'text', text: 'droite', style: { align: 'right' } }] }, { codePage: 'CP858', paperWidthMm: 58 }));
    expect(formatPrinted(p, 32)).toMatchInlineSnapshot(`
      "BWH |     TITRE
          |================================
          |                          droite
          |
          |
          |
      ✂✂✂✂✂✂✂✂"
    `);
  });
});
