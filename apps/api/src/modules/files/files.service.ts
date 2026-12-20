import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { FileScanner, ObjectStorage } from '@boho/integrations';
import { uuidv7 } from '@boho/domain';
import { ApiError, conflict, notFound } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { FILE_SCANNER, OBJECT_STORAGE } from '../../infra/tokens.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { actorId, archiveData, assertVersion } from '../catalog/util.js';
import { MAX_IMAGE_BYTES } from '@boho/validation';
import { EXTENSION, sniffImage, type ImageType } from './sniff.js';

type Purpose = 'PRODUCT_IMAGE' | 'LOGO';
/** Recht je Zweck: Artikelbilder pflegt, wer Artikel pflegt; Logos sind Einstellungen. */
const PURPOSE_PERMISSION = { PRODUCT_IMAGE: 'product.edit', LOGO: 'settings.edit' } as const;

interface FileRow { id: string; purpose: Purpose; mimeType: string; sizeBytes: number; sha256: string; originalName: string | null; createdAt: Date; archivedAt: Date | null; version: number }
const fileDto = (f: FileRow) => ({
  id: f.id, purpose: f.purpose, mimeType: f.mimeType as ImageType, sizeBytes: f.sizeBytes, sha256: f.sha256, originalName: f.originalName,
  createdAt: f.createdAt.toISOString(), archived: f.archivedAt !== null, version: f.version,
});

/** Datei-Uploads (SEC-011): Inhaltsprüfung, Größenlimit, Virenscan vor Freigabe, Objektspeicher. */
@Injectable()
export class FilesService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(FILE_SCANNER) private readonly scanner: FileScanner,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  private assertPurpose(ctx: RequestContext, purpose: Purpose) {
    if (!ctx.permissions?.has(PURPOSE_PERMISSION[purpose])) throw new ApiError(403, 'FORBIDDEN');
  }

  async upload(ctx: RequestContext, tenantId: string, query: { purpose: Purpose; name?: string }, content: Buffer) {
    this.assertPurpose(ctx, query.purpose);
    if (content.length > MAX_IMAGE_BYTES) throw new ApiError(413, 'VALIDATION_FAILED', [{ path: 'body', code: 'too_big' }]);
    const mimeType = sniffImage(content);
    if (!mimeType) throw new ApiError(415, 'FILE_TYPE_NOT_ALLOWED');
    const sha256 = createHash('sha256').update(content).digest('hex');
    const actor = actorId(ctx);
    const originalName = query.name ?? null;

    // Wiederholter Upload derselben Datei (z. B. nach Netzwerkfehler) liefert den vorhandenen Datensatz
    const existing = await this.db.tenant(tenantId, (tx) =>
      tx.storedFile.findFirst({ where: { sha256, purpose: query.purpose, status: 'CLEAN', archivedAt: null }, orderBy: { createdAt: 'asc' } }),
    );
    if (existing) return fileDto(existing);

    let result: { clean: boolean; signature?: string };
    try {
      result = await this.scanner.scan(content, originalName ?? 'upload');
    } catch {
      // Ohne Prüfung keine Freigabe (SEC-011); kein Inhalt wird gespeichert
      throw new ApiError(503, 'FILE_SCAN_UNAVAILABLE');
    }
    const id = uuidv7();
    if (!result.clean) {
      await this.db.tenant(tenantId, async (tx) => {
        await tx.storedFile.create({
          data: { id, tenantId, purpose: query.purpose, status: 'REJECTED', mimeType, sizeBytes: content.length, sha256, storageKey: null, scanEngine: this.scanner.engine, scanSignature: result.signature ?? null, originalName, createdBy: actor, updatedBy: actor },
        });
        await this.audit.fromContext(tx, ctx, tenantId, { action: 'file.rejected', resourceType: 'file', resourceId: id, after: { purpose: query.purpose, sha256, signature: result.signature ?? null, engine: this.scanner.engine } });
      });
      throw new ApiError(422, 'FILE_REJECTED');
    }
    const storageKey = `${tenantId}/${id}.${EXTENSION[mimeType]}`;
    await this.storage.put(storageKey, content, mimeType);
    return this.db.tenant(tenantId, async (tx) => {
      const f = await tx.storedFile.create({
        data: { id, tenantId, purpose: query.purpose, status: 'CLEAN', mimeType, sizeBytes: content.length, sha256, storageKey, scanEngine: this.scanner.engine, originalName, createdBy: actor, updatedBy: actor },
      });
      const after = fileDto(f);
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'file.uploaded', resourceType: 'file', resourceId: id, after: { ...after, engine: this.scanner.engine } });
      return after;
    });
  }

  get(tenantId: string, id: string) {
    return this.db.tenant(tenantId, async (tx) => {
      const f = await tx.storedFile.findUnique({ where: { id } });
      if (!f || f.status !== 'CLEAN') throw notFound();
      return fileDto(f);
    });
  }

  /** Inhalt nur freigegebener, nicht archivierter Dateien. */
  async content(tenantId: string, id: string) {
    const f = await this.db.tenant(tenantId, (tx) => tx.storedFile.findUnique({ where: { id } }));
    if (!f || f.status !== 'CLEAN' || f.archivedAt || !f.storageKey) throw notFound();
    const data = await this.storage.get(f.storageKey);
    if (!data) throw notFound();
    return { data, mimeType: f.mimeType as ImageType, fileName: `${f.id}.${EXTENSION[f.mimeType as ImageType]}`, sha256: f.sha256 };
  }

  update(ctx: RequestContext, tenantId: string, id: string, input: { version: number; archived: boolean }) {
    return this.db.tenant(tenantId, async (tx) => {
      const f = await tx.storedFile.findUnique({ where: { id } });
      if (!f || f.status !== 'CLEAN') throw notFound();
      this.assertPurpose(ctx, f.purpose);
      assertVersion(f.version, input.version);
      if (input.archived && (await tx.product.count({ where: { imageFileId: id, archivedAt: null } })) > 0) throw new ApiError(409, 'FILE_IN_USE');
      const r = await tx.storedFile.updateMany({ where: { id, version: input.version }, data: { ...archiveData(input.archived), updatedBy: actorId(ctx), version: { increment: 1 } } });
      if (r.count !== 1) throw conflict();
      const after = fileDto(await tx.storedFile.findUniqueOrThrow({ where: { id } }));
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'file.updated', resourceType: 'file', resourceId: id, before: fileDto(f), after });
      return after;
    });
  }
}
