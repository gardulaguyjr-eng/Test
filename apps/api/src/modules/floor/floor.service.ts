import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '@boho/database';
import { ApiError, conflict, notFound } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { actorId, archiveData, assertVersion, mapUnique, type I18n } from '../catalog/util.js';

type AreaType = 'INDOOR' | 'VERANDA' | 'TERRACE' | 'GARDEN' | 'OTHER';
type Shape = 'ROUND' | 'SQUARE' | 'RECTANGLE';
interface AreaFields { name: I18n; type: AreaType; capacity: number; weatherDependent: boolean; planWidth: number; planHeight: number; sortOrder: number }
interface TableFields {
  areaId: string; name: string; seatsMin: number; seatsMax: number; shape: Shape; x: number; y: number; width: number; height: number; rotation: number;
  accessible: boolean; strollerOk: boolean; priority: number; onlineBookable: boolean; active: boolean;
}
interface ComboFields { name: string; tableIds: string[]; seatsMin: number; seatsMax: number; onlineBookable: boolean }

type AreaRow = { id: string; locationId: string; name: unknown; type: AreaType; capacity: number; weatherDependent: boolean; planWidth: number; planHeight: number; sortOrder: number; archivedAt: Date | null; version: number };
type TableRow = TableFields & { id: string; locationId: string; archivedAt: Date | null; version: number };

const tableDto = (t: TableRow) => ({
  id: t.id, locationId: t.locationId, areaId: t.areaId, name: t.name, seatsMin: t.seatsMin, seatsMax: t.seatsMax, shape: t.shape, x: t.x, y: t.y,
  width: t.width, height: t.height, rotation: t.rotation, accessible: t.accessible, strollerOk: t.strollerOk, priority: t.priority,
  onlineBookable: t.onlineBookable, active: t.active, archived: t.archivedAt !== null, version: t.version,
});
const NAME_TAKEN = { name: 'TABLE_NAME_TAKEN' } as const;

