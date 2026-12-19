import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/** Zufälliges, URL-sicheres Token (Standard 32 Byte). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** SHA-256 (hex) – für Tokens mit hoher Entropie (Refresh-Token, Reset-Token, Kopplungscodes). */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** Alphabet ohne verwechselbare Zeichen (0/O, 1/I/L). */
export const UNAMBIGUOUS_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function randomCode(length: number, alphabet = UNAMBIGUOUS_ALPHABET): string {
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[randomInt(alphabet.length)];
  return out;
}

/** Normalisiert eingegebene Codes (Groß-/Kleinschreibung, Bindestriche, Leerzeichen). */
export function normalizeCode(value: string): string {
  return value.toUpperCase().replace(/[\s-]/g, '');
}

/** Kopplungscode für Geräte (AUTH-011): 10 Zeichen, angezeigt als XXXXX-XXXXX. */
export function generatePairingCode(): string {
  const raw = randomCode(10);
  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
}

/** 2FA-Wiederherstellungscodes (AUTH-007). */
export function generateRecoveryCodes(count = 10): string[] {
  return Array.from({ length: count }, () => {
    const raw = randomCode(10);
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}
