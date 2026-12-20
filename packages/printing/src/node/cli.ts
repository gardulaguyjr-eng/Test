#!/usr/bin/env node
/**
 * Werkzeug für die Inbetriebnahme echter Drucker (manuelle Abnahme, Risiko R2-4):
 *   pnpm --filter @boho/printing print:test-page -- --host 192.168.1.50 --code-page CP858 --width 80
 * Mit --preview wird nichts gesendet, sondern die Vorschau ausgegeben. Ausgabe als JSON.
 */
import { parseArgs } from 'node:util';
import { isUiLocale } from '@boho/translations';
import { CODE_PAGES, type CodePage } from '../codepage.js';
import { columnsFor, renderEscPos, type PaperWidthMm } from '../document.js';
import { buildTestPage } from '../layouts/test-page.js';
import { formatPrinted, parseEscPos } from '../parser.js';
import { sendToPrinter } from './transport.js';

const { values } = parseArgs({
  // „pnpm … print:test-page -- --host …“ reicht das Trennzeichen durch
  args: process.argv.slice(2).filter((a) => a !== '--'),
  options: {
    host: { type: 'string' },
    port: { type: 'string', default: '9100' },
    'code-page': { type: 'string', default: 'CP858' },
    width: { type: 'string', default: '80' },
    locale: { type: 'string', default: 'fr' },
    name: { type: 'string', default: 'BOHO OS' },
    preview: { type: 'boolean', default: false },
    'no-status': { type: 'boolean', default: false },
  },
});
const codePage = values['code-page'] as CodePage;
const width = Number(values.width) as PaperWidthMm;
const port = Number(values.port);
const locale = values.locale;
if (!CODE_PAGES.includes(codePage) || (width !== 80 && width !== 58) || !isUiLocale(locale) || !Number.isInteger(port) || (!values.preview && !values.host)) {
  process.stdout.write(`${JSON.stringify({ error: 'invalid_arguments', codePages: CODE_PAGES, widths: [80, 58] })}\n`);
  process.exit(2);
}
const doc = buildTestPage({ printerName: values.name, host: values.host ?? '-', port, codePage, paperWidthMm: width, printedAt: new Date() }, { locale, timeZone: 'Europe/Luxembourg' });
const bytes = renderEscPos(doc, { codePage, paperWidthMm: width });
if (values.preview) {
  process.stdout.write(`${formatPrinted(parseEscPos(bytes), columnsFor(width))}\n`);
} else {
  const outcome = await sendToPrinter(bytes, { host: values.host!, port, statusQuery: !values['no-status'] });
  process.stdout.write(`${JSON.stringify(outcome)}\n`);
  process.exit(outcome.kind === 'PRINTED' ? 0 : 1);
}
