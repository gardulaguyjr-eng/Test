#!/usr/bin/env node
// Findet fest codierte sichtbare Texte in den Oberflächen (I18N-003, TST-019).
// Analysiert TSX mit dem TypeScript-Parser: JSX-Textknoten mit Buchstaben sowie
// Text-Attribute (aria-label, title, placeholder, alt, label) mit String-Literalen.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { ROOT } from './requirements.mjs';

const UI_DIRS = ['apps/admin-web/src', 'apps/pos-web/src'];
const TEXT_ATTRS = new Set(['aria-label', 'title', 'placeholder', 'alt', 'label']);

function walk(d, out = []) {
  for (const f of readdirSync(d)) {
    if (['node_modules', '.next', 'dist'].includes(f)) continue;
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (f.endsWith('.tsx')) out.push(p);
  }
  return out;
}

const findings = [];
for (const dir of UI_DIRS) {
  for (const file of walk(join(ROOT, dir))) {
    const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const report = (node, text) => {
      const { line } = sf.getLineAndCharacterOfPosition(node.getStart());
      findings.push(`${relative(ROOT, file)}:${line + 1}: "${text}"`);
    };
    const visit = (node) => {
      if (ts.isJsxText(node)) {
        const text = node.text.trim();
        if (/\p{L}/u.test(text)) report(node, text);
      } else if (ts.isJsxAttribute(node) && TEXT_ATTRS.has(node.name.getText(sf)) && node.initializer) {
        const init = node.initializer;
        const lit = ts.isStringLiteral(init) ? init : ts.isJsxExpression(init) && init.expression && ts.isStringLiteral(init.expression) ? init.expression : null;
        if (lit && /\p{L}/u.test(lit.text)) report(node, `${node.name.getText(sf)}="${lit.text}"`);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
}
if (findings.length) {
  console.error('Fest codierte Texte gefunden (über @boho/translations ausgeben):\n' + findings.join('\n'));
  process.exit(1);
}
console.log('check-hardcoded-text: OK');
