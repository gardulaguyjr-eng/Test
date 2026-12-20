import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '@boho/database';
import { ApiError, conflict, notFound } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { actorId, archiveData, assertActive, assertVersion, mapUnique, type I18n } from './util.js';

const categoryDto = (c: { id: string; name: unknown; parentId: string | null; sortOrder: number; color: string | null; archivedAt: Date | null; version: number }) => ({
  id: c.id, name: c.name as I18n, parentId: c.parentId, sortOrder: c.sortOrder, color: c.color, archived: c.archivedAt !== null, version: c.version,
});
const courseDto = (c: { id: string; name: unknown; sortOrder: number; archivedAt: Date | null; version: number }) => ({
  id: c.id, name: c.name as I18n, sortOrder: c.sortOrder, archived: c.archivedAt !== null, version: c.version,
});
const labelDto = (c: { id: string; key: string; name: unknown; color: string | null; archivedAt: Date | null; version: number }) => ({
  id: c.id, key: c.key, name: c.name as I18n, color: c.color, archived: c.archivedAt !== null, version: c.version,
});

/** Kategorien (CAT-001), Gänge (POS-009) und eigene Kennzeichnungen (CAT-007). */
@Injectable()
export class MasterDataService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  // --- Kategorien -----------------------------------------------------------------------------
  listCategories(tenantId: string) {
    return this.db.tenant(tenantId, async (tx) => ({
      items: (await tx.category.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] })).map(categoryDto),
    }));
  }

  /** Verhindert Zyklen in der Kategorienhierarchie. */
  private async assertNoCycle(tx: Tx, id: string | null, parentId: string | null) {
    if (!parentId) return;
    await assertActive([parentId], (ids) => tx.category.findMany({ where: { id: { in: ids } }, select: { id: true, archivedAt: true } }));
    let cursor: string | null = parentId;
    for (let depth = 0; cursor; depth++) {
      if (cursor === id || depth > 20) throw new ApiError(400, 'CATALOG_CATEGORY_CYCLE');
      const next: { parentId: string | null } | null = await tx.category.findUnique({ where: { id: cursor }, select: { parentId: true } });
      cursor = next?.parentId ?? null;
    }
  }

  createCategory(ctx: RequestContext, tenantId: string, input: { name: I18n; parentId: string | null; sortOrder: number; color: string | null }) {
    const actor = actorId(ctx);
    return this.db.tenant(tenantId, async (tx) => {
      await this.assertNoCycle(tx, null, input.parentId);
      const c = await tx.category.create({ data: { tenantId, ...input, createdBy: actor, updatedBy: actor } });
      const after = categoryDto(c);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'category.created', resourceType: 'category', resourceId: c.id, after });
      return after;
    });
  }

  updateCategory(ctx: RequestContext, tenantId: string, id: string, input: { version: number; name?: I18n; parentId?: string | null; sortOrder?: number; color?: string | null; archived?: boolean }) {
    return this.db.tenant(tenantId, async (tx) => {
      const c = await tx.category.findUnique({ where: { id } });
      if (!c) throw notFound();
      assertVersion(c.version, input.version);
      if (input.parentId !== undefined) await this.assertNoCycle(tx, id, input.parentId);
      const { version, archived, ...fields } = input;
      const r = await tx.category.updateMany({ where: { id, version }, data: { ...fields, ...archiveData(archived), updatedBy: actorId(ctx), version: { increment: 1 } } });
      if (r.count !== 1) throw conflict();
      const after = categoryDto(await tx.category.findUniqueOrThrow({ where: { id } }));
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'category.updated', resourceType: 'category', resourceId: id, before: categoryDto(c), after });
      return after;
    });
  }

  // --- Gänge ----------------------------------------------------------------------------------
  listCourses(tenantId: string) {
    return this.db.tenant(tenantId, async (tx) => ({
      items: (await tx.course.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] })).map(courseDto),
    }));
  }

  createCourse(ctx: RequestContext, tenantId: string, input: { name: I18n; sortOrder: number }) {
    const actor = actorId(ctx);
    return this.db.tenant(tenantId, async (tx) => {
      const c = await tx.course.create({ data: { tenantId, ...input, createdBy: actor, updatedBy: actor } });
      const after = courseDto(c);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'course.created', resourceType: 'course', resourceId: c.id, after });
      return after;
    });
  }

  updateCourse(ctx: RequestContext, tenantId: string, id: string, input: { version: number; name?: I18n; sortOrder?: number; archived?: boolean }) {
    return this.db.tenant(tenantId, async (tx) => {
      const c = await tx.course.findUnique({ where: { id } });
      if (!c) throw notFound();
      assertVersion(c.version, input.version);
      const { version, archived, ...fields } = input;
      const r = await tx.course.updateMany({ where: { id, version }, data: { ...fields, ...archiveData(archived), updatedBy: actorId(ctx), version: { increment: 1 } } });
      if (r.count !== 1) throw conflict();
      const after = courseDto(await tx.course.findUniqueOrThrow({ where: { id } }));
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'course.updated', resourceType: 'course', resourceId: id, before: courseDto(c), after });
      return after;
    });
  }

  // --- Kennzeichnungen ------------------------------------------------------------------------
  listLabels(tenantId: string) {
    return this.db.tenant(tenantId, async (tx) => ({ items: (await tx.productLabel.findMany({ orderBy: { key: 'asc' } })).map(labelDto) }));
  }

  createLabel(ctx: RequestContext, tenantId: string, input: { key: string; name: I18n; color: string | null }) {
    const actor = actorId(ctx);
    return mapUnique(
      () =>
        this.db.tenant(tenantId, async (tx) => {
          const c = await tx.productLabel.create({ data: { tenantId, ...input, createdBy: actor, updatedBy: actor } });
          const after = labelDto(c);
          await this.audit.fromContext(tx, ctx, tenantId, { action: 'label.created', resourceType: 'label', resourceId: c.id, after });
          return after;
        }),
      { key: 'CATALOG_KEY_TAKEN' },
    );
  }

  updateLabel(ctx: RequestContext, tenantId: string, id: string, input: { version: number; name?: I18n; color?: string | null; archived?: boolean }) {
    return this.db.tenant(tenantId, async (tx) => {
      const c = await tx.productLabel.findUnique({ where: { id } });
      if (!c) throw notFound();
      assertVersion(c.version, input.version);
      const { version, archived, ...fields } = input;
      const r = await tx.productLabel.updateMany({ where: { id, version }, data: { ...fields, ...archiveData(archived), updatedBy: actorId(ctx), version: { increment: 1 } } });
      if (r.count !== 1) throw conflict();
      const after = labelDto(await tx.productLabel.findUniqueOrThrow({ where: { id } }));
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'label.updated', resourceType: 'label', resourceId: id, before: labelDto(c), after });
      return after;
    });
  }
}
