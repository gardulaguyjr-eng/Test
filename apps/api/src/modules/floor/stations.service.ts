import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '@boho/database';
import { buildTestPage, columnsFor, formatPrinted, parseEscPos, renderEscPos, type CodePage, type PaperWidthMm } from '@boho/printing';
import { ApiError, conflict, notFound } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { actorId, archiveData, assertVersion, mapUnique, type I18n } from '../catalog/util.js';

type StationType = 'KITCHEN' | 'COLD' | 'BAR' | 'DESSERT' | 'PASS' | 'OTHER';
type Output = 'PRINTER' | 'KDS' | 'BOTH';
type TicketMode = 'SINGLE' | 'COLLECTIVE';
interface StationFields { name: I18n; type: StationType; output: Output; ticketMode: TicketMode; locale: 'fr' | 'de' | 'en' | null; sortOrder: number }
interface PrinterFields { name: string; host: string; port: number; model: string | null; codePage: CodePage; paperWidthMm: 58 | 80; fallbackPrinterId: string | null; statusQuery: boolean; active: boolean }
type PrinterRow = Omit<PrinterFields, 'paperWidthMm' | 'codePage'> & { id: string; locationId: string; paperWidthMm: number; codePage: string; archivedAt: Date | null; version: number };

const printerDto = (p: PrinterRow) => ({
  id: p.id, locationId: p.locationId, name: p.name, host: p.host, port: p.port, model: p.model, codePage: p.codePage as CodePage,
  paperWidthMm: p.paperWidthMm as 58 | 80, fallbackPrinterId: p.fallbackPrinterId, statusQuery: p.statusQuery, active: p.active, archived: p.archivedAt !== null, version: p.version,
});

