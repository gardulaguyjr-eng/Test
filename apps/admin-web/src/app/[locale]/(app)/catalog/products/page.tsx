'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, apiUpload } from '../../../../../lib/api';
import { CheckboxGroup, HistoryPanel, I18nInputs, Select, emptyText, useLabel, type I18nText } from '../../../../../lib/catalog';
import { errorKey } from '../../../../../lib/error-message';
import { useI18n } from '../../../../../lib/i18n';
import { centsToInput, parseCents } from '../../../../../lib/money';
import { useSession } from '../../../../../lib/session';
import { Button, ErrorBox, Field, Table } from '../../../../../lib/ui';

interface Variant { id?: string; name: I18nText; sku: string; archived?: boolean }
interface Product {
  id: string; type: 'SIMPLE' | 'MENU' | 'OPEN_ITEM'; categoryId: string; name: I18nText; kitchenName: string; sku: string; barcode: string | null;
  taxClassId: string; defaultCourseId: string | null; productionStationId: string | null; imageFileId: string | null; allergenKeys: string[]; labelKeys: string[]; costPriceCents: number | null;
  active: boolean; modifierGroupIds: string[]; variants: Variant[]; menu: { slots: { id: string; name: I18nText; options: { productId: string }[] }[] } | null;
  missingTranslations: string[]; archived: boolean; version: number;
}
interface Ref { id: string; name: I18nText; key?: string; archived: boolean }
interface Refs { categories: Ref[]; taxClasses: Ref[]; courses: Ref[]; labels: Ref[]; groups: Ref[]; stations: Ref[]; allergens: string[]; locations: { id: string; name: string }[] }

type Draft = Omit<Product, 'id' | 'missingTranslations' | 'archived' | 'version' | 'menu' | 'costPriceCents'> & { cost: string };
const blank = (refs: Refs): Draft => ({
  type: 'SIMPLE', categoryId: refs.categories[0]?.id ?? '', name: emptyText(), kitchenName: '', sku: '', barcode: null,
  taxClassId: refs.taxClasses[0]?.id ?? '', defaultCourseId: null, productionStationId: null, imageFileId: null, allergenKeys: [], labelKeys: [], cost: '', active: true, modifierGroupIds: [], variants: [],
});

