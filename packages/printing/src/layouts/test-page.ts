import { translate, type Locale } from '@boho/translations';
import { columnsFor, type Block, type PaperWidthMm, type PrintDocument } from '../document.js';
import type { CodePage } from '../codepage.js';
import { formatDateTime } from './format.js';

/** Alle Sonderzeichen, die BOHO OS auf Bons erwartet (FR, DE, LB, €; PRT-016). */
export const TEST_CHARACTERS = [
  'àâäæçéèêëîïôöœùûüÿ',
  'ÀÂÄÆÇÉÈÊËÎÏÔÖŒÙÛÜŸ',
  'ß € £ ° « » ½ ¼ ² ³ µ ± §',
] as const;

export interface TestPageInput {
  printerName: string;
  host: string;
  port: number;
  codePage: CodePage;
  paperWidthMm: PaperWidthMm;
  printedAt: Date | string;
}

/** Testseite je Drucker (PRT-012): Konfiguration, Sonderzeichen, Breitenlineal, Schriftstile. */
export function buildTestPage(input: TestPageInput, opts: { locale: Locale; timeZone: string }): PrintDocument {
  const t = (key: string, vars?: Record<string, string | number>) => translate(opts.locale, `print.test.${key}`, vars);
  const cols = columnsFor(input.paperWidthMm);
  const { date, time } = formatDateTime(input.printedAt, opts.timeZone);
  const ruler = Array.from({ length: cols }, (_, i) => String((i + 1) % 10)).join('');
  const blocks: Block[] = [
    { kind: 'text', text: t('title'), style: { align: 'center', bold: true, size: 'large' } },
    { kind: 'text', text: input.printerName, style: { align: 'center', bold: true } },
    { kind: 'rule' },
    { kind: 'text', text: t('address', { host: input.host, port: input.port }) },
    { kind: 'text', text: t('codePage', { codePage: input.codePage }) },
    { kind: 'text', text: t('paper', { width: input.paperWidthMm, columns: cols }) },
    { kind: 'text', text: `${date} ${time}` },
    { kind: 'rule' },
    { kind: 'text', text: t('characters'), style: { bold: true } },
    ...TEST_CHARACTERS.map((c): Block => ({ kind: 'text', text: c })),
    { kind: 'rule' },
    { kind: 'text', text: t('ruler'), style: { bold: true } },
    { kind: 'text', text: ruler },
    { kind: 'rule' },
    { kind: 'text', text: t('styleBold'), style: { bold: true } },
    { kind: 'text', text: t('styleInverted'), style: { invert: true } },
    { kind: 'text', text: t('styleLarge'), style: { size: 'large' } },
    { kind: 'rule' },
    { kind: 'text', text: t('end') },
  ];
  return { blocks };
}
