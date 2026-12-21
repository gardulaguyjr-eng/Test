import { Controller, Inject } from '@nestjs/common';
import type { z } from 'zod';
import {
  idParamsSchema,
  syncVoucherRedeemRequestSchema,
  syncVoucherSaleRequestSchema,
  syncVoucherSaleSchema,
  syncVoucherRedemptionSchema,
  voucherPaymentParamsSchema,
  voucherBlockRequestSchema,
  voucherCancelRequestSchema,
  voucherDetailDtoSchema,
  voucherExtendRequestSchema,
  voucherImportRequestSchema,
  voucherImportResultSchema,
  voucherLiabilityQuerySchema,
  voucherLiabilitySchema,
  voucherListQuerySchema,
  voucherListSchema,
  voucherLookupRequestSchema,
  voucherPartyUpdateSchema,
  voucherRefundRequestSchema,
} from '@boho/validation';
import { tenantOf, type RequestContext } from '../../common/context.js';
import { Body, Ctx, Params, Query } from '../../common/decorators.js';
import { Endpoint } from '../../common/endpoint.js';
import { SyncService } from '../sync/sync.service.js';
import { VouchersService } from './vouchers.service.js';

type In<T extends z.ZodType> = z.infer<T>;
const T = ['vouchers'];

@Controller()
export class VouchersController {
  constructor(
    @Inject(VouchersService) private readonly vouchers: VouchersService,
    @Inject(SyncService) private readonly sync: SyncService,
  ) {}

  private async bridge(ctx: RequestContext) {
    return { ...(await this.sync.requireBridge(ctx)), correlationId: ctx.correlationId };
  }

  // ---------------------------------------------------------------- Bridge (Modul 3.6b)
  @Endpoint({
    method: 'post', path: '/sync/vouchers/redemptions', auth: ['device'], status: 200, body: syncVoucherRedeemRequestSchema, response: syncVoucherRedemptionSchema,
    summary: 'Gutschein an der Kasse einlösen (idempotent über die Zahlungs-ID)', tags: T, requirements: ['VOU-005', 'VOU-006', 'VOU-014', 'TST-026'],
    rateLimits: [{ by: 'principal', limit: 120, windowSeconds: 60 }],
  })
  async redeem(@Ctx() ctx: RequestContext, @Body() b: In<typeof syncVoucherRedeemRequestSchema>) {
    return this.vouchers.redeemForBridge(await this.bridge(ctx), b);
  }

  @Endpoint({
    method: 'post', path: '/sync/vouchers/sales', auth: ['device'], status: 200, body: syncVoucherSaleRequestSchema, response: syncVoucherSaleSchema,
    summary: 'An der Kasse verkauften Gutschein ausgeben (idempotent über den Verkaufsschlüssel)', tags: T, requirements: ['VOU-001', 'VOU-002', 'VOU-005', 'VOU-006'],
    rateLimits: [{ by: 'principal', limit: 120, windowSeconds: 60 }],
  })
  async issue(@Ctx() ctx: RequestContext, @Body() b: In<typeof syncVoucherSaleRequestSchema>) {
    return this.vouchers.issueForBridge(await this.bridge(ctx), b);
  }

  @Endpoint({ method: 'get', path: '/sync/vouchers/redemptions/:paymentId', auth: ['device'], params: voucherPaymentParamsSchema, response: syncVoucherRedemptionSchema, summary: 'Stand einer Einlösung (nach verlorener Antwort)', tags: T, requirements: ['VOU-005', 'TST-026'] })
  async redemption(@Ctx() ctx: RequestContext, @Params() p: In<typeof voucherPaymentParamsSchema>) {
    return this.vouchers.redemptionForBridge(await this.bridge(ctx), p.paymentId);
  }

  @Endpoint({ method: 'post', path: '/sync/vouchers/redemptions/:paymentId/reverse', auth: ['device'], status: 200, params: voucherPaymentParamsSchema, response: syncVoucherRedemptionSchema, summary: 'Stornierte Gutscheinzahlung zurückbuchen (idempotent)', tags: T, requirements: ['VOU-017'] })
  async reverse(@Ctx() ctx: RequestContext, @Params() p: In<typeof voucherPaymentParamsSchema>) {
    return this.vouchers.reverseForBridge(await this.bridge(ctx), p.paymentId);
  }

  @Endpoint({ method: 'get', path: '/vouchers', auth: ['user'], permission: 'report.financial.view', query: voucherListQuerySchema, response: voucherListSchema, summary: 'Gutscheine mit Restwert und Status (ohne Code)', tags: T, requirements: ['VOU-003', 'VOU-004'] })
  list(@Ctx() ctx: RequestContext, @Query() q: In<typeof voucherListQuerySchema>) {
    return this.vouchers.list(tenantOf(ctx.principal), q);
  }

  @Endpoint({ method: 'get', path: '/vouchers/liability', auth: ['user'], permission: 'report.financial.view', query: voucherLiabilityQuerySchema, response: voucherLiabilitySchema, summary: 'Gutscheinverbindlichkeit zum Stichtag', tags: T, requirements: ['VOU-015', 'RPT-022'] })
  liability(@Ctx() ctx: RequestContext, @Query() q: In<typeof voucherLiabilityQuerySchema>) {
    return this.vouchers.liability(tenantOf(ctx.principal), q.date);
  }