export default function ProductsPage() {
  const { t, locale } = useI18n();
  const label = useLabel();
  const session = useSession();
  const canEdit = session.permissions.includes('product.edit');
  const canSoldOut = session.permissions.includes('product.soldout.toggle');
  const [refs, setRefs] = useState<Refs | null>(null);
  const [items, setItems] = useState<Product[] | null>(null);
  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<{ id: string | null; version: number; draft: Draft } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saved, setSaved] = useState(0);

  useEffect(() => {
    const active = (r: { items: Ref[] }) => r.items.filter((x) => !x.archived);
    Promise.all([
      api<{ items: Ref[] }>('GET', '/catalog/categories'), api<{ items: Ref[] }>('GET', '/tax/classes'), api<{ items: Ref[] }>('GET', '/catalog/courses'),
      api<{ items: Ref[] }>('GET', '/catalog/labels'), api<{ items: Ref[] }>('GET', '/catalog/modifier-groups'), api<{ allergenKeys: string[] }>('GET', '/catalog/meta'),
      api<{ items: { id: string; name: string }[] }>('GET', '/locations'),
      // Stationen sieht nur, wer Artikel oder Einstellungen bearbeiten darf (CAT-013)
      api<{ items: Ref[] }>('GET', '/stations').catch(() => ({ items: [] as Ref[] })),
    ])
      .then(([c, tc, co, l, g, m, loc, st]) => setRefs({ categories: active(c), taxClasses: active(tc), courses: active(co), labels: active(l), groups: active(g), stations: active(st), allergens: m.allergenKeys, locations: loc.items }))
      .catch((e: unknown) => setError(errorKey(e)));
  }, []);

  const load = useCallback(() => {
    const p = new URLSearchParams({ includeArchived: String(showArchived) });
    if (q.trim()) p.set('q', q.trim());
    if (categoryId) p.set('categoryId', categoryId);
    api<{ items: Product[] }>('GET', `/catalog/products?${p}`).then((r) => setItems(r.items)).catch((e: unknown) => setError(errorKey(e)));
  }, [q, categoryId, showArchived]);
  useEffect(load, [load]);

  function edit(p: Product) {
    const { id, version, missingTranslations: _m, archived: _a, menu: _menu, costPriceCents, ...rest } = p;
    setEditing({ id, version, draft: { ...rest, variants: rest.variants.filter((v) => !v.archived), cost: costPriceCents === null ? '' : centsToInput(costPriceCents, locale) } });
    setNotice(null);
  }

  async function save() {
    if (!editing) return;
    setError(null);
    const { cost, type, variants, ...d } = editing.draft;
    const costPriceCents = cost.trim() ? parseCents(cost) : null;
    if (cost.trim() && costPriceCents === null) return setError('catalog.invalidAmount');
    const body = { ...d, barcode: d.barcode || null, defaultCourseId: d.defaultCourseId || null, productionStationId: d.productionStationId || null, costPriceCents, variants: variants.map(({ archived: _x, ...v }) => v) };
    try {
      const res = editing.id
        ? await api<Product>('PATCH', `/catalog/products/${editing.id}`, { version: editing.version, ...body })
        : await api<Product>('POST', '/catalog/products', { type, ...body });
      edit(res);
      setNotice(res.missingTranslations.length ? t('catalog.missingTranslations', { fields: res.missingTranslations.join(', ') }) : t('catalog.saved'));
      setSaved((n) => n + 1);
      load();
    } catch (e) {
      setError(errorKey(e));
    }
  }

  async function archive(archived: boolean) {
    if (!editing?.id) return;
    try {
      const res = await api<Product>('PATCH', `/catalog/products/${editing.id}`, { version: editing.version, archived });
      edit(res);
      setSaved((n) => n + 1);
      load();
    } catch (e) {
      setError(errorKey(e));
    }
  }

  async function soldOut(p: Product, value: boolean) {
    const locationId = session.locationId ?? refs?.locations[0]?.id;
    if (!locationId) return;
    try {
      await api('PUT', `/catalog/products/${p.id}/sold-out`, { locationId, soldOut: value });
      setNotice(t(value ? 'catalog.markedSoldOut' : 'catalog.markedAvailable', { name: label(p.name) }));
    } catch (e) {
      setError(errorKey(e));
    }
  }

  async function uploadImage(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const res = await apiUpload<{ id: string }>(`/files?purpose=PRODUCT_IMAGE&name=${encodeURIComponent(file.name.slice(0, 100))}`, file);
      set({ imageFileId: res.id });
    } catch (e) {
      setError(errorKey(e));
    }
  }

  if (!refs) return <><ErrorBox messageKey={error} /><p role="status">{t('common.loading')}</p></>;
  const opts = (list: Ref[]) => list.map((x) => ({ value: x.id, label: label(x.name) }));
  const d = editing?.draft;
  const set = (patch: Partial<Draft>) => editing && setEditing({ ...editing, draft: { ...editing.draft, ...patch } });

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <h1 className="text-2xl font-bold">{t('catalog.products.title')}</h1>
        {canEdit && <Button className="ml-auto" onClick={() => { setEditing({ id: null, version: 0, draft: blank(refs) }); setNotice(null); }}>{t('catalog.products.new')}</Button>}
      </div>
      <ErrorBox messageKey={error} />
      {notice && <p role="status" className="rounded-md border border-emerald-300 bg-emerald-50 p-3">{notice}</p>}

      {d && (
        <form className="flex flex-col gap-3 rounded-md border border-slate-300 bg-white p-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <h2 className="text-lg font-semibold">{editing.id ? t('catalog.products.edit') : t('catalog.products.new')}</h2>
          {!editing.id && (
            <Select label={t('catalog.products.type')} value={d.type} onChange={(v) => set({ type: v as Draft['type'] })}
              options={(['SIMPLE', 'OPEN_ITEM'] as const).map((x) => ({ value: x, label: t(`catalog.products.types.${x}`) }))} />
          )}
          <I18nInputs label={t('catalog.name')} value={d.name} onChange={(name) => set({ name })} />
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t('catalog.products.kitchenName')} value={d.kitchenName} onChange={(kitchenName) => set({ kitchenName })} required />
            <Field label={t('catalog.products.sku')} value={d.sku} onChange={(sku) => set({ sku })} required />
            <Field label={t('catalog.products.barcode')} value={d.barcode ?? ''} onChange={(barcode) => set({ barcode })} inputMode="numeric" />
            <Select label={t('catalog.category')} value={d.categoryId} onChange={(categoryId) => set({ categoryId })} options={opts(refs.categories)} />
            <Select label={t('catalog.taxClass')} value={d.taxClassId} onChange={(taxClassId) => set({ taxClassId })} options={opts(refs.taxClasses)} />
            <Select label={t('catalog.course')} value={d.defaultCourseId ?? ''} onChange={(v) => set({ defaultCourseId: v || null })} options={opts(refs.courses)} allowEmpty={t('catalog.none')} />
            <Select label={t('catalog.station')} value={d.productionStationId ?? ''} onChange={(v) => set({ productionStationId: v || null })} options={opts(refs.stations)} allowEmpty={t('catalog.none')} />
          </div>
          <div className="flex flex-wrap items-end gap-3">
            {d.imageFileId && <img src={`/api/v1/files/${d.imageFileId}/content`} alt={t('catalog.products.imageAlt')} className="h-20 w-20 rounded border border-slate-300 object-cover" />}
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t('catalog.products.image')}
              <input type="file" accept="image/png,image/jpeg,image/webp" disabled={!canEdit} onChange={(e) => void uploadImage(e.target.files?.[0])} className="text-sm" />
            </label>
            {d.imageFileId && canEdit && <Button variant="secondary" onClick={() => set({ imageFileId: null })}>{t('catalog.products.imageRemove')}</Button>}
            <Field label={t('catalog.products.costPrice')} value={d.cost} onChange={(cost) => set({ cost })} inputMode="numeric" />
          </div>
          <CheckboxGroup legend={t('catalog.allergens')} selected={d.allergenKeys} onChange={(allergenKeys) => set({ allergenKeys })}
            options={refs.allergens.map((a) => ({ value: a, label: t(`allergens.${a}`) }))} />
          <CheckboxGroup legend={t('catalog.labels')} selected={d.labelKeys} onChange={(labelKeys) => set({ labelKeys })}
            options={refs.labels.map((l) => ({ value: l.key!, label: label(l.name) }))} />
          {d.type !== 'MENU' && (
            <CheckboxGroup legend={t('catalog.modifierGroups')} selected={d.modifierGroupIds} onChange={(modifierGroupIds) => set({ modifierGroupIds })} options={opts(refs.groups)} />
          )}
          <fieldset className="flex flex-col gap-2 rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium">{t('catalog.products.variants')}</legend>
            {d.variants.map((v, i) => (
              <div key={v.id ?? `new-${i}`} className="flex flex-col gap-2 border-b border-slate-100 pb-2">
                <I18nInputs label={t('catalog.name')} value={v.name} onChange={(name) => set({ variants: d.variants.map((x, j) => (j === i ? { ...x, name } : x)) })} />
                <div className="flex items-end gap-2">
                  <Field label={t('catalog.products.sku')} value={v.sku} onChange={(sku) => set({ variants: d.variants.map((x, j) => (j === i ? { ...x, sku } : x)) })} required />
                  <Button variant="secondary" onClick={() => set({ variants: d.variants.filter((_, j) => j !== i) })}>{t('catalog.remove')}</Button>
                </div>
              </div>
            ))}
            <Button variant="secondary" onClick={() => set({ variants: [...d.variants, { name: emptyText(), sku: '' }] })}>{t('catalog.products.addVariant')}</Button>
          </fieldset>
          {d.type === 'MENU' && <p className="text-sm text-slate-600">{t('catalog.products.menuApiOnly')}</p>}
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" className="h-5 w-5" checked={d.active} onChange={(e) => set({ active: e.target.checked })} />
            <span>{t('catalog.active')}</span>
          </label>
          <div className="flex flex-wrap gap-2">
            {canEdit && <Button type="submit">{t('common.save')}</Button>}
            <Button variant="secondary" onClick={() => setEditing(null)}>{t('common.cancel')}</Button>
            {canEdit && editing.id && (
              <Button variant="danger" className="ml-auto" onClick={() => void archive(!items?.find((p) => p.id === editing.id)?.archived)}>
                {t(items?.find((p) => p.id === editing.id)?.archived ? 'catalog.restore' : 'catalog.archive')}
              </Button>
            )}
          </div>
          {editing.id && <HistoryPanel resourceType="product" id={editing.id} reloadKey={saved} />}
        </form>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <Field label={t('catalog.search')} value={q} onChange={setQ} />
        <Select label={t('catalog.category')} value={categoryId} onChange={setCategoryId} options={opts(refs.categories)} allowEmpty={t('catalog.all')} />
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" className="h-5 w-5" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
          <span>{t('catalog.showArchived')}</span>
        </label>
      </div>
      {items && (
        <Table head={[t('catalog.name'), t('catalog.products.sku'), t('catalog.category'), t('catalog.allergens'), t('catalog.status'), '']} empty={items.length === 0}>
          {items.map((p) => (
            <tr key={p.id} className="border-t border-slate-100">
              <td className="px-3 py-2">{label(p.name)}{p.type === 'MENU' && <span className="ml-2 rounded bg-purple-100 px-1 text-xs">{t('catalog.products.types.MENU')}</span>}</td>
              <td className="px-3 py-2 font-mono">{p.sku}</td>
              <td className="px-3 py-2">{label(refs.categories.find((c) => c.id === p.categoryId)?.name)}</td>
              <td className="px-3 py-2">{p.allergenKeys.map((a) => t(`allergens.${a}`)).join(', ')}</td>
              <td className="px-3 py-2">{t(p.archived ? 'catalog.archived' : p.active ? 'catalog.active' : 'catalog.inactive')}</td>
              <td className="flex flex-wrap gap-2 px-3 py-2">
                <Button variant="secondary" onClick={() => edit(p)}>{t(canEdit ? 'catalog.edit' : 'catalog.view')}</Button>
                {canSoldOut && !p.archived && (
                  <>
                    <Button variant="secondary" onClick={() => void soldOut(p, true)}>{t('catalog.soldOut')}</Button>
                    <Button variant="secondary" onClick={() => void soldOut(p, false)}>{t('catalog.available')}</Button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}
