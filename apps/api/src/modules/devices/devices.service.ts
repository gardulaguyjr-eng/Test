import { Injectable, Inject } from '@nestjs/common';
import {
  checkPinPolicy,
  generatePairingCode,
  getDummyHash,
  hashSecret,
  isLocked,
  isValidDevicePublicKey,
  normalizeCode,
  registerFailure,
  sha256,
  verifyDeviceAssertion,
  verifySecret,
  DEFAULT_LOCKOUT_POLICY,
} from '@boho/auth';
import { ApiError, notFound } from '../../common/api-error.js';
import { actorOf, type RequestContext } from '../../common/context.js';
import { AuditService } from '../../infra/audit.service.js';
import { DatabaseService } from '../../infra/database.service.js';
import { PermissionService } from '../../infra/permission.service.js';
import { RedisService } from '../../infra/redis.service.js';
import { ACCESS_TTL_SECONDS, EMPLOYEE_SESSION_TTL_SECONDS, PAIRING_CODE_TTL_SECONDS, SecurityService } from '../../infra/security.service.js';

type DeviceRow = { id: string; locationId: string; type: 'POS' | 'KDS' | 'BRIDGE'; name: string; status: 'ACTIVE' | 'REVOKED'; pairedAt: Date; lastSeenAt: Date | null; revokedAt: Date | null };
const toDto = (d: DeviceRow) => ({
  id: d.id, locationId: d.locationId, type: d.type, name: d.name, status: d.status,
  pairedAt: d.pairedAt.toISOString(), lastSeenAt: d.lastSeenAt?.toISOString() ?? null, revokedAt: d.revokedAt?.toISOString() ?? null,
});

