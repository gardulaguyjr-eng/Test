'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../../../lib/api';
import { Card, HistoryPanel, I18nInputs, Select, emptyText, useLabel, type I18nText } from '../../../../../lib/catalog';
import { errorKey } from '../../../../../lib/error-message';
import { useI18n } from '../../../../../lib/i18n';
import { Button, ErrorBox, Field, Table } from '../../../../../lib/ui';

type StationType = 'KITCHEN' | 'COLD' | 'BAR' | 'DESSERT' | 'PASS' | 'OTHER';
type Output = 'PRINTER' | 'KDS' | 'BOTH';
type Mode = 'SINGLE' | 'COLLECTIVE';
type TicketLocale = 'fr' | 'de' | 'en';
const TICKET_LOCALES: TicketLocale[] = ['fr', 'de', 'en'];
interface Route { printerId: string; areaId: string | null; locationId: string }
interface Station { id: string; key: string; name: I18nText; type: StationType; output: Output; ticketMode: Mode; locale: TicketLocale | null; sortOrder: number; routes: Route[]; archived: boolean; version: number }
interface Printer { id: string; locationId: string; name: string; host: string; port: number; model: string | null; codePage: string; paperWidthMm: 80 | 58; fallbackPrinterId: string | null; statusQuery: boolean; active: boolean; archived: boolean; version: number }
interface Area { id: string; locationId: string; name: I18nText; archived: boolean }

const TYPES: StationType[] = ['KITCHEN', 'COLD', 'BAR', 'DESSERT', 'PASS', 'OTHER'];
const OUTPUTS: Output[] = ['PRINTER', 'KDS', 'BOTH'];
const MODES: Mode[] = ['SINGLE', 'COLLECTIVE'];
const CODE_PAGES = ['CP858', 'CP850', 'CP437', 'CP1252', 'ISO-8859-15'];

/** Produktionsstationen, Drucker und Druckrouten (PRT-001, 005, 006, 007, 016, 017, 019, 021). */
export default function StationsPage() {
  const { t } = useI18n();
  const [stations, setStations] = useState<Station[]>([]);
  const [printers, setPrinters] = useState<Printer[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [locations, setLocations] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    Promise.all([
      api<{ items: Station[] }>('GET', '/stations'), api<{ items: Printer[] }>('GET', '/printers'),
      api<{ items: Area[] }>('GET', '/floor/areas'), api<{ items: { id: string; name: string }[] }>('GET', '/locations'),
    ])
      .then(([s, p, a, l]) => { setStations(s.items); setPrinters(p.items); setAreas(a.items); setLocations(l.items); })
      .catch((e: unknown) => setError(errorKey(e)));
  }, []);
  useEffect(load, [load]);

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">{t('stations.title')}</h1>
      <ErrorBox messageKey={error} />
      <PrintersCard printers={printers} locations={locations} onSaved={load} onError={setError} />
      <StationsCard stations={stations} printers={printers.filter((p) => !p.archived)} areas={areas} onSaved={load} onError={setError} />
    </section>
  );
}

