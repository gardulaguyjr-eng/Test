import { Inject, Injectable } from '@nestjs/common';
import { assertModifierGroup, DomainError } from '@boho/domain';
import type { Tx } from '@boho/database';
import { ApiError, conflict, notFound } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { actorId, archiveData, assertActive, assertVersion, type I18n } from './util.js';

export interface OptionInput {
  id?: string;
  name: I18n;
  kitchenName: string | null;
  priceDeltaCents: number;
  maxQuantity: number;
  productId: string | null;
  allergenKeys: string[];
  sortOrder: number;
}

/**
 * Modifiergruppen (CAT-004, CAT-005). Optionen werden beim Speichern abgeglichen: mit id geändert,
 * ohne id neu angelegt, fehlende archiviert – nie gelöscht, weil Bestellpositionen auf sie verweisen (GEN-006).
 */
@Injectable()
export class ModifiersService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async dto(tx: Tx, id: string) {
    const g = await tx.modifierGroup.findUniqueOrThrow({ where: { id }, include: { options: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] } } });
    return {
      id: g.id,
      name: g.name as I18n,
      minSelect: g.minSelect,
      maxSelect: g.maxSelect,
      archived: g.archivedAt !== null,
      version: g.version,
      options: g.options.map((o) => ({
        id: o.id,
        name: o.name as I18n,
        kitchenName: o.kitchenName,
        priceDeltaCents: o.priceDeltaCents,
        maxQuantity: o.maxQuantity,
        productId: o.productId,
        allergenKeys: o.allergenKeys as never,
        sortOrder: o.sortOrder,
        archived: o.archivedAt !== null,
      })),
    };
  }

  /** Fachliche Prüfung der aktiven Optionen mit der gemeinsamen Domänenlogik. */
  private validate(id: string, minSelect: number, maxSelect: number, options: OptionInput[]) {
    try {
      assertModifierGroup({ id, minSelect, maxSelect, options: options.map((o, i) => ({ id: o.id ?? `new-${i}`, priceDeltaCents: o.priceDeltaCents, maxQuantity: o.maxQuantity })) });
    } catch (e) {
      if (e instanceof DomainError) throw new ApiError(400, 'CATALOG_MODIFIER_GROUP_INVALID');
      throw e;
    }
  }

  private async syncOptions(tx: Tx, tenantId: string, groupId: string, options: OptionInput[], actor: string | null) {
    await assertActive(
      options.map((o) => o.productId),
      (ids) => tx.product.findMany({ where: { id: { in: ids } }, select: { id: true, archivedAt: true } }),
    );
    const existing = await tx.modifierOption.findMany({ where: { groupId } });
    const keep = new Set<string>();
    for (const o of options) {
      const data = { name: o.name, kitchenName: o.kitchenName, priceDeltaCents: o.priceDeltaCents, maxQuantity: o.maxQuantity, productId: o.productId, allergenKeys: o.allergenKeys, sortOrder: o.sortOrder };
      if (o.id) {
        if (!existing.some((x) => x.id === o.id)) throw new ApiError(400, 'CATALOG_REFERENCE_INVALID');
        keep.add(o.id);
        await tx.modifierOption.update({ where: { id: o.id }, data: { ...data, archivedAt: null, updatedBy: actor, version: { increment: 1 } } });
      } else {
        await tx.modifierOption.create({ data: { tenantId, groupId, ...data, createdBy: actor, updatedBy: actor } });
      }
    }
    const toArchive = existing.filter((x) => !keep.has(x.id) && !x.archivedAt).map((x) => x.id);
    if (toArchive.length > 0) await tx.modifierOption.updateMany({ where: { id: { in: toArchive } }, data: { archivedAt: new Date(), updatedBy: actor } });
  }

  list(tenantId: string) {
    return this.db.tenant(tenantId, async (tx) => {
      const groups = await tx.modifierGroup.findMany({ orderBy: { createdAt: 'asc' }, select: { id: true } });
      return { items: await Promise.all(groups.map((g) => this.dto(tx, g.id))) };
    });
  }

  create(ctx: RequestContext, tenantId: string, input: { name: I18n; minSelect: number; maxSelect: number; options: OptionInput[] }) {
    if (input.options.some((o) => o.id)) throw new ApiError(400, 'CATALOG_REFERENCE_INVALID');
    this.validate('new', input.minSelect, input.maxSelect, input.options);
    const actor = actorId(ctx);
    return this.db.tenant(tenantId, async (tx) => {
      const g = await tx.modifierGroup.create({ data: { tenantId, name: input.name, minSelect: input.minSelect, maxSelect: input.maxSelect, createdBy: actor, updatedBy: actor } });
      await this.syncOptions(tx, tenantId, g.id, input.options, actor);
      const after = await this.dto(tx, g.id);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'modifier_group.created', resourceType: 'modifier_group', resourceId: g.id, after });
      return after;
    });
  }

  update(ctx: RequestContext, tenantId: string, id: string, input: { version: number; name?: I18n; minSelect?: number; maxSelect?: number; options?: OptionInput[]; archived?: boolean }) {
    const actor = actorId(ctx);
    return this.db.tenant(tenantId, async (tx) => {
      const g = await tx.modifierGroup.findUnique({ where: { id } });
      if (!g) throw notFound();
      assertVersion(g.version, input.version);
      const before = await this.dto(tx, id);
      const minSelect = input.minSelect ?? g.minSelect;
      const maxSelect = input.maxSelect ?? g.maxSelect;
      const options: OptionInput[] =
        input.options ??
        before.options.filter((o) => !o.archived).map((o) => ({ id: o.id, name: o.name, kitchenName: o.kitchenName, priceDeltaCents: o.priceDeltaCents, maxQuantity: o.maxQuantity, productId: o.productId, allergenKeys: o.allergenKeys, sortOrder: o.sortOrder }));
      this.validate(id, minSelect, maxSelect, options);
      const r = await tx.modifierGroup.updateMany({
        where: { id, version: input.version },
        data: { ...(input.name ? { name: input.name } : {}), minSelect, maxSelect, ...archiveData(input.archived), updatedBy: actor, version: { increment: 1 } },
      });
      if (r.count !== 1) throw conflict();
      if (input.options) await this.syncOptions(tx, tenantId, id, input.options, actor);
      const after = await this.dto(tx, id);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'modifier_group.updated', resourceType: 'modifier_group', resourceId: id, before, after });
      return after;
    });
  }
}
