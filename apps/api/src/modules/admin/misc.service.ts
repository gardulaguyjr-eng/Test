import { Injectable, Inject } from '@nestjs/common';
import { auditChainKey, Prisma, provisionTenant, verifyAuditChain } from '@boho/database';
import { checkPasswordPolicy, hashSecret } from '@boho/auth';
import { SETTING_DEFINITIONS, isSettingKey, type SettingKey } from '@boho/validation';
import { ApiError } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** Standorte (TEN-003). */
@Injectable()
export class LocationsService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService, @Inject(AuditService) private readonly audit: AuditService) {}

  private dto(l: { id: string; name: string; timezone: string; businessDayCutoff: string; version: number }) {
    return { id: l.id, name: l.name, timezone: l.timezone, businessDayCutoff: l.businessDayCutoff, version: l.version };
  }

  async list(tenantId: string) {
    const rows = await this.db.tenant(tenantId, (tx) => tx.location.findMany({ where: { archivedAt: null }, orderBy: { name: 'asc' } }));
    return { items: rows.map((l) => this.dto(l)) };
  }

  async create(ctx: RequestContext, tenantId: string, input: { name: string; timezone: string; businessDayCutoff: string }) {
    const actor = ctx.principal?.type === 'user' ? ctx.principal.userId : null;
    return this.db.tenant(tenantId, async (tx) => {
      const l = await tx.location.create({ data: { tenantId, ...input, createdBy: actor, updatedBy: actor } });
      await this.audit.fromContext(tx, ctx, tenantId, { action: 'location.created', resourceType: 'location', resourceId: l.id, after: this.dto(l) });
      return this.dto(l);
    });
  }
}

/** Audit-Auswertung (Grundstruktur, AUD-001/003; volle Auswertung AUD-005 in Phase 3). */
@Injectable()
export class AuditQueryService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  async list(tenantId: string, q: { action?: string; resourceType?: string; resourceId?: string; actorUserId?: string; from?: string; to?: string; limit: number; beforeSeq?: number }) {
    const rows = await this.db.tenant(tenantId, (tx) =>
      tx.auditLog.findMany({
        where: {
          chain: auditChainKey(tenantId),
          ...(q.action ? { action: q.action } : {}),
          ...(q.resourceType ? { resourceType: q.resourceType } : {}),
          ...(q.resourceId ? { resourceId: q.resourceId } : {}),
          ...(q.actorUserId ? { actorUserId: q.actorUserId } : {}),
          ...(q.from || q.to ? { occurredAt: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) } } : {}),
          ...(q.beforeSeq ? { seq: { lt: BigInt(q.beforeSeq) } } : {}),
        },
        orderBy: { seq: 'desc' },
        take: q.limit,
      }),
    );
    return {
      items: rows.map((r) => ({
        id: r.id, seq: Number(r.seq), occurredAt: r.occurredAt.toISOString(), action: r.action, resourceType: r.resourceType,
        resourceId: r.resourceId, actorUserId: r.actorUserId, actorEmployeeId: r.actorEmployeeId, approvedByEmployeeId: r.approvedByEmployeeId,
        deviceId: r.deviceId, locationId: r.locationId, before: r.before, after: r.after, reason: r.reason, ip: r.ip,
        correlationId: r.correlationId, source: r.source, hash: r.hash,
      })),
    };
  }

  verify(tenantId: string) {
    return this.db.tenant(tenantId, (tx) => verifyAuditChain(tx, auditChainKey(tenantId)));
  }
}

