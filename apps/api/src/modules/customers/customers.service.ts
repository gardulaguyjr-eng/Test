import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@boho/database';
import type { BusinessCustomerDto } from '@boho/validation';
import { notFound } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { actorId, archiveData, assertVersion } from '../catalog/util.js';

type Row = {
  id: string; name: string; addressLines: string[]; vatNumber: string | null; extra: Prisma.JsonValue; email: string | null; locale: string | null;
  note: string | null; archivedAt: Date | null; version: number; updatedAt: Date;
};
interface Fields { name: string; addressLines: string[]; vatNumber: string | null; extra: Record<string, string>; email: string | null; locale: 'fr' | 'de' | 'en' | null; note: string | null }

const extraOf = (v: Prisma.JsonValue): Record<string, string> =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string')) : {};
const dto = (r: Row): BusinessCustomerDto => ({
  id: r.id, name: r.name, addressLines: r.addressLines, vatNumber: r.vatNumber, extra: extraOf(r.extra), email: r.email,
  locale: r.locale === 'fr' || r.locale === 'de' || r.locale === 'en' ? r.locale : null, note: r.note, archived: r.archivedAt !== null, version: r.version, updatedAt: r.updatedAt.toISOString(),
});
/** Audit ohne E-Mail und Notiz im Klartext (Datenminimierung, PRIV-*): nur, ob sie gesetzt sind */
const auditView = (r: Row) => ({ name: r.name, addressLines: r.addressLines, vatNumber: r.vatNumber, extra: extraOf(r.extra), locale: r.locale, hasEmail: r.email !== null, hasNote: r.note !== null, archived: r.archivedAt !== null });

/**
 * Firmenkunden (GST-008, INV-007). Stammdaten für Firmenrechnungen: der Beleg übernimmt die Angaben als
 * Snapshot; Änderungen hier ändern keinen ausgestellten Beleg. Archivieren statt Löschen.
 */
@Injectable()
export class CustomersService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  list(tenantId: string, q: { q?: string; archived: boolean; limit: number }) {
    return this.db.tenant(tenantId, async (tx) => {
      const term = q.q?.trim();
      const rows = await tx.businessCustomer.findMany({
        where: {
          archivedAt: q.archived ? { not: null } : null,
          ...(term ? { OR: [{ name: { contains: term, mode: 'insensitive' as const } }, { vatNumber: { contains: term.replace(/[\s.]/g, '').toUpperCase() } }] } : {}),
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: q.limit,
      });
      return { items: rows.map(dto) };
    });
  }

  get(tenantId: string, id: string) {
    return this.db.tenant(tenantId, async (tx) => {
      const r = await tx.businessCustomer.findUnique({ where: { id } });
      if (!r) throw notFound();
      return dto(r);
    });
  }

  create(ctx: RequestContext, tenantId: string, input: Fields) {
    const actor = actorId(ctx);
    return this.db.tenant(tenantId, async (tx) => {
      const r = await tx.businessCustomer.create({ data: { tenantId, ...input, createdBy: actor, updatedBy: actor } });
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'business_customer.created', resourceType: 'business_customer', resourceId: r.id, after: auditView(r) });
      return dto(r);
    });
  }

  update(ctx: RequestContext, tenantId: string, id: string, input: Partial<Fields> & { version: number; archived?: boolean }) {
    const actor = actorId(ctx);
    return this.db.tenant(tenantId, async (tx) => {
      const cur = await tx.businessCustomer.findUnique({ where: { id } });
      if (!cur) throw notFound();
      assertVersion(cur.version, input.version);
      const { version: _v, archived, ...fields } = input;
      const data = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
      const r = await tx.businessCustomer.update({ where: { id }, data: { ...data, ...archiveData(archived), updatedBy: actor, version: { increment: 1 } } });
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'business_customer.updated', resourceType: 'business_customer', resourceId: id, before: auditView(cur), after: auditView(r) });
      return dto(r);
    });
  }
}
