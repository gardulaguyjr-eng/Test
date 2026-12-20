import { Controller, Inject, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';
import type { PermissionKey } from '@boho/permissions';
import { ALLOWED_IMAGE_TYPES, MAX_IMAGE_BYTES, fileDtoSchema, idParamsSchema, updateFileRequestSchema, uploadFileQuerySchema } from '@boho/validation';
import { tenantOf, type RequestContext } from '../../common/context.js';
import { Body, Ctx, Params, Query } from '../../common/decorators.js';
import { Endpoint } from '../../common/endpoint.js';
import { FilesService } from './files.service.js';

type Id = z.infer<typeof idParamsSchema>;
/** Hochladen/Ändern: Recht je Zweck wird im Service geprüft (Artikelbild: product.edit, Logo: settings.edit). */
const WRITE: PermissionKey[] = ['product.edit', 'settings.edit'];
const READ: PermissionKey[] = ['product.edit', 'price.edit', 'settings.edit', 'product.soldout.toggle'];
const T = ['files'];

@Controller()
export class FilesController {
  constructor(@Inject(FilesService) private readonly files: FilesService) {}

  @Endpoint({
    method: 'post', path: '/files', auth: ['user'], permission: WRITE, query: uploadFileQuerySchema, rawBody: { maxBytes: MAX_IMAGE_BYTES }, response: fileDtoSchema,
    summary: 'Bild hochladen (PNG/JPEG/WebP, Inhaltsprüfung, Virenscan vor Freigabe)', tags: T, requirements: ['SEC-011', 'AUD-004'],
    rateLimits: [{ by: 'principal', limit: 60, windowSeconds: 600 }],
  })
  upload(@Ctx() ctx: RequestContext, @Query() q: z.infer<typeof uploadFileQuerySchema>, @Body() body: Buffer) {
    return this.files.upload(ctx, tenantOf(ctx.principal), q, body);
  }

  @Endpoint({ method: 'get', path: '/files/:id', auth: ['user'], permission: READ, params: idParamsSchema, response: fileDtoSchema, summary: 'Metadaten einer freigegebenen Datei', tags: T, requirements: ['SEC-011'] })
  get(@Ctx() ctx: RequestContext, @Params() p: Id) {
    return this.files.get(tenantOf(ctx.principal), p.id);
  }

  @Endpoint({
    method: 'get', path: '/files/:id/content', auth: ['user', 'device', 'employee'], params: idParamsSchema, response: null, fileResponse: { contentTypes: [...ALLOWED_IMAGE_TYPES] },
    summary: 'Inhalt einer freigegebenen Datei (als Anhang, nie ausführbar)', tags: T, requirements: ['SEC-011'],
  })
  async content(@Ctx() ctx: RequestContext, @Params() p: Id, @Res() res: Response) {
    const f = await this.files.content(tenantOf(ctx.principal), p.id);
    res.status(200);
    res.setHeader('Content-Type', f.mimeType);
    res.setHeader('Content-Length', String(f.data.length));
    // nie im Browser als Dokument öffnen; Bilder dürfen trotzdem in <img> angezeigt werden (SEC-011)
    res.setHeader('Content-Disposition', `attachment; filename="${f.fileName}"`);
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Inhalt ist unveränderlich (neuer Upload = neue ID); nur im Browser des Benutzers zwischenspeichern
    res.setHeader('Cache-Control', 'private, max-age=3600, immutable');
    res.setHeader('ETag', `"${f.sha256}"`);
    res.end(Buffer.from(f.data));
  }

  @Endpoint({ method: 'patch', path: '/files/:id', auth: ['user'], permission: WRITE, params: idParamsSchema, body: updateFileRequestSchema, response: fileDtoSchema, summary: 'Datei archivieren oder reaktivieren (nicht, solange ein Artikel sie nutzt)', tags: T, requirements: ['SEC-011', 'DB-011', 'AUD-004'] })
  update(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: z.infer<typeof updateFileRequestSchema>) {
    return this.files.update(ctx, tenantOf(ctx.principal), p.id, body);
  }
}
