'use client';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { formatDateTime, translate, type UiLocale } from '@boho/translations';

interface I18n {
  locale: UiLocale;
  t: (key: string, vars?: Record<string, string | number>) => string;
  dt: (iso: string) => string;
}

const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ locale, children }: { locale: UiLocale; children: ReactNode }) {
  const value = useMemo<I18n>(
    () => ({ locale, t: (key, vars) => translate(locale, key, vars), dt: (iso) => formatDateTime(iso, locale) }),
    [locale],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error('I18nProvider missing');
  return v;
}
