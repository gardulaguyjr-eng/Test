import { Inject, Injectable } from '@nestjs/common';
import { findOverlappingTaxRules, type TaxRateRule } from '@boho/domain';
import type { Tx } from '@boho/database';
import { ApiError, conflict, notFound } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { actorId, archiveData, assertVersion, fromDbDate, mapUnique, toDbDate, type I18n } from './util.js';

type RateInput = { saleContext: 'DINE_IN' | 'TAKEAWAY' | 'ANY'; rateBp: number; validFrom: string; validTo: string | null };

/** Steuerklassen und -sätze (TAX-001, TAX-002). Sätze sind unveränderlich; Korrektur = archivieren + neu anlegen. */
@Injectable()
export class TaxService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  private async dto(tx: Tx, id: string) {
    const c = await tx.taxClass.findUniqueOrThrow({ where: { id }, include: { rates: { orderBy: [{ validFrom: 'asc' }, { createdAt: 'asc' }] } } });
    return {
      id: c.id,
      key: c.key,
      name: c.name as I18n,
      archived: c.archivedAt !== null,
      version: c.version,
      rates: c.rates.map((r) => ({
        id: r.id,
        saleContext: r.saleContext,
        rateBp: r.rateBp,
        validFrom: fromDbDate(r.validFrom)!,
        validTo: fromDbDate(r.validTo),
        archived: r.archivedAt !== null,
      })),
    };
  }

  /** Neue Sätze dürfen sich nicht mit aktiven Sätzen derselben Klasse und Verkaufsart überschneiden. */
  private async assertNoOverlap(tx: Tx, taxClassId: string, added: RateInput[]) {
    const existing = await tx.taxRate.findMany({ where: { taxClassId, archivedAt: null } });
    const rules: TaxRateRule[] = [
      ...existing.map((r) => ({ taxClassId, saleContext: r.saleContext, rateBp: r.rateBp, validFrom: fromDbDate(r.validFrom)!, validTo: fromDbDate(r.validTo) })),
      ...added.map((r) => ({ taxClassId, ...r })),
    ];
    if (findOverlappingTaxRules(rules).length > 0) throw new ApiError(409, 'TAX_RATE_OVERLAP');
  }

  async list(tenantId: string) {
    return this.db.tenant(tenantId, async (tx) => {
      const classes = await tx.taxClass.findMany({ orderBy: { key: 'asc' }, select: { id: true } });
      return { items: await Promise.all(classes.map((c) => this.dto(tx, c.id))) };
    });
  }

  async create(ctx: RequestContext, tenantId: string, input: { key: string; name: I18n; rates: RateInput[] }) {
    const actor = actorId(ctx);
    return mapUnique(
      () =>
        this.db.tenant(tenantId, async (tx) => {
          if (findOverlappingTaxRules(input.rates.map((r) => ({ taxClassId: 'new', ...r }))).length > 0) throw new ApiError(409, 'TAX_RATE_OVERLAP');
          const c = await tx.taxClass.create({ data: { tenantId, key: input.key, name: input.name, createdBy: actor, updatedBy: actor } });
          if (input.rates.length > 0) {
            await tx.taxRate.createMany({
              data: input.rates.map((r) => ({ tenantId, taxClassId: c.id, saleContext: r.saleContext, rateBp: r.rateBp, validFrom: toDbDate(r.validFrom)!, validTo: toDbDate(r.validTo) ?? null, createdBy: actor })),
            });
          }
          const after = await this.dto(tx, c.id);
          await this.audit.fromContext(tx, ctx, tenantId, { action: 'tax_class.created', resourceType: 'tax_class', resourceId: c.id, after });
          return after;
        }),
      { key: 'CATALOG_KEY_TAKEN' },
    );
  }

  async update(ctx: RequestContext, tenantId: string, id: string, input: { version: number; name?: I18n; archived?: boolean }) {
    return this.db.tenant(tenantId, async (tx) => {
      const c = await tx.taxClass.findUnique({ where: { id } });
      if (!c) throw notFound();
      assertVersion(c.version, input.version);
      const before = await this.dto(tx, id);
      const r = await tx.taxClass.updateMany({
        where: { id, version: input.version },
        data: { ...(input.name ? { name: input.name } : {}), ...archiveData(input.archived), updatedBy: actorId(ctx), version: { increment: 1 } },
      });
      if (r.count !== 1) throw conflict();
      const after = await this.dto(tx, id);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'tax_class.updated', resourceType: 'tax_class', resourceId: id, before, after });
      return after;
    });
  }

  async addRate(ctx: RequestContext, tenantId: string, taxClassId: string, input: RateInput) {
    return this.db.tenant(tenantId, async (tx) => {
      const c = await tx.taxClass.findUnique({ where: { id: taxClassId } });
      if (!c || c.archivedAt) throw notFound();
      await this.assertNoOverlap(tx, taxClassId, [input]);
      const before = await this.dto(tx, taxClassId);
      await tx.taxRate.create({ data: { tenantId, taxClassId, saleContext: input.saleContext, rateBp: input.rateBp, validFrom: toDbDate(input.validFrom)!, validTo: toDbDate(input.validTo) ?? null, createdBy: actorId(ctx) } });
      await tx.taxClass.update({ where: { id: taxClassId }, data: { version: { increment: 1 }, updatedBy: actorId(ctx) } });
      const after = await this.dto(tx, taxClassId);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'tax_rate.created', resourceType: 'tax_class', resourceId: taxClassId, before, after });
      return after;
    });
  }

  async archiveRate(ctx: RequestContext, tenantId: string, rateId: string) {
    return this.db.tenant(tenantId, async (tx) => {
      const r = await tx.taxRate.findUnique({ where: { id: rateId } });
      if (!r) throw notFound();
      const before = await this.dto(tx, r.taxClassId);
      if (!r.archivedAt) {
        await tx.taxRate.update({ where: { id: rateId }, data: { archivedAt: new Date(), archivedBy: actorId(ctx) } });
        await tx.taxClass.update({ where: { id: r.taxClassId }, data: { version: { increment: 1 }, updatedBy: actorId(ctx) } });
      }
      const after = await this.dto(tx, r.taxClassId);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'tax_rate.archived', resourceType: 'tax_class', resourceId: r.taxClassId, before, after });
      return after;
    });
  }
}
