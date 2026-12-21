import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { z } from 'zod';
import { type BridgeCore } from '../core/bridge.js';
import { BridgeError } from '../core/errors.js';
import { commandBody, deviceTokenBody, idParams, pinBody, soldOutBody, testPageBody } from './schemas.js';

export const BRIDGE = Symbol('BRIDGE');

function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const r = schema.safeParse(value);
  if (!r.success) throw new BridgeError(400, 'VALIDATION_FAILED', { issues: r.error.issues.slice(0, 20).map((i) => ({ path: i.path.join('.'), message: i.message })) });
  return r.data;
}
const bearer = (req: Request) => {
  const h = req.headers.authorization;
  return h?.startsWith('Bearer ') ? h.slice(7) : undefined;
};
const sessionHeader = (req: Request) => {
  const h = req.headers['x-boho-session'];
  return typeof h === 'string' ? h : undefined;
};

/**
 * LAN-Schnittstelle der Bridge (`/lan/v1`, OFF-023). Jeder Endpunkt außer `health` und `device/token`
 * verlangt ein Gerätetoken (SEC-003); Bestellaktionen zusätzlich eine PIN-Sitzung (AUTH-013).
 */
@Controller('lan/v1')
export class LanController {
  constructor(@Inject(BRIDGE) private readonly bridge: BridgeCore) {}

  /** öffentlich, ohne Betriebsdaten: nur für die Erreichbarkeitsprüfung im LAN */
  @Get('health')
  health() {
    return { status: 'ok', provisioned: this.bridge.masterData !== null };
  }

  @Post('device/token')
  @HttpCode(200)
  deviceToken(@Body() body: unknown) {
    const b = parse(deviceTokenBody, body);
    return this.bridge.deviceToken(b.deviceId, b.assertion);
  }

  @Get('staff')
  staff(@Req() req: Request) {
    this.bridge.authenticateDevice(bearer(req));
    return { items: this.bridge.staffList() };
  }

  @Post('session/pin')
  @HttpCode(200)
  pin(@Req() req: Request, @Body() body: unknown) {
    const deviceId = this.bridge.authenticateDevice(bearer(req));
    const b = parse(pinBody, body);
    return this.bridge.pinLogin(deviceId, b.employeeId, b.pin);
  }

  @Post('session/logout')
  @HttpCode(204)
  logout(@Req() req: Request) {
    this.bridge.authenticateDevice(bearer(req));
    this.bridge.logout(sessionHeader(req));
  }

  @Get('state')
  state(@Req() req: Request) {
    this.bridge.authenticateDevice(bearer(req));
    return this.bridge.snapshot();
  }

  @Post('commands')
  @HttpCode(200)
  command(@Req() req: Request, @Body() body: unknown) {
    const deviceId = this.bridge.authenticateDevice(bearer(req));
    const session = this.bridge.authenticateSession(deviceId, sessionHeader(req));
    const b = parse(commandBody, body);
    return this.bridge.submitCommand(session, b.command, b.approval);
  }

  @Get('printers')
  printers(@Req() req: Request) {
    const deviceId = this.bridge.authenticateDevice(bearer(req));
    this.bridge.authenticateSession(deviceId, sessionHeader(req));
    return { items: this.bridge.printerStatus() };
  }

  @Post('printers/:id/test')
  @HttpCode(202)
  testPage(@Req() req: Request, @Param() params: unknown, @Body() body: unknown) {
    const deviceId = this.bridge.authenticateDevice(bearer(req));
    const session = this.bridge.authenticateSession(deviceId, sessionHeader(req));
    const { id } = parse(idParams, params);
    const { locale } = parse(testPageBody, body ?? {});
    return { jobId: this.bridge.printTestPage(session, id, locale) };
  }

  @Post('sold-out')
  @HttpCode(204)
  soldOut(@Req() req: Request, @Body() body: unknown) {
    const deviceId = this.bridge.authenticateDevice(bearer(req));
    const session = this.bridge.authenticateSession(deviceId, sessionHeader(req));
    const b = parse(soldOutBody, body);
    this.bridge.setSoldOut(session, b.productId, b.soldOut);
  }
}
