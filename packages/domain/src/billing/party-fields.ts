import type { PartySnapshot } from './invoice.js';

/**
 * Pflichtangaben einer Belegvorlage (INV-006, INV-007, PRT-015).
 *
 * Ein Feld ist `name`, `address`, `vatNumber` oder `extra.<schlüssel>` (z. B. `extra.rcs` für die RCS-Nummer).
 * Welche Felder Pflicht sind, legt der Fiduciaire fest (Q-LEG-02); die Liste ist je Mandant konfigurierbar.
 */
export type PartyField = 'name' | 'address' | 'vatNumber' | `extra.${string}`;

export interface InvoiceRules {
  /** Pflichtangaben des Ausstellers auf jedem Beleg */
  issuer: PartyField[];
  /** Pflichtangaben des Kunden auf einer Firmenrechnung (Belegart INVOICE) */
  customer: PartyField[];
}

/** vorläufiger Standard (DEC-067), bis der Fiduciaire die Liste bestätigt */
export const DEFAULT_INVOICE_RULES: InvoiceRules = {
  issuer: ['name', 'address', 'vatNumber'],
  customer: ['name', 'address'],
};

export const PARTY_FIELD_PATTERN = /^(name|address|vatNumber|extra\.[a-zA-Z][a-zA-Z0-9_]{0,39})$/;

const filled = (v: string | null | undefined) => typeof v === 'string' && v.trim().length > 0;

/** fehlende Pflichtangaben in der Reihenfolge der Vorlage; leer = vollständig */
export function missingPartyFields(party: PartySnapshot | null, required: readonly PartyField[]): PartyField[] {
  return required.filter((f) => {
    if (!party) return true;
    if (f === 'name') return !filled(party.name);
    if (f === 'address') return !party.addressLines.some(filled);
    if (f === 'vatNumber') return !filled(party.vatNumber);
    return !filled(party.extra[f.slice('extra.'.length)]);
  });
}
