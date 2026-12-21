'use client';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { api, ApiError, type SessionInfo } from '../../../lib/api';
import { useI18n } from '../../../lib/i18n';
import { SessionCtx } from '../../../lib/session';
import { Button, LanguageSwitcher } from '../../../lib/ui';

const NAV: { href: string; key: string; permission?: string | string[] }[] = [
  { href: 'overview', key: 'nav.overview' },
  { href: 'catalog/products', key: 'nav.products', permission: ['product.edit', 'price.edit'] },
  { href: 'catalog/masterdata', key: 'nav.masterdata', permission: 'product.edit' },
  { href: 'catalog/modifiers', key: 'nav.modifiers', permission: 'product.edit' },
  { href: 'catalog/prices', key: 'nav.prices', permission: ['product.edit', 'price.edit'] },
  { href: 'catalog/import', key: 'nav.import', permission: ['product.edit', 'price.edit'] },
  { href: 'catalog/tax', key: 'nav.tax', permission: ['settings.edit', 'product.edit', 'price.edit'] },
  { href: 'floor/plan', key: 'nav.floor', permission: 'table.layout.edit' },
  { href: 'floor/stations', key: 'nav.stations', permission: 'settings.edit' },
  { href: 'sync', key: 'nav.sync', permission: 'device.manage' },
  { href: 'users', key: 'nav.users', permission: 'user.manage' },
  { href: 'roles', key: 'nav.roles', permission: 'role.manage' },
  { href: 'audit', key: 'nav.audit', permission: 'audit.view' },
  { href: 'sessions', key: 'nav.sessions' },
];

export default function AppLayout({ children }: { children: ReactNode }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const pathname = usePathname();
  const [session, setSession] = useState<SessionInfo | null>(null);

  useEffect(() => {
    api<SessionInfo>('GET', '/auth/me')
      .then(setSession)
      .catch((e: unknown) => {
        // Nicht angemeldet → Anmeldung; andere Fehler ebenfalls zur Anmeldung statt endlos "Wird geladen…"
        if (!(e instanceof ApiError) || e.status === 401 || e.status === 403) router.replace(`/${locale}`);
      });
  }, [locale, router]);

  async function logout() {
    await api('POST', '/auth/logout').catch(() => undefined);
    router.replace(`/${locale}`);
  }

  if (!session) return <p className="p-8" role="status">{t('common.loading')}</p>;
  const can = (p?: string | string[]) => !p || (Array.isArray(p) ? p : [p]).some((x) => session.permissions.includes(x));

  return (
    <SessionCtx.Provider value={session}>
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3">
          <span className="font-bold">{t('app.name')}</span>
          <span className="text-slate-600">{session.tenant?.name}</span>
          <nav aria-label={t('nav.label')} className="flex flex-wrap gap-1">
            {NAV.filter((n) => can(n.permission)).map((n) => {
              const href = `/${locale}/${n.href}`;
              const active = pathname === href;
              return (
                <Link key={n.href} href={href} aria-current={active ? 'page' : undefined}
                  className={`flex min-h-11 items-center rounded-md px-3 ${active ? 'bg-slate-900 text-white' : 'hover:bg-slate-100'}`}>
                  {t(n.key)}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <LanguageSwitcher />
            <Button variant="secondary" onClick={() => void logout()}>{t('nav.logout')}</Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </SessionCtx.Provider>
  );
}