/** Gerätekopplung, Gerätetoken, Widerruf und Mitarbeiter-PIN (AUTH-011, AUTH-012, AUTH-013). */
@Injectable()
export class DevicesService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(SecurityService) private readonly security: SecurityService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(PermissionService) private readonly permissions: PermissionService,
  ) {}

  async createPairingCode(ctx: RequestContext, tenantId: string, input: { locationId: string; type: 'POS' | 'KDS' | 'BRIDGE'; name: string }) {
    const code = generatePairingCode();
    const expiresAt = new Date(Date.now() + PAIRING_CODE_TTL_SECONDS * 1000);
    await this.db.tenant(tenantId, async (tx) => {
      const loc = await tx.location.findFirst({ where: { id: input.locationId, archivedAt: null } });
      if (!loc) throw new ApiError(400, 'LOCATION_NOT_FOUND');
      const row = await tx.devicePairingCode.create({
        data: { tenantId, locationId: loc.id, type: input.type, name: input.name, codeHash: sha256(normalizeCode(code)), expiresAt, createdBy: actorOf(ctx).actorUserId },
      });
      await this.audit.fromContext(tx, ctx, tenantId, {
        action: 'device.pairing_code.created', resourceType: 'device_pairing_code', resourceId: row.id,
        after: { locationId: loc.id, type: input.type, name: input.name, expiresAt: expiresAt.toISOString() },
      });
    });
    return { code, expiresAt: expiresAt.toISOString() };
  }

  /** Öffentlich: Das Gerät legt den Code und seinen öffentlichen Ed25519-Schlüssel vor. */
  async pair(ctx: RequestContext, input: { code: string; publicKeyPem: string; appVersion?: string }) {
    if (!(await isValidDevicePublicKey(input.publicKeyPem))) throw new ApiError(400, 'DEVICE_PUBLIC_KEY_INVALID');
    const codeHash = sha256(normalizeCode(input.code));
    return this.db.system.$transaction(async (tx) => {
      const pc = await tx.devicePairingCode.findUnique({ where: { codeHash } });
      if (!pc || pc.usedAt || pc.expiresAt <= new Date()) throw new ApiError(400, 'DEVICE_PAIRING_CODE_INVALID');
      const used = await tx.devicePairingCode.updateMany({ where: { id: pc.id, usedAt: null }, data: { usedAt: new Date() } });
      if (used.count !== 1) throw new ApiError(400, 'DEVICE_PAIRING_CODE_INVALID');
      const device = await tx.device.create({
        data: {
          tenantId: pc.tenantId, locationId: pc.locationId, type: pc.type, name: pc.name,
          publicKeyPem: input.publicKeyPem, appVersion: input.appVersion ?? null, pairedBy: pc.createdBy,
        },
      });
      await this.audit.write(tx, {
        tenantId: pc.tenantId, locationId: pc.locationId, deviceId: device.id, action: 'device.paired', resourceType: 'device', resourceId: device.id,
        after: { type: device.type, name: device.name, locationId: device.locationId }, ip: ctx.ipTruncated, correlationId: ctx.correlationId,
      });
      return { deviceId: device.id, tenantId: device.tenantId, locationId: device.locationId };
    });
  }

  /** Öffentlich: Gerät weist sich mit signierter Behauptung aus und erhält ein kurzes Gerätetoken. */
  async token(input: { deviceId: string; assertion: string }) {
    const device = await this.db.system.device.findUnique({ where: { id: input.deviceId } });
    if (!device) throw new ApiError(401, 'DEVICE_ASSERTION_INVALID');
    if (device.status !== 'ACTIVE') throw new ApiError(401, 'DEVICE_REVOKED');
    let payload;
    try {
      payload = await verifyDeviceAssertion(input.assertion, device.publicKeyPem, device.id);
    } catch {
      throw new ApiError(401, 'DEVICE_ASSERTION_INVALID');
    }
    const replayKey = `assertion:${device.id}:${payload.jti ?? sha256(input.assertion)}`;
    if (!(await this.redis.claimOnce(replayKey, 180))) throw new ApiError(401, 'DEVICE_ASSERTION_INVALID');
    await this.db.system.device.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });
    const accessToken = await this.security.tokens.sign(
      { typ: 'device', sub: device.id, tid: device.tenantId, did: device.id, lid: device.locationId },
      ACCESS_TTL_SECONDS,
    );
    return { accessToken, expiresIn: ACCESS_TTL_SECONDS };
  }

  async list(tenantId: string) {
    const rows = await this.db.tenant(tenantId, (tx) => tx.device.findMany({ orderBy: { pairedAt: 'desc' } }));
    return { items: rows.map(toDto) };
  }

  /** Widerruf wirkt sofort: Gerätetoken und Mitarbeitersitzungen des Geräts werden ungültig (AUTH-012). */
  async revoke(ctx: RequestContext, tenantId: string, deviceId: string) {
    return this.db.tenant(tenantId, async (tx) => {
      const d = await tx.device.findUnique({ where: { id: deviceId } });
      if (!d) throw notFound();
      if (d.status === 'REVOKED') return toDto(d);
      const updated = await tx.device.update({
        where: { id: d.id },
        data: { status: 'REVOKED', revokedAt: new Date(), revokedBy: actorOf(ctx).actorUserId, version: { increment: 1 } },
      });
      await tx.session.updateMany({ where: { deviceId: d.id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: 'device_revoked' } });
      await this.audit.fromContext(tx, ctx, tenantId, {
        action: 'device.revoked', resourceType: 'device', resourceId: d.id, before: { status: d.status }, after: { status: 'REVOKED' },
      });
      return toDto(updated);
    });
  }

  /** PIN-Anmeldung nur auf einem gekoppelten, aktiven Gerät (AUTH-013). */
  async pinLogin(ctx: RequestContext, device: { deviceId: string; tenantId: string; locationId: string }, input: { employeeId: string; pin: string }) {
    const tenantId = device.tenantId;
    const result = await this.db.tenant(tenantId, async (tx) => {
      const emp = await tx.employee.findUnique({ where: { id: input.employeeId } });
      if (!emp || !emp.active || emp.archivedAt || !emp.pinHash) {
        await verifySecret(await getDummyHash(), input.pin);
        return { error: 'AUTH_PIN_INVALID' as const };
      }
      if (isLocked({ lockedUntil: emp.pinLockedUntil })) return { error: 'AUTH_PIN_LOCKED' as const };
      const ok = await verifySecret(emp.pinHash, input.pin);
      if (!ok) {
        const next = registerFailure({ failedCount: emp.pinFailedCount, lockCount: emp.pinLockCount, lockedUntil: emp.pinLockedUntil }, DEFAULT_LOCKOUT_POLICY);
        await tx.employee.update({ where: { id: emp.id }, data: { pinFailedCount: next.failedCount, pinLockCount: next.lockCount, pinLockedUntil: next.lockedUntil } });
        await this.audit.write(tx, {
          tenantId, locationId: device.locationId, deviceId: device.deviceId, actorEmployeeId: emp.id,
          action: next.lockedNow ? 'auth.pin.locked' : 'auth.pin.failed', resourceType: 'employee', resourceId: emp.id,
          after: { failedCount: next.failedCount, lockedUntil: next.lockedUntil?.toISOString() ?? null }, ip: ctx.ipTruncated, correlationId: ctx.correlationId,
        });
        return { error: 'AUTH_PIN_INVALID' as const };
      }
      const perms = await this.permissions.forEmployee(tx, emp.id, device.locationId);
      if (perms.keys.length === 0) return { error: 'FORBIDDEN' as const }; // keine Rolle an diesem Standort
      await tx.employee.update({ where: { id: emp.id }, data: { pinFailedCount: 0, pinLockCount: 0, pinLockedUntil: null } });
      const now = new Date();
      const s = await tx.session.create({
        data: {
          tenantId, kind: 'EMPLOYEE', employeeId: emp.id, deviceId: device.deviceId, locationId: device.locationId,
          userAgent: ctx.userAgent, ipTruncated: ctx.ipTruncated, lastUsedAt: now,
          expiresAt: new Date(now.getTime() + EMPLOYEE_SESSION_TTL_SECONDS * 1000),
        },
      });
      await this.audit.write(tx, {
        tenantId, locationId: device.locationId, deviceId: device.deviceId, actorEmployeeId: emp.id,
        action: 'auth.pin.login', resourceType: 'session', resourceId: s.id, ip: ctx.ipTruncated, correlationId: ctx.correlationId,
      });
      return { employee: emp, session: s, permissions: perms.keys };
    });
    if ('error' in result && result.error) {
      const status = result.error === 'AUTH_PIN_LOCKED' ? 423 : result.error === 'FORBIDDEN' ? 403 : 401;
      throw new ApiError(status, result.error);
    }
    if (!('employee' in result) || !result.employee) throw new ApiError(401, 'AUTH_PIN_INVALID');
    const accessToken = await this.security.tokens.sign(
      { typ: 'employee', sub: result.employee.id, sid: result.session.id, tid: tenantId, did: device.deviceId, lid: device.locationId },
      ACCESS_TTL_SECONDS,
    );
    return {
      accessToken,
      expiresIn: ACCESS_TTL_SECONDS,
      session: {
        principal: { type: 'employee' as const, id: result.employee.id, email: null, displayName: result.employee.displayName, locale: 'fr' as const },
        tenant: null,
        locationId: device.locationId,
        permissions: result.permissions,
        mfaEnabled: false,
      },
    };
  }

  async changePin(ctx: RequestContext, employee: { employeeId: string; tenantId: string; deviceId: string; locationId: string }, input: { currentPin: string; newPin: string }) {
    if (checkPinPolicy(input.newPin).length > 0) throw new ApiError(400, 'AUTH_PIN_POLICY');
    const newHash = await hashSecret(input.newPin);
    const err = await this.db.tenant(employee.tenantId, async (tx) => {
      const emp = await tx.employee.findUniqueOrThrow({ where: { id: employee.employeeId } });
      if (isLocked({ lockedUntil: emp.pinLockedUntil })) return 'AUTH_PIN_LOCKED' as const;
      if (!emp.pinHash || !(await verifySecret(emp.pinHash, input.currentPin))) {
        const next = registerFailure({ failedCount: emp.pinFailedCount, lockCount: emp.pinLockCount, lockedUntil: emp.pinLockedUntil });
        await tx.employee.update({ where: { id: emp.id }, data: { pinFailedCount: next.failedCount, pinLockCount: next.lockCount, pinLockedUntil: next.lockedUntil } });
        return 'AUTH_PIN_INVALID' as const;
      }
      await tx.employee.update({ where: { id: emp.id }, data: { pinHash: newHash, pinFailedCount: 0, version: { increment: 1 } } });
      await this.audit.fromContext(tx, ctx, employee.tenantId, { action: 'auth.pin.changed', resourceType: 'employee', resourceId: emp.id });
      return null;
    });
    if (err) throw new ApiError(err === 'AUTH_PIN_LOCKED' ? 423 : 401, err);
  }
}
