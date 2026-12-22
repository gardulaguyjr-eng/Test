import { Controller, Inject } from '@nestjs/common';
import type { z } from 'zod';
import {
  businessCustomerDtoSchema,
  businessCustomerListQuerySchema,
  businessCustomerListSchema,
  createBusinessCustomerRequestSchema,
  idParamsSchema,
  updateBusinessCustomerRequestSchema,
} from '@boho/validation';
import { tenantOf, type RequestContext } from '../../common/context.js';
import { Body, Ctx, Params, Query } from '../../common/decorators.js';
import { Endpoint } from '../../common/endpoint.js';
import { CustomersService } from './customers.service.js';

type Id = z.infer<typeof idParamsSchema>;
const T = ['customers'];
/** Firmenangaben erfasst, wer Belege ausstellt (INV-007: „vor Abschluss erfassbar“); lesen auch die Buchhaltung */
const READ = ['invoice.issue', 'invoice.view'] as const;
const WRITE = 'invoice.issue' as const;
const REQ = ['GST-008', 'INV-007'];

@Controller()
export class CustomersController {
  constructor(@Inject(CustomersService) private readonly customers: CustomersService) {}

  @Endpoint({ method: 'get', path: '/customers', auth: ['user'], permission: [...READ], query: businessCustomerListQuerySchema, response: businessCustomerListSchema, summary: 'Firmenkunden suchen', tags: T, requirements: REQ })
  list(@Ctx() ctx: RequestContext, @Query() q: z.infer<typeof businessCustomerListQuerySchema>) {
    return this.customers.list(tenantOf(ctx.principal), q);
  }

  @Endpoint({ method: 'post', path: '/customers', auth: ['user'], permission: WRITE, body: createBusinessCustomerRequestSchema, response: businessCustomerDtoSchema, status: 201, summary: 'Firmenkunden anlegen', tags: T, requirements: [...REQ, 'AUD-004'] })
  create(@Ctx() ctx: RequestContext, @Body() body: z.infer<typeof createBusinessCustomerRequestSchema>) {
    return this.customers.create(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'get', path: '/customers/:id', auth: ['user'], permission: [...READ], params: idParamsSchema, response: businessCustomerDtoSchema, summary: 'Firmenkunde', tags: T, requirements: REQ })
  get(@Ctx() ctx: RequestContext, @Params() p: Id) {
    return this.customers.get(tenantOf(ctx.principal), p.id);
  }

  @Endpoint({ method: 'patch', path: '/customers/:id', auth: ['user'], permission: WRITE, params: idParamsSchema, body: updateBusinessCustomerRequestSchema, response: businessCustomerDtoSchema, summary: 'Firmenkunden berichtigen oder archivieren (ausgestellte Belege bleiben unverändert)', tags: T, requirements: [...REQ, 'AUD-004'] })
  update(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: z.infer<typeof updateBusinessCustomerRequestSchema>) {
    return this.customers.update(ctx, tenantOf(ctx.principal), p.id, body);
  }
}
