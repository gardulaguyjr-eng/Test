'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../../../lib/api';
import { Card, HistoryPanel, I18nInputs, Select, emptyText, useLabel, type I18nText } from '../../../../../lib/catalog';
import { errorKey } from '../../../../../lib/error-message';
import { useI18n } from '../../../../../lib/i18n';
import { bpToPercent, parseBp } from '../../../../../lib/money';
import { useSession } from '../../../../../lib/session';
import { Button, ErrorBox, Field, Table } from '../../../../../lib/ui';

type Ctx = 'ANY' | 'DINE_IN' | 'TAKEAWAY';
interface Rate { id: string; saleContext: Ctx; rateBp: number; validFrom: string; validTo: string | null; archived: boolean }
interface TaxClass { id: string; key: string; name: I18nText; rates: Rate[]; archived: boolean; version: number }
interface RateDraft { saleContext: Ctx; rate: string; validFrom: string; validTo: string }

/**
 * Steuerklassen und Sätze mit Gültigkeit (TAX-001, TAX-002). Sätze sind unveränderlich: ein falscher
 * Satz wird archiviert und neu angelegt. Die echten Sätze bestätigt der Fiduciaire (Q-LEG-04).
 */
export default function TaxPage() {
  const { t, locale } = useI18n();
  const label = useLabel();
  const canEdit = useSession().permissions.includes('settings.edit');
  const [items, setItems] = useState<TaxClass[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newClass, setNewClass] = useState<{ key: string; name: I18nText } | null>(null);
  const [rateFor, setRateFor] = useState<{ classId: string; draft: RateDraft } | null>(null);
  const [historyFor, setHistoryFor] = useState<string | null>(null);

  const load = useCallback(() => {
    api<{ items: TaxClass[] }>('GET', '/tax/classes').then((r) => setItems(r.items)).catch((e: unknown) => setError(errorKey(e)));
  }, []);
  useEffect(load, [load]);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      load();
      return true;
    } catch (e) {
      setError(errorKey(e));
      return false;
    }
  }

  async function addRate() {
    if (!rateFor) return;
    const rateBp = parseBp(rateFor.draft.rate);
    if (rateBp === null) return setError('catalog.invalidRate');
    const ok = await run(() => api('POST', `/tax/classes/${rateFor.classId}/rates`, {
      saleContext: rateFor.draft.saleContext, rateBp, validFrom: rateFor.draft.validFrom, validTo: rateFor.draft.validTo || null,
    }));
    if (ok) setRateFor(null);
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-end gap-3">
        <h1 className="text-2xl font-bold">{t('catalog.tax.title')}</h1>
        {canEdit && <Button className="ml-auto" onClick={() => setNewClass({ key: '', name: emptyText() })}>{t('catalog.tax.newClass')}</Button>}
      </div>
      <p className="text-sm text-slate-600">{t('catalog.tax.notice')}</p>
      <ErrorBox messageKey={error} />
      {newClass && (
        <Card title={t('catalog.tax.newClass')}>
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void run(() => api('POST', '/tax/classes', newClass)).then((ok) => ok && setNewClass(null)); }}>
            <Field label={t('catalog.key')} value={newClass.key} onChange={(key) => setNewClass({ ...newClass, key })} required pattern="[a-z][a-z0-9-]{1,39}" />
            <I18nInputs label={t('catalog.name')} value={newClass.name} onChange={(name) => setNewClass({ ...newClass, name })} />
            <div className="flex gap-2">
              <Button type="submit">{t('common.save')}</Button>
              <Button variant="secondary" onClick={() => setNewClass(null)}>{t('common.cancel')}</Button>
            </div>
          </form>
        </Card>
      )}
      {items?.map((c) => (
        <Card key={c.id} title={`${label(c.name)} (${c.key})`}
          actions={canEdit ? <Button variant="secondary" onClick={() => setRateFor({ classId: c.id, draft: { saleContext: 'ANY', rate: '', validFrom: '', validTo: '' } })}>{t('catalog.tax.addRate')}</Button> : undefined}>
          <Table head={[t('catalog.prices.saleContext'), t('catalog.taxRate'), t('catalog.tax.validFrom'), t('catalog.tax.validTo'), t('catalog.status'), '']} empty={c.rates.length === 0}>
            {c.rates.map((r) => (
              <tr key={r.id} className={`border-t border-slate-100 ${r.archived ? 'text-slate-500 line-through' : ''}`}>
                <td className="px-3 py-2">{t(`catalog.saleContexts.${r.saleContext}`)}</td>
                <td className="px-3 py-2">{bpToPercent(r.rateBp, locale)}</td>
                <td className="px-3 py-2">{r.validFrom}</td>
                <td className="px-3 py-2">{r.validTo ?? t('catalog.tax.open')}</td>
                <td className="px-3 py-2">{t(r.archived ? 'catalog.archived' : 'catalog.active')}</td>
                <td className="px-3 py-2">{canEdit && !r.archived && <Button variant="secondary" onClick={() => void run(() => api('POST', `/tax/rates/${r.id}/archive`))}>{t('catalog.archive')}</Button>}</td>
              </tr>
            ))}
          </Table>
          {rateFor?.classId === c.id && (
            <form className="grid gap-3 sm:grid-cols-5" onSubmit={(e) => { e.preventDefault(); void addRate(); }}>
              <Select label={t('catalog.prices.saleContext')} value={rateFor.draft.saleContext} onChange={(v) => setRateFor({ ...rateFor, draft: { ...rateFor.draft, saleContext: v as Ctx } })}
                options={(['ANY', 'DINE_IN', 'TAKEAWAY'] as const).map((x) => ({ value: x, label: t(`catalog.saleContexts.${x}`) }))} />
              <Field label={t('catalog.tax.ratePercent')} value={rateFor.draft.rate} onChange={(rate) => setRateFor({ ...rateFor, draft: { ...rateFor.draft, rate } })} required />
              <Field label={t('catalog.tax.validFrom')} type="date" value={rateFor.draft.validFrom} onChange={(validFrom) => setRateFor({ ...rateFor, draft: { ...rateFor.draft, validFrom } })} required />
              <Field label={t('catalog.tax.validTo')} type="date" value={rateFor.draft.validTo} onChange={(validTo) => setRateFor({ ...rateFor, draft: { ...rateFor.draft, validTo } })} />
              <div className="flex items-end gap-2">
                <Button type="submit">{t('common.save')}</Button>
                <Button variant="secondary" onClick={() => setRateFor(null)}>{t('common.cancel')}</Button>
              </div>
            </form>
          )}
          <Button variant="secondary" onClick={() => setHistoryFor(historyFor === c.id ? null : c.id)}>{t('catalog.history')}</Button>
          {historyFor === c.id && <HistoryPanel resourceType="tax_class" id={c.id} />}
        </Card>
      ))}
    </section>
  );
}
