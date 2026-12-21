'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../../lib/api';
import { errorKey } from '../../../../lib/error-message';
import { useI18n } from '../../../../lib/i18n';
import { Button, ErrorBox, Table } from '../../../../lib/ui';

interface BridgeStatus {
  deviceId: string;
  name: string;
  status: 'ACTIVE' | 'REVOKED';
  lastSeenAt: string | null;
  stale: boolean;
  appVersion: string | null;
  journalSeq: number | null;
  cloudSeq: number;
  backlog: number | null;
  auditBacklog: number | null;
  masterDataVersion: number | null;
  currentMasterDataVersion: number | null;
  clockSkewMs: number | null;
  printers: { printerId: string; state: 'OK' | 'ERROR' | 'UNKNOWN'; queued: number; failed: number; lastError: string | null }[];
  openConflicts: number;
}
interface Conflict { id: string; kind: string; stream: 'journal' | 'audit'; atSeq: number; details: unknown; createdAt: string; resolvedAt: string | null; resolution: string | null }

/** Zustand der Local Bridges und Konfliktliste des Abgleichs (MON-005…007, OFF-009). */
export default function SyncPage() {
  const { t, dt } = useI18n();
  const [bridges, setBridges] = useState<BridgeStatus[] | null>(null);
  const [conflicts, setConflicts] = useState<Conflict[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    Promise.all([api<{ items: BridgeStatus[] }>('GET', '/sync/bridges'), api<{ items: Conflict[] }>('GET', '/sync/conflicts')])
      .then(([b, c]) => { setBridges(b.items); setConflicts(c.items); })
      .catch((e: unknown) => setError(errorKey(e)));
  }, []);
  useEffect(load, [load]);

  async function resolve(id: string) {
    setError(null);
    try {
      await api('POST', `/sync/conflicts/${id}/resolve`, { resolution: notes[id] ?? '' });
      load();
    } catch (e) {
      setError(errorKey(e));
    }
  }

  const health = (b: BridgeStatus) => (b.status === 'REVOKED' ? 'revoked' : b.stale ? 'offline' : b.openConflicts > 0 ? 'conflict' : 'ok');
  const tone = { ok: 'bg-green-100 text-green-900', offline: 'bg-red-100 text-red-900', conflict: 'bg-amber-100 text-amber-900', revoked: 'bg-slate-100 text-slate-700' } as const;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="text-2xl font-bold">{t('sync.title')}</h1>
        <Button variant="secondary" onClick={load}>{t('sync.refresh')}</Button>
      </div>
      <ErrorBox messageKey={error} />
      <h2 className="text-lg font-semibold">{t('sync.bridges')}</h2>
      {bridges && (
        <Table head={[t('sync.bridge'), t('sync.state'), t('sync.lastSeen'), t('sync.backlog'), t('sync.masterData'), t('sync.clockSkew'), t('sync.printers')]} empty={bridges.length === 0}>
          {bridges.map((b) => (
            <tr key={b.deviceId} className="border-t border-slate-100 align-top">
              <td className="px-3 py-2">{b.name}{b.appVersion ? <span className="block text-xs text-slate-600">{b.appVersion}</span> : null}</td>
              <td className="px-3 py-2"><span className={`rounded px-2 py-1 text-sm font-medium ${tone[health(b)]}`}>{t(`sync.health.${health(b)}`)}</span></td>
              <td className="px-3 py-2">{b.lastSeenAt ? dt(b.lastSeenAt) : t('sync.never')}</td>
              <td className="px-3 py-2">{b.backlog ?? '–'} / {b.auditBacklog ?? '–'}</td>
              <td className="px-3 py-2">{b.masterDataVersion ?? '–'} / {b.currentMasterDataVersion ?? '–'}</td>
              <td className="px-3 py-2">{b.clockSkewMs === null ? '–' : t('sync.seconds', { count: Math.round(b.clockSkewMs / 1000) })}</td>
              <td className="px-3 py-2">
                {b.printers.length === 0 ? '–' : b.printers.map((p) => (
                  <span key={p.printerId} className="block text-sm">{t(`sync.printerState.${p.state}`)} · {t('sync.queued', { count: p.queued })}{p.failed > 0 ? ` · ${t('sync.failed', { count: p.failed })}` : ''}</span>
                ))}
              </td>
            </tr>
          ))}
        </Table>
      )}
      <h2 className="text-lg font-semibold">{t('sync.conflicts')}</h2>
      {conflicts && (
        <Table head={[t('sync.detected'), t('sync.kind'), t('sync.position'), t('sync.resolution'), '']} empty={conflicts.length === 0}>
          {conflicts.map((c) => (
            <tr key={c.id} className="border-t border-slate-100 align-top">
              <td className="px-3 py-2">{dt(c.createdAt)}</td>
              <td className="px-3 py-2">{t(`sync.kinds.${c.kind}`)}<pre className="mt-1 max-w-md overflow-x-auto whitespace-pre-wrap text-xs text-slate-600">{JSON.stringify(c.details, null, 2)}</pre></td>
              <td className="px-3 py-2">{t(`sync.streams.${c.stream}`)} #{c.atSeq}</td>
              <td className="px-3 py-2">
                {c.resolvedAt ? (
                  <span>{c.resolution} <span className="block text-xs text-slate-600">{dt(c.resolvedAt)}</span></span>
                ) : (
                  <label className="flex flex-col gap-1">
                    <span className="sr-only">{t('sync.resolution')}</span>
                    <input className="min-h-11 rounded border border-slate-300 px-2" value={notes[c.id] ?? ''} onChange={(e) => setNotes({ ...notes, [c.id]: e.target.value })} />
                  </label>
                )}
              </td>
              <td className="px-3 py-2">{!c.resolvedAt && <Button disabled={(notes[c.id] ?? '').trim().length < 3} onClick={() => void resolve(c.id)}>{t('sync.resolve')}</Button>}</td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}
