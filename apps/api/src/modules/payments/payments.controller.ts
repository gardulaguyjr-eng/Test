import { Controller, Headers, Inject } from '@nestjs/common';
import type { z } from 'zod';
import {
  cardAttemptDtoSchema,
  createCardPaymentRequestSchema,
  createCardRefundRequestSchema,
  paymentParamsSchema,
  reconciliationQuerySchema,
  reconciliationReportSchema,
  webhookAckSchema,
  webhookParamsSchema,
} from '@boho/validation';
import { tenantOf, type RequestContext } from '../../common/context.js';
import { Body, Ctx, Params, Query } from '../../common/decorators.js';
import { Endpoint } from '../../common/endpoint.js';
import { SyncService } from '../sync/sync.service.js';
import { PaymentsService, type BridgeDevice } from './payments.service.js';

type In<T extends z.ZodType> = z.infer<T>;
const T = ['payments'];
export const WEBHOOK_SIGNATURE_HEADER = 'x-boho-signature';

/**
 * Kartenzahlung (Modul 3.5): Bridge-Endpunkte nur mit Gerätetoken einer BRIDGE (DEC-064);
 * Webhook öffentlich, aber nur mit gültiger Signatur (SEC-015, public-endpoints.md).
 */
@Controller()
export class PaymentsController {
  constructor(
    @Inject(PaymentsService) private readonly payments: PaymentsService,
    @Inject(SyncService) private readonly sync: SyncService,
  ) {}

  private async bridge(ctx: RequestContext): Promise<BridgeDevice> {
    return { ...(await this.sync.requireBridge(ctx)), correlationId: ctx.correlationId };
  }

  @Endpoint({ method: 'post', path: '/sync/payments/card', auth: ['device'], status: 200, body: createCardPaymentRequestSchema, response: cardAttemptDtoSchema, summary: 'Kartenzahlung am Terminal starten (idempotent über die Zahlungs-ID)', tags: T, requirements: ['PAY-002', 'PAY-006', 'PAY-014', 'PAY-015'], rateLimits: [{ by: 'principal', limit: 120, windowSeconds: 60 }] })
  async create(@Ctx() ctx: RequestContext, @Body() body: In<typeof createCardPaymentRequestSchema>) {
    return this.payments.createCardPayment(await this.bridge(ctx), body);
  }

  @Endpoint({ method: 'get', path: '/sync/payments/card/:paymentId', auth: ['device'], params: paymentParamsSchema, response: cardAttemptDtoSchema, summary: 'Status einer Kartenzahlung oder -erstattung; bei offenem Ausgang wird der Anbieter gefragt', tags: T, requirements: ['PAY-005', 'PAY-007', 'PAY-021'], rateLimits: [{ by: 'principal', limit: 600, windowSeconds: 60 }] })
  async get(@Ctx() ctx: RequestContext, @Params() p: In<typeof paymentParamsSchema>) {
    return this.payments.getAttempt(await this.bridge(ctx), p.paymentId);
  }

  @Endpoint({ method: 'post', path: '/sync/payments/card/:paymentId/cancel', auth: ['device'], status: 200, params: paymentParamsSchema, response: cardAttemptDtoSchema, summary: 'Kartenzahlung am Terminal abbrechen (nur solange nicht bezahlt)', tags: T, requirements: ['PAY-002', 'PAY-005'] })
  async cancel(@Ctx() ctx: RequestContext, @Params() p: In<typeof paymentParamsSchema>) {
    return this.payments.cancelAttempt(await this.bridge(ctx), p.paymentId);
  }

  @Endpoint({ method: 'post', path: '/sync/payments/card/:paymentId/refunds', auth: ['device'], status: 200, params: paymentParamsSchema, body: createCardRefundRequestSchema, response: cardAttemptDtoSchema, summary: 'Erstattung auf die Karte der Originalzahlung (zur Gutschrift, idempotent)', tags: T, requirements: ['PAY-011'] })
  async refund(@Ctx() ctx: RequestContext, @Params() p: In<typeof paymentParamsSchema>, @Body() body: In<typeof createCardRefundRequestSchema>) {
    return this.payments.createRefund(await this.bridge(ctx), p.paymentId, body);
  }

  @Endpoint({
    method: 'post', path: '/payments/webhooks/:provider/:tenantId', auth: 'public', status: 200, params: webhookParamsSchema, rawBody: { maxBytes: 16_384, contentType: 'application/json' },
    response: webhookAckSchema, summary: 'Statusmeldung des Zahlungsanbieters (signiert, dedupliziert, nur vorwärts)', tags: T, requirements: ['PAY-008', 'SEC-015', 'PAY-024'],
    rateLimits: [{ by: 'ip', limit: 300, windowSeconds: 60 }],
  })
  webhook(@Ctx() ctx: RequestContext, @Params() p: In<typeof webhookParamsSchema>, @Body() raw: Buffer, @Headers(WEBHOOK_SIGNATURE_HEADER) signature: string | undefined) {
    return this.payments.webhook(p.tenantId, 'SIMULATOR', raw, signature, ctx.correlationId);
  }

  @Endpoint({ method: 'get', path: '/payments/reconciliation', auth: ['user'], permission: 'report.financial.view', query: reconciliationQuerySchema, response: reconciliationReportSchema, summary: 'Tagesabgleich Kartenzahlungen BOHO OS ↔ Anbieter', tags: T, requirements: ['PAY-012', 'PAY-016'] })
  reconciliation(@Ctx() ctx: RequestContext, @Query() q: In<typeof reconciliationQuerySchema>) {
    return this.payments.reconciliation(tenantOf(ctx.principal), q.locationId, q.date);
  }
}
