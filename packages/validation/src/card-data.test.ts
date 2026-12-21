import { describe, expect, it } from 'vitest';
import { findCardData, looksLikePan, luhnValid } from './card-data.js';

// Testnummern der Kartennetzwerke (öffentlich dokumentiert, keine echten Karten)
const VISA_TEST = '4111111111111111';
const AMEX_TEST = '378282246310005';

describe('[PAY-001] Kartendaten-Filter', () => {
  it('[PAY-001] erkennt Kartennummern mit Luhn-Prüfung, auch mit Leerzeichen und Bindestrichen', () => {
    expect(luhnValid(VISA_TEST)).toBe(true);
    expect(looksLikePan(VISA_TEST)).toBe(true);
    expect(looksLikePan('4111 1111 1111 1111')).toBe(true);
    expect(looksLikePan('4111-1111-1111-1111')).toBe(true);
    expect(looksLikePan(AMEX_TEST)).toBe(true);
    expect(looksLikePan('4111111111111112')).toBe(false); // Prüfziffer falsch
    expect(looksLikePan('5901234123457')).toBe(false); // EAN-13
    expect(looksLikePan('Tisch 4111111111111111')).toBe(false);
  });

  it('[PAY-001] meldet nur den Pfad, nicht den Inhalt; Kartenfelder auch ohne gültige Nummer', () => {
    expect(findCardData({ command: { type: 'payment.add', reference: VISA_TEST } })).toBe('command.reference');
    expect(findCardData({ lines: [{ note: 'ok' }, { note: `${AMEX_TEST}` }] })).toBe('lines[1].note');
    expect(findCardData({ card: { cvv: '123' } })).toBe('card.cvv');
    expect(findCardData({ Card_Number: 'x' })).toBe('Card_Number');
    expect(findCardData({ expiry: null, note: 'Allergie: Nüsse' })).toBeNull();
    // Barcode-Felder sind ausgenommen (GTIN-14 kann Luhn-gültig sein)
    expect(findCardData({ barcode: '40000000000002', gtin: VISA_TEST })).toBeNull();
    expect(findCardData({ amountCents: 4111111111111111 })).toBeNull();
  });
});
