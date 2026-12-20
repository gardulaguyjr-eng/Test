'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../../../lib/api';
import { Card, HistoryPanel, Select, useLabel, type I18nText } from '../../../../../lib/catalog';
import { errorKey } from '../../../../../lib/error-message';
import { useI18n } from '../../../../../lib/i18n';
import { bpToPercent, centsToInput, parseCents } from '../../../../../lib/money';
import { useSession } from '../../../../../lib/session';
import { Button, ErrorBox, Field, Table } from '../../../../../lib/ui';

interface Window { days: number[]; from: string; to: string }
interface PriceList { id: string; name: string; saleContext: 'ANY' | 'DINE_IN' | 'TAKEAWAY'; windows: Window[]; priority: number; validFrom: string | null; validTo: string | null; itemCount: number; archived: boolean; version: number }
interface Product { id: string; name: I18nText; sku: string; variants: { id: string; name: I18nText; archived: boolean }[] }
interface Preview { priceCents: number | null; taxRateBp: number | null; taxError: string | null; available: boolean; unavailableReason: string | null; businessDate: string }
const DAYS = [1, 2, 3, 4, 5, 6, 7];
const rowKey = (productId: string, variantId: string | null) => `${productId}:${variantId ?? ''}`;

/** Preislisten je Verkaufsart und Zeitfenster (CAT-009, CAT-010) mit Vorschau (TAX-002). */
export default function PricesPage() {
  const { t, locale } = useI18n();
  const label = useLabel();
  const session = useSession();
  const canEdit = session.permissions.includes('price.edit');
  const [lists, setLists] = useState<PriceList[] | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [locations, setLocations] = useState<{ id: string; name: string }[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [prices, setPrices] = useState<{ version: number; values: Record<string, string> } | null>(null);
  const [form, setForm] = useState<{ name: string; saleContext: PriceList['saleContext']; priority: string; days: number[]; from: string; to: string } | null>(null);
  const [preview, setPreview] = useState<{ productId: string; saleContext: 'DINE_IN' | 'TAKEAWAY'; at: string; result: Preview | null }>({ productId: '', saleContext: 'DINE_IN', at: '', result: null });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saved, setSaved] = useState(0);

  const load = useCallback(() => {
    api<{ items: PriceList[] }>('GET', '/catalog/price-lists').then((r) => setLists(r.items)).catch((e: unknown) => setError(errorKey(e)));
  }, []);
  useEffect(load, [load]);
  useEffect(() => {
    api<{ items: Product[] }>('GET', '/catalog/products').then((r) => setProducts(r.items)).catch((e: unknown) => setError(errorKey(e)));
    api<{ items: { id: string; name: string }[] }>('GET', '/locations').then((r) => setLocations(r.items)).catch(() => undefined);
  }, []);

  async function open(id: string) {
    setSelected(id);
    setNotice(null);
    try {
      const r = await api<{ version: number; items: { productId: string; variantId: string | null; priceCents: number }[] }>('GET', `/catalog/price-lists/${id}/items`);
      setPrices({ version: r.version, values: Object.fromEntries(r.items.map((i) => [rowKey(i.productId, i.variantId), centsToInput(i.priceCents, locale)])) });
    } catch (e) {
      setError(errorKey(e));
    }
  }

  async function savePrices() {
    if (!selected || !prices) return;
    setError(null);
    const items = [];
    for (const [k, v] of Object.entries(prices.values)) {
      if (!v.trim()) continue;
      const cents = parseCents(v);
      if (cents === null) return setError('catalog.invalidAmount');
      const [productId, variantId] = k.split(':') as [string, string];
      items.push({ productId, variantId: variantId || null, priceCents: cents });
    }
    try {
      const r = await api<{ version: number }>('PUT', `/catalog/price-lists/${selected}/items`, { version: prices.version, items });
      setPrices({ ...prices, version: r.version });
      setNotice(t('catalog.saved'));
      setSaved((n) => n + 1);
      load();
    } catch (e) {
      setError(errorKey(e));
    }
  }

  async function createList() {
    if (!form) return;
    setError(null);
    const windows = form.days.length && form.from && form.to ? [{ days: form.days, from: form.from, to: form.to }] : [];
    try {
      await api('POST', '/catalog/price-lists', { name: form.name, saleContext: form.saleContext, priority: Number.parseInt(form.priority || '0', 10), windows });
      setForm(null);
      load();
    } catch (e) {
      setError(errorKey(e));
    }
  }

  async function toggleArchive(l: PriceList) {
    try {
      await api('PATCH', `/catalog/price-lists/${l.id}`, { version: l.version, archived: !l.archived });
      load();
    } catch (e) {
      setError(errorKey(e));
    }
  }

  async function runPreview() {
    const locationId = session.locationId ?? locations[0]?.id;
    if (!preview.productId || !locationId) return;
    const p = new URLSearchParams({ productId: preview.productId, locationId, saleContext: preview.saleContext });
    if (preview.at) p.set('at', new Date(preview.at).toISOString());
    try {
      setPreview({ ...preview, result: await api<Preview>('GET', `/catalog/price-preview?${p}`) });
    } catch (e) {
      setError(errorKey(e));
    }
  }

  const describeWindows = (w: Window[]) => w.map((x) => `${x.days.map((d) => t(`catalog.days.${d}`)).join(' ')} ${x.from}–${x.to}`).join('; ');
  const rows = products.flatMap((p) => [
    { key: rowKey(p.id, null), name: label(p.name), sku: p.sku },
    ...p.variants.filter((v) => !v.archived).map((v) => ({ key: rowKey(p.id, v.id), name: `${label(p.name)} – ${label(v.name)}`, sku: '' })),
  ]);
  const r = preview.result;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-end gap-3">
        <h1 className="text-2xl font-bold">{t('catalog.prices.title')}</h1>
        {canEdit && <Button className="ml-auto" onClick={() => setForm({ name: '', saleContext: 'ANY', priority: '0', days: [], from: '', to: '' })}>{t('catalog.prices.newList')}</Button>}
      </div>
      <ErrorBox messageKey={error} />
      {notice && <p role="status" className="rounded-md border border-emerald-300 bg-emerald-50 p-3">{notice}</p>}
      {form && (
        <Card title={t('catalog.prices.newList')}>
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void createList(); }}>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label={t('catalog.name')} value={form.name} onChange={(name) => setForm({ ...form, name })} required />
              <Select label={t('catalog.prices.saleContext')} value={form.saleContext} onChange={(v) => setForm({ ...form, saleContext: v as PriceList['saleContext'] })}
                options={(['ANY', 'DINE_IN', 'TAKEAWAY'] as const).map((x) => ({ value: x, label: t(`catalog.saleContexts.${x}`) }))} />
              <Field label={t('catalog.prices.priority')} value={form.priority} onChange={(priority) => setForm({ ...form, priority })} inputMode="numeric" />
            </div>
            <fieldset className="rounded-md border border-slate-200 p-3">
              <legend className="px-1 text-sm font-medium">{t('catalog.prices.window')}</legend>
              <div className="flex flex-wrap gap-3">
                {DAYS.map((d) => (
                  <label key={d} className="flex min-h-11 items-center gap-1">
                    <input type="checkbox" className="h-5 w-5" checked={form.days.includes(d)} onChange={(e) => setForm({ ...form, days: e.target.checked ? [...form.days, d].sort() : form.days.filter((x) => x !== d) })} />
                    {t(`catalog.days.${d}`)}
                  </label>
                ))}
                <Field label={t('catalog.prices.from')} type="time" value={form.from} onChange={(from) => setForm({ ...form, from })} />
                <Field label={t('catalog.prices.to')} type="time" value={form.to} onChange={(to) => setForm({ ...form, to })} />
              </div>
            </fieldset>
            <div className="flex gap-2">
              <Button type="submit">{t('common.save')}</Button>
              <Button variant="secondary" onClick={() => setForm(null)}>{t('common.cancel')}</Button>
            </div>
          </form>
        </Card>
      )}
      {lists && (
        <Table head={[t('catalog.name'), t('catalog.prices.saleContext'), t('catalog.prices.window'), t('catalog.prices.priority'), t('catalog.prices.itemCount'), t('catalog.status'), '']} empty={lists.length === 0}>
          {lists.map((l) => (
            <tr key={l.id} className={`border-t border-slate-100 ${selected === l.id ? 'bg-slate-50' : ''}`}>
              <td className="px-3 py-2">{l.name}</td>
              <td className="px-3 py-2">{t(`catalog.saleContexts.${l.saleContext}`)}</td>
              <td className="px-3 py-2">{l.windows.length ? describeWindows(l.windows) : t('catalog.prices.always')}</td>
              <td className="px-3 py-2">{l.priority}</td>
              <td className="px-3 py-2">{l.itemCount}</td>
              <td className="px-3 py-2">{t(l.archived ? 'catalog.archived' : 'catalog.active')}</td>
              <td className="flex flex-wrap gap-2 px-3 py-2">
                <Button variant="secondary" onClick={() => void open(l.id)}>{t('catalog.prices.editPrices')}</Button>
                {canEdit && <Button variant="secondary" onClick={() => void toggleArchive(l)}>{t(l.archived ? 'catalog.restore' : 'catalog.archive')}</Button>}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {selected && prices && (
        <Card title={lists?.find((l) => l.id === selected)?.name ?? ''} actions={canEdit ? <Button onClick={() => void savePrices()}>{t('common.save')}</Button> : undefined}>
          <p className="text-sm text-slate-600">{t('catalog.prices.hint')}</p>
          <Table head={[t('catalog.name'), t('catalog.products.sku'), t('catalog.prices.price')]} empty={rows.length === 0}>
            {rows.map((row) => (
              <tr key={row.key} className="border-t border-slate-100">
                <td className="px-3 py-2">{row.name}</td>
                <td className="px-3 py-2 font-mono">{row.sku}</td>
                <td className="px-3 py-2">
                  <input aria-label={t('catalog.prices.priceFor', { name: row.name })} inputMode="decimal" disabled={!canEdit} value={prices.values[row.key] ?? ''}
                    onChange={(e) => setPrices({ ...prices, values: { ...prices.values, [row.key]: e.target.value } })}
                    className="min-h-11 w-32 rounded-md border border-slate-300 bg-white px-3 py-2 text-right" />
                </td>
              </tr>
            ))}
          </Table>
          <HistoryPanel resourceType="price_list" id={selected} reloadKey={saved} />
        </Card>
      )}
      <Card title={t('catalog.prices.preview')}>
        <div className="grid gap-3 sm:grid-cols-4">
          <Select label={t('catalog.products.title')} value={preview.productId} onChange={(productId) => setPreview({ ...preview, productId, result: null })}
            options={products.map((p) => ({ value: p.id, label: label(p.name) }))} allowEmpty="—" />
          <Select label={t('catalog.prices.saleContext')} value={preview.saleContext} onChange={(v) => setPreview({ ...preview, saleContext: v as 'DINE_IN' | 'TAKEAWAY', result: null })}
            options={(['DINE_IN', 'TAKEAWAY'] as const).map((x) => ({ value: x, label: t(`catalog.saleContexts.${x}`) }))} />
          <Field label={t('catalog.prices.at')} type="datetime-local" value={preview.at} onChange={(at) => setPreview({ ...preview, at, result: null })} />
          <div className="flex items-end"><Button onClick={() => void runPreview()}>{t('catalog.prices.calculate')}</Button></div>
        </div>
        {r && (
          <dl className="grid gap-2 sm:grid-cols-4" aria-live="polite">
            <div><dt className="text-sm text-slate-600">{t('catalog.prices.price')}</dt><dd className="text-lg font-semibold">{r.priceCents === null ? t('catalog.prices.noPrice') : t('catalog.eur', { amount: centsToInput(r.priceCents, locale) })}</dd></div>
            <div><dt className="text-sm text-slate-600">{t('catalog.taxRate')}</dt><dd className="text-lg font-semibold">{r.taxRateBp === null ? t(`errors.${r.taxError ?? 'TAX_RATE_MISSING'}`) : bpToPercent(r.taxRateBp, locale)}</dd></div>
            <div><dt className="text-sm text-slate-600">{t('catalog.status')}</dt><dd className="text-lg font-semibold">{r.available ? t('catalog.available') : t(`catalog.unavailable.${r.unavailableReason}`)}</dd></div>
            <div><dt className="text-sm text-slate-600">{t('catalog.prices.businessDate')}</dt><dd className="text-lg font-semibold">{r.businessDate}</dd></div>
          </dl>
        )}
      </Card>
    </section>
  );
}