/** Bereiche, Tische und feste Kombinationen je Standort (TBL-001…004). */
@Injectable()
export class FloorService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async areaDto(tx: Tx, a: AreaRow) {
    const sum = await tx.diningTable.aggregate({ where: { areaId: a.id, archivedAt: null, active: true }, _sum: { seatsMax: true } });
    return {
      id: a.id, locationId: a.locationId, name: a.name as I18n, type: a.type, capacity: a.capacity, weatherDependent: a.weatherDependent,
      planWidth: a.planWidth, planHeight: a.planHeight, sortOrder: a.sortOrder, tableSeatsMax: sum._sum.seatsMax ?? 0, archived: a.archivedAt !== null, version: a.version,
    };
  }

  private async assertLocation(tx: Tx, locationId: string) {
    if (!(await tx.location.findUnique({ where: { id: locationId }, select: { id: true } }))) throw new ApiError(400, 'LOCATION_NOT_FOUND');
  }

  // --- Bereiche -------------------------------------------------------------------------------
  listAreas(tenantId: string, q: { locationId?: string; includeArchived: 'true' | 'false' }) {
    return this.db.tenant(tenantId, async (tx) => {
      const rows = await tx.area.findMany({
        where: { ...(q.locationId ? { locationId: q.locationId } : {}), ...(q.includeArchived === 'true' ? {} : { archivedAt: null }) },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      });
      return { items: await Promise.all(rows.map((a) => this.areaDto(tx, a))) };
    });
  }

  createArea(ctx: RequestContext, tenantId: string, input: AreaFields & { locationId: string }) {
    const actor = actorId(ctx);
    return this.db.tenant(tenantId, async (tx) => {
      await this.assertLocation(tx, input.locationId);
      const a = await tx.area.create({ data: { tenantId, ...input, createdBy: actor, updatedBy: actor } });
      const after = await this.areaDto(tx, a);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'area.created', resourceType: 'area', resourceId: a.id, after });
      return after;
    });
  }

  updateArea(ctx: RequestContext, tenantId: string, id: string, input: Partial<AreaFields> & { version: number; archived?: boolean }) {
    return this.db.tenant(tenantId, async (tx) => {
      const a = await tx.area.findUnique({ where: { id } });
      if (!a) throw notFound();
      assertVersion(a.version, input.version);
      const { version, archived, ...fields } = input;
      if (archived === true && (await tx.diningTable.count({ where: { areaId: id, archivedAt: null } })) > 0) {
        // Ein Bereich mit aktiven Tischen wird nicht archiviert: Tische zuerst verschieben oder archivieren.
        throw new ApiError(409, 'AREA_NOT_EMPTY');
      }
      const r = await tx.area.updateMany({ where: { id, version }, data: { ...fields, ...archiveData(archived), updatedBy: actorId(ctx), version: { increment: 1 } } });
      if (r.count !== 1) throw conflict();
      const before = await this.areaDto(tx, a);
      const after = await this.areaDto(tx, await tx.area.findUniqueOrThrow({ where: { id } }));
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'area.updated', resourceType: 'area', resourceId: id, before, after });
      return after;
    });
  }

  /** Positionen aus dem grafischen Editor in einer Transaktion (TBL-002); jede Zeile mit eigener Version. */
  putLayout(ctx: RequestContext, tenantId: string, areaId: string, input: { tables: { id: string; version: number; x: number; y: number; width: number; height: number; rotation: number }[] }) {
    return this.db.tenant(tenantId, async (tx) => {
      const area = await tx.area.findUnique({ where: { id: areaId } });
      if (!area) throw notFound();
      const ids = input.tables.map((t) => t.id);
      if (new Set(ids).size !== ids.length) throw new ApiError(400, 'VALIDATION_FAILED', [{ path: 'tables', code: 'duplicate' }]);
      const rows = await tx.diningTable.findMany({ where: { id: { in: ids } } });
      if (rows.length !== ids.length || rows.some((r) => r.areaId !== areaId || r.archivedAt)) throw new ApiError(400, 'CATALOG_REFERENCE_INVALID');
      const byId = new Map(rows.map((r) => [r.id, r]));
      const changes: { id: string; before: object; after: object }[] = [];
      for (const t of input.tables) {
        const row = byId.get(t.id)!;
        assertVersion(row.version, t.version);
        const { id, version, ...geo } = t;
        const r = await tx.diningTable.updateMany({ where: { id, version }, data: { ...geo, updatedBy: actorId(ctx), version: { increment: 1 } } });
        if (r.count !== 1) throw conflict();
        changes.push({ id, before: { x: row.x, y: row.y, width: row.width, height: row.height, rotation: row.rotation }, after: geo });
      }
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'area.layout_changed', resourceType: 'area', resourceId: areaId, before: null, after: { tables: changes } });
      const all = await tx.diningTable.findMany({ where: { areaId, archivedAt: null }, orderBy: { name: 'asc' } });
      return { items: all.map(tableDto) };
    });
  }

  // --- Tische ---------------------------------------------------------------------------------
  listTables(tenantId: string, q: { locationId?: string; areaId?: string; includeArchived: 'true' | 'false' }) {
    return this.db.tenant(tenantId, async (tx) => ({
      items: (
        await tx.diningTable.findMany({
          where: {
            ...(q.locationId ? { locationId: q.locationId } : {}),
            ...(q.areaId ? { areaId: q.areaId } : {}),
            ...(q.includeArchived === 'true' ? {} : { archivedAt: null }),
          },
          orderBy: [{ areaId: 'asc' }, { name: 'asc' }],
        })
      ).map(tableDto),
    }));
  }

  /** Der Standort eines Tisches ergibt sich aus seinem Bereich (der Fremdschlüssel prüft das zusätzlich). */
  private async areaFor(tx: Tx, areaId: string) {
    const a = await tx.area.findUnique({ where: { id: areaId }, select: { id: true, locationId: true, archivedAt: true, planWidth: true, planHeight: true } });
    if (!a || a.archivedAt) throw new ApiError(400, 'CATALOG_REFERENCE_INVALID');
    return a;
  }

  createTable(ctx: RequestContext, tenantId: string, input: TableFields) {
    const actor = actorId(ctx);
    return mapUnique(
      () =>
        this.db.tenant(tenantId, async (tx) => {
          const area = await this.areaFor(tx, input.areaId);
          const t = await tx.diningTable.create({ data: { tenantId, locationId: area.locationId, ...input, createdBy: actor, updatedBy: actor } });
          const after = tableDto(t);
          await this.audit.fromContext(tx, ctx, tenantId, { action: 'table.created', resourceType: 'table', resourceId: t.id, after });
          return after;
        }),
      NAME_TAKEN,
    );
  }

  updateTable(ctx: RequestContext, tenantId: string, id: string, input: Partial<TableFields> & { version: number; archived?: boolean }) {
    return mapUnique(
      () =>
        this.db.tenant(tenantId, async (tx) => {
          const t = await tx.diningTable.findUnique({ where: { id } });
          if (!t) throw notFound();
          assertVersion(t.version, input.version);
          const { version, archived, ...fields } = input;
          if (fields.areaId && fields.areaId !== t.areaId) {
            const area = await this.areaFor(tx, fields.areaId);
            if (area.locationId !== t.locationId) throw new ApiError(400, 'FLOOR_LOCATION_MISMATCH');
          }
          const seatsMin = fields.seatsMin ?? t.seatsMin;
          const seatsMax = fields.seatsMax ?? t.seatsMax;
          if (seatsMin > seatsMax) throw new ApiError(400, 'VALIDATION_FAILED', [{ path: 'seatsMax', code: 'seats_range' }]);
          if (archived === true && (await tx.tableCombinationTable.count({ where: { tableId: id, combination: { archivedAt: null } } })) > 0) {
            throw new ApiError(409, 'TABLE_COMBINATION_INVALID');
          }
          const r = await tx.diningTable.updateMany({ where: { id, version }, data: { ...fields, ...archiveData(archived), updatedBy: actorId(ctx), version: { increment: 1 } } });
          if (r.count !== 1) throw conflict();
          const after = tableDto(await tx.diningTable.findUniqueOrThrow({ where: { id } }));
          await this.audit.fromContext(tx, ctx, tenantId, { action: 'table.updated', resourceType: 'table', resourceId: id, before: tableDto(t), after });
          return after;
        }),
      NAME_TAKEN,
    );
  }

  // --- Kombinationen --------------------------------------------------------------------------
  private async comboDto(tx: Tx, id: string) {
    const c = await tx.tableCombination.findUniqueOrThrow({ where: { id }, include: { tables: { select: { tableId: true } } } });
    return {
      id: c.id, locationId: c.locationId, name: c.name, tableIds: c.tables.map((t) => t.tableId).sort(), seatsMin: c.seatsMin, seatsMax: c.seatsMax,
      onlineBookable: c.onlineBookable, archived: c.archivedAt !== null, version: c.version,
    };
  }

  /** Alle Tische aktiv, nicht archiviert, im selben Standort und ohne Doppelungen (TBL-004). */
  private async assertComboTables(tx: Tx, locationId: string, tableIds: string[]) {
    if (new Set(tableIds).size !== tableIds.length) throw new ApiError(400, 'TABLE_COMBINATION_INVALID');
    const rows = await tx.diningTable.findMany({ where: { id: { in: tableIds } }, select: { id: true, locationId: true, archivedAt: true, active: true } });
    if (rows.length !== tableIds.length || rows.some((r) => r.archivedAt || !r.active)) throw new ApiError(400, 'TABLE_COMBINATION_INVALID');
    if (rows.some((r) => r.locationId !== locationId)) throw new ApiError(400, 'FLOOR_LOCATION_MISMATCH');
  }

  listCombinations(tenantId: string, q: { locationId?: string; includeArchived: 'true' | 'false' }) {
    return this.db.tenant(tenantId, async (tx) => {
      const rows = await tx.tableCombination.findMany({
        where: { ...(q.locationId ? { locationId: q.locationId } : {}), ...(q.includeArchived === 'true' ? {} : { archivedAt: null }) },
        orderBy: { name: 'asc' },
        select: { id: true },
      });
      return { items: await Promise.all(rows.map((r) => this.comboDto(tx, r.id))) };
    });
  }

  createCombination(ctx: RequestContext, tenantId: string, input: ComboFields & { locationId: string }) {
    const actor = actorId(ctx);
    return mapUnique(
      () =>
        this.db.tenant(tenantId, async (tx) => {
          await this.assertLocation(tx, input.locationId);
          await this.assertComboTables(tx, input.locationId, input.tableIds);
          const { tableIds, ...data } = input;
          const c = await tx.tableCombination.create({ data: { tenantId, ...data, createdBy: actor, updatedBy: actor } });
          await tx.tableCombinationTable.createMany({ data: tableIds.map((tableId) => ({ tenantId, combinationId: c.id, tableId, createdBy: actor })) });
          const after = await this.comboDto(tx, c.id);
          await this.audit.fromContext(tx, ctx, tenantId, { action: 'table_combination.created', resourceType: 'table_combination', resourceId: c.id, after });
          return after;
        }),
      NAME_TAKEN,
    );
  }

  updateCombination(ctx: RequestContext, tenantId: string, id: string, input: Partial<ComboFields> & { version: number; archived?: boolean }) {
    const actor = actorId(ctx);
    return mapUnique(
      () =>
        this.db.tenant(tenantId, async (tx) => {
          const c = await tx.tableCombination.findUnique({ where: { id } });
          if (!c) throw notFound();
          assertVersion(c.version, input.version);
          const before = await this.comboDto(tx, id);
          const { version, archived, tableIds, ...fields } = input;
          if ((fields.seatsMin ?? c.seatsMin) > (fields.seatsMax ?? c.seatsMax)) throw new ApiError(400, 'VALIDATION_FAILED', [{ path: 'seatsMax', code: 'seats_range' }]);
          if (tableIds) await this.assertComboTables(tx, c.locationId, tableIds);
          const r = await tx.tableCombination.updateMany({ where: { id, version }, data: { ...fields, ...archiveData(archived), updatedBy: actor, version: { increment: 1 } } });
          if (r.count !== 1) throw conflict();
          if (tableIds) {
            await tx.tableCombinationTable.deleteMany({ where: { combinationId: id } });
            await tx.tableCombinationTable.createMany({ data: tableIds.map((tableId) => ({ tenantId, combinationId: id, tableId, createdBy: actor })) });
          }
          const after = await this.comboDto(tx, id);
          await this.audit.fromContext(tx, ctx, tenantId, { action: 'table_combination.updated', resourceType: 'table_combination', resourceId: id, before, after });
          return after;
        }),
      NAME_TAKEN,
    );
  }
}
