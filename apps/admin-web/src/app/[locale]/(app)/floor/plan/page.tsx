'use client';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { api } from '../../../../../lib/api';
import { Card, CheckboxGroup, HistoryPanel, I18nInputs, Select, emptyText, useLabel, type I18nText } from '../../../../../lib/catalog';
import { errorKey } from '../../../../../lib/error-message';
import { useI18n } from '../../../../../lib/i18n';
import { Button, ErrorBox, Field, Table } from '../../../../../lib/ui';

type AreaType = 'INDOOR' | 'VERANDA' | 'TERRACE' | 'GARDEN' | 'OTHER';
type Shape = 'ROUND' | 'SQUARE' | 'RECTANGLE';
interface Area { id: string; locationId: string; name: I18nText; type: AreaType; capacity: number; weatherDependent: boolean; planWidth: number; planHeight: number; sortOrder: number; tableSeatsMax: number; archived: boolean; version: number }
interface Tbl {
  id: string; locationId: string; areaId: string; name: string; seatsMin: number; seatsMax: number; shape: Shape; x: number; y: number; width: number; height: number; rotation: number;
  accessible: boolean; strollerOk: boolean; priority: number; onlineBookable: boolean; active: boolean; archived: boolean; version: number;
}
interface Combo { id: string; locationId: string; name: string; tableIds: string[]; seatsMin: number; seatsMax: number; onlineBookable: boolean; archived: boolean; version: number }

const AREA_TYPES: AreaType[] = ['INDOOR', 'VERANDA', 'TERRACE', 'GARDEN', 'OTHER'];
const SHAPES: Shape[] = ['ROUND', 'SQUARE', 'RECTANGLE'];
const GRID = 10;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const snap = (v: number) => Math.round(v / GRID) * GRID;
const int = (s: string) => Number.parseInt(s, 10);

