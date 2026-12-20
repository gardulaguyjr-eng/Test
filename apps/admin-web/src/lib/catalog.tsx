'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { api } from './api';
import { errorKey } from './error-message';
import { useI18n } from './i18n';
import { ErrorBox } from './ui';

export type I18nText = { fr: string; de: string; en: string; lb?: string };
export const emptyText = (): I18nText => ({ fr: '', de: '', en: '' });
export const LANGS = ['fr', 'de', 'en'] as const;

/** Anzeigename in der Oberflächensprache, mit Rückfall auf Französisch. */
export function useLabel() {
  const { locale } = useI18n();
  return (v: Partial<I18nText> | null | undefined) => (v ? (v as Record<string, string | undefined>)[locale] || v.fr || '' : '');
}

/** Ein Text in den drei Pflichtsprachen (I18N-004). */
export function I18nInputs({ label, value, onChange, required = true }: { label: string; value: I18nText; onChange: (v: I18nText) => void; required?: boolean }) {
  const { t } = useI18n();
  return (
    <fieldset className="flex flex-col gap-2 rounded-md border border-slate-200 p-3">
      <legend className="px-1 text-sm font-medium">{label}</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {LANGS.map((l) => (
          <label key={l} className="flex flex-col gap-1">
            <span className="text-xs text-slate-600">{t(`common.locales.${l}`)}</span>
            <input value={value[l]} required={required} lang={l} onChange={(e) => onChange({ ...value, [l]: e.target.value })}
              className="min-h-11 rounded-md border border-slate-300 bg-white px-3 py-2" />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Select({ label, value, onChange, options, allowEmpty }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; allowEmpty?: string }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm font-medium">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className="min-h-11 rounded-md border border-slate-300 bg-white px-2">
        {allowEmpty !== undefined && <option value="">{allowEmpty}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}

export function CheckboxGroup({ legend, options, selected, onChange }: { legend: string; options: { value: string; label: string }[]; selected: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset className="rounded-md border border-slate-200 p-3">
      <legend className="px-1 text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {options.map((o) => (
          <label key={o.value} className="flex min-h-11 items-center gap-2">
            <input type="checkbox" className="h-5 w-5" checked={selected.includes(o.value)}
              onChange={(e) => onChange(e.target.checked ? [...selected, o.value] : selected.filter((x) => x !== o.value))} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Card({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-md border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        <div className="ml-auto flex gap-2">{actions}</div>
      </div>
      {children}
    </section>
  );
}

interface HistoryEntry { id: string; occurredAt: string; action: string; actorUserId: string | null; before: unknown; after: unknown }

/** Änderungsverlauf eines Stammdatensatzes (GEN-007): wer, wann, was. */
export function HistoryPanel({ resourceType, id, reloadKey }: { resourceType: string; id: string; reloadKey?: unknown }) {
  const { t, dt } = useI18n();
  const [items, setItems] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ items: HistoryEntry[] }>('GET', `/history/${resourceType}/${id}`).then((r) => setItems(r.items)).catch((e: unknown) => setError(errorKey(e)));
  }, [resourceType, id, reloadKey]);
  return (
    <details className="rounded-md border border-slate-200 p-3">
      <summary className="min-h-11 cursor-pointer py-2 font-medium">{t('catalog.history')}</summary>
      <ErrorBox messageKey={error} />
      <ol className="flex flex-col gap-2 text-sm">
        {items?.map((e) => (
          <li key={e.id} className="border-t border-slate-100 pt-2">
            <span className="font-mono">{e.action}</span> · {dt(e.occurredAt)}
            <details>
              <summary className="cursor-pointer text-slate-600">{t('catalog.historyDetails')}</summary>
              <pre className="overflow-x-auto whitespace-pre-wrap text-xs">{JSON.stringify({ before: e.before, after: e.after }, null, 2)}</pre>
            </details>
          </li>
        ))}
      </ol>
    </details>
  );
}
