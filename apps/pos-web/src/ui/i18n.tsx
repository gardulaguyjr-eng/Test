import { translate, type UiLocale } from '@boho/translations';
import { createContext, useContext } from 'react';

export type T = (key: string, vars?: Record<string, string | number>) => string;
export const makeT =
  (locale: UiLocale): T =>
  (key, vars) =>
    translate(locale, key, vars);

/** Fehlertext zu einem Code der Bridge oder Domäne; unbekannte Codes erscheinen mit Code (keine stillen Fehler) */
export function errorText(t: T, code: string): string {
  const k = `pos.errors.${code}`;
  const v = t(k);
  return v === k ? t('pos.errors.generic', { code }) : v;
}

export const I18nContext = createContext<{ t: T; locale: UiLocale }>({ t: makeT('fr'), locale: 'fr' });
export const useI18n = () => useContext(I18nContext);
