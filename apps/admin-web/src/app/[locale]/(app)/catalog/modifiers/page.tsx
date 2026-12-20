'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../../../lib/api';
import { Card, CheckboxGroup, HistoryPanel, I18nInputs, emptyText, useLabel, type I18nText } from '../../../../../lib/catalog';
import { errorKey } from '../../../../../lib/error-message';
import { useI18n } from '../../../../../lib/i18n';
import { centsToInput, parseCents } from '../../../../../lib/money';
import { Button, ErrorBox, Field, Table } from '../../../../../lib/ui';

interface Option { id?: string; name: I18nText; kitchenName: string | null; priceDeltaCents: number; allergenKeys: string[]; archived?: boolean }
interface Group { id: string; name: I18nText; minSelect: number; maxSelect: number; options: Option[]; archived: boolean; version: number }
interface OptionDraft { id?: string; name: I18nText; kitchenName: string; delta: string; allergenKeys: string[] }

/** Modifiergruppen mit Pflicht-, Mindest- und Höchstauswahl und Aufpreisen (CAT-004, CAT-005). */
export default function ModifiersPage() {
  const { t, locale } = useI18n();
  const label = useLabel();
  const [items, setItems] = useState<Group[] | null>(null);
  const [allergens, setAllergens] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<{ id: string | null; version: number; name: I18nText; min: string; max: string; options: OptionDraft[] } | null>(null);

  const load = useCallback(() => {
    api<{ items: Group[] }>('GET', '/catalog/modifier-groups').then((r) => setItems(r.items)).catch((e: unknown) => setError(errorKey(e)));
  }, []);
  useEffect(load, [load]);
  useEffect(() => {
    api<{ allergenKeys: string[] }>('GET', '/catalog/meta').then((m) => setAllergens(m.allergenKeys)).catch(() => undefined);
  }, []);

  const newOption = (): OptionDraft => ({ name: emptyText(), kitchenName: '', delta: '0', allergenKeys: [] });
  function edit(g: Group) {
    setForm({
      id: g.id, version: g.version, name: g.name, min: String(g.minSelect), max: String(g.maxSelect),
      options: g.options.filter((o) => !o.archived).map((o) => ({ id: o.id, name: o.name, kitchenName: o.kitchenName ?? '', delta: centsToInput(o.priceDeltaCents, locale), allergenKeys: o.allergenKeys })),
    });
  }

  async function save() {
    if (!form) return;
    setError(null);
    const options = [];
    for (const [i, o] of form.options.entries()) {
      const negative = o.delta.trim().startsWith('-');
      const cents = parseCents(o.delta.trim().replace(/^-/, ''));
      if (cents === null) return setError('catalog.invalidAmount');
      options.push({ ...(o.id ? { id: o.id } : {}), name: o.name, kitchenName: o.kitchenName.trim() || null, priceDeltaCents: negative ? -cents : cents, allergenKeys: o.allergenKeys, sortOrder: i });
    }
    const body = { name: form.name, minSelect: Number.parseInt(form.min, 10), maxSelect: Number.parseInt(form.max, 10), options };
    try {
      if (form.id) await api('PATCH', `/catalog/modifier-groups/${form.id}`, { version: form.version, ...body });
      else await api('POST', '/catalog/modifier-groups', body);
      setForm(null);
      load();
    } catch (e) {
      setError(errorKey(e));
    }
  }

  const setOpt = (i: number, patch: Partial<OptionDraft>) => form && setForm({ ...form, options: form.options.map((o, j) => (j === i ? { ...o, ...patch } : o)) });
  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-end gap-3">
        <h1 className="text-2xl font-bold">{t('catalog.modifiers.title')}</h1>
        <Button className="ml-auto" onClick={() => setForm({ id: null, version: 0, name: emptyText(), min: '0', max: '1', options: [newOption()] })}>{t('catalog.add')}</Button>
      </div>
      <ErrorBox messageKey={error} />
      {form && (
        <Card title={form.id ? t('catalog.edit') : t('catalog.add')}>
          <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <I18nInputs label={t('catalog.name')} value={form.name} onChange={(name) => setForm({ ...form, name })} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('catalog.modifiers.min')} value={form.min} onChange={(min) => setForm({ ...form, min })} inputMode="numeric" required />
              <Field label={t('catalog.modifiers.max')} value={form.max} onChange={(max) => setForm({ ...form, max })} inputMode="numeric" required />
            </div>
            {form.options.map((o, i) => (
              <fieldset key={o.id ?? `new-${i}`} className="flex flex-col gap-2 rounded-md border border-slate-200 p-3">
                <legend className="px-1 text-sm font-medium">{t('catalog.modifiers.option', { n: i + 1 })}</legend>
                <I18nInputs label={t('catalog.name')} value={o.name} onChange={(name) => setOpt(i, { name })} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={t('catalog.products.kitchenName')} value={o.kitchenName} onChange={(kitchenName) => setOpt(i, { kitchenName })} />
                  <Field label={t('catalog.modifiers.delta')} value={o.delta} onChange={(delta) => setOpt(i, { delta })} />
                </div>
                <CheckboxGroup legend={t('catalog.allergens')} selected={o.allergenKeys} onChange={(allergenKeys) => setOpt(i, { allergenKeys })}
                  options={allergens.map((a) => ({ value: a, label: t(`allergens.${a}`) }))} />
                <Button variant="secondary" onClick={() => setForm({ ...form, options: form.options.filter((_, j) => j !== i) })}>{t('catalog.remove')}</Button>
              </fieldset>
            ))}
            <Button variant="secondary" onClick={() => setForm({ ...form, options: [...form.options, newOption()] })}>{t('catalog.modifiers.addOption')}</Button>
            <div className="flex gap-2">
              <Button type="submit">{t('common.save')}</Button>
              <Button variant="secondary" onClick={() => setForm(null)}>{t('common.cancel')}</Button>
            </div>
            {form.id && <HistoryPanel resourceType="modifier_group" id={form.id} />}
          </form>
        </Card>
      )}
      {items && (
        <Table head={[t('catalog.name'), t('catalog.modifiers.selection'), t('catalog.modifiers.options'), '']} empty={items.length === 0}>
          {items.map((g) => (
            <tr key={g.id} className="border-t border-slate-100">
              <td className="px-3 py-2">{label(g.name)}</td>
              <td className="px-3 py-2">{g.minSelect}–{g.maxSelect}</td>
              <td className="px-3 py-2">{g.options.filter((o) => !o.archived).map((o) => `${label(o.name)}${o.priceDeltaCents ? ` (${t('catalog.eurDelta', { amount: centsToInput(o.priceDeltaCents, locale) })})` : ''}`).join(', ')}</td>
              <td className="px-3 py-2"><Button variant="secondary" onClick={() => edit(g)}>{t('catalog.edit')}</Button></td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}
