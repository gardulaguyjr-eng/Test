import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '@boho/database';
import { ApiError, conflict, notFound } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { actorId, archiveData, assertActive, assertVersion, type I18n } from './util.js';

type Tile = { kind: 'PRODUCT' | 'CATEGORY'; refId: string; color: string | null; row: number; col: number };
type Page = { name: I18n; tiles: Tile[] };
interface LayoutFields {
  name: string;
  locationId: string | null;
  deviceId: string | null;
  areaId: string | null;
  pages: Page[];
}

const dto = (l: { id: string; name: string; locationId: string | null; deviceId: string | null; areaId: string | null; pages: unknown; archivedAt: Date | null; version: number }) => ({
  id: l.id, name: l.name, locationId: l.locationId, deviceId: l.deviceId, areaId: l.areaId, pages: l.pages as Page[], archived: l.archivedAt !== null, version: l.version,
});

/** POS-Tastenlayout je Mandant, Standort, Bereich oder Gerät (CAT-016). */
@Injectable()
export class PosLayoutsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async validate(tx: Tx, f: Partial<LayoutFields>) {
    if (f.locationId) {
      if (!(await tx.location.findUnique({ where: { id: f.locationId }, select: { id: true } }))) throw new ApiError(400, 'LOCATION_NOT_FOUND');
    }
    if (f.deviceId) {
      const d = await tx.device.findUnique({ where: { id: f.deviceId }, select: { type: true, status: true } });
      if (!d || d.type !== 'POS' || d.status !== 'ACTIVE') throw new ApiError(400, 'CATALOG_REFERENCE_INVALID');
    }
    if (f.areaId) {
      await assertActive([f.areaId], (ids) => tx.area.findMany({ where: { id: { in: ids } }, select: { id: true, archivedAt: true } }));
    }
    for (const page of f.pages ?? []) {
      const cells = page.tiles.map((t) => `${t.row}:${t.col}`);
      if (new Set(cells).size !== cells.length) throw new ApiError(400, 'VALIDATION_FAILED', [{ path: 'pages.tiles', code: 'duplicate_cell' }]);
      await assertActive(page.tiles.filter((t) => t.kind === 'PRODUCT').map((t) => t.refId), (ids) => tx.product.findMany({ where: { id: { in: ids } }, select: { id: true, archivedAt: true } }));
      await assertActive(page.tiles.filter((t) => t.kind === 'CATEGORY').map((t) => t.refId), (ids) => tx.category.findMany({ where: { id: { in: ids } }, select: { id: true, archivedAt: true } }));
    }
  }

  list(tenantId: string) {
    return this.db.tenant(tenantId, async (tx) => ({ items: (await tx.posLayout.findMany({ orderBy: { createdAt: 'asc' } })).map(dto) }));
  }

  create(ctx: RequestContext, tenantId: string, input: LayoutFields) {
    const actor = actorId(ctx);
    return this.db.tenant(tenantId, async (tx) => {
      await this.validate(tx, input);
      const l = await tx.posLayout.create({ data: { tenantId, ...input, createdBy: actor, updatedBy: actor } });
      const after = dto(l);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'pos_layout.created', resourceType: 'pos_layout', resourceId: l.id, after });
      return after;
    });
  }

  update(ctx: RequestContext, tenantId: string, id: string, input: Partial<LayoutFields> & { version: number; archived?: boolean }) {
    return this.db.tenant(tenantId, async (tx) => {
      const l = await tx.posLayout.findUnique({ where: { id } });
      if (!l) throw notFound();
      assertVersion(l.version, input.version);
      const { version, archived, ...fields } = input;
      await this.validate(tx, fields);
      const r = await tx.posLayout.updateMany({ where: { id, version }, data: { ...fields, ...archiveData(archived), updatedBy: actorId(ctx), version: { increment: 1 } } });
      if (r.count !== 1) throw conflict();
      const after = dto(await tx.posLayout.findUniqueOrThrow({ where: { id } }));
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'pos_layout.updated', resourceType: 'pos_layout', resourceId: id, before: dto(l), after });
      return after;
    });
  }
}