  @Endpoint({
    method: 'post', path: '/vouchers/lookup', auth: ['user'], permission: 'voucher.redeem', body: voucherLookupRequestSchema, response: voucherDetailDtoSchema, status: 200,
    summary: 'Gutschein über den vollständigen Code prüfen (Sperre nach Fehlversuchen)', tags: T, requirements: ['VOU-001', 'VOU-014', 'SEC-022'],
    rateLimits: [{ by: 'principal', limit: 30, windowSeconds: 60 }],
  })
  lookup(@Ctx() ctx: RequestContext, @Body() b: In<typeof voucherLookupRequestSchema>) {
    return this.vouchers.lookup(ctx, tenantOf(ctx.principal), b.code);
  }

  @Endpoint({ method: 'post', path: '/vouchers/import', auth: ['user'], permission: 'voucher.import', body: voucherImportRequestSchema, response: voucherImportResultSchema, status: 200, summary: 'Bestehende Gutscheine mit Restwert übernehmen', tags: T, requirements: ['VOU-016', 'MIG-005', 'AUD-004'], rateLimits: [{ by: 'principal', limit: 20, windowSeconds: 600 }] })
  import(@Ctx() ctx: RequestContext, @Body() b: In<typeof voucherImportRequestSchema>) {
    return this.vouchers.import(ctx, tenantOf(ctx.principal), b);
  }

  @Endpoint({ method: 'get', path: '/vouchers/:id', auth: ['user'], permission: 'report.financial.view', params: idParamsSchema, response: voucherDetailDtoSchema, summary: 'Gutschein mit vollständiger Buchungshistorie', tags: T, requirements: ['VOU-004', 'VOU-017'] })
  detail(@Ctx() ctx: RequestContext, @Params() p: In<typeof idParamsSchema>) {
    return this.vouchers.detail(ctx, tenantOf(ctx.principal), p.id);
  }

  @Endpoint({ method: 'post', path: '/vouchers/:id/extend', auth: ['user'], permission: 'voucher.extend', params: idParamsSchema, body: voucherExtendRequestSchema, response: voucherDetailDtoSchema, status: 200, summary: 'Gültigkeit verlängern (eigene Buchung)', tags: T, requirements: ['VOU-008', 'VOU-017', 'AUD-004'] })
  extend(@Ctx() ctx: RequestContext, @Params() p: In<typeof idParamsSchema>, @Body() b: In<typeof voucherExtendRequestSchema>) {
    return this.vouchers.extend(ctx, tenantOf(ctx.principal), p.id, b);
  }

  @Endpoint({ method: 'post', path: '/vouchers/:id/cancel', auth: ['user'], permission: 'voucher.cancel', params: idParamsSchema, body: voucherCancelRequestSchema, response: voucherDetailDtoSchema, status: 200, summary: 'Unbenutzten Gutschein stornieren (Gegenbuchung)', tags: T, requirements: ['VOU-007', 'VOU-017', 'AUD-004'] })
  cancel(@Ctx() ctx: RequestContext, @Params() p: In<typeof idParamsSchema>, @Body() b: In<typeof voucherCancelRequestSchema>) {
    return this.vouchers.cancel(ctx, tenantOf(ctx.principal), p.id, b);
  }

  @Endpoint({ method: 'post', path: '/vouchers/:id/refund', auth: ['user'], permission: 'voucher.refund', params: idParamsSchema, body: voucherRefundRequestSchema, response: voucherDetailDtoSchema, status: 200, summary: 'Restwert erstatten, nur wenn die Einstellung es erlaubt', tags: T, requirements: ['VOU-009', 'VOU-017', 'AUD-004'] })
  refund(@Ctx() ctx: RequestContext, @Params() p: In<typeof idParamsSchema>, @Body() b: In<typeof voucherRefundRequestSchema>) {
    return this.vouchers.refund(ctx, tenantOf(ctx.principal), p.id, b);
  }

  @Endpoint({ method: 'post', path: '/vouchers/:id/block', auth: ['user'], permission: 'voucher.cancel', params: idParamsSchema, body: voucherBlockRequestSchema, response: voucherDetailDtoSchema, status: 200, summary: 'Gutschein sperren oder entsperren (Missbrauchsverdacht)', tags: T, requirements: ['VOU-014', 'VOU-017', 'AUD-004'] })
  block(@Ctx() ctx: RequestContext, @Params() p: In<typeof idParamsSchema>, @Body() b: In<typeof voucherBlockRequestSchema>) {
    return this.vouchers.block(ctx, tenantOf(ctx.principal), p.id, b);
  }

  @Endpoint({ method: 'patch', path: '/vouchers/:id/party', auth: ['user'], permission: 'voucher.cancel', params: idParamsSchema, body: voucherPartyUpdateSchema, response: voucherDetailDtoSchema, summary: 'Käufer- und Empfängerangaben berichtigen', tags: T, requirements: ['VOU-013', 'PRV-006'] })
  party(@Ctx() ctx: RequestContext, @Params() p: In<typeof idParamsSchema>, @Body() b: In<typeof voucherPartyUpdateSchema>) {
    return this.vouchers.updateParty(ctx, tenantOf(ctx.principal), p.id, b);
  }
}
