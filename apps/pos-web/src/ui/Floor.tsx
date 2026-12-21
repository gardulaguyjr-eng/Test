import { orderTotals, type LocationState } from '@boho/domain';
import { useState } from 'react';
import type { CatalogView } from '../core/catalog.js';
import { formatCents, minutesSince } from '../core/format.js';
import { useI18n } from './i18n.js';

const STATUS_STYLE = { FREE: 'bg-gray-700 border-gray-500', OCCUPIED: 'bg-sky-800 border-sky-400', CLEANING: 'bg-amber-800 border-amber-400' } as const;

/**
 * Tischplan der Kasse (POS-001…004, TBL-010): Bereiche als Reiter, Tische an ihrer Position aus dem
 * Backoffice. Status als Farbe und Text; Tischzeit seit letzter Aktivität.
 */
export function Floor({ view, catalog, now, onTable, onCounter, onClean }: { view: LocationState; catalog: CatalogView; now: number; onTable: (tableId: string) => void; onCounter: () => void; onClean: (tableId: string) => void }) {
  const { t, locale } = useI18n();
  const display = catalog.catalog.display;
  const areas = display?.areas ?? [];
  const [areaId, setAreaId] = useState<string | null>(areas[0]?.id ?? null);
  const area = areas.find((a) => a.id === areaId) ?? null;
  const layout = new Map((display?.tables ?? []).map((x) => [x.id, x]));
  const tables = catalog.catalog.tables.filter((x) => x.active && (area ? x.areaId === area.id : true));
  const counterOrders = Object.values(view.orders).filter((o) => o.status === 'OPEN' && o.tableIds.length === 0);
  return (
    <section className="flex h-full flex-col" aria-label={t('pos.floor.title')}>
      <nav className="flex gap-2 overflow-x-auto p-3">
        {areas.map((a) => (
          <button key={a.id} type="button" aria-pressed={a.id === areaId} onClick={() => setAreaId(a.id)} className={`min-h-12 rounded-xl px-5 text-lg ${a.id === areaId ? 'bg-sky-700' : 'bg-gray-800'}`}>
            {a.name[locale]}
          </button>
        ))}
        <span className="ml-auto" />
        <button type="button" onClick={onCounter} className="min-h-12 rounded-xl bg-gray-800 px-5 text-lg">
          {t('pos.floor.counter')}
        </button>
      </nav>
      <div className="relative m-3 flex-1 rounded-2xl bg-gray-900" data-testid="floor-plan">
        {tables.map((tb) => {
          const st = view.tables[tb.id];
          const status = st?.status ?? 'FREE';
          const orders = (st?.orderIds ?? []).map((id) => view.orders[id]).filter((o) => o && o.status === 'OPEN');
          const total = orders.reduce((sum, o) => sum + orderTotals(o!).totalCents, 0);
          const mins = minutesSince(st?.lastActivityAt ?? null, now);
          const pos = layout.get(tb.id);
          const w = area?.planWidth ?? 1000;
          const h = area?.planHeight ?? 700;
          const style = pos ? { left: `${(pos.x / w) * 100}%`, top: `${(pos.y / h) * 100}%`, width: `${Math.max(9, (pos.width / w) * 100)}%`, height: `${Math.max(12, (pos.height / h) * 100)}%` } : undefined;
          const label = t(`pos.floor.status.${status}`);
          return (
            <button
              key={tb.id}
              type="button"
              data-testid={`table-${tb.name}`}
              aria-label={t('pos.floor.tableLabel', { name: tb.name, status: label })}
              onClick={() => (status === 'CLEANING' ? onClean(tb.id) : onTable(tb.id))}
              style={style}
              className={`${pos ? 'absolute' : 'm-2 inline-block h-24 w-28'} flex flex-col items-center justify-center border-2 p-1 ${pos?.shape === 'ROUND' ? 'rounded-full' : 'rounded-xl'} ${STATUS_STYLE[status]}`}
            >
              <span className="text-xl font-bold">{tb.name}</span>
              <span className="text-xs">{label}</span>
              {orders.length > 0 ? <span className="text-sm">{formatCents(total, locale)}</span> : null}
              {mins !== null && status === 'OCCUPIED' ? <span className="text-xs">{t('pos.floor.minutes', { n: mins })}</span> : null}
            </button>
          );
        })}
      </div>
      {counterOrders.length > 0 ? (
        <div className="flex flex-wrap gap-2 p-3">
          {counterOrders.map((o) => (
            <button key={o.orderId} type="button" onClick={() => onTable(`order:${o.orderId}`)} className="min-h-12 rounded-xl bg-gray-800 px-4">
              {t('pos.floor.counterOrder', { n: o.number })} · {formatCents(orderTotals(o).totalCents, locale)}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
