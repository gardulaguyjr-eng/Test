import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@boho/database';
import { businessDate, checkAvailability, DomainError, resolvePrice, resolveTaxRate, type PriceListDef, type TimeWindow } from '@boho/domain';
import type { Tx } from '@boho/database';
import { ApiError, conflict, notFound } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { actorId, archiveData, assertActive, assertVersion, fromDbDate, toDbDate } from './util.js';

type Ctx = 'DINE_IN' | 'TAKEAWAY' | 'ANY';
interface ListFields {
  name: string;
  areaIds: string[];
  saleContext: Ctx;
  windows: TimeWindow[];
  validFrom: string | null;
  validTo: string | null;
  priority: number;
}
type Item = { productId: string; variantId: string | null; priceCents: number };

const itemKey = (i: { productId: string; variantId: string | null }) => `${i.productId}:${i.variantId ?? ''}`;

/** Preislisten und Preise (CAT-009, CAT-010, CAT-015) sowie Preisvorschau mit der gemeinsamen Domänenlogik. */
@Injectable()
export class PriceListsService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async dto(tx: Tx, id: string) {
    const l = await tx.priceList.findUniqueOrThrow({ where: { id }, include: { _count: { select: { items: true } } } });
    return {
      id: l.id, name: l.name, areaIds: l.areaIds, saleContext: l.saleContext, windows: l.windows as unknown as TimeWindow[],
      validFrom: fromDbDate(l.validFrom), validTo: fromDbDate(l.validTo), priority: l.priority,
      itemCount: l._count.items, archived: l.archivedAt !== null, version: l.version,
    };
  }

  list(tenantId: string) {
    return this.db.tenant(tenantId, async (tx) => {
      const lists = await tx.priceList.findMany({ orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }], select: { id: true } });
      return { items: await Promise.all(lists.map((l) => this.dto(tx, l.id))) };
    });
  }

  /** Bereiche einer Preisliste müssen im Mandanten existieren und aktiv sein (CAT-010, TBL-001). */
  private assertAreas(tx: Tx, areaIds: string[]) {
    if (new Set(areaIds).size !== areaIds.length) throw new ApiError(400, 'CATALOG_REFERENCE_INVALID');
    return assertActive(areaIds, (ids) => tx.area.findMany({ where: { id: { in: ids } }, select: { id: true, archivedAt: true } }));
  }

  create(ctx: RequestContext, tenantId: string, input: ListFields) {
    const actor = actorId(ctx);
    return this.db.tenant(tenantId, async (tx) => {
      await this.assertAreas(tx, input.areaIds);
      const l = await tx.priceList.create({
        data: { tenantId, ...input, windows: input.windows as unknown as Prisma.InputJsonValue, validFrom: toDbDate(input.validFrom), validTo: toDbDate(input.validTo), createdBy: actor, updatedBy: actor },
      });
      const after = await this.dto(tx, l.id);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'price_list.created', resourceType: 'price_list', resourceId: l.id, after });
      return after;
    });
  }

  update(ctx: RequestContext, tenantId: string, id: string, input: Partial<ListFields> & { version: number; archived?: boolean }) {
    return this.db.tenant(tenantId, async (tx) => {
      const l = await tx.priceList.findUnique({ where: { id } });
      if (!l) throw notFound();
      assertVersion(l.version, input.version);
      const before = await this.dto(tx, id);
      const { version, archived, validFrom, validTo, ...fields } = input;
      const from = validFrom !== undefined ? validFrom : before.validFrom;
      const to = validTo !== undefined ? validTo : before.validTo;
      if (from && to && from > to) throw new ApiError(400, 'VALIDATION_FAILED', [{ path: 'validTo', code: 'invalid_range' }]);
      if (fields.areaIds) await this.assertAreas(tx, fields.areaIds);
      const r = await tx.priceList.updateMany({
        where: { id, version },
        data: { ...fields, windows: fields.windows as unknown as Prisma.InputJsonValue | undefined, validFrom: toDbDate(validFrom), validTo: toDbDate(validTo), ...archiveData(archived), updatedBy: actorId(ctx), version: { increment: 1 } },
      });
      if (r.count !== 1) throw conflict();
      const after = await this.dto(tx, id);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'price_list.updated', resourceType: 'price_list', resourceId: id, before, after });
      return after;
    });
  }

  private async itemsTx(tx: Tx, id: string) {
    const l = await tx.priceList.findUnique({ where: { id } });
    if (!l) throw notFound();
    const items = await tx.priceListItem.findMany({ where: { priceListId: id }, orderBy: [{ productId: 'asc' }, { variantId: 'asc' }] });
    return { priceListId: id, version: l.version, items: items.map((i) => ({ productId: i.productId, variantId: i.variantId, priceCents: i.priceCents })) };
  }

  items(tenantId: string, id: string) {
    return this.db.tenant(tenantId, (tx) => this.itemsTx(tx, id));
  }

  /**
   * Ersetzt alle Preise einer Liste. Das Audit enthält nur die geänderten, neuen und entfernten Preise
   * (CAT-015). Bereits erfasste Bestellpositionen behalten ihren Preis-Snapshot (OFF-020).
   */
  putItems(ctx: RequestContext, tenantId: string, id: string, input: { version: number; items: Item[] }) {
    return this.db.tenant(tenantId, (tx) => this.putItemsTx(tx, ctx, tenantId, id, input));
  }

  /** Preise ersetzen innerhalb einer bestehenden Transaktion (auch vom Import genutzt, gleiches Audit). */
  async putItemsTx(tx: Tx, ctx: RequestContext, tenantId: string, id: string, input: { version: number; items: Item[] }, reason?: string) {
    const actor = actorId(ctx);
    const l = await tx.priceList.findUnique({ where: { id } });
    if (!l) throw notFound();
    assertVersion(l.version, input.version);
    const keys = input.items.map(itemKey);
    if (new Set(keys).size !== keys.length) throw new ApiError(400, 'PRICE_LIST_DUPLICATE_ITEM');
    await assertActive(input.items.map((i) => i.productId), (ids) => tx.product.findMany({ where: { id: { in: ids } }, select: { id: true, archivedAt: true } }));
    const variantIds = input.items.map((i) => i.variantId).filter((x): x is string => Boolean(x));
    const variants = await tx.productVariant.findMany({ where: { id: { in: variantIds } }, select: { id: true, productId: true, archivedAt: true } });
    for (const i of input.items) {
      if (i.variantId && !variants.some((v) => v.id === i.variantId && v.productId === i.productId && !v.archivedAt)) {
        throw new ApiError(400, 'CATALOG_REFERENCE_INVALID');
      }
    }
    const old = await tx.priceListItem.findMany({ where: { priceListId: id } });
    const oldMap = new Map(old.map((o) => [itemKey(o), o.priceCents]));
    const newMap = new Map(input.items.map((i) => [itemKey(i), i.priceCents]));
    const changes = {
      added: input.items.filter((i) => !oldMap.has(itemKey(i))),
      changed: input.items.filter((i) => oldMap.has(itemKey(i)) && oldMap.get(itemKey(i)) !== i.priceCents).map((i) => ({ ...i, previousPriceCents: oldMap.get(itemKey(i))! })),
      removed: old.filter((o) => !newMap.has(itemKey(o))).map((o) => ({ productId: o.productId, variantId: o.variantId, priceCents: o.priceCents })),
    };
    await tx.priceListItem.deleteMany({ where: { priceListId: id } });
    if (input.items.length) {
      await tx.priceListItem.createMany({ data: input.items.map((i) => ({ tenantId, priceListId: id, ...i, createdBy: actor })) });
    }
    await tx.priceList.update({ where: { id }, data: { version: { increment: 1 }, updatedBy: actor } });
    if (changes.added.length + changes.changed.length + changes.removed.length > 0) {
      await this.audit.fromContext(tx, ctx, tenantId, {
        action: 'price.changed',
        resourceType: 'price_list',
        resourceId: id,
        before: { version: l.version },
        after: { version: l.version + 1, ...changes },
        ...(reason ? { reason } : {}),
      });
    }
    return this.itemsTx(tx, id);
  }

  /** Preis- und Steuervorschau für einen Zeitpunkt (Backoffice-Kontrolle von Happy Hour, Bereichen, Sätzen). */
  preview(tenantId: string, q: { productId: string; variantId?: string; locationId: string; areaId?: string; saleContext: 'DINE_IN' | 'TAKEAWAY'; at?: string }) {
    return this.db.tenant(tenantId, async (tx) => {
      const product = await tx.product.findUnique({ where: { id: q.productId } });
      if (!product) throw notFound();
      const location = await tx.location.findUnique({ where: { id: q.locationId } });
      if (!location) throw new ApiError(400, 'LOCATION_NOT_FOUND');
      const at = q.at ? new Date(q.at) : new Date();
      const date = businessDate(at, location.timezone, location.businessDayCutoff);
      const lists = await tx.priceList.findMany({ where: { archivedAt: null }, include: { items: { where: { productId: q.productId } } } });
      const defs: PriceListDef[] = lists.map((l) => ({
        id: l.id, areaIds: l.areaIds, saleContext: l.saleContext, windows: l.windows as unknown as TimeWindow[],
        validFrom: fromDbDate(l.validFrom), validTo: fromDbDate(l.validTo), priority: l.priority,
        prices: l.items.map((i) => ({ productId: i.productId, variantId: i.variantId, priceCents: i.priceCents })),
      }));
      const price = resolvePrice(defs, { productId: q.productId, variantId: q.variantId ?? null, areaId: q.areaId ?? null, saleContext: q.saleContext, at, timeZone: location.timezone });
      const rates = await tx.taxRate.findMany({ where: { taxClassId: product.taxClassId, archivedAt: null } });
      let taxRateBp: number | null = null;
      let taxError: 'TAX_RATE_MISSING' | 'TAX_RATE_AMBIGUOUS' | null = null;
      try {
        taxRateBp = resolveTaxRate(
          rates.map((r) => ({ taxClassId: r.taxClassId, saleContext: r.saleContext, rateBp: r.rateBp, validFrom: fromDbDate(r.validFrom)!, validTo: fromDbDate(r.validTo) })),
          { taxClassId: product.taxClassId, saleContext: q.saleContext, serviceDate: date },
        );
      } catch (e) {
        if (e instanceof DomainError && (e.code === 'TAX_RATE_MISSING' || e.code === 'TAX_RATE_AMBIGUOUS')) taxError = e.code;
        else throw e;
      }
      const state = await tx.productAvailability.findUnique({ where: { productId_locationId: { productId: q.productId, locationId: q.locationId } } });
      const availability = checkAvailability(
        {
          active: product.active && !product.archivedAt,
          soldOut: state?.soldOut ?? false,
          windows: product.availabilityWindows as unknown as TimeWindow[],
          validFrom: fromDbDate(product.availableFrom),
          validTo: fromDbDate(product.availableTo),
        },
        at,
        location.timezone,
      );
      return {
        priceCents: price?.priceCents ?? null,
        priceListId: price?.priceListId ?? null,
        taxRateBp,
        taxError,
        available: availability.available,
        unavailableReason: availability.reason ?? null,
        businessDate: date,
      };
    });
  }
}
