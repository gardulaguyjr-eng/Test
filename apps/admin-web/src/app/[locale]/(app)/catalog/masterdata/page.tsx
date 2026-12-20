'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../../../lib/api';
import { Card, HistoryPanel, I18nInputs, Select, emptyText, useLabel, type I18nText } from '../../../../../lib/catalog';
import { errorKey } from '../../../../../lib/error-message';
import { useI18n } from '../../../../../lib/i18n';
import { Button, ErrorBox, Field, Table } from '../../../../../lib/ui';

interface Item { id: string; name: I18nText; key?: string; parentId?: string | null; sortOrder?: number; color?: string | null; archived: boolean; version: number }
type Kind = 'categories' | 'courses' | 'labels';
const HISTORY_TYPE: Record<Kind, string> = { categories: 'category', courses: 'course', labels: 'label' };

/** Kategorien (CAT-001), Gänge (POS-009) und Kennzeichnungen (CAT-007) – gleiche Bedienung, je eigener Abschnitt. */
function Section({ kind }: { kind: Kind }) {
  const { t } = useI18n();
  const label = useLabel();
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<{ id: string | null; version: number; name: I18nText; key: string; parentId: string; sortOrder: string } | null>(null);

  const load = useCallback(() => {
    api<{ items: Item[] }>('GET', `/catalog/${kind}`).then((r) => setItems(r.items)).catch((e: unknown) => setError(errorKey(e)));
  }, [kind]);
  useEffect(load, [load]);

  async function save() {
    if (!form) return;
    setError(null);
    const body: Record<string, unknown> = { name: form.name };
    if (kind === 'labels' && !form.id) body.key = form.key;
    if (kind === 'categories') body.parentId = form.parentId || null;
    if (kind !== 'labels' && form.sortOrder.trim()) body.sortOrder = Number.parseInt(form.sortOrder, 10);
    try {
      if (form.id) await api('PATCH', `/catalog/${kind}/${form.id}`, { version: form.version, ...body });
      else await api('POST', `/catalog/${kind}`, body);
      setForm(null);
      load();
    } catch (e) {
      setError(errorKey(e));
    }
  }

  async function toggleArchive(it: Item) {
    try {
      await api('PATCH', `/catalog/${kind}/${it.id}`, { version: it.version, archived: !it.archived });
      load();
    } catch (e) {
      setError(errorKey(e));
    }
  }

  const parents = (items ?? []).filter((c) => !c.archived && c.id !== form?.id);
  return (
    <Card title={t(`catalog.masterdata.${kind}`)} actions={<Button onClick={() => setForm({ id: null, version: 0, name: emptyText(), key: '', parentId: '', sortOrder: '' })}>{t('catalog.add')}</Button>}>
      <ErrorBox messageKey={error} />
      {form && (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <I18nInputs label={t('catalog.name')} value={form.name} onChange={(name) => setForm({ ...form, name })} />
          <div className="grid gap-3 sm:grid-cols-3">
            {kind === 'labels' && !form.id && <Field label={t('catalog.key')} value={form.key} onChange={(key) => setForm({ ...form, key })} required pattern="[a-z][a-z0-9-]{1,39}" />}
            {kind === 'categories' && (
              <Select label={t('catalog.masterdata.parent')} value={form.parentId} onChange={(parentId) => setForm({ ...form, parentId })}
                options={parents.map((p) => ({ value: p.id, label: label(p.name) }))} allowEmpty={t('catalog.none')} />
            )}
            {kind !== 'labels' && <Field label={t('catalog.sortOrder')} value={form.sortOrder} onChange={(sortOrder) => setForm({ ...form, sortOrder })} inputMode="numeric" />}
          </div>
          <div className="flex gap-2">
            <Button type="submit">{t('common.save')}</Button>
            <Button variant="secondary" onClick={() => setForm(null)}>{t('common.cancel')}</Button>
          </div>
          {form.id && <HistoryPanel resourceType={HISTORY_TYPE[kind]} id={form.id} />}
        </form>
      )}
      {items && (
        <Table head={[t('catalog.name'), t('catalog.status'), '']} empty={items.length === 0}>
          {items.map((it) => (
            <tr key={it.id} className="border-t border-slate-100">
              <td className="px-3 py-2">
                {kind === 'categories' && it.parentId ? `${label(items.find((p) => p.id === it.parentId)?.name)} › ` : ''}
                {label(it.name)}{it.key ? <span className="ml-2 font-mono text-xs text-slate-600">{it.key}</span> : null}
              </td>
              <td className="px-3 py-2">{t(it.archived ? 'catalog.archived' : 'catalog.active')}</td>
              <td className="flex flex-wrap gap-2 px-3 py-2">
                <Button variant="secondary" onClick={() => setForm({ id: it.id, version: it.version, name: it.name, key: it.key ?? '', parentId: it.parentId ?? '', sortOrder: String(it.sortOrder ?? '') })}>{t('catalog.edit')}</Button>
                <Button variant="secondary" onClick={() => void toggleArchive(it)}>{t(it.archived ? 'catalog.restore' : 'catalog.archive')}</Button>
              </td>
            </tr>
          ))}
        </Table>
      )}
    </Card>
  );
}

export default function MasterDataPage() {
  const { t } = useI18n();
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">{t('catalog.masterdata.title')}</h1>
      <Section kind="categories" />
      <Section kind="courses" />
      <Section kind="labels" />
    </section>
  );
}
