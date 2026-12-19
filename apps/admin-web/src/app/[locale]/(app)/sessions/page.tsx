'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../../../../lib/api';
import { errorKey } from '../../../../lib/error-message';
import { useI18n } from '../../../../lib/i18n';
import { Button, ErrorBox, Table } from '../../../../lib/ui';

interface Session {
  id: string;
  createdAt: string;
  lastUsedAt: string | null;
  userAgent: string | null;
  ipTruncated: string | null;
  current: boolean;
}

export default function SessionsPage() {
  const { t, dt, locale } = useI18n();
  const router = useRouter();
  const [items, setItems] = useState<Session[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<{ items: Session[] }>('GET', '/auth/sessions').then((r) => setItems(r.items)).catch((e: unknown) => setError(errorKey(e)));
  }, []);
  useEffect(load, [load]);

  async function act(fn: () => Promise<unknown>, after: () => void) {
    setError(null);
    try {
      await fn();
      after();
    } catch (e) {
      setError(errorKey(e));
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="text-2xl font-bold">{t('sessions.title')}</h1>
        <Button variant="danger" onClick={() => void act(() => api('POST', '/auth/logout-all'), () => router.replace(`/${locale}`))}>
          {t('sessions.revokeAll')}
        </Button>
      </div>
      <ErrorBox messageKey={error} />
      {items && (
        <Table head={[t('sessions.created'), t('sessions.lastUsed'), t('sessions.device'), t('sessions.ip'), '']} empty={items.length === 0}>
          {items.map((s) => (
            <tr key={s.id} className="border-t border-slate-100">
              <td className="px-3 py-2">{dt(s.createdAt)}</td>
              <td className="px-3 py-2">{s.lastUsedAt ? dt(s.lastUsedAt) : ''}</td>
              <td className="max-w-xs truncate px-3 py-2">{s.userAgent}</td>
              <td className="px-3 py-2">{s.ipTruncated}</td>
              <td className="px-3 py-2">
                {s.current ? (
                  <span className="font-medium">{t('sessions.current')}</span>
                ) : (
                  <Button variant="secondary" onClick={() => void act(() => api('DELETE', `/auth/sessions/${s.id}`), load)}>{t('sessions.revoke')}</Button>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}
