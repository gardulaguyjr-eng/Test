import { OpenApiGeneratorV31, OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { errorResponseSchema } from '@boho/validation';
import { ROUTES } from '../common/endpoint.js';

/** OpenAPI 3.1 aus den Routen-Definitionen (ARC-005). Eine Quelle für Code und Dokumentation. */
export function buildOpenApiDocument(version = '0.1.0'): Record<string, unknown> {
  const registry = new OpenAPIRegistry();
  registry.registerComponent('securitySchemes', 'cookieSession', { type: 'apiKey', in: 'cookie', name: 'boho_at' });
  registry.registerComponent('securitySchemes', 'bearer', { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' });
  const error = { description: 'Fehler (nur Code, Texte über Übersetzungsdateien)', content: { 'application/json': { schema: errorResponseSchema } } };

  for (const r of [...ROUTES].sort((a, b) => (a.path + a.method).localeCompare(b.path + b.method))) {
    const status = String(r.status ?? (r.method === 'post' ? 201 : 200));
    const responses: Record<string, unknown> = {
      [status]: r.response
        ? { description: 'OK', content: { 'application/json': { schema: r.response } } }
        : r.fileResponse
          ? { description: 'Datei', content: Object.fromEntries(r.fileResponse.contentTypes.map((c) => [c, { schema: { type: 'string', format: 'binary' } }])) }
          : { description: 'Keine Inhalte' },
      400: error,
      429: error,
    };
    if (r.auth !== 'public') Object.assign(responses, { 401: error, 403: error });
    registry.registerPath({
      method: r.method,
      path: `/api/v1${r.path.replace(/:([a-zA-Z]+)/g, '{$1}')}`,
      summary: r.summary,
      description: [
        `Anforderungen: ${r.requirements.join(', ')}`,
        r.auth === 'public' ? 'Öffentlich (abschließende Ausnahme, siehe SECURITY.md).' : `Prinzipal: ${r.auth.join(', ')}`,
        r.permission ? `Permission: ${[r.permission].flat().join(' oder ')}` : '',
      ].filter(Boolean).join('\n\n'),
      tags: r.tags,
      ...(r.auth === 'public' ? {} : { security: r.auth.includes('device') || r.auth.includes('employee') ? [{ bearer: [] }] : [{ cookieSession: [] }] }),
      request: {
        ...(r.params ? { params: r.params as never } : {}),
        ...(r.query ? { query: r.query as never } : {}),
        ...(r.body ? { body: { content: { 'application/json': { schema: r.body } } } } : {}),
        ...(r.rawBody ? { body: { description: `Binär, höchstens ${r.rawBody.maxBytes} Bytes`, content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } } } } : {}),
      },
      responses: responses as never,
    });
  }
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: { title: 'BOHO OS API', version, description: 'Cloud-API von BOHO OS (Phase 1: Fundament).' },
    servers: [{ url: '/' }],
  }) as unknown as Record<string, unknown>;
}
