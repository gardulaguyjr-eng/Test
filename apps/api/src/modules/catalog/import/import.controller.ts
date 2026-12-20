import { Controller, Inject, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';
import type { PermissionKey } from '@boho/permissions';
import {
  MAX_IMPORT_BYTES,
  applyImportRequestSchema,
  createImportQuerySchema,
  discardImportRequestSchema,
  exportQuerySchema,
  idParamsSchema,
  importRowsQuerySchema,
  importRunDetailSchema,
  importRunListSchema,
} from '@boho/validation';
import { tenantOf, type RequestContext } from '../../../common/context.js';
import { Body, Ctx, Params, Query } from '../../../common/decorators.js';
import { Endpoint } from '../../../common/endpoint.js';
import { CatalogImportService } from './import.service.js';

type Id = z.infer<typeof idParamsSchema>;
const T = ['catalog-import'];
const EXPORT: PermissionKey[] = ['product.edit', 'price.edit'];
const CONTENT_TYPES = { csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } as const;

@Controller()
export class CatalogImportController {
  constructor(@Inject(CatalogImportService) private readonly imports: CatalogImportService) {}

  @Endpoint({
    method: 'post', path: '/catalog/imports', auth: ['user'], permission: 'product.edit', query: createImportQuerySchema, rawBody: { maxBytes: MAX_IMPORT_BYTES }, response: importRunDetailSchema,
    summary: 'Artikel-Import hochladen: Vorschau mit Fehlerprotokoll und Abgleichbericht (noch keine Änderung)', tags: T, requirements: ['GEN-008', 'CAT-019', 'MIG-001', 'MIG-007', 'SEC-011'],
    rateLimits: [{ by: 'principal', limit: 20, windowSeconds: 600 }],
  })
  preview(@Ctx() ctx: RequestContext, @Query() q: z.infer<typeof createImportQuerySchema>, @Body() body: Buffer) {
    return this.imports.preview(ctx, tenantOf(ctx.principal), q, body);
  }

  @Endpoint({ method: 'get', path: '/catalog/imports', auth: ['user'], permission: 'product.edit', response: importRunListSchema, summary: 'Letzte Importläufe mit Abgleichbericht', tags: T, requirements: ['GEN-008', 'MIG-007'] })
  list(@Ctx() ctx: RequestContext) {
    return this.imports.list(tenantOf(ctx.principal));
  }

  @Endpoint({ method: 'get', path: '/catalog/imports/:id', auth: ['user'], permission: 'product.edit', params: idParamsSchema, query: importRowsQuerySchema, response: importRunDetailSchema, summary: 'Importlauf mit Zeilen (Aktion, Fehler, Änderungen)', tags: T, requirements: ['GEN-008', 'MIG-007'] })
  get(@Ctx() ctx: RequestContext, @Params() p: Id, @Query() q: z.infer<typeof importRowsQuerySchema>) {
    return this.imports.get(tenantOf(ctx.principal), p.id, q);
  }

  @Endpoint({
    method: 'post', path: '/catalog/imports/:id/apply', auth: ['user'], permission: 'product.edit', params: idParamsSchema, body: applyImportRequestSchema, response: importRunDetailSchema,
    summary: 'Import übernehmen: alles oder nichts, erneut gegen den aktuellen Katalog geprüft', tags: T, requirements: ['GEN-008', 'MIG-007', 'MIG-008', 'AUD-004', 'CAT-015'], status: 200,
  })
  apply(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: z.infer<typeof applyImportRequestSchema>) {
    return this.imports.apply(ctx, tenantOf(ctx.principal), p.id, body);
  }

  @Endpoint({ method: 'post', path: '/catalog/imports/:id/discard', auth: ['user'], permission: 'product.edit', params: idParamsSchema, body: discardImportRequestSchema, response: importRunDetailSchema, summary: 'Import verwerfen (keine Änderung am Katalog)', tags: T, requirements: ['GEN-008'], status: 200 })
  discard(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: z.infer<typeof discardImportRequestSchema>) {
    return this.imports.discard(ctx, tenantOf(ctx.principal), p.id, body);
  }

  @Endpoint({
    method: 'get', path: '/catalog/export', auth: ['user'], permission: EXPORT, query: exportQuerySchema, response: null, fileResponse: { contentTypes: Object.values(CONTENT_TYPES) },
    summary: 'Artikelstamm als CSV oder XLSX (gleiches Format wie der Import)', tags: T, requirements: ['GEN-008', 'CAT-019'],
  })
  async export(@Ctx() ctx: RequestContext, @Query() q: z.infer<typeof exportQuerySchema>, @Res() res: Response) {
    const { data } = await this.imports.export(ctx, tenantOf(ctx.principal), q.format);
    const date = new Date().toISOString().slice(0, 10);
    res.status(200);
    res.setHeader('Content-Type', CONTENT_TYPES[q.format]);
    res.setHeader('Content-Disposition', `attachment; filename="catalog-${date}.${q.format}"`);
    res.setHeader('Content-Length', String(data.length));
    res.end(data);
  }
}
