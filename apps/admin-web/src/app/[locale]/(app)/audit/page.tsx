'use client';
import { useEffect, useState } from 'react';
import { api } from '../../../../lib/api';
import { errorKey } from '../../../../lib/error-message';
import { useI18n } from '../../../../lib/i18n';
import { Button, ErrorBox, Table } from '../../../../lib/ui';

interface Entry {
  id: string;
  seq: number;
  occurredAt: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  actorUserId: string | null;
  actorEmployeeId: string | null;
}

export default function AuditPage() {
  const { t, dt } = useI18n();
  const [items, setItems] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verify, setVerify] = useState<{ ok: boolean; firstBrokenSeq: number | null } | null>(null);

  useEffect(() => {
    api<{ items: Entry[] }>('GET', '/audit-logs?limit=100').then((r) => setItems(r.items)).catch((e: unknown) => setError(errorKey(e)));
  }, []);

  async function runVerify() {
    try {
      setVerify(await api('GET', '/audit-logs/verify'));
    } catch (e) {
      setError(errorKey(e));
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="text-2xl font-bold">{t('audit.title')}</h1>
        <Button variant="secondary" onClick={() => void runVerify()}>{t('audit.verify')}</Button>
        {verify && (
          <span role="status" className={verify.ok ? 'text-green-800' : 'font-semibold text-red-800'}>
            {verify.ok ? t('audit.verifyOk') : `${t('audit.verifyBroken')} ${verify.firstBrokenSeq}`}
          </span>
        )}
      </div>
      <ErrorBox messageKey={error} />
      {items && (
        <Table head={['#', t('audit.time'), t('audit.action'), t('audit.resource'), t('audit.actor')]} empty={items.length === 0}>
          {items.map((e) => (
            <tr key={e.id} className="border-t border-slate-100">
              <td className="px-3 py-2">{e.seq}</td>
              <td className="px-3 py-2 whitespace-nowrap">{dt(e.occurredAt)}</td>
              <td className="px-3 py-2 font-mono">{e.action}</td>
              <td className="px-3 py-2 font-mono text-xs">{e.resourceType}{e.resourceId ? ` ${e.resourceId}` : ''}</td>
              <td className="px-3 py-2 font-mono text-xs">{e.actorUserId ?? e.actorEmployeeId ?? ''}</td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}