/** Grafischer Tischplan-Editor (TBL-001…004): Ziehen mit Maus/Finger oder Pfeiltasten, gesammelt speichern. */
export default function FloorPlanPage() {
  const { t } = useI18n();
  const label = useLabel();
  const [locations, setLocations] = useState<{ id: string; name: string }[]>([]);
  const [locationId, setLocationId] = useState('');
  const [areas, setAreas] = useState<Area[]>([]);
  const [areaId, setAreaId] = useState('');
  const [tables, setTables] = useState<Tbl[]>([]);
  const [allTables, setAllTables] = useState<Tbl[]>([]);
  const [combos, setCombos] = useState<Combo[]>([]);
  const [moved, setMoved] = useState<Record<string, Pick<Tbl, 'x' | 'y' | 'width' | 'height' | 'rotation'>>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    api<{ items: { id: string; name: string }[] }>('GET', '/locations')
      .then((r) => { setLocations(r.items); setLocationId((cur) => cur || r.items[0]?.id || ''); })
      .catch((e: unknown) => setError(errorKey(e)));
  }, []);

  const loadAreas = useCallback(() => {
    if (!locationId) return;
    api<{ items: Area[] }>('GET', `/floor/areas?locationId=${locationId}&includeArchived=true`)
      .then((r) => { setAreas(r.items); setAreaId((cur) => (r.items.some((a) => a.id === cur) ? cur : r.items.find((a) => !a.archived)?.id ?? '')); })
      .catch((e: unknown) => setError(errorKey(e)));
    api<{ items: Tbl[] }>('GET', `/floor/tables?locationId=${locationId}`).then((r) => setAllTables(r.items)).catch(() => undefined);
    api<{ items: Combo[] }>('GET', `/floor/combinations?locationId=${locationId}&includeArchived=true`).then((r) => setCombos(r.items)).catch((e: unknown) => setError(errorKey(e)));
  }, [locationId]);
  useEffect(loadAreas, [loadAreas]);

  const loadTables = useCallback(() => {
    if (!areaId) { setTables([]); return; }
    api<{ items: Tbl[] }>('GET', `/floor/tables?areaId=${areaId}&includeArchived=true`)
      .then((r) => { setTables(r.items); setMoved({}); })
      .catch((e: unknown) => setError(errorKey(e)));
  }, [areaId]);
  useEffect(loadTables, [loadTables]);

  const area = areas.find((a) => a.id === areaId) ?? null;
  const geo = (tb: Tbl) => ({ ...tb, ...moved[tb.id] });
  const dirty = Object.keys(moved).length > 0;

  async function saveLayout() {
    setError(null);
    try {
      const rows = tables.filter((tb) => moved[tb.id]).map((tb) => { const g = geo(tb); return { id: tb.id, version: tb.version, x: g.x, y: g.y, width: g.width, height: g.height, rotation: g.rotation }; });
      await api('PUT', `/floor/areas/${areaId}/layout`, { tables: rows });
      setNotice(t('floor.layoutSaved'));
      loadTables();
    } catch (e) {
      setError(errorKey(e));
    }
  }

  const reloadAll = () => { loadAreas(); loadTables(); };
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">{t('floor.title')}</h1>
      <ErrorBox messageKey={error} />
      {notice && <p role="status" className="rounded-md border border-green-300 bg-green-50 p-3 text-green-900">{notice}</p>}
      <div className="flex flex-wrap items-end gap-3">
        {locations.length > 1 && <Select label={t('floor.location')} value={locationId} onChange={setLocationId} options={locations.map((l) => ({ value: l.id, label: l.name }))} />}
        <Select label={t('floor.area')} value={areaId} onChange={(v) => { setAreaId(v); setSelected(null); }}
          options={areas.filter((a) => !a.archived).map((a) => ({ value: a.id, label: `${label(a.name)} (${t(`floor.areaTypes.${a.type}`)})` }))} allowEmpty={t('catalog.none')} />
      </div>

      {area && (
        <Card title={t('floor.editor')} actions={<>
          <Button onClick={() => void saveLayout()} disabled={!dirty}>{t('floor.saveLayout')}</Button>
          <Button variant="secondary" onClick={() => setMoved({})} disabled={!dirty}>{t('floor.discard')}</Button>
        </>}>
          <p className="text-sm text-slate-600">{t('floor.editorHelp')}</p>
          <p className="text-sm">{t('floor.capacityCheck', { seats: String(area.tableSeatsMax), capacity: String(area.capacity) })}</p>
          <PlanCanvas area={area} tables={tables.filter((tb) => !tb.archived).map(geo)} selected={selected} onSelect={setSelected}
            onMove={(id, g) => setMoved((m) => ({ ...m, [id]: g }))} />
          {dirty && <p role="status" className="text-sm text-amber-800">{t('floor.unsaved', { count: String(Object.keys(moved).length) })}</p>}
        </Card>
      )}

      {area && <TablesCard area={area} tables={tables} selected={selected} onSelect={setSelected} onSaved={reloadAll} onError={setError} dirty={dirty} />}
      <AreasCard locationId={locationId} areas={areas} onSaved={loadAreas} onError={setError} />
      <CombosCard locationId={locationId} combos={combos} tables={allTables.filter((tb) => !tb.archived)} onSaved={loadAreas} onError={setError} />
    </section>
  );
}