type PrinterDraft = { id: string | null; version: number; locationId: string; name: string; host: string; port: string; model: string; codePage: string; paperWidthMm: string; fallbackPrinterId: string; statusQuery: boolean; active: boolean };
function PrintersCard({ printers, locations, onSaved, onError }: { printers: Printer[]; locations: { id: string; name: string }[]; onSaved: () => void; onError: (k: string | null) => void }) {
  const { t, locale } = useI18n();
  const [form, setForm] = useState<PrinterDraft | null>(null);
  const [testPage, setTestPage] = useState<{ name: string; preview: string } | null>(null);
  async function showTestPage(p: Printer) {
    onError(null);
    try {
      const res = await api<{ preview: string }>('GET', `/printers/${p.id}/test-page?locale=${locale}`);
      setTestPage({ name: p.name, preview: res.preview });
    } catch (e) {
      onError(errorKey(e));
    }
  }
  async function save() {
    if (!form) return;
    onError(null);
    const body = {
      name: form.name, host: form.host.trim(), port: Number.parseInt(form.port, 10), model: form.model.trim() || null, codePage: form.codePage,
      paperWidthMm: Number(form.paperWidthMm), fallbackPrinterId: form.fallbackPrinterId || null, statusQuery: form.statusQuery, active: form.active,
    };
    try {
      if (form.id) await api('PATCH', `/printers/${form.id}`, { version: form.version, ...body });
      else await api('POST', '/printers', { locationId: form.locationId, ...body });
      setForm(null);
      onSaved();
    } catch (e) {
      onError(errorKey(e));
    }
  }
  async function toggleArchive(p: Printer) {
    onError(null);
    try {
      await api('PATCH', `/printers/${p.id}`, { version: p.version, archived: !p.archived });
      onSaved();
    } catch (e) {
      onError(errorKey(e));
    }
  }
  const fallbacks = printers.filter((p) => !p.archived && p.id !== form?.id && p.locationId === form?.locationId);
  const name = (id: string | null) => printers.find((p) => p.id === id)?.name ?? '';
  return (
    <Card title={t('stations.printers')} actions={<Button disabled={locations.length === 0} onClick={() => setForm({ id: null, version: 0, locationId: locations[0]?.id ?? '', name: '', host: '', port: '9100', model: '', codePage: 'CP858', paperWidthMm: '80', fallbackPrinterId: '', statusQuery: true, active: true })}>{t('stations.addPrinter')}</Button>}>
      <p className="text-sm text-slate-600">{t('stations.printerHelp')}</p>
      {form && (
        <form className="flex flex-col gap-3" aria-label={t('stations.printerForm')} onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div className="grid gap-3 sm:grid-cols-3">
            {!form.id && locations.length > 1 && <Select label={t('floor.location')} value={form.locationId} onChange={(locationId) => setForm({ ...form, locationId, fallbackPrinterId: '' })} options={locations.map((l) => ({ value: l.id, label: l.name }))} />}
            <Field label={t('catalog.name')} value={form.name} onChange={(v) => setForm({ ...form, name: v })} required />
            <Field label={t('stations.host')} value={form.host} onChange={(host) => setForm({ ...form, host })} required />
            <Field label={t('stations.port')} value={form.port} onChange={(port) => setForm({ ...form, port })} inputMode="numeric" required />
            <Field label={t('stations.model')} value={form.model} onChange={(model) => setForm({ ...form, model })} />
            <Select label={t('stations.codePage')} value={form.codePage} onChange={(codePage) => setForm({ ...form, codePage })} options={CODE_PAGES.map((c) => ({ value: c, label: c }))} />
            <Select label={t('stations.paperWidth')} value={form.paperWidthMm} onChange={(paperWidthMm) => setForm({ ...form, paperWidthMm })} options={['80', '58'].map((mm) => ({ value: mm, label: t('stations.paperMm', { mm }) }))} />
            <Select label={t('stations.fallback')} value={form.fallbackPrinterId} onChange={(fallbackPrinterId) => setForm({ ...form, fallbackPrinterId })} options={fallbacks.map((p) => ({ value: p.id, label: p.name }))} allowEmpty={t('catalog.none')} />
          </div>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={form.statusQuery} onChange={(e) => setForm({ ...form, statusQuery: e.target.checked })} /><span>{t('stations.statusQuery')}</span></label>
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /><span>{t('catalog.active')}</span></label>
          <div className="flex gap-2">
            <Button type="submit">{t('common.save')}</Button>
            <Button variant="secondary" onClick={() => setForm(null)}>{t('common.cancel')}</Button>
          </div>
          {form.id && <HistoryPanel resourceType="printer" id={form.id} reloadKey={form.version} />}
        </form>
      )}
      <Table head={[t('catalog.name'), t('stations.address'), t('stations.fallback'), t('catalog.status'), '']} empty={printers.length === 0}>
        {printers.map((p) => (
          <tr key={p.id} className="border-t border-slate-100">
            <td className="px-3 py-2 font-medium">{p.name}</td>
            <td className="px-3 py-2 font-mono text-xs">{p.host}:{p.port} · {p.codePage} · {t('stations.paperMm', { mm: p.paperWidthMm })}</td>
            <td className="px-3 py-2">{name(p.fallbackPrinterId)}</td>
            <td className="px-3 py-2">{t(p.archived ? 'catalog.archived' : p.active ? 'catalog.active' : 'catalog.inactive')}</td>
            <td className="flex flex-wrap gap-2 px-3 py-2">
              {!p.archived && <Button variant="secondary" onClick={() => setForm({ id: p.id, version: p.version, locationId: p.locationId, name: p.name, host: p.host, port: String(p.port), model: p.model ?? '', codePage: p.codePage, paperWidthMm: String(p.paperWidthMm), fallbackPrinterId: p.fallbackPrinterId ?? '', statusQuery: p.statusQuery, active: p.active })}>{t('catalog.edit')}</Button>}
              {!p.archived && <Button variant="secondary" onClick={() => void showTestPage(p)}>{t('stations.testPage')}</Button>}
              <Button variant="secondary" onClick={() => void toggleArchive(p)}>{t(p.archived ? 'catalog.restore' : 'catalog.archive')}</Button>
            </td>
          </tr>
        ))}
      </Table>
      {testPage && (
        <section aria-label={t('stations.testPageTitle', { name: testPage.name })} className="flex flex-col gap-2 rounded-md border border-slate-300 p-3">
          <div className="flex items-center gap-3">
            <h3 className="font-semibold">{t('stations.testPageTitle', { name: testPage.name })}</h3>
            <Button variant="secondary" className="ml-auto" onClick={() => setTestPage(null)}>{t('common.close')}</Button>
          </div>
          <p className="text-sm text-slate-600">{t('stations.testPageHelp')}</p>
          <pre className="overflow-x-auto rounded bg-slate-50 p-3 font-mono text-xs leading-5" data-testid="test-page-preview">{testPage.preview}</pre>
        </section>
      )}
    </Card>
  );
}

