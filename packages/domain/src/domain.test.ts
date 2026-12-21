import { describe, expect, it } from 'vitest';
import { addCents, basisPoints, businessDate, cents, isUuidV7, isValidTimeZone, parseCutoff, uuidv7, uuidv7Timestamp } from './index.js';

describe('[DB-001] [TST-004] uuidv7', () => {
  it('[DB-001] erzeugt gültige, zeitlich sortierbare UUIDv7', () => {
    const a = uuidv7(1_700_000_000_000);
    const b = uuidv7(1_700_000_000_001);
    expect(isUuidV7(a)).toBe(true);
    expect(a < b).toBe(true);
    expect(uuidv7Timestamp(a)).toBe(1_700_000_000_000);
  });

  it('[DB-001] erzeugt eindeutige Werte', () => {
    const set = new Set(Array.from({ length: 5000 }, () => uuidv7()));
    expect(set.size).toBe(5000);
  });

  it('lehnt ungültige Zeitstempel ab', () => {
    expect(() => uuidv7(-1)).toThrow(RangeError);
    expect(() => uuidv7(1.5)).toThrow(RangeError);
  });
});

describe('[GEN-003] [GEN-002] [DB-003] Geschäftstag', () => {
  const tz = 'Europe/Luxembourg';

  it.each([
    // [UTC-Zeitpunkt, erwarteter Geschäftstag] – Winterzeit (UTC+1)
    ['2026-01-15T22:59:00Z', '2026-01-15'], // 23:59 Ortszeit
    ['2026-01-16T00:30:00Z', '2026-01-15'], // 01:30 Ortszeit → Vortag
    ['2026-01-16T03:59:00Z', '2026-01-15'], // 04:59 Ortszeit → Vortag
    ['2026-01-16T04:00:00Z', '2026-01-16'], // 05:00 Ortszeit → neuer Tag
    // Sommerzeit (UTC+2)
    ['2026-07-01T02:59:00Z', '2026-06-30'], // 04:59 Ortszeit
    ['2026-07-01T03:00:00Z', '2026-07-01'], // 05:00 Ortszeit
  ])('[GEN-003] %s → %s', (utc, expected) => {
    expect(businessDate(new Date(utc), tz, '05:00')).toBe(expected);
  });

  it('[GEN-002] Umstellung auf Sommerzeit (29.03.2026) wird korrekt behandelt', () => {
    // 01:30 UTC = 03:30 MESZ nach der Umstellung um 02:00 → noch vor 05:00 → Vortag
    expect(businessDate(new Date('2026-03-29T01:30:00Z'), tz)).toBe('2026-03-28');
    // 03:00 UTC = 05:00 MESZ → neuer Geschäftstag
    expect(businessDate(new Date('2026-03-29T03:00:00Z'), tz)).toBe('2026-03-29');
  });

  it('[GEN-002] Umstellung auf Winterzeit (25.10.2026) wird korrekt behandelt', () => {
    // 03:59 UTC = 04:59 MEZ → Vortag; 04:00 UTC = 05:00 MEZ → neuer Tag
    expect(businessDate(new Date('2026-10-25T03:59:00Z'), tz)).toBe('2026-10-24');
    expect(businessDate(new Date('2026-10-25T04:00:00Z'), tz)).toBe('2026-10-25');
  });

  it('[GEN-003] Tagesgrenze ist konfigurierbar', () => {
    expect(businessDate(new Date('2026-01-16T00:30:00Z'), tz, '00:00')).toBe('2026-01-16');
    expect(() => parseCutoff('25:00')).toThrow(RangeError);
    expect(() => businessDate(new Date('invalid'), tz)).toThrow(RangeError);
  });

  it('erkennt gültige Zeitzonen', () => {
    expect(isValidTimeZone(tz)).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
  });
});

describe('[DB-004] [DB-005] Geld und Basispunkte', () => {
  it('[DB-004] akzeptiert nur ganzzahlige Cent', () => {
    expect(addCents(cents(1050), cents(250))).toBe(1300);
    expect(() => cents(10.5)).toThrow(TypeError);
    expect(() => cents(Number.MAX_SAFE_INTEGER + 1)).toThrow(TypeError);
  });

  it('[DB-005] Prozentwerte als ganzzahlige Basispunkte', () => {
    expect(basisPoints(1700)).toBe(1700);
    expect(() => basisPoints(17.5)).toThrow(RangeError);
    expect(() => basisPoints(-1)).toThrow(RangeError);
  });
});

describe('[GEN-003] [PAY-012] Zeitraum eines Geschäftstags', () => {
  it('[GEN-003] Winter, Sommer und Tag der Zeitumstellung in Europe/Luxembourg', async () => {
    const { businessDayWindow } = await import('./business-date.js');
    expect(businessDayWindow('2026-12-21', 'Europe/Luxembourg', '05:00')).toEqual({ from: new Date('2026-12-21T04:00:00Z'), to: new Date('2026-12-22T04:00:00Z') });
    expect(businessDayWindow('2026-07-01', 'Europe/Luxembourg', '05:00')).toEqual({ from: new Date('2026-07-01T03:00:00Z'), to: new Date('2026-07-02T03:00:00Z') });
    // 29.03.2026: Umstellung auf Sommerzeit, Tag hat 23 Stunden
    const w = businessDayWindow('2026-03-28', 'Europe/Luxembourg', '05:00');
    expect(w.to.getTime() - w.from.getTime()).toBe(23 * 3_600_000);
    expect(() => businessDayWindow('21.12.2026', 'Europe/Luxembourg')).toThrow(RangeError);
  });
});
