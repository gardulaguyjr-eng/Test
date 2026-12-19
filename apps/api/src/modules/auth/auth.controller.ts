import { Controller, Res, Inject } from '@nestjs/common';
import type { Response } from 'express';
import {
  authenticatedResponseSchema,
  changePasswordRequestSchema,
  forgotPasswordRequestSchema,
  idParamsSchema,
  loginRequestSchema,
  loginResponseSchema,
  mfaActivateRequestSchema,
  mfaActivateResponseSchema,
  mfaSetupRequestSchema,
  mfaSetupResponseSchema,
  mfaVerifyRequestSchema,
  resetPasswordRequestSchema,
  sessionInfoSchema,
  sessionListSchema,
} from '@boho/validation';
import type { z } from 'zod';
import { ApiError } from '../../common/api-error.js';
import type { RequestContext } from '../../common/context.js';
import { cookiesOf } from '../../common/context.middleware.js';
import { clearSessionCookies, REFRESH_COOKIE } from '../../common/cookies.js';
import { Body, Ctx, Params } from '../../common/decorators.js';
import { Endpoint } from '../../common/endpoint.js';
import { AuthService } from './auth.service.js';
import { SessionService } from './session.service.js';
import { Req } from '@nestjs/common';
import type { ContextRequest } from '../../common/context.js';

const LOGIN_LIMITS = [
  { by: 'ip' as const, limit: 30, windowSeconds: 60 },
  { by: 'body.email' as const, limit: 10, windowSeconds: 15 * 60 },
];

