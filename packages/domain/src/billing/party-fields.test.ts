import { describe, expect, it } from 'vitest';
import { DEFAULT_INVOICE_RULES, missingPartyFields, PARTY_FIELD_PATTERN } from './party-fields.js';

const party = { name: 'Firma Beispiel SA', addressLines: ['2, place Démo', 'L-0000 Démoville'], vatNumber: 'LU11111111', extra: { rcs: 'B000000' } };

describe('[TST-063] [INV-006] [PRT-015] Pflichtangaben der Belegvorlage', () => {
  it('[INV-006] vollständige Angaben: nichts fehlt; ohne Partei fehlt alles', () => {
    expect(missingPartyFields(party, ['name', 'address', 'vatNumber', 'extra.rcs'])).toEqual([]);
    expect(missingPartyFields(null, DEFAULT_INVOICE_RULES.customer)).toEqual(['name', 'address']);
  });
  it('[INV-006] Leerzeichen zählen nicht als Angabe; Reihenfolge der Vorlage bleibt', () => {
    const blank = { name: ' ', addressLines: ['', '  '], vatNumber: '', extra: { rcs: ' ' } };
    expect(missingPartyFields(blank, ['vatNumber', 'extra.rcs', 'name', 'address', 'extra.other'])).toEqual(['vatNumber', 'extra.rcs', 'name', 'address', 'extra.other']);
  });
  it('[PRT-015] nur bekannte Feldnamen sind konfigurierbar', () => {
    for (const ok of ['name', 'address', 'vatNumber', 'extra.rcs', 'extra.matricule_1']) expect(PARTY_FIELD_PATTERN.test(ok)).toBe(true);
    for (const bad of ['email', 'extra.', 'extra.1x', 'extra.a-b', 'name ']) expect(PARTY_FIELD_PATTERN.test(bad)).toBe(false);
  });
});