type StationDraft = { id: string | null; version: number; key: string; name: I18nText; type: StationType; output: Output; ticketMode: Mode; locale: string; sortOrder: string };
function StationsCard({ stations, printers, areas, onSaved, onError }: { stations: Station[]; printers: Printer[]; areas: Area[]; onSaved: () => void; onError: (k: string | null) => void }) {
  const { t } = useI18n();
  const label = useLabel();
  const [form, setForm] = useState<StationDraft | null>(null);
  const [routing, setRouting] = useState<{ station: Station; routes: { printerId: string; areaId: string }[] } | null>(null);
  const printerName = (id: string) => printers.find((p) => p.id === id)?.name ?? '?';
  const areaName = (id: string | null) => (id ? label(areas.find((a) => a.id === id)?.name) : t('stations.allAreas'));

  async function save() {
    if (!form) return;
    onError(null);
    const body = { name: form.name, type: form.type, output: form.output, ticketMode: form.ticketMode, locale: (form.locale || null) as TicketLocale | null, sortOrder: Number.parseInt(form.sortOrder, 10) || 0 };
    try {
      if (form.id) await api('PATCH', `/stations/${form.id}`, { version: form.version, ...body });
      else await api('POST', '/stations', { key: form.key, ...body });
      setForm(null);
      onSaved();
    } catch (e) {
      onError(errorKey(e));
    }
  }
  async function saveRoutes() {
    if (!routing) return;
    onError(null);
    try {
      await api('PUT', `/stations/${routing.station.id}/routes`, { version: routing.station.version, routes: routing.routes.filter((r) => r.printerId).map((r) => ({ printerId: r.printerId, areaId: r.areaId || null })) });
      setRouting(null);
      onSaved();
    } catch (e) {
      onError(errorKey(e));
    }
  }
  async function toggleArchive(s: Station) {
    onError(null);
    try {
      await api('PATCH', `/stations/${s.id}`, { version: s.version, archived: !s.archived });
      onSaved();
    } catch (e) {
      onError(errorKey(e));
    }
  }
  return (
    <Card title={t('stations.stations')} actions={<Button onClick={() => setForm({ id: null, version: 0, key: '', name: emptyText(), type: 'KITCHEN', output: 'PRINTER', ticketMode: 'COLLECTIVE', locale: '', sortOrder: '0' })}>{t('stations.addStation')}</Button>}>
      {form && (
        <form className="flex flex-col gap-3" aria-label={t('stations.stationForm')} onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <I18nInputs label={t('catalog.name')} value={form.name} onChange={(name) => setForm({ ...form, name })} />
          <div className="grid gap-3 sm:grid-cols-5">
            {!form.id && <Field label={t('catalog.key')} value={form.key} onChange={(key) => setForm({ ...form, key })} required pattern="[a-z][a-z0-9-]{1,39}" />}
            <Select label={t('stations.type')} value={form.type} onChange={(v) => setForm({ ...form, type: v as StationType })} options={TYPES.map((x) => ({ value: x, label: t(`stations.types.${x}`) }))} />
            <Select label={t('stations.output')} value={form.output} onChange={(v) => setForm({ ...form, output: v as Output })} options={OUTPUTS.map((x) => ({ value: x, label: t(`stations.outputs.${x}`) }))} />
            <Select label={t('stations.ticketMode')} value={form.ticketMode} onChange={(v) => setForm({ ...form, ticketMode: v as Mode })} options={MODES.map((x) => ({ value: x, label: t(`stations.modes.${x}`) }))} />
            <Select label={t('stations.ticketLocale')} value={form.locale} onChange={(locale) => setForm({ ...form, locale })} options={TICKET_LOCALES.map((x) => ({ value: x, label: t(`common.locales.${x}`) }))} allowEmpty={t('stations.ticketLocaleDefault')} />
            <Field label={t('catalog.sortOrder')} value={form.sortOrder} onChange={(sortOrder) => setForm({ ...form, sortOrder })} inputMode="numeric" />
          </div>
          <div className="flex gap-2">
            <Button type="submit">{t('common.save')}</Button>
            <Button variant="secondary" onClick={() => setForm(null)}>{t('common.cancel')}</Button>
          </div>
          {form.id && <HistoryPanel resourceType="production_station" id={form.id} reloadKey={form.version} />}
        </form>
      )}
      {routing && (
        <form className="flex flex-col gap-3 rounded-md border border-slate-200 p-3" aria-label={t('stations.routesFor', { name: label(routing.station.name) })} onSubmit={(e) => { e.preventDefault(); void saveRoutes(); }}>
          <h3 className="font-semibold">{t('stations.routesFor', { name: label(routing.station.name) })}</h3>
          <p className="text-sm text-slate-600">{t('stations.routesHelp')}</p>
          {routing.routes.map((r, i) => (
            <div key={i} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <Select label={t('floor.area')} value={r.areaId} onChange={(areaId) => setRouting({ ...routing, routes: routing.routes.map((x, j) => (j === i ? { ...x, areaId } : x)) })}
                options={areas.filter((a) => !a.archived).map((a) => ({ value: a.id, label: label(a.name) }))} allowEmpty={t('stations.allAreas')} />
              <Select label={t('stations.printer')} value={r.printerId} onChange={(printerId) => setRouting({ ...routing, routes: routing.routes.map((x, j) => (j === i ? { ...x, printerId } : x)) })}
                options={printers.map((p) => ({ value: p.id, label: p.name }))} allowEmpty={t('catalog.none')} />
              <Button variant="secondary" onClick={() => setRouting({ ...routing, routes: routing.routes.filter((_, j) => j !== i) })}>{t('catalog.remove')}</Button>
            </div>
          ))}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setRouting({ ...routing, routes: [...routing.routes, { printerId: '', areaId: '' }] })}>{t('stations.addRoute')}</Button>
            <Button type="submit">{t('common.save')}</Button>
            <Button variant="secondary" onClick={() => setRouting(null)}>{t('common.cancel')}</Button>
          </div>
        </form>
      )}
      <Table head={[t('catalog.name'), t('stations.type'), t('stations.output'), t('stations.routes'), t('catalog.status'), '']} empty={stations.length === 0}>
        {stations.map((s) => (
          <tr key={s.id} className="border-t border-slate-100">
            <td className="px-3 py-2">{label(s.name)} <span className="ml-1 font-mono text-xs text-slate-600">{s.key}</span></td>
            <td className="px-3 py-2">{t(`stations.types.${s.type}`)} · {t(`stations.modes.${s.ticketMode}`)}</td>
            <td className="px-3 py-2">{t(`stations.outputs.${s.output}`)}</td>
            <td className="px-3 py-2 text-xs">{s.routes.length === 0 ? t('stations.noRoutes') : s.routes.map((r) => `${areaName(r.areaId)} → ${printerName(r.printerId)}`).join(' · ')}</td>
            <td className="px-3 py-2">{t(s.archived ? 'catalog.archived' : 'catalog.active')}</td>
            <td className="flex flex-wrap gap-2 px-3 py-2">
              {!s.archived && <Button variant="secondary" onClick={() => setForm({ id: s.id, version: s.version, key: s.key, name: s.name, type: s.type, output: s.output, ticketMode: s.ticketMode, locale: s.locale ?? '', sortOrder: String(s.sortOrder) })}>{t('catalog.edit')}</Button>}
              {!s.archived && <Button variant="secondary" onClick={() => setRouting({ station: s, routes: s.routes.map((r) => ({ printerId: r.printerId, areaId: r.areaId ?? '' })) })}>{t('stations.editRoutes')}</Button>}
              <Button variant="secondary" onClick={() => void toggleArchive(s)}>{t(s.archived ? 'catalog.restore' : 'catalog.archive')}</Button>
            </td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}
