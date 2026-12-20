'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, apiDownload, apiUpload } from '../../../../../lib/api';
import { errorKey } from '../../../../../lib/error-message';
import { useI18n } from '../../../../../lib/i18n';
import { useSession } from '../../../../../lib/session';
import { Button, ErrorBox, Table } from '../../../../../lib/ui';

/** Katalog-Import/-Export (GEN-008, CAT-019, MIG-007/008): Vorschau → Prüfen → Übernehmen oder Verwerfen. */
type Action = 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'ERROR';
interface Row { rowNumber: number; key: string; action: Action; errors: { column: string | null; code: string }[]; changes: Record<string, { from: string; to: string }> | null }
interface Summary { rows: number; create: number; update: number; unchanged: number; error: number; newCategories: string[]; priceTotals: Record<string, { count: number; sumCents: number }>; fileErrors: { column: string | null; code: string }[] }
interface Run { id: string; fileName: string | null; format: 'csv' | 'xlsx'; status: 'PREVIEWED' | 'APPLIED' | 'DISCARDED'; summary: Summary; createdAt: string; version: number }
interface RunDetail extends Run { rows: Row[] }

const ACTION_STYLE: Record<Action, string> = { CREATE: 'text-emerald-800', UPDATE: 'text-sky-800', UNCHANGED: 'text-slate-600', ERROR: 'font-semibold text-red-800' };

