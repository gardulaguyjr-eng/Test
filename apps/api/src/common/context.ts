import type { Request } from 'express';
import type { PermissionSet } from '@boho/permissions';

export type Principal =
  | { type: 'user'; userId: string; tenantId: string; membershipId: string; sessionId: string; email: string; locale: string }
  | { type: 'platform'; userId: string; sessionId: string; email: string; locale: string }
  | { type: 'employee'; employeeId: string; tenantId: string; deviceId: string; locationId: string; sessionId: string }
  | { type: 'device'; deviceId: string; tenantId: string; locationId: string };

export type PrincipalType = Principal['type'];

export interface RequestContext {
  correlationId: string;
  /** Gekürzte IP für das Audit-Log (AUD-001) */
  ipTruncated: string | null;
  /** Volle IP nur für Rate Limiting, wird nicht gespeichert */
  ip: string;
  userAgent: string | null;
  principal?: Principal;
  /** Standort der Anfrage (Gerätebindung oder Header x-boho-location) */
  locationId?: string | null;
  permissions?: PermissionSet;
  permissionKeys?: string[];
  /** Mit Zod geprüfte Eingaben */
  input: { body: unknown; query: unknown; params: unknown };
  authViaCookie: boolean;
}

export interface ContextRequest extends Request {
  ctx: RequestContext;
}

export function tenantOf(p: Principal | undefined): string {
  if (!p || p.type === 'platform') throw new Error('principal has no tenant');
  return p.tenantId;
}

/** Akteur-Felder für Audit-Einträge. */
export function actorOf(ctx: RequestContext) {
  const p = ctx.principal;
  return {
    actorUserId: p && (p.type === 'user' || p.type === 'platform') ? p.userId : null,
    actorEmployeeId: p?.type === 'employee' ? p.employeeId : null,
    deviceId: p && (p.type === 'employee' || p.type === 'device') ? p.deviceId : null,
    locationId: ctx.locationId ?? null,
    ip: ctx.ipTruncated,
    correlationId: ctx.correlationId,
  };
}

/** IPv4 → /24, IPv6 → /48 (Datenminimierung, AUD-001). */
export function truncateIp(ip: string | undefined): string | null {
  if (!ip) return null;
  const v4 = ip.replace(/^::ffff:/, '');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v4)) return v4.split('.').slice(0, 3).concat('0').join('.');
  if (ip.includes(':')) {
    const parts = ip.split(':').filter((x, i, a) => x !== '' || i === 0 || i === a.length - 1);
    return `${parts.slice(0, 3).join(':')}::`;
  }
  return null;
}
