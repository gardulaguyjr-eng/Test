import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { isUiLocale, translate, UI_LOCALES } from '@boho/translations';
import { I18nProvider } from '../../lib/i18n';
import '../globals.css';

export function generateStaticParams() {
  return UI_LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return { title: translate(isUiLocale(locale) ? locale : 'fr', 'app.name'), robots: { index: false, follow: false } };
}

export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isUiLocale(locale)) notFound();
  const showBanner = process.env.NEXT_PUBLIC_APP_ENV !== 'production';
  return (
    <html lang={locale}>
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        {showBanner && (
          <div role="status" className="bg-amber-300 px-4 py-1 text-center text-sm font-semibold text-amber-950">
            {translate(locale, 'app.environmentBanner')}
          </div>
        )}
        <I18nProvider locale={locale}>{children}</I18nProvider>
      </body>
    </html>
  );
}
