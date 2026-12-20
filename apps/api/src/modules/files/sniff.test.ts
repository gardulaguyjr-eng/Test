import { describe, expect, it } from 'vitest';
import { sniffImage } from './sniff.js';

import { PNG } from '../../test/fixtures.js';
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(80, 1)]);
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(30, 0)]);

describe('[SEC-011] Dateityp am Inhalt erkennen', () => {
  it('[SEC-011] PNG, JPEG und WebP werden erkannt', () => {
    expect(sniffImage(PNG)).toBe('image/png');
    expect(sniffImage(jpeg)).toBe('image/jpeg');
    expect(sniffImage(webp)).toBe('image/webp');
  });

  it('[SEC-011] SVG, HTML, PDF, ausführbare Dateien und abgeschnittene Signaturen werden abgelehnt', () => {
    for (const bad of [
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      Buffer.from('<!doctype html><html></html>'),
      Buffer.from('%PDF-1.7\n'),
      Buffer.from('MZ\x90\x00\x03'),
      Buffer.from('GIF89a......'),
      PNG.subarray(0, 10),
      Buffer.from([0xff, 0xd8, 0xff]),
    ]) {
      expect(sniffImage(bad)).toBeNull();
    }
  });

  it('[SEC-011] die Endung spielt keine Rolle: HTML mit PNG-Namen bleibt HTML', () => {
    expect(sniffImage(Buffer.from('<html><body>bild.png</body></html>'))).toBeNull();
  });
});
