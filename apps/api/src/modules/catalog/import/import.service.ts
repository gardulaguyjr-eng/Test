import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Prisma, Tx } from '@boho/database';
import { uuidv7 } from '@boho/domain';
import type { ObjectStorage } from '@boho/integrations';
import { ApiError, conflict, notFound } from '../../../common/api-error.js';
import type { RequestContext } from '../../../common/context.js';
import { AuditService } from '../../../infra/audit.service.js';
import { DatabaseService } from '../../../infra/database.service.js';
import { OBJECT_STORAGE } from '../../../infra/tokens.js';
import { PriceListsService } from '../pricelists.service.js';
import { ProductsService } from '../products.service.js';
import { actorId, assertVersion, mapUnique } from '../util.js';
import { BASE_COLUMNS, ImportFileError, parseImportFile, writeExportFile, type ParsedFile } from './format.js';
import { categoryPath, loadRefs, NEW_CATEGORY, planImport, priceColumns, toCells, type ImportPlan, type ProductLike } from './plan.js';

type Format = 'csv' | 'xlsx';
const TIMEOUT = { timeoutMs: 120_000 };

interface RunRow {
  id: string; format: string; fileName: string | null; sourceSha256: string; status: 'PREVIEWED' | 'APPLIED' | 'DISCARDED'; summary: Prisma.JsonValue;
  createdAt: Date; appliedAt: Date | null; version: number;
}
const runDto = (r: RunRow) => ({
  id: r.id, kind: 'CATALOG_PRODUCTS' as const, format: r.format as Format, fileName: r.fileName, sourceSha256: r.sourceSha256, status: r.status,
  summary: r.summary as never, createdAt: r.createdAt.toISOString(), appliedAt: r.appliedAt?.toISOString() ?? null, version: r.version,
});

function summaryOf(plan: ImportPlan) {
  const count = (a: string) => plan.rows.filter((r) => r.action === a).length;
  return {
    rows: plan.rows.length, create: count('CREATE'), update: count('UPDATE'), unchanged: count('UNCHANGED'), error: count('ERROR'),
    newCategories: plan.newCategories, priceTotals: plan.priceTotals, fileErrors: plan.fileErrors,
  };
}

/**
 * Artikel-Import und -Export (GEN-008, CAT-019, MIG-001 generisch, MIG-007, MIG-008).
 * Ablauf: Datei hochladen → Vorschau mit Fehlerprotokoll und Abgleichbericht → Übernahme (alles
 * oder nichts) oder Verwerfen. Die Übernahme plant mit dem aktuellen Katalog neu; weicht das
 * Ergebnis von der Vorschau ab, wird abgelehnt (IMPORT_STALE).
 */
