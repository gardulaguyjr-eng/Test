import { Controller, Inject } from '@nestjs/common';
import {
  createPairingCodeRequestSchema,
  deviceDtoSchema,
  deviceListSchema,
  deviceTokenRequestSchema,
  deviceTokenResponseSchema,
  idParamsSchema,
  pairDeviceRequestSchema,
  pairDeviceResponseSchema,
  pairingCodeResponseSchema,
  pinChangeRequestSchema,
  pinLoginRequestSchema,
  pinLoginResponseSchema,
} from '@boho/validation';
import type { z } from 'zod';
import { forbidden } from '../../common/api-error.js';
import { tenantOf, type RequestContext } from '../../common/context.js';
import { Body, Ctx, Params } from '../../common/decorators.js';
import { Endpoint } from '../../common/endpoint.js';
import { DevicesService } from './devices.service.js';

@Controller()
export class DevicesController {
  constructor(@Inject(DevicesService) private readonly devices: DevicesService) {}

  @Endpoint({
    method: 'post', path: '/devices/pairing-codes', auth: ['user'], permission: 'device.manage',
    body: createPairingCodeRequestSchema, response: pairingCodeResponseSchema,
    summary: 'Kurzlebigen Kopplungscode für ein neues Gerät erzeugen', tags: ['devices'], requirements: ['AUTH-011', 'AUD-004'],
  })
  createPairingCode(@Ctx() ctx: RequestContext, @Body() body: z.infer<typeof createPairingCodeRequestSchema>) {
    return this.devices.createPairingCode(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({
    method: 'post', path: '/devices/pair', auth: 'public', body: pairDeviceRequestSchema, response: pairDeviceResponseSchema,
    summary: 'Gerät mit Kopplungscode und öffentlichem Schlüssel registrieren', tags: ['devices'], requirements: ['AUTH-011', 'AUTH-009'],
    rateLimits: [{ by: 'ip', limit: 10, windowSeconds: 15 * 60 }],
  })
  pair(@Ctx() ctx: RequestContext, @Body() body: z.infer<typeof pairDeviceRequestSchema>) {
    return this.devices.pair(ctx, body);
  }

  @Endpoint({
    method: 'post', path: '/devices/token', auth: 'public', status: 200, body: deviceTokenRequestSchema, response: deviceTokenResponseSchema,
    summary: 'Gerätetoken mit signierter Gerätebehauptung abrufen', tags: ['devices'], requirements: ['AUTH-011', 'AUTH-012', 'AUTH-003'],
    rateLimits: [{ by: 'ip', limit: 60, windowSeconds: 60 }],
  })
  token(@Body() body: z.infer<typeof deviceTokenRequestSchema>) {
    return this.devices.token(body);
  }

  @Endpoint({
    method: 'get', path: '/devices', auth: ['user'], permission: 'device.manage', response: deviceListSchema,
    summary: 'Gekoppelte Geräte', tags: ['devices'], requirements: ['AUTH-015'],
  })
  list(@Ctx() ctx: RequestContext) {
    return this.devices.list(tenantOf(ctx.principal));
  }

  @Endpoint({
    method: 'post', path: '/devices/:id/revoke', auth: ['user'], permission: 'device.manage', status: 200,
    params: idParamsSchema, response: deviceDtoSchema,
    summary: 'Gerät sofort widerrufen', tags: ['devices'], requirements: ['AUTH-012', 'AUD-004'],
  })
  revoke(@Ctx() ctx: RequestContext, @Params() params: z.infer<typeof idParamsSchema>) {
    return this.devices.revoke(ctx, tenantOf(ctx.principal), params.id);
  }

  @Endpoint({
    method: 'post', path: '/auth/pin/login', auth: ['device'], status: 200, body: pinLoginRequestSchema, response: pinLoginResponseSchema,
    summary: 'Mitarbeiter-Anmeldung mit PIN am gekoppelten Gerät', tags: ['auth', 'devices'], requirements: ['AUTH-013', 'AUTH-009', 'AUTH-017'],
    rateLimits: [{ by: 'principal', limit: 20, windowSeconds: 60 }],
  })
  pinLogin(@Ctx() ctx: RequestContext, @Body() body: z.infer<typeof pinLoginRequestSchema>) {
    const p = ctx.principal!;
    if (p.type !== 'device') throw forbidden();
    return this.devices.pinLogin(ctx, p, body);
  }

  @Endpoint({
    method: 'post', path: '/auth/pin/change', auth: ['employee'], status: 204, body: pinChangeRequestSchema, response: null,
    summary: 'Eigene PIN ändern', tags: ['auth'], requirements: ['AUTH-013'],
    rateLimits: [{ by: 'principal', limit: 10, windowSeconds: 15 * 60 }],
  })
  async changePin(@Ctx() ctx: RequestContext, @Body() body: z.infer<typeof pinChangeRequestSchema>) {
    const p = ctx.principal!;
    if (p.type !== 'employee') throw forbidden();
    await this.devices.changePin(ctx, p, body);
  }
}