@Controller()
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  @Endpoint({
    method: 'post', path: '/auth/login', auth: 'public', status: 200,
    body: loginRequestSchema, response: loginResponseSchema,
    summary: 'Anmeldung mit E-Mail und Passwort', tags: ['auth'],
    requirements: ['AUTH-001', 'AUTH-005', 'AUTH-006', 'AUTH-008', 'AUTH-009', 'AUTH-017'],
    rateLimits: LOGIN_LIMITS,
  })
  login(@Ctx() ctx: RequestContext, @Body() body: z.infer<typeof loginRequestSchema>, @Res({ passthrough: true }) res: Response) {
    return this.auth.login(res, ctx, body);
  }

  @Endpoint({
    method: 'post', path: '/auth/mfa/verify', auth: 'public', status: 200,
    body: mfaVerifyRequestSchema, response: authenticatedResponseSchema,
    summary: 'Zweiten Faktor (TOTP oder Wiederherstellungscode) bestätigen', tags: ['auth'],
    requirements: ['AUTH-006', 'AUTH-007', 'SEC-017'],
    rateLimits: [{ by: 'ip', limit: 30, windowSeconds: 60 }],
  })
  verifyMfa(@Ctx() ctx: RequestContext, @Body() body: z.infer<typeof mfaVerifyRequestSchema>, @Res({ passthrough: true }) res: Response) {
    return this.auth.verifyMfa(res, ctx, body);
  }

  @Endpoint({
    method: 'post', path: '/auth/mfa/setup', auth: 'public', status: 200,
    body: mfaSetupRequestSchema, response: mfaSetupResponseSchema,
    summary: 'TOTP-Geheimnis für die Einrichtung erzeugen', tags: ['auth'], requirements: ['AUTH-006', 'SEC-009'],
    rateLimits: [{ by: 'ip', limit: 20, windowSeconds: 60 }],
  })
  setupMfa(@Ctx() ctx: RequestContext, @Body() body: z.infer<typeof mfaSetupRequestSchema>) {
    return this.auth.setupMfa(ctx, body);
  }

  @Endpoint({
    method: 'post', path: '/auth/mfa/activate', auth: 'public', status: 200,
    body: mfaActivateRequestSchema, response: mfaActivateResponseSchema,
    summary: '2FA aktivieren und Wiederherstellungscodes erhalten', tags: ['auth'], requirements: ['AUTH-006', 'AUTH-007'],
    rateLimits: [{ by: 'ip', limit: 20, windowSeconds: 60 }],
  })
  activateMfa(@Ctx() ctx: RequestContext, @Body() body: z.infer<typeof mfaActivateRequestSchema>, @Res({ passthrough: true }) res: Response) {
    return this.auth.activateMfa(res, ctx, body);
  }

  @Endpoint({
    method: 'post', path: '/auth/refresh', auth: 'public', status: 200, csrf: true,
    response: authenticatedResponseSchema,
    summary: 'Access Token erneuern (Refresh-Token-Rotation)', tags: ['auth'], requirements: ['AUTH-003', 'AUTH-004', 'SEC-005'],
    rateLimits: [{ by: 'ip', limit: 60, windowSeconds: 60 }],
  })
  async refresh(@Ctx() ctx: RequestContext, @Req() req: ContextRequest, @Res({ passthrough: true }) res: Response) {
    const session = await this.sessions.refresh(res, ctx, cookiesOf(req)[REFRESH_COOKIE]);
    return { status: 'AUTHENTICATED' as const, session };
  }

  @Endpoint({
    method: 'post', path: '/auth/logout', auth: ['user', 'platform'], status: 204, response: null,
    summary: 'Abmelden (aktuelle Sitzung widerrufen)', tags: ['auth'], requirements: ['AUTH-015', 'AUTH-017'],
  })
  async logout(@Ctx() ctx: RequestContext, @Res({ passthrough: true }) res: Response) {
    const p = ctx.principal!;
    if (p.type !== 'user' && p.type !== 'platform') throw new ApiError(403, 'FORBIDDEN');
    await this.sessions.revoke(p.sessionId, 'logout', ctx, p.type === 'user' ? p.tenantId : null, p.userId, 'auth.logout');
    clearSessionCookies(res, this.sessions.cookieSettings);
  }

  @Endpoint({
    method: 'post', path: '/auth/logout-all', auth: ['user', 'platform'], status: 204, response: null,
    summary: 'Alle Sitzungen des Benutzers widerrufen', tags: ['auth'], requirements: ['AUTH-015'],
  })
  async logoutAll(@Ctx() ctx: RequestContext, @Res({ passthrough: true }) res: Response) {
    const p = ctx.principal!;
    if (p.type !== 'user' && p.type !== 'platform') throw new ApiError(403, 'FORBIDDEN');
    await this.auth.logoutAll(ctx, p.userId, p.type === 'user' ? p.tenantId : null);
    clearSessionCookies(res, this.sessions.cookieSettings);
  }

  @Endpoint({
    method: 'get', path: '/auth/me', auth: ['user', 'platform', 'employee'], response: sessionInfoSchema,
    summary: 'Angemeldeter Prinzipal, Mandant, Standort und Permissions', tags: ['auth'], requirements: ['PERM-006', 'I18N-001'],
  })
  async me(@Ctx() ctx: RequestContext) {
    const p = ctx.principal!;
    if (p.type === 'employee') {
      return {
        principal: { type: 'employee', id: p.employeeId, email: null, displayName: null, locale: 'fr' },
        tenant: null,
        locationId: p.locationId,
        permissions: ctx.permissionKeys ?? [],
        mfaEnabled: false,
      };
    }
    if (p.type === 'device') throw new ApiError(403, 'FORBIDDEN');
    return this.sessions.sessionInfo(p.userId, p.type === 'user' ? p.tenantId : null, ctx.locationId ?? null);
  }

  @Endpoint({
    method: 'post', path: '/auth/password/change', auth: ['user', 'platform'], status: 200,
    body: changePasswordRequestSchema, response: authenticatedResponseSchema,
    summary: 'Eigenes Passwort ändern (alle anderen Sitzungen werden abgemeldet)', tags: ['auth'], requirements: ['AUTH-001', 'AUTH-002', 'SEC-017'],
    rateLimits: [{ by: 'principal', limit: 10, windowSeconds: 15 * 60 }],
  })
  async changePassword(@Ctx() ctx: RequestContext, @Body() body: z.infer<typeof changePasswordRequestSchema>, @Res({ passthrough: true }) res: Response) {
    const p = ctx.principal!;
    if (p.type !== 'user' && p.type !== 'platform') throw new ApiError(403, 'FORBIDDEN');
    const session = await this.auth.changePassword(res, ctx, p.userId, p.type === 'user' ? p.tenantId : null, body);
    return { status: 'AUTHENTICATED' as const, session };
  }

  @Endpoint({
    method: 'post', path: '/auth/password/forgot', auth: 'public', status: 202, body: forgotPasswordRequestSchema, response: null,
    summary: 'Link zum Zurücksetzen anfordern (Antwort immer 202)', tags: ['auth'], requirements: ['AUTH-009', 'AUTH-010'],
    rateLimits: [{ by: 'ip', limit: 10, windowSeconds: 15 * 60 }, { by: 'body.email', limit: 3, windowSeconds: 15 * 60 }],
  })
  async forgot(@Ctx() ctx: RequestContext, @Body() body: z.infer<typeof forgotPasswordRequestSchema>) {
    await this.auth.forgotPassword(ctx, body.email);
  }

  @Endpoint({
    method: 'post', path: '/auth/password/reset', auth: 'public', status: 204, body: resetPasswordRequestSchema, response: null,
    summary: 'Passwort mit Einmal-Token zurücksetzen', tags: ['auth'], requirements: ['AUTH-002', 'AUTH-010'],
    rateLimits: [{ by: 'ip', limit: 10, windowSeconds: 15 * 60 }],
  })
  async reset(@Ctx() ctx: RequestContext, @Body() body: z.infer<typeof resetPasswordRequestSchema>) {
    await this.auth.resetPassword(ctx, body);
  }

  @Endpoint({
    method: 'get', path: '/auth/sessions', auth: ['user', 'platform'], response: sessionListSchema,
    summary: 'Aktive Sitzungen des Benutzers', tags: ['auth'], requirements: ['AUTH-015'],
  })
  listSessions(@Ctx() ctx: RequestContext) {
    const p = ctx.principal!;
    if (p.type !== 'user' && p.type !== 'platform') throw new ApiError(403, 'FORBIDDEN');
    return this.auth.listSessions(p.userId, p.sessionId);
  }

  @Endpoint({
    method: 'delete', path: '/auth/sessions/:id', auth: ['user', 'platform'], status: 204, params: idParamsSchema, response: null,
    summary: 'Eine eigene Sitzung widerrufen', tags: ['auth'], requirements: ['AUTH-015'],
  })
  async revokeSession(@Ctx() ctx: RequestContext, @Params() params: z.infer<typeof idParamsSchema>) {
    const p = ctx.principal!;
    if (p.type !== 'user' && p.type !== 'platform') throw new ApiError(403, 'FORBIDDEN');
    await this.auth.revokeOwnSession(ctx, p.userId, p.type === 'user' ? p.tenantId : null, params.id);
  }
}