@Injectable()
export class CatalogImportService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(PriceListsService) private readonly priceLists: PriceListsService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  private async parse(format: Format, content: Buffer): Promise<ParsedFile> {
    try {
      return await parseImportFile(format, content);
    } catch (e) {
      if (e instanceof ImportFileError) throw new ApiError(400, 'IMPORT_FILE_INVALID', [{ path: 'file', code: e.code }]);
      throw e;
    }
  }

  private async plan(tx: Tx, ctx: RequestContext, file: ParsedFile) {
    const refs = await loadRefs(tx);
    const skus = file.rows.map((r) => r.cells.sku ?? '').filter(Boolean);
    const barcodes = file.rows.map((r) => r.cells.barcode ?? '').filter((b) => b && b !== '-');
    const existing = (await this.products.findBySkusTx(tx, skus)) as Map<string, ProductLike>;
    const barcodeRows = barcodes.length ? await tx.product.findMany({ where: { barcode: { in: barcodes } }, select: { barcode: true, sku: true } }) : [];
    const variantRows = skus.length ? await tx.productVariant.findMany({ where: { sku: { in: skus } }, select: { sku: true } }) : [];
    const plan = planImport(
      file,
      refs,
      existing,
      { barcodeOwner: new Map(barcodeRows.map((b) => [b.barcode!, b.sku])), variantSkus: new Set(variantRows.map((v) => v.sku)) },
      { canEditPrices: ctx.permissions?.has('price.edit') ?? false },
    );
    return { plan, refs };
  }

  private sourceKey = (tenantId: string, id: string, format: Format) => `${tenantId}/imports/${id}.${format}`;

  async preview(ctx: RequestContext, tenantId: string, q: { format: Format; name?: string }, content: Buffer) {
    const file = await this.parse(q.format, content);
    const id = uuidv7();
    const sourceSha256 = createHash('sha256').update(content).digest('hex');
    // Quelldatei aufbewahren: Grundlage der Übernahme und Nachweis (MIG-007)
    await this.storage.put(this.sourceKey(tenantId, id, q.format), content, 'application/octet-stream');
    const actor = actorId(ctx);
    return this.db.tenant(
      tenantId,
      async (tx) => {
        const { plan } = await this.plan(tx, ctx, file);
        const summary = summaryOf(plan);
        const run = await tx.importRun.create({
          data: { id, tenantId, kind: 'CATALOG_PRODUCTS', format: q.format, fileName: q.name ?? null, sourceSha256, rowCount: plan.rows.length, status: 'PREVIEWED', summary, planHash: plan.hash, createdBy: actor, updatedBy: actor },
        });
        if (plan.rows.length) {
          await tx.importRow.createMany({
            data: plan.rows.map((r) => ({ tenantId, runId: id, rowNumber: r.rowNumber, key: r.key, action: r.action, errors: r.errors, changes: (r.changes ?? undefined) as Prisma.InputJsonValue | undefined })),
          });
        }
        await this.audit.fromContext(tx, ctx, tenantId, { action: 'catalog.import.previewed', resourceType: 'import_run', resourceId: id, after: { fileName: q.name ?? null, sourceSha256, summary } });
        return { ...runDto(run), rows: plan.rows.map((r) => ({ rowNumber: r.rowNumber, key: r.key, action: r.action, errors: r.errors, changes: r.changes })) };
      },
      TIMEOUT,
    );
  }

  async apply(ctx: RequestContext, tenantId: string, id: string, input: { version: number }) {
    const run = await this.db.tenant(tenantId, (tx) => tx.importRun.findUnique({ where: { id } }));
    if (!run) throw notFound();
    if (run.status !== 'PREVIEWED') throw new ApiError(409, 'IMPORT_NOT_PENDING');
    assertVersion(run.version, input.version);
    const content = await this.storage.get(this.sourceKey(tenantId, id, run.format as Format));
    if (!content) throw new ApiError(409, 'IMPORT_STALE');
    const file = await this.parse(run.format as Format, Buffer.from(content));
    const reason = `import:${id}`;
    const actor = actorId(ctx);
    return mapUnique(
      () =>
        this.db.tenant(
          tenantId,
          async (tx) => {
            // Sperre auf den Lauf: zwei gleichzeitige Übernahmen desselben Laufs sind ausgeschlossen
            const locked = await tx.importRun.updateMany({ where: { id, version: input.version, status: 'PREVIEWED' }, data: { version: { increment: 1 }, updatedBy: actor } });
            if (locked.count !== 1) throw conflict();
            const { plan, refs } = await this.plan(tx, ctx, file);
            if (plan.fileErrors.length || plan.rows.some((r) => r.action === 'ERROR')) throw new ApiError(409, 'IMPORT_HAS_ERRORS');
            if (plan.hash !== run.planHash) throw new ApiError(409, 'IMPORT_STALE');

            // 1. Neue Kategorien (Eltern zuerst)
            const pathIds = new Map<string, string>();
            for (const [cid, c] of refs.categories) if (!c.archived) pathIds.set(categoryPath(refs, cid).toLowerCase(), cid);
            for (const path of plan.newCategories) {
              const segs = path.split(' > ');
              let parentId: string | null = null;
              for (let i = 0; i < segs.length; i++) {
                const key = segs.slice(0, i + 1).join(' > ').toLowerCase();
                let cid: string | undefined = pathIds.get(key);
                if (!cid) {
                  const name = { fr: segs[i]!, de: segs[i]!, en: segs[i]! };
                  const created: { id: string } = await tx.category.create({ data: { tenantId, name, parentId, createdBy: actor, updatedBy: actor }, select: { id: true } });
                  const newId: string = created.id;
                  pathIds.set(key, newId);
                  await this.audit.fromContext(tx, ctx, tenantId, { action: 'category.created', resourceType: 'category', resourceId: newId, after: { name, parentId }, reason });
                  cid = newId;
                }
                parentId = cid;
              }
            }
            const resolveCategory = (fields: Record<string, unknown>, path: string | null) =>
              fields.categoryId === NEW_CATEGORY ? { ...fields, categoryId: pathIds.get((path ?? '').toLowerCase())! } : fields;

            // 2. Artikel anlegen/ändern – gleiche Prüfungen und Audit wie über das Backoffice
            const idBySku = new Map<string, string>();
            for (const r of plan.rows) {
              if (r.action === 'CREATE' && r.product) {
                const p = await this.products.createTx(tx, ctx, tenantId, resolveCategory(r.product.fields, r.newCategoryPath) as never, reason);
                idBySku.set(r.key!, p.id);
              } else if (r.action === 'UPDATE' && r.product?.productId) {
                await this.products.updateTx(tx, ctx, tenantId, r.product.productId, { version: r.product.version!, ...resolveCategory(r.product.fields, r.newCategoryPath) } as never, reason);
                idBySku.set(r.key!, r.product.productId);
              } else if (r.action === 'UPDATE') {
                const p = await tx.product.findFirstOrThrow({ where: { sku: r.key! }, select: { id: true } });
                idBySku.set(r.key!, p.id);
              }
            }

            // 3. Preise je Liste ersetzen (Audit price.changed mit Differenz)
            const byList = new Map<string, { productId: string; cents: number | null }[]>();
            for (const r of plan.rows) for (const p of r.prices) (byList.get(p.listId) ?? byList.set(p.listId, []).get(p.listId)!).push({ productId: idBySku.get(r.key!)!, cents: p.cents });
            for (const [listId, changes] of byList) {
              const list = await tx.priceList.findUniqueOrThrow({ where: { id: listId }, select: { version: true, items: { select: { productId: true, variantId: true, priceCents: true } } } });
              const touched = new Set(changes.map((c) => c.productId));
              const items = [
                ...list.items.filter((i) => i.variantId !== null || !touched.has(i.productId)),
                ...changes.filter((c) => c.cents !== null).map((c) => ({ productId: c.productId, variantId: null, priceCents: c.cents! })),
              ];
              await this.priceLists.putItemsTx(tx, ctx, tenantId, listId, { version: list.version, items }, reason);
            }

            const done = await tx.importRun.update({ where: { id }, data: { status: 'APPLIED', appliedAt: new Date(), appliedBy: actor, updatedBy: actor } });
            await this.audit.fromContext(tx, ctx, tenantId, { action: 'catalog.import.applied', resourceType: 'import_run', resourceId: id, after: { summary: summaryOf(plan) } });
            return this.detailTx(tx, done);
          },
          TIMEOUT,
        ),
      { barcode: 'CATALOG_BARCODE_TAKEN', sku: 'CATALOG_SKU_TAKEN' },
    );
  }

  discard(ctx: RequestContext, tenantId: string, id: string, input: { version: number }) {
    return this.db.tenant(tenantId, async (tx) => {
      const run = await tx.importRun.findUnique({ where: { id } });
      if (!run) throw notFound();
      if (run.status !== 'PREVIEWED') throw new ApiError(409, 'IMPORT_NOT_PENDING');
      assertVersion(run.version, input.version);
      const r = await tx.importRun.updateMany({ where: { id, version: input.version }, data: { status: 'DISCARDED', version: { increment: 1 }, updatedBy: actorId(ctx) } });
      if (r.count !== 1) throw conflict();
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'catalog.import.discarded', resourceType: 'import_run', resourceId: id, after: null });
      return this.detailTx(tx, await tx.importRun.findUniqueOrThrow({ where: { id } }));
    });
  }

  private async detailTx(tx: Tx, run: RunRow, action?: string) {
    const rows = await tx.importRow.findMany({ where: { runId: run.id, ...(action ? { action: action as never } : {}) }, orderBy: { rowNumber: 'asc' } });
    return {
      ...runDto(run),
      rows: rows.map((r) => ({ rowNumber: r.rowNumber, key: r.key, action: r.action, errors: r.errors as never, changes: (r.changes ?? null) as never })),
    };
  }

  get(tenantId: string, id: string, q: { action?: string }) {
    return this.db.tenant(tenantId, async (tx) => {
      const run = await tx.importRun.findUnique({ where: { id } });
      if (!run) throw notFound();
      return this.detailTx(tx, run, q.action);
    });
  }

  list(tenantId: string) {
    return this.db.tenant(tenantId, async (tx) => ({ items: (await tx.importRun.findMany({ orderBy: { createdAt: 'desc' }, take: 50 })).map(runDto) }));
  }

  /** Export im gleichen Format wie der Import (ohne Menüs und Varianten, siehe Benutzerhandbuch). */
  async export(ctx: RequestContext, tenantId: string, format: Format) {
    return this.db.tenant(tenantId, async (tx) => {
      const refs = await loadRefs(tx);
      const items = (await this.products.allTx(tx)).filter((p) => p.type !== 'MENU') as ProductLike[];
      const header = [...BASE_COLUMNS, ...priceColumns(refs)];
      const rows = items.map((p) => {
        const c = toCells(refs, p);
        return header.map((h) => c[h] ?? '');
      });
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'catalog.exported', resourceType: 'tenant', resourceId: tenantId, after: { format, products: rows.length } });
      return { data: await writeExportFile(format, header, rows), count: rows.length };
    }, TIMEOUT);
  }
}
