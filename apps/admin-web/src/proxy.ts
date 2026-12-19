import { NextResponse, type NextRequest } from 'next/server';

/**
 * Leitet /api/v1/* zur Laufzeit an die API weiter (gleicher Ursprung für HttpOnly-Cookies, SameSite=Strict).
 * Bewusst hier statt in next.config rewrites(): diese werden beim Build festgeschrieben,
 * die API-Adresse muss aber pro Umgebung zur Laufzeit konfigurierbar sein.
 */
export function proxy(req: NextRequest) {
  const target = new URL(req.nextUrl.pathname + req.nextUrl.search, process.env.API_INTERNAL_URL ?? 'http://localhost:4000');
  return NextResponse.rewrite(target);
}

export const config = { matcher: '/api/v1/:path*' };
