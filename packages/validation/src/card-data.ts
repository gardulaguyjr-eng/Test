/**
 * Kartendaten-Filter (PAY-001): BOHO OS nimmt keine Kartendaten an. Eingaben werden vor der
 * fachlichen Prüfung durchsucht; ein Treffer führt zur Ablehnung. Gemeldet wird nur der Pfad,
 * nie der Inhalt (SEC-020 Log-Redaktion).
 *
 * Erkannt werden
 * - Feldnamen, die Kartendaten bezeichnen (pan, cardNumber, cvv, cvc, expiry, track2 …), und
 * - Zeichenketten mit 15–19 Ziffern (auch mit Leerzeichen/Bindestrichen), die die Luhn-Prüfung bestehen.
 *
 * 12–14-stellige Nummern werden nicht geprüft, weil Artikel-Barcodes (EAN-13, GTIN-14) sonst
 * zufällig auslösen würden; Felder für Barcodes sind deshalb ausgenommen. Siehe KNOWN_ISSUES K-61.
 */
const CARD_KEYS = new Set([
  'pan', 'cardnumber', 'cardno', 'ccnumber', 'creditcard', 'creditcardnumber', 'kartennummer', 'numerocarte',
  'cvv', 'cvv2', 'cvc', 'cvc2', 'cid', 'securitycode', 'cardsecuritycode',
  'expiry', 'expirydate', 'expirationdate', 'cardexpiry', 'expmonth', 'expyear', 'track1', 'track2', 'trackdata', 'pinblock',
]);
const EXEMPT_KEYS = new Set(['barcode', 'gtin', 'ean']);
const DIGITS = /^[0-9][0-9 -]{13,24}[0-9]$/;

export function luhnValid(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

export function looksLikePan(value: string): boolean {
  if (!DIGITS.test(value)) return false;
  const digits = value.replace(/[ -]/g, '');
  return /^[0-9]{15,19}$/.test(digits) && luhnValid(digits);
}

const norm = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Pfad des ersten Treffers (z. B. `command.reference`) oder null */
export function findCardData(value: unknown, path = '', depth = 0): string | null {
  if (depth > 20) return null;
  if (typeof value === 'string') return looksLikePan(value.trim()) ? path || '(root)' : null;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length && i < 10_000; i++) {
      const hit = findCardData(value[i], `${path}[${i}]`, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof value === 'object' && value !== null) {
    for (const [k, v] of Object.entries(value)) {
      const key = norm(k);
      const p = path ? `${path}.${k}` : k;
      if (CARD_KEYS.has(key) && v !== null && v !== '' && v !== undefined) return p;
      if (EXEMPT_KEYS.has(key)) continue;
      const hit = findCardData(v, p, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}
