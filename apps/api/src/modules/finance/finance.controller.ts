import { Controller, Inject, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';
import {
  cashRegisterDtoSchema,
  cashRegisterListSchema,
  createCashRegisterRequestSchema,
  createNumberSequenceRequestSchema,
  financeIntegrityQuerySchema,
  financeIntegrityReportSchema,
  financeLocationQuerySchema,
  idParamsSchema,
  invoiceDetailSchema,
  invoiceListQuerySchema,
  invoiceListSchema,
  invoicePdfQuerySchema,
  numberSequenceDtoSchema,
  numberSequenceListSchema,
  updateCashRegisterRequestSchema,
} from '@boho/validation';
import { tenantOf, type RequestContext } from '../../common/context.js';
import { Body, Ctx, Params, Query } from '../../common/decorators.js';
import { Endpoint } from '../../common/endpoint.js';
import { FinanceService } from './finance.service.js';

type In<T extends z.ZodType> = z.infer<T>;
const T = ['finance'];

@Controller()
export class FinanceController {
  constructor(@Inject(FinanceService) private readonly finance: FinanceService) {}

  @Endpoint({ method: 'get', path: '/finance/registers', auth: ['user'], permission: ['settings.edit', 'device.manage'], query: financeLocationQuerySchema, response: cashRegisterListSchema, summary: 'Kassen mit Geräten und Druckern', tags: T, requirements: ['CASH-001'] })
  listRegisters(@Ctx() ctx: RequestContext, @Query() q: In<typeof financeLocationQuerySchema>) {
    return this.finance.listRegisters(tenantOf(ctx.principal), q);
  }

  @Endpoint({ method: 'post', path: '/finance/registers', auth: ['user'], permission: 'settings.edit', body: createCashRegisterRequestSchema, response: cashRegisterDtoSchema, summary: 'Kasse anlegen', tags: T, requirements: ['CASH-001', 'AUD-004'] })
  createRegister(@Ctx() ctx: RequestContext, @Body() body: In<typeof createCashRegisterRequestSchema>) {
    return this.finance.createRegister(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'patch', path: '/finance/registers/:id', auth: ['user'], permission: 'settings.edit', params: idParamsSchema, body: updateCashRegisterRequestSchema, response: cashRegisterDtoSchema, summary: 'Kasse ändern oder archivieren', tags: T, requirements: ['CASH-001', 'DB-008', 'AUD-004'] })
  updateRegister(@Ctx() ctx: RequestContext, @Params() p: In<typeof idParamsSchema>, @Body() body: In<typeof updateCashRegisterRequestSchema>) {
    return this.finance.updateRegister(ctx, tenantOf(ctx.principal), p.id, body);
  }

  @Endpoint({ method: 'get', path: '/finance/sequences', auth: ['user'], permission: ['settings.edit', 'invoice.view'], query: financeLocationQuerySchema, response: numberSequenceListSchema, summary: 'Nummernkreise mit Anzahl und letzter Nummer', tags: T, requirements: ['INV-004'] })
  listSequences(@Ctx() ctx: RequestContext, @Query() q: In<typeof financeLocationQuerySchema>) {
    return this.finance.listSequences(tenantOf(ctx.principal), q);
  }

  @Endpoint({ method: 'post', path: '/finance/sequences', auth: ['user'], permission: 'settings.edit', body: createNumberSequenceRequestSchema, response: numberSequenceDtoSchema, summary: 'Nummernkreis anlegen (alter Kreis wird archiviert, nie gelöscht)', tags: T, requirements: ['INV-004', 'TEN-004', 'AUD-004'] })
  createSequence(@Ctx() ctx: RequestContext, @Body() body: In<typeof createNumberSequenceRequestSchema>) {
    return this.finance.createSequence(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'get', path: '/finance/invoices', auth: ['user'], permission: 'invoice.view', query: invoiceListQuerySchema, response: invoiceListSchema, summary: 'Belege eines Zeitraums (Archiv, nur lesend)', tags: T, requirements: ['INV-020', 'PERM-004'] })
  listInvoices(@Ctx() ctx: RequestContext, @Query() q: In<typeof invoiceListQuerySchema>) {
    return this.finance.listInvoices(ctx, tenantOf(ctx.principal), q);
  }

  @Endpoint({ method: 'get', path: '/finance/invoices/:id', auth: ['user'], permission: 'invoice.view', params: idParamsSchema, response: invoiceDetailSchema, summary: 'Beleg mit unverändertem Snapshot, Prüfwert und Gutschriften', tags: T, requirements: ['INV-009', 'INV-020'] })
  getInvoice(@Ctx() ctx: RequestContext, @Params() p: In<typeof idParamsSchema>) {
    return this.finance.getInvoice(ctx, tenantOf(ctx.principal), p.id);
  }

  @Endpoint({
    method: 'get', path: '/finance/invoices/:id/pdf', auth: ['user'], permission: 'invoice.view', params: idParamsSchema, query: invoicePdfQuerySchema, response: null, fileResponse: { contentTypes: ['application/pdf'] },
    summary: 'Beleg als PDF (A4) aus dem Archiv, als Kopie gekennzeichnet', tags: T, requirements: ['INV-008', 'INV-012', 'I18N-007', 'PRT-015'],
  })
  async invoicePdf(@Ctx() ctx: RequestContext, @Params() p: In<typeof idParamsSchema>, @Query() q: In<typeof invoicePdfQuerySchema>, @Res() res: Response) {
    const { pdf, fileName } = await this.finance.invoicePdf(ctx, tenantOf(ctx.principal), p.id, q.locale);
    res.status(200);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', String(pdf.length));
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Rechnungen enthalten Kundendaten: nicht zwischenspeichern
    res.setHeader('Cache-Control', 'no-store');
    res.end(pdf);
  }

  @Endpoint({ method: 'get', path: '/finance/integrity', auth: ['user'], permission: ['audit.view', 'report.financial.view'], query: financeIntegrityQuerySchema, response: financeIntegrityReportSchema, summary: 'Lückencheck der Nummernkreise, Prüfwertkette und Nachbildung aus dem Journal', tags: T, requirements: ['INV-004', 'INV-009', 'OFF-027'] })
  integrity(@Ctx() ctx: RequestContext, @Query() q: In<typeof financeIntegrityQuerySchema>) {
    return this.finance.integrity(tenantOf(ctx.principal), q.locationId);
  }
}
