import { decodeByte, ESC_T_NUMBER, type CodePage } from './codepage.js';
import { DLE, ESC, GS, LF } from './escpos.js';

/** Eine vom (virtuellen) Drucker ausgegebene Zeile */
export interface PrintedLine {
  text: string;
  align: 'left' | 'center' | 'right';
  bold: boolean;
  width: 1 | 2;
  height: 1 | 2;
  invert: boolean;
}
export type ParserEvent =
  | { type: 'status'; n: number }
  | { type: 'probe'; n: number }
  | { type: 'cut' }
  | { type: 'drawer'; pin: number }
  | { type: 'unknown'; byte: number };

const CP_BY_NUMBER = new Map(Object.entries(ESC_T_NUMBER).map(([k, v]) => [v, k as CodePage]));

/**
 * Streaming-Parser für die von uns erzeugte ESC/POS-Teilmenge. Wird vom Simulator (PRT-025) und für
 * Snapshot-Tests (PRT-024) genutzt; unbekannte Befehle werden gemeldet, damit Fehler im Renderer auffallen.
 */
export class EscPosParser {
  readonly lines: PrintedLine[] = [];
  readonly events: ParserEvent[] = [];
  codePage: CodePage = 'CP437';
  private buf: number[] = [];
  private line = '';
  private state = { align: 'left' as PrintedLine['align'], bold: false, width: 1 as 1 | 2, height: 1 as 1 | 2, invert: false };
  /** Wird für Statusabfragen sofort beim Eintreffen aufgerufen */
  constructor(private readonly onEvent: (e: ParserEvent) => void = () => undefined) {}

  push(chunk: Uint8Array | number[]): void {
    for (const b of chunk) this.buf.push(b);
    let i = 0;
    const need = (n: number) => i + n <= this.buf.length;
    while (i < this.buf.length) {
      const b = this.buf[i]!;
      if (b === ESC || b === GS || b === DLE) {
        if (!need(2)) break;
        const c = this.buf[i + 1]!;
        const key = `${b}:${c}`;
        const argc: Record<string, number> = { [`${ESC}:64`]: 0, [`${ESC}:116`]: 1, [`${ESC}:97`]: 1, [`${ESC}:69`]: 1, [`${ESC}:100`]: 1, [`${GS}:33`]: 1, [`${GS}:66`]: 1, [`${GS}:114`]: 1, [`${DLE}:4`]: 1, [`${GS}:86`]: 2, [`${ESC}:112`]: 3 };
        const n = argc[key];
        if (n === undefined) { this.emit({ type: 'unknown', byte: b }); i += 1; continue; }
        if (!need(2 + n)) break;
        const a = this.buf[i + 2] ?? 0;
        this.command(key, a);
        i += 2 + n;
      } else if (b === LF) {
        this.flush();
        i++;
      } else {
        if (b < 0x20) this.emit({ type: 'unknown', byte: b });
        else this.line += decodeByte(b, this.codePage);
        i++;
      }
    }
    this.buf = this.buf.slice(i);
  }

  private command(key: string, a: number): void {
    const s = this.state;
    switch (key) {
      case `${ESC}:64`: Object.assign(s, { align: 'left', bold: false, width: 1, height: 1, invert: false }); this.codePage = 'CP437'; break;
      case `${ESC}:116`: this.codePage = CP_BY_NUMBER.get(a) ?? this.codePage; break;
      case `${ESC}:97`: s.align = a === 1 ? 'center' : a === 2 ? 'right' : 'left'; break;
      case `${ESC}:69`: s.bold = (a & 1) === 1; break;
      case `${ESC}:100`: for (let k = 0; k < a; k++) this.flush(); break;
      case `${GS}:33`: s.width = ((a >> 4) & 0x0f) > 0 ? 2 : 1; s.height = (a & 0x0f) > 0 ? 2 : 1; break;
      case `${GS}:66`: s.invert = (a & 1) === 1; break;
      case `${GS}:86`: this.emit({ type: 'cut' }); break;
      case `${GS}:114`: this.emit({ type: 'probe', n: a }); break;
      case `${DLE}:4`: this.emit({ type: 'status', n: a }); break;
      case `${ESC}:112`: this.emit({ type: 'drawer', pin: a }); break;
    }
  }

  private flush(): void {
    this.lines.push({ text: this.line, ...this.state });
    this.line = '';
  }

  private emit(e: ParserEvent): void {
    this.events.push(e);
    this.onEvent(e);
  }
}

export function parseEscPos(bytes: Uint8Array | number[]): EscPosParser {
  const p = new EscPosParser();
  p.push(bytes);
  return p;
}

/**
 * Lesbare Vorschau gedruckter Zeilen (Snapshot-Tests, Backoffice-Vorschau). Spalte vor `|`: B = fett,
 * I = invertiert, W = doppelt breit, H = doppelt hoch; Schnitte als Linie `✂`.
 */
export function formatPrinted(p: EscPosParser, columns: number): string {
  const out: string[] = [];
  let cutAt = 0;
  const cuts = p.events.filter((e) => e.type === 'cut').length;
  for (const l of p.lines) {
    const tags = `${l.bold ? 'B' : ''}${l.invert ? 'I' : ''}${l.width === 2 ? 'W' : ''}${l.height === 2 ? 'H' : ''}`;
    const width = Math.floor(columns / l.width);
    const text = l.text.replace(/\s+$/, '');
    const free = Math.max(0, width - text.length);
    const left = l.align === 'center' ? Math.floor(free / 2) : l.align === 'right' ? free : 0;
    out.push(`${tags.padEnd(4)}|${' '.repeat(left)}${text}`.replace(/\s+$/, ''));
  }
  for (; cutAt < cuts; cutAt++) out.push('✂'.repeat(8));
  return out.join('\n');
}
