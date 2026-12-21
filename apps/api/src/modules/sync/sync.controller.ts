import { Controller, Inject } from '@nestjs/common';
import type { z } from 'zod';
import {
  bridgeHeartbeatRequestSchema,
  bridgeHeartbeatResponseSchema,
  bridgeStatusListSchema,
  idParamsSchema,
  locationQuerySchema,
  masterDataPullQuerySchema,
  masterDataPullResponseSchema,
  resolveSyncConflictRequestSchema,
  syncConflictListQuerySchema,
  syncConflictListSchema,
  syncConflictSchema,
  syncPushRequestSchema,
  syncPushResponseSchema,
} from '@boho/validation';
import { tenantOf, type RequestContext } from '../../common/context.js';
import { Body, Ctx, Params, Query } from '../../common/decorators.js';
import { Endpoint } from '../../common/endpoint.js';
import { SyncService } from './sync.service.js';

type In<T extends z.ZodType> = z.infer<T>;
const T = ['sync'];

/** Abgleich Local Bridge ↔ Cloud (Modul 2.9). Bridge-Endpunkte nur mit Gerätetoken einer BRIDGE. */
@Controller()
export class SyncController {
  constructor(@Inject(SyncService) private readonly sync: SyncService) {}

  @Endpoint({ method: 'get', path: '/sync/master-data', auth: ['device'], query: masterDataPullQuerySchema, response: masterDataPullResponseSchema, summary: 'Stammdaten-Schnappschuss des Standorts für die Bridge (nur bei neuer Version mit Inhalt)', tags: T, requirements: ['OFF-007', 'PERM-007', 'AUTH-014'] })
  async masterData(@Ctx() ctx: RequestContext, @Query() q: In<typeof masterDataPullQuerySchema>) {
    return this.sync.masterData(await this.sync.requireBridge(ctx), q.knownVersion);
  }

  @Endpoint({ method: 'post', path: '/sync/push', auth: ['device'], status: 200, body: syncPushRequestSchema, response: syncPushResponseSchema, summary: 'Journal, Audit und „ausverkauft“ der Bridge übernehmen (idempotent, lückenlos)', tags: T, requirements: ['OFF-004', 'OFF-005', 'OFF-006', 'OFF-008', 'OFF-021', 'AUD-006', 'CAT-012'] })
  async push(@Ctx() ctx: RequestContext, @Body() body: In<typeof syncPushRequestSchema>) {
    return this.sync.push(await this.sync.requireBridge(ctx), body);
  }

  @Endpoint({ method: 'post', path: '/sync/heartbeat', auth: ['device'], status: 200, body: bridgeHeartbeatRequestSchema, response: bridgeHeartbeatResponseSchema, summary: 'Lebenszeichen der Bridge mit Rückstand und Druckerstatus', tags: T, requirements: ['MON-005', 'MON-006', 'MON-007', 'OFF-019'] })
  async heartbeat(@Ctx() ctx: RequestContext, @Body() body: In<typeof bridgeHeartbeatRequestSchema>) {
    return this.sync.heartbeat(await this.sync.requireBridge(ctx), body);
  }

  @Endpoint({ method: 'get', path: '/sync/bridges', auth: ['user'], permission: 'device.manage', query: locationQuerySchema, response: bridgeStatusListSchema, summary: 'Zustand der Bridges: Lebenszeichen, Rückstand, Drucker, offene Konflikte', tags: T, requirements: ['MON-005', 'MON-006', 'MON-007'] })
  bridges(@Ctx() ctx: RequestContext, @Query() q: In<typeof locationQuerySchema>) {
    return this.sync.bridges(tenantOf(ctx.principal), q.locationId ?? null);
  }

  @Endpoint({ method: 'get', path: '/sync/conflicts', auth: ['user'], permission: 'device.manage', query: syncConflictListQuerySchema, response: syncConflictListSchema, summary: 'Konfliktliste des Abgleichs', tags: T, requirements: ['OFF-009', 'MON-007'] })
  conflicts(@Ctx() ctx: RequestContext, @Query() q: In<typeof syncConflictListQuerySchema>) {
    return this.sync.conflicts(tenantOf(ctx.principal), q.open === undefined ? undefined : q.open === 'true');
  }

  @Endpoint({ method: 'post', path: '/sync/conflicts/:id/resolve', auth: ['user'], permission: 'device.manage', status: 200, params: idParamsSchema, body: resolveSyncConflictRequestSchema, response: syncConflictSchema, summary: 'Konflikt als geklärt markieren (mit Begründung, auditiert)', tags: T, requirements: ['OFF-009', 'AUD-004'] })
  resolve(@Ctx() ctx: RequestContext, @Params() p: In<typeof idParamsSchema>, @Body() body: In<typeof resolveSyncConflictRequestSchema>) {
    return this.sync.resolveConflict(ctx, tenantOf(ctx.principal), p.id, body.resolution);
  }
}
