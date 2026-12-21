/**
 * Geräteschlüssel des Tablets (AUTH-010, AUTH-011): Ed25519 über WebCrypto. Der private Schlüssel ist
 * nicht exportierbar und verlässt das Gerät nie; nur der öffentliche Schlüssel geht bei der Kopplung
 * an die Cloud. Anmeldung an der Bridge mit einer kurzlebigen, signierten Gerätebehauptung (60 s).
 */
const b64 = (bytes: Uint8Array) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};
export const base64url = (bytes: Uint8Array) => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const utf8 = (s: string) => new TextEncoder().encode(s);

export async function createDeviceKeys(): Promise<CryptoKeyPair> {
  return (await crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify'])) as CryptoKeyPair;
}

export async function publicKeyPem(key: CryptoKey): Promise<string> {
  const der = new Uint8Array(await crypto.subtle.exportKey('spki', key));
  const lines = b64(der).match(/.{1,64}/g) ?? [];
  return `-----BEGIN PUBLIC KEY-----\n${lines.join('\n')}\n-----END PUBLIC KEY-----\n`;
}

/** Signierte Gerätebehauptung (JWT, EdDSA) wie `signDeviceAssertion` in `@boho/auth`. */
export async function signDeviceAssertion(deviceId: string, privateKey: CryptoKey, audience: string, nowMs: number): Promise<string> {
  const iat = Math.floor(nowMs / 1000);
  const header = base64url(utf8(JSON.stringify({ alg: 'EdDSA' })));
  const payload = base64url(utf8(JSON.stringify({ typ: 'device_assertion', iss: deviceId, aud: audience, iat, exp: iat + 60, jti: crypto.randomUUID() })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, privateKey, utf8(`${header}.${payload}`)));
  return `${header}.${payload}.${base64url(sig)}`;
}

/** Gespeicherte Identität eines gekoppelten Tablets */
export interface DeviceIdentity {
  deviceId: string;
  locationId: string;
  keys: CryptoKeyPair;
}
