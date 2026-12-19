import { NextResponse, type NextRequest } from 'next/server';

/**
 * 1. /api/v1/* wird zur Laufzeit an die API weitergeleitet (gleicher Ursprung für HttpOnly-Cookies,
 *    SameSite=Strict; DEC-049). rewrites() in next.config würden beim Build festgeschrieben.
 * 2. Alle Seiten erhalten eine Content-Security-Policy mit Nonce je Anfrage – Skripte ohne
 *    'unsafe-inline' (SEC-004). Next.js übernimmt die Nonce aus dem Request-Header automatisch.
 */
export function proxy(req: NextRequest) {
  if (req.nextUrl.pathname.startsWith('/api/v1/')) {
    const target = new URL(req.nextUrl.pathname + req.nextUrl.search, process.env.API_INTERNAL_URL ?? 'http://localhost:4000');
    return NextResponse.rewrite(target);
  }

  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV === 'development';
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');

  const headers = new Headers(req.headers);
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set('Content-Security-Policy', csp);
  return res;
}

export const config = {
  matcher: [
    '/api/v1/:path*',
    { source: '/((?!_next/static|_next/image|favicon.ico).*)', missing: [{ type: 'header', key: 'next-router-prefetch' }, { type: 'header', key: 'purpose', value: 'prefetch' }] },
  ],
};
