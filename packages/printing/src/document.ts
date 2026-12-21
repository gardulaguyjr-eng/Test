import { CMD, LF } from './escpos.js';
import { ESC_T_NUMBER, encodeText, printedLength, type CodePage } from './codepage.js';

/** Druckdokument: unabhängig von Drucker und Codepage; Layouts erzeugen es, Renderer setzen es um (PRT-024). */
export type Align = 'left' | 'center' | 'right';
export type Size = 'normal' | 'wide' | 'tall' | 'large';
export interface TextStyle {
  align?: Align;
  bold?: boolean;
  size?: Size;
  invert?: boolean;
}
export type Block =
  | { kind: 'text'; text: string; style?: TextStyle }
  /** links und rechts auf einer Zeile (z. B. „Tisch 4“ … „19:42“) */
  | { kind: 'columns'; left: string; right: string; style?: TextStyle }
  | { kind: 'rule'; char?: '-' | '=' }
  | { kind: 'feed'; lines: number };
export interface PrintDocument {
  blocks: Block[];
}
export type PaperWidthMm = 80 | 58;
export interface RenderOptions {
  codePage: CodePage;
  paperWidthMm: PaperWidthMm;
}
export interface Line {
  text: string;
  style: Required<TextStyle>;
}

/** Zeichen je Zeile in Schrift A (12×24): 80 mm → 48, 58 mm → 32 (PRT-017). */
export function columnsFor(paperWidthMm: PaperWidthMm): number {
  return paperWidthMm === 80 ? 48 : 32;
}
const widthFactor = (s: Size): 1 | 2 => (s === 'wide' || s === 'large' ? 2 : 1);
const heightFactor = (s: Size): 1 | 2 => (s === 'tall' || s === 'large' ? 2 : 1);

/** Bricht Text an Wortgrenzen um; zu lange Wörter werden hart getrennt. Gemessen wird nach dem Codepage-Ersatz. */
export function wrap(text: string, width: number, cp: CodePage): string[] {
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    // führende Einrückung bleibt erhalten und gilt auch für Folgezeilen (z. B. „   + Modifier“)
    const indent = /^ */.exec(paragraph)![0].slice(0, Math.max(0, width - 1));
    const inner = width - indent.length;
    const start = out.length;
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      let w = word;
      while (printedLength(w, cp) > inner) {
        if (line) { out.push(line); line = ''; }
        let cut = inner;
        while (printedLength(w.slice(0, cut), cp) > inner) cut--;
        out.push(w.slice(0, cut));
        w = w.slice(cut);
      }
      const candidate = line ? `${line} ${w}` : w;
      if (printedLength(candidate, cp) <= inner) line = candidate;
      else { out.push(line); line = w; }
    }
    out.push(line);
    if (indent) for (let k = start; k < out.length; k++) if (out[k]) out[k] = indent + out[k];
  }
  return out;
}

const fullStyle = (s: TextStyle = {}): Required<TextStyle> => ({ align: s.align ?? 'left', bold: s.bold ?? false, size: s.size ?? 'normal', invert: s.invert ?? false });

/** Legt Zeilen fest (gemeinsame Grundlage beider Renderer, damit Vorschau und Druck übereinstimmen). */
export function layoutLines(doc: PrintDocument, opts: RenderOptions): Line[] {
  const cols = columnsFor(opts.paperWidthMm);
  const lines: Line[] = [];
  for (const b of doc.blocks) {
    if (b.kind === 'feed') for (let i = 0; i < b.lines; i++) lines.push({ text: '', style: fullStyle() });
    else if (b.kind === 'rule') lines.push({ text: (b.char ?? '-').repeat(cols), style: fullStyle() });
    else {
      const style = fullStyle(b.style);
      const width = Math.floor(cols / widthFactor(style.size));
      if (b.kind === 'text') {
        for (const t of wrap(b.text, width, opts.codePage)) lines.push({ text: t, style });
      } else {
        const right = b.right.trim();
        const rightLen = printedLength(right, opts.codePage);
        const leftLines = wrap(b.left, Math.max(1, width - rightLen - 1), opts.codePage);
        leftLines.forEach((l, i) => {
          if (i < leftLines.length - 1) return lines.push({ text: l, style: { ...style, align: 'left' } });
          const pad = Math.max(1, width - printedLength(l, opts.codePage) - rightLen);
          lines.push({ text: `${l}${' '.repeat(pad)}${right}`, style: { ...style, align: 'left' } });
        });
      }
    }
  }
  return lines;
}

/** ESC/POS-Bytes für einen Bon; deterministisch (gleiche Eingabe → gleiche Bytes, PRT-024). */
export function renderEscPos(doc: PrintDocument, opts: RenderOptions, extra: { cut?: boolean; drawerKick?: boolean } = {}): Uint8Array {
  const out: number[] = [...CMD.init, ...CMD.codePage(ESC_T_NUMBER[opts.codePage])];
  // Schublade zuerst öffnen, damit das Rückgeld nicht auf den Druck wartet (PRT-014)
  if (extra.drawerKick) out.push(...CMD.drawerKick);
  for (const l of layoutLines(doc, opts)) {
    const s = l.style;
    const styled = s.bold || s.invert || s.size !== 'normal' || s.align !== 'left';
    if (styled) out.push(...CMD.align(s.align), ...CMD.bold(s.bold), ...CMD.size(widthFactor(s.size), heightFactor(s.size)), ...CMD.invert(s.invert));
    // invertierte Zeilen auf volle Breite auffüllen, damit ein geschlossener Block entsteht
    const width = Math.floor(columnsFor(opts.paperWidthMm) / widthFactor(s.size));
    const text = s.invert ? l.text + ' '.repeat(Math.max(0, width - printedLength(l.text, opts.codePage))) : l.text;
    out.push(...encodeText(text, opts.codePage), LF);
    if (styled) out.push(...CMD.align('left'), ...CMD.bold(false), ...CMD.size(1, 1), ...CMD.invert(false));
  }
  if (extra.cut !== false) out.push(...CMD.feed(3), ...CMD.cut);
  return Uint8Array.from(out);
}
