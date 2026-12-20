/**
 * Erkennt den Dateityp am Inhalt (Magic Bytes), nicht an Endung oder Content-Type (SEC-011).
 * Erlaubt sind nur Rasterbilder; SVG (kann Skripte enthalten) und alles andere wird abgelehnt.
 */
export type ImageType = 'image/png' | 'image/jpeg' | 'image/webp';

const startsWith = (b: Uint8Array, sig: number[], offset = 0) => sig.every((v, i) => b[offset + i] === v);

export function sniffImage(b: Uint8Array): ImageType | null {
  // PNG: Signatur + IHDR als erster Block
  if (b.length >= 24 && startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) && startsWith(b, [0x49, 0x48, 0x44, 0x52], 12)) return 'image/png';
  // JPEG: SOI + Marker, Ende EOI wird nicht verlangt (abgeschnittene Kameradateien), aber Mindestlänge
  if (b.length >= 64 && startsWith(b, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  // WEBP: RIFF....WEBPVP8(␠|L|X)
  if (b.length >= 30 && startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38], 8)) return 'image/webp';
  return null;
}

export const EXTENSION: Record<ImageType, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
