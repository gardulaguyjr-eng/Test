/** API-Client des Backoffice: gleicher Ursprung, Cookies, CSRF-Double-Submit (SEC-005), ein Refresh-Versuch bei 401. */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly correlationId: string | undefined,
  ) {
    super(code);
  }
}

const BASE = '/api/v1';

export function readCookie(cookieHeader: string, name: string): string | undefined {
  for (const part of cookieHeader.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

async function raw(method: string, path: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET') {
    const csrf = typeof document === 'undefined' ? undefined : readCookie(document.cookie, 'boho_csrf');
    if (csrf) headers['x-csrf-token'] = csrf;
  }
  return fetch(`${BASE}${path}`, {
    method,
    headers,
    credentials: 'same-origin',
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

let refreshing: Promise<boolean> | null = null;
function refreshOnce(): Promise<boolean> {
  // Parallele Anfragen teilen sich einen Refresh, sonst würde die Rotation als Wiederverwendung gelten (AUTH-004).
  refreshing ??= raw('POST', '/auth/refresh')
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res = await raw(method, path, body);
  if (res.status === 401 && !path.startsWith('/auth/login') && !path.startsWith('/auth/refresh') && !path.startsWith('/auth/mfa')) {
    if (await refreshOnce()) res = await raw(method, path, body);
  }
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = (data as { error?: { code?: string }; correlationId?: string }) ?? {};
    throw new ApiError(res.status, err.error?.code ?? 'INTERNAL_ERROR', err.correlationId);
  }
  return data as T;
}

export interface SessionInfo {
  principal: { type: string; id: string; email: string | null; displayName: string | null; locale: string };
  tenant: { id: string; slug: string; name: string } | null;
  locationId: string | null;
  permissions: string[];
  mfaEnabled: boolean;
}

export type LoginResponse =
  | { status: 'AUTHENTICATED'; session: SessionInfo }
  | { status: 'MFA_REQUIRED'; challengeToken: string }
  | { status: 'MFA_SETUP_REQUIRED'; challengeToken: string }
  | { status: 'TENANT_SELECTION_REQUIRED'; tenants: { slug: string; name: string }[] };
