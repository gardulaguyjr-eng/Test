/**
 * Erzeugt eine UUIDv7 (RFC 9562): 48 Bit Unix-Millisekunden, danach Zufall.
 * Zeitlich sortierbar und offline auf Geräten erzeugbar (DB-001).
 */
export function uuidv7(now: number = Date.now()): string {
  if (!Number.isInteger(now) || now < 0 || now > 0xffff_ffff_ffff) {
    throw new RangeError('uuidv7: invalid timestamp');
  }
  // Web-Crypto: identisch in Node 22, Browser (POS-Web) und Bridge (ARC-009).
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  let ts = BigInt(now);
  for (let i = 5; i >= 0; i--) {
    bytes[i] = Number(ts & 0xffn);
    ts >>= 8n;
  }
  bytes[6] = 0x70 | (bytes[6]! & 0x0f); // Version 7
  bytes[8] = 0x80 | (bytes[8]! & 0x3f); // Variante RFC 9562
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function isUuidV7(value: string): boolean {
  return UUID_V7.test(value);
}

/** Liest den Zeitstempel (ms) aus einer UUIDv7. */
export function uuidv7Timestamp(value: string): number {
  if (!isUuidV7(value)) throw new TypeError('not a uuidv7');
  return Number.parseInt(value.replace(/-/g, '').slice(0, 12), 16);
}