/** Versionierte Einstellungen (GEN-004): neue Version statt Überschreiben. */
@Injectable()
export class SettingsService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService, @Inject(AuditService) private readonly audit: AuditService) {}

  private async effective(tx: Prisma.TransactionClient, key: SettingKey, locationId: string | null, at = new Date()) {
    const def = SETTING_DEFINITIONS[key];
    const scopes = def.scope === 'location' && locationId ? [locationId, null] : [null];
    for (const loc of scopes) {
      const row = await tx.setting.findFirst({ where: { key, locationId: loc, validFrom: { lte: at } }, orderBy: [{ validFrom: 'desc' }, { createdAt: 'desc' }] });
      if (row) return { key, locationId: row.locationId, value: row.value as unknown, validFrom: row.validFrom.toISOString(), isDefault: false };
    }
    return { key, locationId: null, value: def.default as unknown, validFrom: new Date(0).toISOString(), isDefault: true };
  }

  async list(tenantId: string, locationId: string | null) {
    return this.db.tenant(tenantId, async (tx) => ({
      items: await Promise.all((Object.keys(SETTING_DEFINITIONS) as SettingKey[]).map((k) => this.effective(tx, k, locationId))),
    }));
  }

  async put(ctx: RequestContext, tenantId: string, key: string, input: { value: unknown; locationId: string | null; validFrom?: string }) {
    if (!isSettingKey(key)) throw new ApiError(404, 'SETTING_UNKNOWN_KEY');
    const def = SETTING_DEFINITIONS[key];
    const parsed = def.schema.safeParse(input.value);
    if (!parsed.success) throw new ApiError(400, 'SETTING_INVALID_VALUE', parsed.error.issues.map((i) => ({ path: i.path.join('.'), code: i.code })));
    if (def.scope === 'tenant' && input.locationId) throw new ApiError(400, 'SETTING_INVALID_VALUE', [{ path: 'locationId', code: 'tenant_scope' }]);
    const validFrom = input.validFrom ? new Date(input.validFrom) : new Date();
    return this.db.tenant(tenantId, async (tx) => {
      if (input.locationId && !(await tx.location.findFirst({ where: { id: input.locationId } }))) throw new ApiError(400, 'LOCATION_NOT_FOUND');
      const before = await this.effective(tx, key, input.locationId);
      await tx.setting.create({
        data: { tenantId, locationId: input.locationId, key, value: parsed.data as Prisma.InputJsonValue, validFrom, createdBy: ctx.principal?.type === 'user' ? ctx.principal.userId : null },
      });
      await this.audit.fromContext(tx, ctx, tenantId, {
        action: 'settings.changed', resourceType: 'setting', resourceId: key,
        before: { value: before.value, isDefault: before.isDefault }, after: { value: parsed.data, locationId: input.locationId, validFrom: validFrom.toISOString() },
      });
      return { key, locationId: input.locationId, value: parsed.data as unknown, validFrom: validFrom.toISOString(), isDefault: false };
    });
  }
}

/** Plattformverwaltung (TEN-005): nur SUPER_ADMIN, ohne Zugriff auf Gäste-/Finanzdaten (PERM-002). */
@Injectable()
export class PlatformService {
  constructor(@Inject(DatabaseService) private readonly db: DatabaseService, @Inject(AuditService) private readonly audit: AuditService) {}

  private dto(t: { id: string; slug: string; name: string; status: 'ACTIVE' | 'SUSPENDED'; defaultLocale: string; createdAt: Date }) {
    return { id: t.id, slug: t.slug, name: t.name, status: t.status, defaultLocale: t.defaultLocale as 'fr' | 'de' | 'en' | 'lb', createdAt: iso(t.createdAt)! };
  }

  async list() {
    const rows = await this.db.system.tenant.findMany({ orderBy: { createdAt: 'asc' } });
    return { items: rows.map((t) => this.dto(t)) };
  }

  async create(ctx: RequestContext, input: {
    slug: string; name: string; legalName?: string; defaultLocale: string;
    location: { name: string; timezone: string; businessDayCutoff: string };
    owner: { email: string; initialPassword: string };
  }) {
    const actorUserId = ctx.principal?.type === 'platform' ? ctx.principal.userId : null;
    const existingOwner = await this.db.system.user.findUnique({ where: { email: input.owner.email } });
    let passwordHash: string | null = null;
    if (!existingOwner) {
      const v = checkPasswordPolicy(input.owner.initialPassword, { email: input.owner.email });
      if (v.length > 0) throw new ApiError(400, 'AUTH_PASSWORD_POLICY', { violations: v });
      passwordHash = await hashSecret(input.owner.initialPassword);
    }
    try {
      return await this.db.system.$transaction(async (tx) => {
        const owner = existingOwner ?? (await tx.user.create({ data: { email: input.owner.email, passwordHash: passwordHash!, createdBy: actorUserId } }));
        const p = await provisionTenant(tx, {
          slug: input.slug, name: input.name, legalName: input.legalName ?? null, defaultLocale: input.defaultLocale,
          location: input.location, ownerUserId: owner.id, actorUserId,
        });
        const base = { ip: ctx.ipTruncated, correlationId: ctx.correlationId, actorUserId };
        await this.audit.write(tx, { ...base, tenantId: null, action: 'tenant.created', resourceType: 'tenant', resourceId: p.tenantId, after: { slug: input.slug, name: input.name, ownerUserId: owner.id } });
        await this.audit.write(tx, { ...base, tenantId: p.tenantId, action: 'tenant.created', resourceType: 'tenant', resourceId: p.tenantId, after: { slug: input.slug, name: input.name, ownerUserId: owner.id } });
        const t = await tx.tenant.findUniqueOrThrow({ where: { id: p.tenantId } });
        return this.dto(t);
      }, { timeout: 30_000 });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new ApiError(409, 'TENANT_SLUG_TAKEN');
      throw e;
    }
  }
}
