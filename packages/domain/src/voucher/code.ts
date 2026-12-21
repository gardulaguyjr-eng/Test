/**
 * Gutscheincodes (VOU-001, SEC-022).
 *
 * Alphabet ohne verwechselbare Zeichen (kein 0/O, 1/I/L): 31 Zeichen. Ein Code besteht aus
 * 15 Zufallszeichen und einem Prüfzeichen (gewichtete Summe modulo 31; erkennt jeden einzelnen
 * Tippfehler und jede Vertauschung zweier Zeichen), angezeigt in Vierergruppen: `ABCD-EFGH-JKMN-PQR7`.
 * Entropie: 15 · log2(31) ≈ 74 Bit – nicht aufzählbar.
 *
 * Importierte Fremdcodes (MIG-005) folgen diesem Format nicht; sie werden nur normalisiert.
 */
export const VOUCHER_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const N = VOUCHER_ALPHABET.length;
export const VOUCHER_CODE_LENGTH = 16;

const value = (c: string) => VOUCHER_ALPHABET.indexOf(c);

/**
 * Prüfzeichen: gewichtete Summe Σ (i+1)·wert(i) mod 31 über die 15 Zeichen, ergänzt so, dass mit
 * Gewicht 16 für das Prüfzeichen die Gesamtsumme 0 ergibt. Da 31 prim ist und alle Gewichte
 * verschieden und kleiner als 31 sind, wird jeder einzelne Tippfehler und jede Vertauschung
 * zweier Zeichen erkannt.
 */
export function voucherCheckChar(payload: string): string {
  let sum = 0;
  for (let i = 0; i < payload.length; i++) {
    const v = value(payload[i]!);
    if (v < 0) throw new RangeError('invalid voucher character');
    sum = (sum + (i + 1) * v) % N;
  }
  const w = payload.length + 1;
  // gesucht c mit sum + w·c ≡ 0 (mod 31); w ist invertierbar, da 0 < w < 31
  for (let c = 0; c < N; c++) if ((sum + w * c) % N === 0) return VOUCHER_ALPHABET[c]!;
  throw new RangeError('payload too long for check character');
}

/** Großschreibung, Leerzeichen und Bindestriche entfernen */
export function normalizeVoucherCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]+/g, '');
}

/** true, wenn der Code das BOHO-Format hat und die Prüfziffer stimmt (vor jeder Datenbankabfrage) */
export function isValidVoucherCode(input: string): boolean {
  const c = normalizeVoucherCode(input);
  if (c.length !== VOUCHER_CODE_LENGTH) return false;
  for (const ch of c) if (value(ch) < 0) return false;
  return voucherCheckChar(c.slice(0, -1)) === c.at(-1);
}

/** Importierter Fremdcode: 4–40 Zeichen aus Buchstaben und Ziffern nach dem Normalisieren */
export function isValidImportedCode(input: string): boolean {
  return /^[A-Z0-9]{4,40}$/.test(normalizeVoucherCode(input));
}

/** Erzeugt einen neuen Code mit kryptografischem Zufall (Ablehnungsverfahren gegen Verzerrung) */
export function generateVoucherCode(random: (n: number) => Uint8Array = defaultRandom): string {
  let payload = '';
  const limit = 256 - (256 % N);
  while (payload.length < VOUCHER_CODE_LENGTH - 1) {
    for (const b of random(32)) {
      if (b >= limit) continue;
      payload += VOUCHER_ALPHABET[b % N];
      if (payload.length === VOUCHER_CODE_LENGTH - 1) break;
    }
  }
  return payload + voucherCheckChar(payload);
}

/** Anzeige in Vierergruppen */
export function formatVoucherCode(code: string): string {
  return normalizeVoucherCode(code).replace(/(.{4})(?=.)/g, '$1-');
}

/** letzte vier Zeichen für Listen und Belege (kein vollständiger Code außerhalb des Gutscheins) */
export const voucherLast4 = (code: string) => normalizeVoucherCode(code).slice(-4);

function defaultRandom(n: number): Uint8Array {
  const out = new Uint8Array(n);
  globalThis.crypto.getRandomValues(out);
  return out;
}