/** Produktionsstationen mit Druckrouten (PRT-006, PRT-007, PRT-019) und Netzwerkdrucker (PRT-001, PRT-016, PRT-017, PRT-021). */
@Injectable()
export class StationsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  // --- Stationen -----------------------------------------------------------------------------
  private async stationDto(tx: Tx, id: string) {
    const s = await tx.productionStation.findUniqueOrThrow({ where: { id }, include: { routes: { include: { printer: { select: { locationId: true } } }, orderBy: { createdAt: 'asc' } } } });
    return {
      id: s.id, key: s.key, name: s.name as I18n, type: s.type, output: s.output, ticketMode: s.ticketMode, locale: s.locale as 'fr' | 'de' | 'en' | null, sortOrder: s.sortOrder,
      routes: s.routes.map((r) => ({ printerId: r.printerId, areaId: r.areaId, locationId: r.printer.locationId })),
      archived: s.archivedAt !== null, version: s.version,
    };
  }

  listStations(tenantId: string) {
    return this.db.tenant(tenantId, async (tx) => {
      const rows = await tx.productionStation.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], select: { id: true } });
      return { items: await Promise.all(rows.map((r) => this.stationDto(tx, r.id))) };
    });
  }

  createStation(ctx: RequestContext, tenantId: string, input: StationFields & { key: string }) {
    const actor = actorId(ctx);
    return mapUnique(
      () =>
        this.db.tenant(tenantId, async (tx) => {
          const s = await tx.productionStation.create({ data: { tenantId, ...input, createdBy: actor, updatedBy: actor } });
          const after = await this.stationDto(tx, s.id);
          await this.audit.fromContext(tx, ctx, tenantId, { action: 'production_station.created', resourceType: 'production_station', resourceId: s.id, after });
          return after;
        }),
      { key: 'CATALOG_KEY_TAKEN' },
    );
  }

  updateStation(ctx: RequestContext, tenantId: string, id: string, input: Partial<StationFields> & { version: number; archived?: boolean }) {
    return this.db.tenant(tenantId, async (tx) => {
      const s = await tx.productionStation.findUnique({ where: { id } });
      if (!s) throw notFound();
      assertVersion(s.version, input.version);
      const before = await this.stationDto(tx, id);
      const { version, archived, ...fields } = input;
      const r = await tx.productionStation.updateMany({ where: { id, version }, data: { ...fields, ...archiveData(archived), updatedBy: actorId(ctx), version: { increment: 1 } } });
      if (r.count !== 1) throw conflict();
      const after = await this.stationDto(tx, id);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'production_station.updated', resourceType: 'production_station', resourceId: id, before, after });
      return after;
    });
  }

  /**
   * Ersetzt die Routen der Station (PRT-006). Regeln: Drucker aktiv; Bereich aktiv und im Standort des
   * Druckers; je Standort höchstens eine Standardroute (ohne Bereich) und je Bereich höchstens eine Ausnahme.
   */
  putRoutes(ctx: RequestContext, tenantId: string, id: string, input: { version: number; routes: { printerId: string; areaId: string | null }[] }) {
    const actor = actorId(ctx);
    return this.db.tenant(tenantId, async (tx) => {
      const s = await tx.productionStation.findUnique({ where: { id } });
      if (!s) throw notFound();
      assertVersion(s.version, input.version);
      const before = await this.stationDto(tx, id);
      const printers = await tx.printer.findMany({ where: { id: { in: input.routes.map((r) => r.printerId) } }, select: { id: true, locationId: true, archivedAt: true } });
      const areaIds = input.routes.map((r) => r.areaId).filter((x): x is string => x !== null);
      const areas = await tx.area.findMany({ where: { id: { in: areaIds } }, select: { id: true, locationId: true, archivedAt: true } });
      const seen = new Set<string>();
      for (const r of input.routes) {
        const p = printers.find((x) => x.id === r.printerId);
        if (!p || p.archivedAt) throw new ApiError(400, 'STATION_ROUTE_INVALID', [{ path: 'routes.printerId', code: 'invalid' }]);
        if (r.areaId) {
          const a = areas.find((x) => x.id === r.areaId);
          if (!a || a.archivedAt) throw new ApiError(400, 'STATION_ROUTE_INVALID', [{ path: 'routes.areaId', code: 'invalid' }]);
          if (a.locationId !== p.locationId) throw new ApiError(400, 'FLOOR_LOCATION_MISMATCH');
        }
        const k = `${p.locationId}:${r.areaId ?? '*'}`;
        if (seen.has(k)) throw new ApiError(400, 'STATION_ROUTE_INVALID', [{ path: 'routes', code: 'duplicate' }]);
        seen.add(k);
      }
      const upd = await tx.productionStation.updateMany({ where: { id, version: input.version }, data: { updatedBy: actor, version: { increment: 1 } } });
      if (upd.count !== 1) throw conflict();
      await tx.stationRoute.deleteMany({ where: { stationId: id } });
      if (input.routes.length > 0) {
        await tx.stationRoute.createMany({ data: input.routes.map((r) => ({ tenantId, stationId: id, printerId: r.printerId, areaId: r.areaId, createdBy: actor })) });
      }
      const after = await this.stationDto(tx, id);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'production_station.routes_changed', resourceType: 'production_station', resourceId: id, before: { routes: before.routes }, after: { routes: after.routes } });
      return after;
    });
  }

  // --- Drucker -------------------------------------------------------------------------------
  listPrinters(tenantId: string, q: { locationId?: string }) {
    return this.db.tenant(tenantId, async (tx) => ({
      items: (await tx.printer.findMany({ where: q.locationId ? { locationId: q.locationId } : {}, orderBy: { name: 'asc' } })).map(printerDto),
    }));
  }

  /** Ersatzdrucker: aktiv, gleicher Standort, nicht der Drucker selbst und ohne Kreis (PRT-005). */
  private async assertFallback(tx: Tx, printerId: string | null, locationId: string, fallbackId: string | null) {
    if (!fallbackId) return;
    if (fallbackId === printerId) throw new ApiError(400, 'PRINTER_FALLBACK_INVALID');
    let cursor: string | null = fallbackId;
    for (let depth = 0; cursor; depth++) {
      const p: { id: string; locationId: string; archivedAt: Date | null; fallbackPrinterId: string | null } | null = await tx.printer.findUnique({
        where: { id: cursor }, select: { id: true, locationId: true, archivedAt: true, fallbackPrinterId: true },
      });
      if (!p || (depth === 0 && (p.archivedAt || p.locationId !== locationId))) throw new ApiError(400, 'PRINTER_FALLBACK_INVALID');
      if ((printerId !== null && p.fallbackPrinterId === printerId) || depth > 10) throw new ApiError(400, 'PRINTER_FALLBACK_INVALID');
      cursor = p.fallbackPrinterId;
    }
  }

  createPrinter(ctx: RequestContext, tenantId: string, input: PrinterFields & { locationId: string }) {
    const actor = actorId(ctx);
    return this.db.tenant(tenantId, async (tx) => {
      if (!(await tx.location.findUnique({ where: { id: input.locationId }, select: { id: true } }))) throw new ApiError(400, 'LOCATION_NOT_FOUND');
      await this.assertFallback(tx, null, input.locationId, input.fallbackPrinterId);
      const p = await tx.printer.create({ data: { tenantId, ...input, createdBy: actor, updatedBy: actor } });
      const after = printerDto(p);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'printer.created', resourceType: 'printer', resourceId: p.id, after });
      return after;
    });
  }

  /** Testseite als Textvorschau, mit derselben Darstellung wie der Simulator (PRT-012, PRT-016) */
  testPagePreview(tenantId: string, id: string, locale: 'fr' | 'de' | 'en') {
    return this.db.tenant(tenantId, async (tx) => {
      const p = await tx.printer.findFirst({ where: { id, archivedAt: null }, include: { location: { select: { timezone: true } } } });
      if (!p) throw notFound();
      const codePage = p.codePage as CodePage;
      const paperWidthMm = p.paperWidthMm as PaperWidthMm;
      const doc = buildTestPage({ printerName: p.name, host: p.host, port: p.port, codePage, paperWidthMm, printedAt: new Date() }, { locale, timeZone: p.location.timezone });
      const columns = columnsFor(paperWidthMm);
      return { printerId: p.id, codePage, paperWidthMm, columns, preview: formatPrinted(parseEscPos(renderEscPos(doc, { codePage, paperWidthMm })), columns) };
    });
  }

  updatePrinter(ctx: RequestContext, tenantId: string, id: string, input: Partial<PrinterFields> & { version: number; archived?: boolean }) {
    return this.db.tenant(tenantId, async (tx) => {
      const p = await tx.printer.findUnique({ where: { id } });
      if (!p) throw notFound();
      assertVersion(p.version, input.version);
      const { version, archived, ...fields } = input;
      if (fields.fallbackPrinterId !== undefined) await this.assertFallback(tx, id, p.locationId, fields.fallbackPrinterId);
      if (archived === true) {
        // Ein Drucker mit Routen oder als Ersatz eines anderen wird nicht still entfernt (PRT-006).
        const inUse = (await tx.stationRoute.count({ where: { printerId: id } })) + (await tx.printer.count({ where: { fallbackPrinterId: id, archivedAt: null } }));
        if (inUse > 0) throw new ApiError(409, 'STATION_ROUTE_INVALID');
      }
      const r = await tx.printer.updateMany({ where: { id, version }, data: { ...fields, ...archiveData(archived), updatedBy: actorId(ctx), version: { increment: 1 } } });
      if (r.count !== 1) throw conflict();
      const after = printerDto(await tx.printer.findUniqueOrThrow({ where: { id } }));
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'printer.updated', resourceType: 'printer', resourceId: id, before: printerDto(p), after });
      return after;
    });
  }
}
