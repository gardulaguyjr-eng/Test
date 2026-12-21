/** ESC/POS-Befehle (Epson-kompatibel, PRT-001). Nur die für Bons nötige Teilmenge. */
export const ESC = 0x1b;
export const GS = 0x1d;
export const DLE = 0x10;
export const LF = 0x0a;

export const CMD = {
  init: [ESC, 0x40],
  codePage: (n: number) => [ESC, 0x74, n],
  align: (a: 'left' | 'center' | 'right') => [ESC, 0x61, a === 'left' ? 0 : a === 'center' ? 1 : 2],
  bold: (on: boolean) => [ESC, 0x45, on ? 1 : 0],
  /** Zeichengröße: Breite und Höhe je 1 oder 2 */
  size: (w: 1 | 2, h: 1 | 2) => [GS, 0x21, ((w - 1) << 4) | (h - 1)],
  invert: (on: boolean) => [GS, 0x42, on ? 1 : 0],
  feed: (lines: number) => [ESC, 0x64, Math.max(0, Math.min(255, lines))],
  /** Teilschnitt mit Vorschub, damit der Text nicht unter dem Messer liegt */
  cut: [GS, 0x56, 66, 3],
  /** Echtzeit-Statusabfrage „Offline-Ursache“ (Deckel offen, Papierende, Fehler) */
  statusOffline: [DLE, 0x04, 2],
  /**
   * Papiersensor-Status als Abschluss-Probe: wird erst beantwortet, wenn der Drucker alle Daten davor
   * verarbeitet hat (anders als DLE EOT, das sofort antwortet).
   */
  completionProbe: [GS, 0x72, 1],
  /** Kassenschublade: Impuls an Pin 2, 50 ms an, 500 ms aus (ESC p 0 25 250; PRT-014) */
  drawerKick: [ESC, 0x70, 0, 25, 250],
} as const;

/** Bits der Antwort auf DLE EOT 2 */
export const OFFLINE_BITS = { coverOpen: 0x04, paperEnd: 0x20, error: 0x40 } as const;
/** Grundwert einer Statusantwort ohne Fehler (Bits 1 und 4 sind fest 1) */
export const STATUS_OK = 0x12;
