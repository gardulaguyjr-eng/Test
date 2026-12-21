import type { ModifierSelection } from '@boho/domain';
import { useState } from 'react';
import type { CatalogView } from '../core/catalog.js';
import { formatCents } from '../core/format.js';
import { Dialog } from './Dialog.js';
import { useI18n } from './i18n.js';

export interface LineChoice {
  variantId: string | null;
  selections: ModifierSelection[];
  quantity: number;
  courseId: string | null;
}

/** Auswahl von Variante, Modifiern (Pflicht, Mindest-/Höchstauswahl, CAT-004), Menge und Gang (POS-008) */
export function ProductDialog({ productId, catalog, onConfirm, onClose }: { productId: string; catalog: CatalogView; onConfirm: (c: LineChoice) => void; onClose: () => void }) {
  const { t, locale } = useI18n();
  const variants = catalog.variants(productId);
  const groups = catalog.groups(productId);
  const [variantId, setVariantId] = useState<string | null>(variants[0]?.id ?? null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [quantity, setQuantity] = useState(1);
  const [courseId, setCourseId] = useState<string | null>(catalog.defaultCourse(productId));
  const selections: ModifierSelection[] = groups.flatMap((g) => g.options.filter((o) => (qty[o.id] ?? 0) > 0).map((o) => ({ groupId: g.id, optionId: o.id, quantity: qty[o.id] })));
  const issues = catalog.validateModifiers(productId, selections);
  const toggle = (groupId: string, optionId: string, max: number) => {
    const g = groups.find((x) => x.id === groupId)!;
    setQty((q) => {
      const cur = q[optionId] ?? 0;
      if (g.maxSelect === 1 && max === 1) {
        // Einfachauswahl: andere Optionen der Gruppe abwählen
        const next = { ...q };
        for (const o of g.options) delete next[o.id];
        return cur > 0 ? next : { ...next, [optionId]: 1 };
      }
      return { ...q, [optionId]: cur >= max ? 0 : cur + 1 };
    });
  };
  return (
    <Dialog title={catalog.productName(productId)} onClose={onClose}>
      {variants.length > 0 ? (
        <fieldset className="mb-4">
          <legend className="mb-2 font-semibold">{t('pos.product.variant')}</legend>
          <div className="flex flex-wrap gap-2">
            {variants.map((v) => (
              <button key={v.id} type="button" aria-pressed={variantId === v.id} onClick={() => setVariantId(v.id)} className={`min-h-12 rounded-xl px-4 ${variantId === v.id ? 'bg-sky-700' : 'bg-gray-800'}`}>
                {v.name}
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}
      {groups.map((g) => {
        const issue = issues.find((i) => i.groupId === g.id);
        return (
          <fieldset key={g.id} className="mb-4">
            <legend className="mb-2 font-semibold">
              {g.name} <span className="text-sm font-normal text-gray-400">{g.minSelect > 0 ? t('pos.product.required', { min: g.minSelect, max: g.maxSelect }) : t('pos.product.optional', { max: g.maxSelect })}</span>
            </legend>
            <div className="flex flex-wrap gap-2">
              {g.options.map((o) => {
                const n = qty[o.id] ?? 0;
                return (
                  <button key={o.id} type="button" aria-pressed={n > 0} onClick={() => toggle(g.id, o.id, o.maxQuantity)} className={`min-h-12 rounded-xl px-4 ${n > 0 ? 'bg-sky-700' : 'bg-gray-800'}`}>
                    {n > 1 ? `${n}× ` : ''}
                    {o.name}
                    {o.priceDeltaCents !== 0 ? ` (+${formatCents(o.priceDeltaCents, locale)})` : ''}
                  </button>
                );
              })}
            </div>
            {issue && (issue.code === 'BELOW_MIN' || issue.code === 'ABOVE_MAX') ? <p className="mt-1 text-sm text-amber-300">{t(`pos.product.issue.${issue.code}`, { min: g.minSelect, max: g.maxSelect })}</p> : null}
          </fieldset>
        );
      })}
      <div className="mb-4 flex items-center gap-3">
        <span className="font-semibold">{t('pos.product.quantity')}</span>
        <button type="button" className="h-12 w-12 rounded-xl bg-gray-800 text-2xl" onClick={() => setQuantity((q) => Math.max(1, q - 1))} aria-label={t('pos.order.decrease')}>
          −
        </button>
        <span className="w-8 text-center text-xl" data-testid="product-quantity">
          {quantity}
        </span>
        <button type="button" className="h-12 w-12 rounded-xl bg-gray-800 text-2xl" onClick={() => setQuantity((q) => Math.min(99, q + 1))} aria-label={t('pos.order.increase')}>
          +
        </button>
      </div>
      {catalog.catalog.courses.length > 0 ? (
        <fieldset className="mb-4">
          <legend className="mb-2 font-semibold">{t('pos.product.course')}</legend>
          <div className="flex flex-wrap gap-2">
            {[null, ...[...catalog.catalog.courses].sort((a, b) => a.sortOrder - b.sortOrder).map((c) => c.id)].map((id) => (
              <button key={id ?? 'none'} type="button" aria-pressed={courseId === id} onClick={() => setCourseId(id)} className={`min-h-12 rounded-xl px-4 ${courseId === id ? 'bg-sky-700' : 'bg-gray-800'}`}>
                {id ? catalog.courseName(id) : t('pos.product.noCourse')}
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}
      <div className="flex gap-3">
        <button type="button" onClick={onClose} className="h-14 flex-1 rounded-xl bg-gray-800">
          {t('pos.common.cancel')}
        </button>
        <button type="button" disabled={issues.length > 0} onClick={() => onConfirm({ variantId, selections, quantity, courseId })} className="h-14 flex-1 rounded-xl bg-emerald-700 font-semibold disabled:opacity-40">
          {t('pos.product.add')}
        </button>
      </div>
    </Dialog>
  );
}
