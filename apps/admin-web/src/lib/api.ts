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

/** Binärer Rumpf (Upload, SEC-011): wird unverändert als application/octet-stream gesendet. */
export class BinaryBody {
  constructor(readonly data: Blob) {}
}

async function raw(method: string, path: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { accept: 'application/json' };
  const binary = body instanceof BinaryBody;
  if (body !== undefined) headers['content-type'] = binary ? 'application/octet-stream' : 'application/json';
  if (method !== 'GET') {
    const csrf = typeof document === 'undefined' ? undefined : readCookie(document.cookie, 'boho_csrf');
    if (csrf) headers['x-csrf-token'] = csrf;
  }
  return fetch(`${BASE}${path}`, {
    method,
    headers,
    credentials: 'same-origin',
    body: body === undefined ? undefined : binary ? body.data : JSON.stringify(body),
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

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  let res = await raw(method, path, body);
  if (res.status === 401 && !path.startsWith('/auth/login') && !path.startsWith('/auth/refresh') && !path.startsWith('/auth/mfa')) {
    if (await refreshOnce()) res = await raw(method, path, body);
  }
  return res;
}

async function fail(res: Response): Promise<never> {
  const data: unknown = await res.json().catch(() => ({}));
  const err = (data as { error?: { code?: string }; correlationId?: string }) ?? {};
  throw new ApiError(res.status, err.error?.code ?? 'INTERNAL_ERROR', err.correlationId);
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await send(method, path, body);
  if (res.status === 204) return undefined as T;
  if (!res.ok) return fail(res);
  return (await res.json().catch(() => ({}))) as T;
}

/** Datei hochladen (Inhalt wird serverseitig geprüft, SEC-011). */
export function apiUpload<T>(path: string, file: Blob): Promise<T> {
  return api<T>('POST', path, new BinaryBody(file));
}

/** Datei herunterladen und im Browser speichern (Export, CAT-019). */
export async function apiDownload(path: string): Promise<void> {
  const res = await send('GET', path);
  if (!res.ok) return fail(res);
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'download';
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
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