/** SVG-Plan. Tische sind fokussierbar; Pfeiltasten verschieben um 10 (mit Umschalt um 1), R dreht um 15°. */
function PlanCanvas({ area, tables, selected, onSelect, onMove }: {
  area: Area; tables: Tbl[]; selected: string | null; onSelect: (id: string) => void; onMove: (id: string, g: Pick<Tbl, 'x' | 'y' | 'width' | 'height' | 'rotation'>) => void;
}) {
  const { t } = useI18n();
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const point = (e: PointerEvent) => {
    const ctm = svg.current?.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  };
  const place = (tb: Tbl, x: number, y: number, rotation = tb.rotation) =>
    onMove(tb.id, { x: clamp(x, 0, area.planWidth - tb.width), y: clamp(y, 0, area.planHeight - tb.height), width: tb.width, height: tb.height, rotation });

  function onKey(e: KeyboardEvent, tb: Tbl) {
    const step = e.shiftKey ? 1 : GRID;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const m = moves[e.key];
    if (m) { e.preventDefault(); place(tb, tb.x + m[0], tb.y + m[1]); }
    else if (e.key === 'r' || e.key === 'R') { e.preventDefault(); place(tb, tb.x, tb.y, (tb.rotation + 15) % 360); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(tb.id); }
  }

  return (
    <div className="overflow-auto rounded-md border border-slate-300 bg-slate-50">
      <svg ref={svg} viewBox={`0 0 ${area.planWidth} ${area.planHeight}`} className="h-auto w-full max-w-full touch-none select-none" style={{ minWidth: 480 }}
        role="group" aria-label={t('floor.planLabel')}
        onPointerMove={(e) => {
          const d = drag.current;
          const tb = d && tables.find((x) => x.id === d.id);
          if (!d || !tb) return;
          const p = point(e);
          place(tb, snap(p.x - d.dx), snap(p.y - d.dy));
        }}
        onPointerUp={() => { drag.current = null; }} onPointerLeave={() => { drag.current = null; }}>
        <defs>
          <pattern id="grid" width={GRID * 5} height={GRID * 5} patternUnits="userSpaceOnUse">
            <path d={`M ${GRID * 5} 0 L 0 0 0 ${GRID * 5}`} fill="none" stroke="#e2e8f0" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width={area.planWidth} height={area.planHeight} fill="url(#grid)" />
        {tables.map((tb) => {
          const cx = tb.x + tb.width / 2;
          const cy = tb.y + tb.height / 2;
          const sel = tb.id === selected;
          const common = { fill: tb.active ? '#ffffff' : '#e2e8f0', stroke: sel ? '#0f172a' : '#64748b', strokeWidth: sel ? 4 : 2 };
          return (
            <g key={tb.id} transform={`rotate(${tb.rotation} ${cx} ${cy})`} tabIndex={0} role="button" aria-pressed={sel}
              aria-label={t('floor.tableLabel', { name: tb.name, min: String(tb.seatsMin), max: String(tb.seatsMax), x: String(tb.x), y: String(tb.y) })}
              data-table={tb.name} className="cursor-move outline-none focus:[&>*:first-child]:stroke-blue-700"
              onKeyDown={(e) => onKey(e, tb)} onFocus={() => onSelect(tb.id)}
              onPointerDown={(e) => {
                (e.target as Element).setPointerCapture?.(e.pointerId);
                const p = point(e);
                drag.current = { id: tb.id, dx: p.x - tb.x, dy: p.y - tb.y };
                onSelect(tb.id);
              }}>
              {tb.shape === 'ROUND'
                ? <ellipse cx={cx} cy={cy} rx={tb.width / 2} ry={tb.height / 2} {...common} />
                : <rect x={tb.x} y={tb.y} width={tb.width} height={tb.height} rx={6} {...common} />}
              <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" fontSize={18} fontWeight={600} fill="#0f172a" pointerEvents="none">{tb.name}</text>
              <text x={cx} y={cy + 20} textAnchor="middle" fontSize={12} fill="#475569" pointerEvents="none">{`${tb.seatsMin}–${tb.seatsMax}`}{tb.accessible ? ' ♿' : ''}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

type TableDraft = { id: string | null; version: number; name: string; seatsMin: string; seatsMax: string; shape: Shape; width: string; height: string; rotation: string; priority: string; accessible: boolean; strollerOk: boolean; onlineBookable: boolean; active: boolean };
const toDraft = (tb: Tbl): TableDraft => ({
  id: tb.id, version: tb.version, name: tb.name, seatsMin: String(tb.seatsMin), seatsMax: String(tb.seatsMax), shape: tb.shape, width: String(tb.width), height: String(tb.height),
  rotation: String(tb.rotation), priority: String(tb.priority), accessible: tb.accessible, strollerOk: tb.strollerOk, onlineBookable: tb.onlineBookable, active: tb.active,
});

function TablesCard({ area, tables, selected, onSelect, onSaved, onError, dirty }: { area: Area; tables: Tbl[]; selected: string | null; onSelect: (id: string | null) => void; onSaved: () => void; onError: (k: string | null) => void; dirty: boolean }) {
  const { t } = useI18n();
  const [form, setForm] = useState<TableDraft | null>(null);
  const sel = tables.find((tb) => tb.id === selected);
  useEffect(() => { if (sel) setForm(toDraft(sel)); }, [sel]);

  async function save() {
    if (!form) return;
    onError(null);
    const body = {
      name: form.name, seatsMin: int(form.seatsMin), seatsMax: int(form.seatsMax), shape: form.shape, width: int(form.width), height: int(form.height), rotation: int(form.rotation) || 0,
      priority: int(form.priority) || 0, accessible: form.accessible, strollerOk: form.strollerOk, onlineBookable: form.onlineBookable, active: form.active,
    };
    try {
      if (form.id) await api('PATCH', `/floor/tables/${form.id}`, { version: form.version, ...body });
      else await api('POST', '/floor/tables', { areaId: area.id, x: 20, y: 20, ...body });
      setForm(null);
      onSelect(null);
      onSaved();
    } catch (e) {
      onError(errorKey(e));
    }
  }
  async function toggleArchive(tb: Tbl) {
    onError(null);
    try {
      await api('PATCH', `/floor/tables/${tb.id}`, { version: tb.version, archived: !tb.archived });
      onSaved();
    } catch (e) {
      onError(errorKey(e));
    }
  }
  const check = (k: 'accessible' | 'strollerOk' | 'onlineBookable' | 'active') => (
    <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={form![k]} onChange={(e) => setForm({ ...form!, [k]: e.target.checked })} /><span>{t(`floor.${k}`)}</span></label>
  );
  return (
    <Card title={t('floor.tables')} actions={<Button onClick={() => { onSelect(null); setForm({ id: null, version: 0, name: '', seatsMin: '2', seatsMax: '4', shape: 'SQUARE', width: '80', height: '80', rotation: '0', priority: '0', accessible: false, strollerOk: false, onlineBookable: true, active: true }); }}>{t('floor.addTable')}</Button>}>
      {form && (
        <form className="flex flex-col gap-3" aria-label={t('floor.tableForm')} onSubmit={(e) => { e.preventDefault(); void save(); }}>
          {dirty && form.id && <p className="text-sm text-amber-800">{t('floor.saveLayoutFirst')}</p>}
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label={t('floor.tableName')} value={form.name} onChange={(name) => setForm({ ...form, name })} required />
            <Field label={t('floor.seatsMin')} value={form.seatsMin} onChange={(seatsMin) => setForm({ ...form, seatsMin })} inputMode="numeric" required />
            <Field label={t('floor.seatsMax')} value={form.seatsMax} onChange={(seatsMax) => setForm({ ...form, seatsMax })} inputMode="numeric" required />
            <Select label={t('floor.shape')} value={form.shape} onChange={(v) => setForm({ ...form, shape: v as Shape })} options={SHAPES.map((s) => ({ value: s, label: t(`floor.shapes.${s}`) }))} />
            <Field label={t('floor.width')} value={form.width} onChange={(width) => setForm({ ...form, width })} inputMode="numeric" />
            <Field label={t('floor.height')} value={form.height} onChange={(height) => setForm({ ...form, height })} inputMode="numeric" />
            <Field label={t('floor.rotation')} value={form.rotation} onChange={(rotation) => setForm({ ...form, rotation })} inputMode="numeric" />
            <Field label={t('floor.priority')} value={form.priority} onChange={(priority) => setForm({ ...form, priority })} inputMode="numeric" />
          </div>
          <div className="flex flex-wrap gap-x-6">{check('accessible')}{check('strollerOk')}{check('onlineBookable')}{check('active')}</div>
          <div className="flex gap-2">
            <Button type="submit" disabled={dirty && !!form.id}>{t('common.save')}</Button>
            <Button variant="secondary" onClick={() => { setForm(null); onSelect(null); }}>{t('common.cancel')}</Button>
          </div>
          {form.id && <HistoryPanel resourceType="table" id={form.id} reloadKey={form.version} />}
        </form>
      )}
      <Table head={[t('floor.tableName'), t('floor.seats'), t('floor.attributes'), t('catalog.status'), '']} empty={tables.length === 0}>
        {tables.map((tb) => (
          <tr key={tb.id} className="border-t border-slate-100">
            <td className="px-3 py-2 font-medium">{tb.name}</td>
            <td className="px-3 py-2">{tb.seatsMin}–{tb.seatsMax}</td>
            <td className="px-3 py-2 text-xs">{[tb.accessible && t('floor.accessible'), tb.strollerOk && t('floor.strollerOk'), !tb.onlineBookable && t('floor.notOnline')].filter(Boolean).join(' · ')}</td>
            <td className="px-3 py-2">{t(tb.archived ? 'catalog.archived' : tb.active ? 'catalog.active' : 'catalog.inactive')}</td>
            <td className="flex flex-wrap gap-2 px-3 py-2">
              {!tb.archived && <Button variant="secondary" onClick={() => onSelect(tb.id)}>{t('catalog.edit')}</Button>}
              <Button variant="secondary" onClick={() => void toggleArchive(tb)}>{t(tb.archived ? 'catalog.restore' : 'catalog.archive')}</Button>
            </td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

type AreaDraft = { id: string | null; version: number; name: I18nText; type: AreaType; capacity: string; weatherDependent: boolean; planWidth: string; planHeight: string; sortOrder: string };
function AreasCard({ locationId, areas, onSaved, onError }: { locationId: string; areas: Area[]; onSaved: () => void; onError: (k: string | null) => void }) {
  const { t } = useI18n();
  const label = useLabel();
  const [form, setForm] = useState<AreaDraft | null>(null);
  async function save() {
    if (!form) return;
    onError(null);
    const body = { name: form.name, type: form.type, capacity: int(form.capacity) || 0, weatherDependent: form.weatherDependent, planWidth: int(form.planWidth), planHeight: int(form.planHeight), sortOrder: int(form.sortOrder) || 0 };
    try {
      if (form.id) await api('PATCH', `/floor/areas/${form.id}`, { version: form.version, ...body });
      else await api('POST', '/floor/areas', { locationId, ...body });
      setForm(null);
      onSaved();
    } catch (e) {
      onError(errorKey(e));
    }
  }
  async function toggleArchive(a: Area) {
    onError(null);
    try {
      await api('PATCH', `/floor/areas/${a.id}`, { version: a.version, archived: !a.archived });
      onSaved();
    } catch (e) {
      onError(errorKey(e));
    }
  }
  return (
    <Card title={t('floor.areas')} actions={<Button disabled={!locationId} onClick={() => setForm({ id: null, version: 0, name: emptyText(), type: 'INDOOR', capacity: '0', weatherDependent: false, planWidth: '1000', planHeight: '700', sortOrder: '0' })}>{t('floor.addArea')}</Button>}>
      {form && (
        <form className="flex flex-col gap-3" aria-label={t('floor.areaForm')} onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <I18nInputs label={t('catalog.name')} value={form.name} onChange={(name) => setForm({ ...form, name })} />
          <div className="grid gap-3 sm:grid-cols-5">
            <Select label={t('floor.areaType')} value={form.type} onChange={(v) => setForm({ ...form, type: v as AreaType })} options={AREA_TYPES.map((a) => ({ value: a, label: t(`floor.areaTypes.${a}`) }))} />
            <Field label={t('floor.capacity')} value={form.capacity} onChange={(capacity) => setForm({ ...form, capacity })} inputMode="numeric" />
            <Field label={t('floor.planWidth')} value={form.planWidth} onChange={(planWidth) => setForm({ ...form, planWidth })} inputMode="numeric" />
            <Field label={t('floor.planHeight')} value={form.planHeight} onChange={(planHeight) => setForm({ ...form, planHeight })} inputMode="numeric" />
            <Field label={t('catalog.sortOrder')} value={form.sortOrder} onChange={(sortOrder) => setForm({ ...form, sortOrder })} inputMode="numeric" />
          </div>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={form.weatherDependent} onChange={(e) => setForm({ ...form, weatherDependent: e.target.checked })} /><span>{t('floor.weatherDependent')}</span></label>
          <div className="flex gap-2">
            <Button type="submit">{t('common.save')}</Button>
            <Button variant="secondary" onClick={() => setForm(null)}>{t('common.cancel')}</Button>
          </div>
          {form.id && <HistoryPanel resourceType="area" id={form.id} reloadKey={form.version} />}
        </form>
      )}
      <Table head={[t('catalog.name'), t('floor.areaType'), t('floor.capacity'), t('catalog.status'), '']} empty={areas.length === 0}>
        {areas.map((a) => (
          <tr key={a.id} className="border-t border-slate-100">
            <td className="px-3 py-2">{label(a.name)}{a.weatherDependent ? ` · ${t('floor.weatherDependent')}` : ''}</td>
            <td className="px-3 py-2">{t(`floor.areaTypes.${a.type}`)}</td>
            <td className="px-3 py-2">{t('floor.capacityCheck', { seats: String(a.tableSeatsMax), capacity: String(a.capacity) })}</td>
            <td className="px-3 py-2">{t(a.archived ? 'catalog.archived' : 'catalog.active')}</td>
            <td className="flex flex-wrap gap-2 px-3 py-2">
              <Button variant="secondary" onClick={() => setForm({ id: a.id, version: a.version, name: a.name, type: a.type, capacity: String(a.capacity), weatherDependent: a.weatherDependent, planWidth: String(a.planWidth), planHeight: String(a.planHeight), sortOrder: String(a.sortOrder) })}>{t('catalog.edit')}</Button>
              <Button variant="secondary" onClick={() => void toggleArchive(a)}>{t(a.archived ? 'catalog.restore' : 'catalog.archive')}</Button>
            </td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

type ComboDraft = { id: string | null; version: number; name: string; tableIds: string[]; seatsMin: string; seatsMax: string; onlineBookable: boolean };
function CombosCard({ locationId, combos, tables, onSaved, onError }: { locationId: string; combos: Combo[]; tables: Tbl[]; onSaved: () => void; onError: (k: string | null) => void }) {
  const { t } = useI18n();
  const [form, setForm] = useState<ComboDraft | null>(null);
  const names = useMemo(() => new Map(tables.map((tb) => [tb.id, tb.name])), [tables]);
  async function save() {
    if (!form) return;
    onError(null);
    const body = { name: form.name, tableIds: form.tableIds, seatsMin: int(form.seatsMin), seatsMax: int(form.seatsMax), onlineBookable: form.onlineBookable };
    try {
      if (form.id) await api('PATCH', `/floor/combinations/${form.id}`, { version: form.version, ...body });
      else await api('POST', '/floor/combinations', { locationId, ...body });
      setForm(null);
      onSaved();
    } catch (e) {
      onError(errorKey(e));
    }
  }
  async function toggleArchive(c: Combo) {
    onError(null);
    try {
      await api('PATCH', `/floor/combinations/${c.id}`, { version: c.version, archived: !c.archived });
      onSaved();
    } catch (e) {
      onError(errorKey(e));
    }
  }
  return (
    <Card title={t('floor.combinations')} actions={<Button disabled={!locationId} onClick={() => setForm({ id: null, version: 0, name: '', tableIds: [], seatsMin: '4', seatsMax: '8', onlineBookable: true })}>{t('floor.addCombination')}</Button>}>
      {form && (
        <form className="flex flex-col gap-3" aria-label={t('floor.combinationForm')} onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t('catalog.name')} value={form.name} onChange={(name) => setForm({ ...form, name })} required />
            <Field label={t('floor.seatsMin')} value={form.seatsMin} onChange={(seatsMin) => setForm({ ...form, seatsMin })} inputMode="numeric" required />
            <Field label={t('floor.seatsMax')} value={form.seatsMax} onChange={(seatsMax) => setForm({ ...form, seatsMax })} inputMode="numeric" required />
          </div>
          <CheckboxGroup legend={t('floor.tables')} options={tables.map((tb) => ({ value: tb.id, label: tb.name }))} selected={form.tableIds} onChange={(tableIds) => setForm({ ...form, tableIds })} />
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={form.onlineBookable} onChange={(e) => setForm({ ...form, onlineBookable: e.target.checked })} /><span>{t('floor.onlineBookable')}</span></label>
          <div className="flex gap-2">
            <Button type="submit">{t('common.save')}</Button>
            <Button variant="secondary" onClick={() => setForm(null)}>{t('common.cancel')}</Button>
          </div>
          {form.id && <HistoryPanel resourceType="table_combination" id={form.id} reloadKey={form.version} />}
        </form>
      )}
      <Table head={[t('catalog.name'), t('floor.tables'), t('floor.seats'), t('catalog.status'), '']} empty={combos.length === 0}>
        {combos.map((c) => (
          <tr key={c.id} className="border-t border-slate-100">
            <td className="px-3 py-2 font-medium">{c.name}</td>
            <td className="px-3 py-2">{c.tableIds.map((id) => names.get(id) ?? '?').join(' + ')}</td>
            <td className="px-3 py-2">{c.seatsMin}–{c.seatsMax}</td>
            <td className="px-3 py-2">{t(c.archived ? 'catalog.archived' : 'catalog.active')}</td>
            <td className="flex flex-wrap gap-2 px-3 py-2">
              {!c.archived && <Button variant="secondary" onClick={() => setForm({ id: c.id, version: c.version, name: c.name, tableIds: c.tableIds, seatsMin: String(c.seatsMin), seatsMax: String(c.seatsMax), onlineBookable: c.onlineBookable })}>{t('catalog.edit')}</Button>}
              <Button variant="secondary" onClick={() => void toggleArchive(c)}>{t(c.archived ? 'catalog.restore' : 'catalog.archive')}</Button>
            </td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}