export default function ImportPage() {
  const { t, locale } = useI18n();
  const session = useSession();
  const canImport = session.permissions.includes('product.edit');
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [current, setCurrent] = useState<RunDetail | null>(null);
  const [onlyRelevant, setOnlyRelevant] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const money = (cents: number) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(cents / 100);
  const date = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Luxembourg' }).format(new Date(iso));

  const load = useCallback(() => {
    if (!canImport) return setRuns([]);
    api<{ items: Run[] }>('GET', '/catalog/imports').then((r) => setRuns(r.items)).catch((e: unknown) => setError(errorKey(e)));
  }, [canImport]);
  useEffect(load, [load]);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (e) {
      setError(errorKey(e));
    } finally {
      setBusy(false);
    }
  }

  const upload = (file: File | undefined) => file && run(async () => {
    const format = file.name.toLowerCase().endsWith('.xlsx') ? 'xlsx' : 'csv';
    setCurrent(await apiUpload<RunDetail>(`/catalog/imports?format=${format}&name=${encodeURIComponent(file.name.slice(0, 100))}`, file));
    load();
  });
  const open = (id: string) => run(async () => setCurrent(await api<RunDetail>('GET', `/catalog/imports/${id}`)));
  const decide = (kind: 'apply' | 'discard') => current && run(async () => {
    setCurrent(await api<RunDetail>('POST', `/catalog/imports/${current.id}/${kind}`, { version: current.version }));
    setNotice(t(kind === 'apply' ? 'catalogImport.applied' : 'catalogImport.discarded'));
    load();
  });

  const s = current?.summary;
  const rows = current ? (onlyRelevant ? current.rows.filter((r) => r.action !== 'UNCHANGED') : current.rows) : [];
  const fmtErr = (e: { column: string | null; code: string }) => (e.column ? `${e.column}: ` : '') + t(`catalogImport.errors.${e.code}`);

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">{t('catalogImport.title')}</h1>
      <ErrorBox messageKey={error} />
      {notice && <p role="status" className="rounded-md border border-emerald-300 bg-emerald-50 p-3">{notice}</p>}

      <div className="flex flex-wrap items-end gap-3 rounded-md border border-slate-300 bg-white p-4">
        <p className="w-full text-sm text-slate-700">{t('catalogImport.help')}</p>
        <Button variant="secondary" disabled={busy} onClick={() => void run(() => apiDownload('/catalog/export?format=csv'))}>{t('catalogImport.exportCsv')}</Button>
        <Button variant="secondary" disabled={busy} onClick={() => void run(() => apiDownload('/catalog/export?format=xlsx'))}>{t('catalogImport.exportXlsx')}</Button>
        {canImport && (
          <label className="ml-auto flex flex-col gap-1 text-sm font-medium">
            {t('catalogImport.file')}
            <input type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={busy}
              onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} className="text-sm" />
          </label>
        )}
      </div>

      {current && s && (
        <div className="flex flex-col gap-3 rounded-md border border-slate-300 bg-white p-4">
          <h2 className="text-lg font-semibold">{t('catalogImport.preview', { name: current.fileName ?? current.format.toUpperCase() })}</h2>
          <p role="status">{t(`catalogImport.status.${current.status}`)}</p>
          <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
            {(['rows', 'create', 'update', 'unchanged', 'error'] as const).map((k) => (
              <div key={k} className="rounded border border-slate-200 p-2"><dt className="text-slate-600">{t(`catalogImport.count.${k}`)}</dt><dd className="text-lg font-semibold" data-testid={`count-${k}`}>{s[k]}</dd></div>
            ))}
          </dl>
          {s.fileErrors.length > 0 && <ul className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-900">{s.fileErrors.map((e) => <li key={`${e.column}-${e.code}`}>{fmtErr(e)}</li>)}</ul>}
          {s.newCategories.length > 0 && <p className="text-sm">{t('catalogImport.newCategories', { names: s.newCategories.join(', ') })}</p>}
          {Object.keys(s.priceTotals).length > 0 && (
            <Table head={[t('catalogImport.priceList'), t('catalogImport.priceCount'), t('catalogImport.priceSum')]} empty={false}>
              {Object.entries(s.priceTotals).map(([name, p]) => (
                <tr key={name} className="border-t border-slate-100"><td className="px-3 py-2">{name}</td><td className="px-3 py-2">{p.count}</td><td className="px-3 py-2">{money(p.sumCents)}</td></tr>
              ))}
            </Table>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={onlyRelevant} onChange={(e) => setOnlyRelevant(e.target.checked)} className="h-5 w-5" />
            {t('catalogImport.onlyRelevant')}
          </label>
          <Table head={[t('catalogImport.row'), t('catalogImport.sku'), t('catalogImport.action'), t('catalogImport.details')]} empty={rows.length === 0}>
            {rows.map((r) => (
              <tr key={r.rowNumber} className="border-t border-slate-100 align-top">
                <td className="px-3 py-2">{r.rowNumber}</td>
                <td className="px-3 py-2 font-mono">{r.key}</td>
                <td className={`px-3 py-2 ${ACTION_STYLE[r.action]}`}>{t(`catalogImport.actions.${r.action}`)}</td>
                <td className="px-3 py-2">
                  {r.errors.length > 0 && <ul className="text-red-800">{r.errors.map((e) => <li key={`${e.column}-${e.code}`}>{fmtErr(e)}</li>)}</ul>}
                  {r.changes && <ul>{Object.entries(r.changes).map(([col, c]) => <li key={col}><span className="font-mono">{col}</span>: {c.from || '∅'} → {c.to || '∅'}</li>)}</ul>}
                </td>
              </tr>
            ))}
          </Table>
          {current.status === 'PREVIEWED' && canImport && (
            <div className="flex gap-3">
              <Button disabled={busy || s.error > 0 || s.fileErrors.length > 0 || s.create + s.update === 0} onClick={() => void decide('apply')}>{t('catalogImport.apply')}</Button>
              <Button variant="secondary" disabled={busy} onClick={() => void decide('discard')}>{t('catalogImport.discard')}</Button>
            </div>
          )}
        </div>
      )}

      {canImport && (
        <>
          <h2 className="text-lg font-semibold">{t('catalogImport.history')}</h2>
          <Table head={[t('catalogImport.date'), t('catalogImport.file'), t('catalogImport.statusLabel'), t('catalogImport.summary'), '']} empty={runs !== null && runs.length === 0}>
            {(runs ?? []).map((r) => (
              <tr key={r.id} className="border-t border-slate-100">
                <td className="px-3 py-2">{date(r.createdAt)}</td>
                <td className="px-3 py-2">{r.fileName ?? r.format.toUpperCase()}</td>
                <td className="px-3 py-2">{t(`catalogImport.status.${r.status}`)}</td>
                <td className="px-3 py-2">{t('catalogImport.summaryLine', { create: r.summary.create, update: r.summary.update, error: r.summary.error })}</td>
                <td className="px-3 py-2"><Button variant="secondary" onClick={() => void open(r.id)}>{t('catalogImport.open')}</Button></td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </section>
  );
}
