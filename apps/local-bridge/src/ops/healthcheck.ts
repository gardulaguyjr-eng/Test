/**
 * Gesundheitsprüfung für den Container (OPS-007): fragt `GET /lan/v1/health` auf der eigenen Bridge ab und
 * endet mit 0 nur bei `ready: true`. Die Kette wird gegen die lokale CA geprüft (BRIDGE_TLS_CA_FILE);
 * der Hostname nicht, weil der Aufruf über 127.0.0.1 geht.
 */
import { readFileSync } from 'node:fs';
import { request as httpsRequest } from 'node:https';
import { request as httpRequest } from 'node:http';

const port = Number(process.env.BRIDGE_PORT ?? 8443);
const caFile = process.env.BRIDGE_TLS_CA_FILE;
const tls = Boolean(process.env.BRIDGE_TLS_CERT_FILE);
const options = { host: '127.0.0.1', port, path: '/lan/v1/health', method: 'GET', timeout: 4000 };
const req = tls
  ? httpsRequest({ ...options, ca: caFile ? readFileSync(caFile) : undefined, checkServerIdentity: () => undefined })
  : httpRequest(options);
req.on('response', (res) => {
  let body = '';
  res.setEncoding('utf8');
  res.on('data', (c: string) => (body += c));
  res.on('end', () => {
    try {
      process.exit(res.statusCode === 200 && (JSON.parse(body) as { ready?: boolean }).ready === true ? 0 : 1);
    } catch {
      process.exit(1);
    }
  });
});
req.on('timeout', () => req.destroy(new Error('timeout')));
req.on('error', () => process.exit(1));
req.end();
