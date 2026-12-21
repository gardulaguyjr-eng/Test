import { Controller, Inject } from '@nestjs/common';
import type { z } from 'zod';
import {
  depositCancelRequestSchema,
  depositCreateRequestSchema,
  depositDetailDtoSchema,
  depositLiabilityQuerySchema,
  depositLiabilitySchema,
  depositListQuerySchema,
  depositListSchema,
  depositPartyUpdateSchema,
  depositPaymentParamsSchema,
  depositReceiveRequestSchema,
  depositRefundRequestSchema,
  idParamsSchema,
  syncDepositApplicationSchema,
  syncDepositApplyRequestSchema,
  syncDepositLookupRequestSchema,
  syncDepositLookupSchema,
} from '@boho/validation';
import { tenantOf, type RequestContext } from '../../common/context.js';
import { Body, Ctx, Params, Query } from '../../common/decorators.js';
import { Endpoint } from '../../common/endpoint.js';
import { SyncService } from '../sync/sync.service.js';
import { DepositsService } from './deposits.service.js';

type In<T extends z.ZodType> = z.infer<T>;
const T = ['deposits'];

@Controller()
export class DepositsController {
  constructor(
    @Inject(DepositsService) private readonly deposits: DepositsService,
    @Inject(SyncService) private readonly sync: SyncService,
  ) {}

  private async bridge(ctx: RequestContext) {
    return { ...(await this.sync.requireBridge(ctx)), correlationId: ctx.correlationId };
  }

  // ---------------------------------------------------------------- Bridge
  @Endpoint({
    method: 'post', path: '/sync/deposits/lookup', auth: ['device'], status: 200, body: syncDepositLookupRequestSchema, response: syncDepositLookupSchema,
    summary: 'Anzahlung über die Referenz nachschlagen (Name zur Bestätigung)', tags: T, requirements: ['DEP-003', 'DEP-005'], rateLimits: [{ by: 'principal', limit: 120, windowSeconds: 60 }],
  })
  async lookup(@Ctx() ctx: RequestContext, @Body() b: In<typeof syncDepositLookupRequestSchema>) {
    return this.deposits.lookupForBridge(await this.bridge(ctx), b.reference);
  }

  @Endpoint({
    method: 'post', path: '/sync/deposits/applications', auth: ['device'], status: 200, body: syncDepositApplyRequestSchema, response: syncDepositApplicationSchema,
    summary: 'Anzahlung an der Kasse verrechnen (idempotent über die Zahlungs-ID)', tags: T, requirements: ['DEP-005', 'DEP-008', 'DEP-009'], rateLimits: [{ by: 'principal', limit: 120, windowSeconds: 60 }],
  })
  async apply(@Ctx() ctx: RequestContext, @Body() b: In<typeof syncDepositApplyRequestSchema>) {
    return this.deposits.applyForBridge(await this.bridge(ctx), b);
  }

  @Endpoint({ method: 'get', path: '/sync/deposits/applications/:paymentId', auth: ['device'], params: depositPaymentParamsSchema, response: syncDepositApplicationSchema, summary: 'Stand einer Verrechnung (nach verlorener Antwort)', tags: T, requirements: ['DEP-005'] })
  async application(@Ctx() ctx: RequestContext, @Params() p: In<typeof depositPaymentParamsSchema>) {
    return this.deposits.applicationForBridge(await this.bridge(ctx), p.paymentId);
  }

  @Endpoint({ method: 'post', path: '/sync/deposits/applications/:paymentId/reverse', auth: ['device'], status: 200, params: depositPaymentParamsSchema, response: syncDepositApplicationSchema, summary: 'Stornierte Anzahlungsverrechnung zurückbuchen (idempotent)', tags: T, requirements: ['DEP-005', 'DEP-008'] })
  async reverse(@Ctx() ctx: RequestContext, @Params() p: In<typeof depositPaymentParamsSchema>) {
    return this.deposits.reverseForBridge(await this.bridge(ctx), p.paymentId);
  }

  // ---------------------------------------------------------------- Backoffice
  @Endpoint({ method: 'get', path: '/deposits', auth: ['user'], permission: 'deposit.manage', query: depositListQuerySchema, response: depositListSchema, summary: 'Anzahlungen mit Stand aus dem Ledger', tags: T, requirements: ['DEP-008'] })
  list(@Ctx() ctx: RequestContext, @Query() q: In<typeof depositListQuerySchema>) {
    return this.deposits.list(tenantOf(ctx.principal), q);
  }

