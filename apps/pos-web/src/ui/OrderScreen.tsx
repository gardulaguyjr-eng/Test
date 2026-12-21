import { activeQuantity, isSent, orderTotals, uuidv7, type Command, type Order, type OrderLine } from '@boho/domain';
import { useState } from 'react';
import type { CatalogView } from '../core/catalog.js';
import { formatCents } from '../core/format.js';
import { ProductDialog, type LineChoice } from './ProductDialog.js';
import { VoidDialog } from './VoidDialog.js';
import { errorText, useI18n } from './i18n.js';

export interface OrderScreenProps {
  order: Order;
  catalog: CatalogView;
  soldOut: Readonly<Record<string, boolean>>;
  permissions: readonly string[];
  tableNames: string;
  issue: (c: Command) => Promise<string | null>;
  onSoldOut: (productId: string, soldOut: boolean) => Promise<string | null>;
  onBack: () => void;
}

/**
 * Bestellbildschirm (POS-005…017): links die Positionen mit Küchenzustand, rechts Kategorien und
 * Artikel. Jede Aktion ist ein Befehl mit eigener ID; ein zweiter Tipp erzeugt keinen zweiten
 * Befehl, weil Schaltflächen während der Verarbeitung gesperrt sind (NFR-007).
 */
export function OrderScreen({ order, catalog, soldOut, permissions, tableNames, issue, onSoldOut, onBack }: OrderScreenProps) {
  const { t, locale } = useI18n();
  const categories = catalog.categories();
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? null);
  const [dialog, setDialog] = useState<{ kind: 'product'; productId: string } | { kind: 'void'; line: OrderLine } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [soldOutMode, setSoldOutMode] = useState(false);
  const totals = orderTotals(order);
  const gross = new Map(totals.lines.map((l) => [l.lineId, l.grossCents - l.discountCents]));
  const now = new Date();
  const run = async (c: Command) => {
    if (busy) return;
    setBusy(true);
    setError(await issue(c));
    setBusy(false);
  };
  const addProduct = (productId: string, choice: LineChoice) => {
    const r = catalog.buildLine({ lineId: uuidv7(), productId, variantId: choice.variantId, quantity: choice.quantity, selections: choice.selections, courseId: choice.courseId, order, soldOut, at: new Date() });
    if (!r.ok) return setError(r.code);
    setDialog(null);
    void run({ type: 'order.addLine', orderId: order.orderId, line: r.line });
  };
  const tapProduct = async (productId: string) => {
    if (soldOutMode) {
      setBusy(true);
      setError(await onSoldOut(productId, !(soldOut[productId] ?? false)));
      setBusy(false);
      return;
    }
    if (catalog.groups(productId).length > 0 || catalog.variants(productId).length > 0) setDialog({ kind: 'product', productId });
    else addProduct(productId, { variantId: null, selections: [], quantity: 1, courseId: catalog.defaultCourse(productId) });
  };
  const pendingLines = order.lines.filter((l) => l.kitchen === 'PENDING' && activeQuantity(l) > 0);
  const heldCourses = [...new Set(order.lines.filter((l) => l.kitchen === 'HELD').map((l) => l.courseId).filter((c): c is string => c !== null))];
  const canToggleSoldOut = permissions.includes('product.soldout.toggle');
  const category = categories.find((c) => c.id === categoryId);

  return (
    <section className="grid h-full grid-cols-1 gap-3 p-3 md:grid-cols-[minmax(18rem,2fr)_3fr]" aria-label={t('pos.order.title', { n: order.number })}>
      <div className="flex min-h-0 flex-col rounded-2xl bg-gray-900">
        <div className="flex items-center gap-2 border-b border-gray-800 p-3">
          <button type="button" onClick={onBack} className="min-h-12 rounded-xl bg-gray-800 px-4">
            {t('pos.order.back')}
          </button>
          <h1 className="text-lg font-semibold" data-testid="order-title">
            {tableNames ? t('pos.order.titleTable', { table: tableNames, n: order.number }) : t('pos.order.title', { n: order.number })}
          </h1>
          <span className="ml-auto" />
          <button type="button" disabled={busy || (order.guestCount ?? 0) <= 1} onClick={() => run({ type: 'order.setGuests', orderId: order.orderId, guestCount: (order.guestCount ?? 1) - 1 })} className="h-12 w-12 rounded-lg bg-gray-800" aria-label={t('pos.order.guestsLess')}>
            −
          </button>
          <span className="min-w-16 text-center" data-testid="guest-count">
            {t('pos.order.guests', { n: order.guestCount ?? 0 })}
          </span>
          <button type="button" disabled={busy} onClick={() => run({ type: 'order.setGuests', orderId: order.orderId, guestCount: (order.guestCount ?? 0) + 1 })} className="h-12 w-12 rounded-lg bg-gray-800" aria-label={t('pos.order.guestsMore')}>
            +
          </button>
        </div>
        <ul className="flex-1 overflow-auto p-2" data-testid="order-lines">
          {order.lines.length === 0 ? <li className="p-4 text-gray-400">{t('pos.order.empty')}</li> : null}
          {order.lines.map((l) => {
            const qty = activeQuantity(l);
            const sent = isSent(l);
            const name = l.product.productId ? catalog.productName(l.product.productId) : l.product.name;
            return (
              <li key={l.lineId} className={`mb-2 rounded-xl p-3 ${qty === 0 ? 'bg-gray-950 text-gray-500 line-through' : 'bg-gray-800'}`} data-testid="order-line">
                <div className="flex items-baseline gap-2">
                  <span className="font-semibold">{qty}×</span>
                  <span className="flex-1">{name}</span>
                  <span>{formatCents(gross.get(l.lineId) ?? 0, locale)}</span>
                </div>
                {l.modifiers.length > 0 ? <div className="text-sm text-gray-300">{l.modifiers.map((m) => (m.quantity > 1 ? `${m.quantity}× ${catalog.optionName(m.optionId, m.name)}` : catalog.optionName(m.optionId, m.name))).join(', ')}</div> : null}
                <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                  <span className={`rounded px-2 ${sent ? 'bg-emerald-900' : l.kitchen === 'HELD' ? 'bg-amber-900' : 'bg-gray-700'}`}>{t(`pos.order.kitchen.${l.kitchen}`)}</span>
                  {l.courseId ? <span className="text-gray-400">{catalog.courseName(l.courseId)}</span> : null}
                  {l.voidedQuantity > 0 ? <span className="text-red-300">{t('pos.order.voided', { n: l.voidedQuantity })}</span> : null}
                  <span className="ml-auto" />
                  {!sent && qty > 0 ? (
                    <>
                      <button type="button" disabled={busy} className="h-12 w-12 rounded-lg bg-gray-700" aria-label={t('pos.order.decrease')} onClick={() => run(qty > 1 ? { type: 'order.updateLine', orderId: order.orderId, lineId: l.lineId, changes: { quantity: qty - 1 } } : { type: 'order.removeLine', orderId: order.orderId, lineId: l.lineId })}>
                        −
                      </button>
                      <button type="button" disabled={busy || qty >= 99} className="h-12 w-12 rounded-lg bg-gray-700" aria-label={t('pos.order.increase')} onClick={() => run({ type: 'order.updateLine', orderId: order.orderId, lineId: l.lineId, changes: { quantity: qty + 1 } })}>
                        +
                      </button>
                      <button type="button" disabled={busy} className="h-12 rounded-lg bg-gray-700 px-3" onClick={() => run({ type: 'order.holdLines', orderId: order.orderId, lineIds: [l.lineId], held: l.kitchen !== 'HELD' })}>
                        {l.kitchen === 'HELD' ? t('pos.order.release') : t('pos.order.hold')}
                      </button>
                    </>
                  ) : null}
                  {sent && qty > 0 ? (
                    <button type="button" disabled={busy} className="h-12 rounded-lg bg-red-900 px-3" onClick={() => setDialog({ kind: 'void', line: l })}>
                      {t('pos.order.void')}
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
        {error ? (
          <p role="alert" className="mx-3 mb-2 rounded-lg bg-red-950 p-2 text-red-200">
            {errorText(t, error)}
          </p>
        ) : null}
        <div className="border-t border-gray-800 p-3">
          <div className="mb-3 flex justify-between text-xl font-semibold">
            <span>{t('pos.order.total')}</span>
            <span data-testid="order-total">{formatCents(totals.totalCents, locale)}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {heldCourses.map((c) => (
              <button key={c} type="button" disabled={busy} onClick={() => run({ type: 'order.fireCourse', orderId: order.orderId, sendId: uuidv7(), courseId: c })} className="min-h-14 flex-1 rounded-xl bg-amber-700 px-3 font-semibold">
                {t('pos.order.fireCourse', { course: catalog.courseName(c) })}
              </button>
            ))}
            <button type="button" disabled={busy || pendingLines.length === 0} onClick={() => run({ type: 'order.send', orderId: order.orderId, sendId: uuidv7(), lineIds: null })} className="min-h-14 flex-1 rounded-xl bg-emerald-700 px-3 text-lg font-semibold disabled:opacity-40">
              {t('pos.order.send')}
            </button>
          </div>
        </div>
      </div>

      <div className="flex min-h-0 flex-col rounded-2xl bg-gray-900">
        <nav className="flex gap-2 overflow-x-auto border-b border-gray-800 p-3">
          {categories.map((c) => (
            <button key={c.id} type="button" aria-pressed={c.id === categoryId} onClick={() => setCategoryId(c.id)} className={`min-h-12 shrink-0 rounded-xl px-4 ${c.id === categoryId ? 'bg-sky-700' : 'bg-gray-800'}`}>
              {c.name}
            </button>
          ))}
          <span className="ml-auto" />
          {canToggleSoldOut ? (
            <button type="button" aria-pressed={soldOutMode} onClick={() => setSoldOutMode((m) => !m)} className={`min-h-12 shrink-0 rounded-xl px-4 ${soldOutMode ? 'bg-amber-700' : 'bg-gray-800'}`}>
              {t('pos.order.soldOutMode')}
            </button>
          ) : null}
        </nav>
        <div className="grid flex-1 auto-rows-min grid-cols-2 gap-2 overflow-auto p-3 sm:grid-cols-3 lg:grid-cols-4" data-testid="product-grid">
          {(category?.productIds ?? []).map((id) => {
            const a = catalog.availability(id, soldOut, now);
            const price = catalog.price(id, null, order, now);
            const disabled = busy || (!a.available && !soldOutMode);
            return (
              <button key={id} type="button" disabled={disabled} onClick={() => void tapProduct(id)} className={`flex min-h-20 flex-col items-start justify-between rounded-xl p-3 text-left ${a.available ? 'bg-gray-800 active:bg-gray-700' : 'bg-gray-950 text-gray-500'}`}>
                <span className="font-semibold">{catalog.productName(id)}</span>
                <span className="text-sm">{!a.available ? t(`pos.product.unavailable.${a.reason ?? 'INACTIVE'}`) : price ? formatCents(price.priceCents, locale) : ''}</span>
              </button>
            );
          })}
        </div>
      </div>

      {dialog?.kind === 'product' ? <ProductDialog productId={dialog.productId} catalog={catalog} onClose={() => setDialog(null)} onConfirm={(c) => addProduct(dialog.productId, c)} /> : null}
      {dialog?.kind === 'void' ? (
        <VoidDialog
          name={dialog.line.product.productId ? catalog.productName(dialog.line.product.productId) : dialog.line.product.name}
          maxQuantity={activeQuantity(dialog.line)}
          onClose={() => setDialog(null)}
          onConfirm={(quantity, reason) => {
            const line = dialog.line;
            setDialog(null);
            void run({ type: 'order.voidLine', orderId: order.orderId, lineId: line.lineId, quantity, reason });
          }}
        />
      ) : null}
    </section>
  );
}
