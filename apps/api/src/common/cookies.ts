import type { Response } from 'express';
import { stringifySetCookie } from 'cookie';

export const ACCESS_COOKIE = 'boho_at';
export const REFRESH_COOKIE = 'boho_rt';
export const CSRF_COOKIE = 'boho_csrf';
export const CSRF_HEADER = 'x-csrf-token';

export interface CookieSettings {
  secure: boolean;
}

/**
 * Tokens nur in HttpOnly-Cookies (AUTH-005). SameSite=Strict; der CSRF-Cookie ist lesbar
 * (Double-Submit, SEC-005). Unter HTTPS mit __Host-Präfix wäre zusätzlich möglich (Phase 8).
 */
export function setSessionCookies(
  res: Response,
  s: CookieSettings,
  v: { accessToken: string; refreshToken: string; csrfToken: string; accessTtl: number; refreshTtl: number },
): void {
  res.append('Set-Cookie', stringifySetCookie({ name: ACCESS_COOKIE, value: v.accessToken,  httpOnly: true, secure: s.secure, sameSite: 'strict', path: '/api', maxAge: v.accessTtl }));
  res.append('Set-Cookie', stringifySetCookie({ name: REFRESH_COOKIE, value: v.refreshToken,  httpOnly: true, secure: s.secure, sameSite: 'strict', path: '/api/v1/auth', maxAge: v.refreshTtl }));
  res.append('Set-Cookie', stringifySetCookie({ name: CSRF_COOKIE, value: v.csrfToken,  httpOnly: false, secure: s.secure, sameSite: 'strict', path: '/', maxAge: v.refreshTtl }));
}

export function clearSessionCookies(res: Response, s: CookieSettings): void {
  res.append('Set-Cookie', stringifySetCookie({ name: ACCESS_COOKIE, value: '',  httpOnly: true, secure: s.secure, sameSite: 'strict', path: '/api', maxAge: 0 }));
  res.append('Set-Cookie', stringifySetCookie({ name: REFRESH_COOKIE, value: '',  httpOnly: true, secure: s.secure, sameSite: 'strict', path: '/api/v1/auth', maxAge: 0 }));
  res.append('Set-Cookie', stringifySetCookie({ name: CSRF_COOKIE, value: '',  httpOnly: false, secure: s.secure, sameSite: 'strict', path: '/', maxAge: 0 }));
}