  @Endpoint({ method: 'get', path: '/deposits/liability', auth: ['user'], permission: 'report.financial.view', query: depositLiabilityQuerySchema, response: depositLiabilitySchema, summary: 'Offene Anzahlungen zum Stichtag', tags: T, requirements: ['DEP-011', 'DEP-013'] })
  liability(@Ctx() ctx: RequestContext, @Query() q: In<typeof depositLiabilityQuerySchema>) {
    return this.deposits.liability(tenantOf(ctx.principal), q.date);
  }

  @Endpoint({ method: 'post', path: '/deposits', auth: ['user'], permission: 'deposit.manage', body: depositCreateRequestSchema, response: depositDetailDtoSchema, status: 201, summary: 'Anzahlung mit eindeutiger Referenz anlegen (idempotent)', tags: T, requirements: ['DEP-003', 'DEP-009'] })
  create(@Ctx() ctx: RequestContext, @Body() b: In<typeof depositCreateRequestSchema>) {
    return this.deposits.create(ctx, tenantOf(ctx.principal), b);
  }

  @Endpoint({ method: 'get', path: '/deposits/:id', auth: ['user'], permission: 'deposit.manage', params: idParamsSchema, response: depositDetailDtoSchema, summary: 'Anzahlung mit vollständiger Buchungshistorie', tags: T, requirements: ['DEP-008'] })
  detail(@Ctx() ctx: RequestContext, @Params() p: In<typeof idParamsSchema>) {
    return this.deposits.detail(tenantOf(ctx.principal), p.id);
  }

  @Endpoint({ method: 'post', path: '/deposits/:id/receive', auth: ['user'], permission: 'deposit.manage', params: idParamsSchema, body: depositReceiveRequestSchema, response: depositDetailDtoSchema, status: 200, summary: 'Zahlungseingang manuell zuordnen (Überweisung, externe Zahlung)', tags: T, requirements: ['DEP-004', 'DEP-008', 'DEP-009'] })
  receive(@Ctx() ctx: RequestContext, @Params() p: In<typeof idParamsSchema>, @Body() b: In<typeof depositReceiveRequestSchema>) {
    return this.deposits.receive(ctx, tenantOf(ctx.principal), p.id, b);
  }

  @Endpoint({ method: 'post', path: '/deposits/:id/refund', auth: ['user'], permission: 'deposit.refund', params: idParamsSchema, body: depositRefundRequestSchema, response: depositDetailDtoSchema, status: 200, summary: 'Guthaben ganz oder teilweise erstatten (eigene Buchung)', tags: T, requirements: ['DEP-006', 'DEP-008', 'DEP-009'] })
  refund(@Ctx() ctx: RequestContext, @Params() p: In<typeof idParamsSchema>, @Body() b: In<typeof depositRefundRequestSchema>) {
    return this.deposits.refund(ctx, tenantOf(ctx.principal), p.id, b);
  }

  @Endpoint({ method: 'post', path: '/deposits/:id/cancel', auth: ['user'], permission: 'deposit.manage', params: idParamsSchema, body: depositCancelRequestSchema, response: depositDetailDtoSchema, status: 200, summary: 'Forderung aufheben, solange nichts eingegangen ist', tags: T, requirements: ['DEP-008', 'DEP-009'] })
  cancel(@Ctx() ctx: RequestContext, @Params() p: In<typeof idParamsSchema>, @Body() b: In<typeof depositCancelRequestSchema>) {
    return this.deposits.cancel(ctx, tenantOf(ctx.principal), p.id, b);
  }

  @Endpoint({ method: 'patch', path: '/deposits/:id/party', auth: ['user'], permission: 'deposit.manage', params: idParamsSchema, body: depositPartyUpdateSchema, response: depositDetailDtoSchema, summary: 'Gastangaben berichtigen', tags: T, requirements: ['DEP-009', 'PRV-006'] })
  party(@Ctx() ctx: RequestContext, @Params() p: In<typeof idParamsSchema>, @Body() b: In<typeof depositPartyUpdateSchema>) {
    return this.deposits.updateParty(ctx, tenantOf(ctx.principal), p.id, b);
  }
}
