import { verifyDeviceAssertion } from '@boho/auth';
import { describe, expect, it } from 'vitest';
import { base64url, createDeviceKeys, publicKeyPem, signDeviceAssertion } from './device-key.js';

describe('[TST-051] [AUTH-010] [AUTH-011] Geräteschlüssel der Kasse', () => {
  it('erzeugt Ed25519 ohne exportierbaren privaten Schlüssel; die Bridge akzeptiert die Behauptung', async () => {
    const keys = await createDeviceKeys();
    expect(keys.privateKey.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('pkcs8', keys.privateKey)).rejects.toThrow();
    const pem = await publicKeyPem(keys.publicKey);
    expect(pem).toMatch(/^-----BEGIN PUBLIC KEY-----\n[A-Za-z0-9+/=\n]+\n-----END PUBLIC KEY-----\n$/);
    const deviceId = '0190f3a0-0000-7000-8000-000000000200';
    const aud = 'boho-bridge:0190f3a0-0000-7000-8000-000000000002';
    const jwt = await signDeviceAssertion(deviceId, keys.privateKey, aud, Date.now());
    const payload = await verifyDeviceAssertion(jwt, pem, deviceId, 120, aud);
    expect(payload).toMatchObject({ iss: deviceId, aud, typ: 'device_assertion' });
    expect((payload.exp ?? 0) - (payload.iat ?? 0)).toBe(60);
    // falscher Empfänger, fremder Schlüssel und veraltete Zeit werden abgelehnt
    await expect(verifyDeviceAssertion(jwt, pem, deviceId, 120, 'boho-bridge:other')).rejects.toThrow();
    const other = await publicKeyPem((await createDeviceKeys()).publicKey);
    await expect(verifyDeviceAssertion(jwt, other, deviceId, 120, aud)).rejects.toThrow();
    const old = await signDeviceAssertion(deviceId, keys.privateKey, aud, Date.now() - 10 * 60_000);
    await expect(verifyDeviceAssertion(old, pem, deviceId, 120, aud)).rejects.toThrow();
  });

  it('base64url ohne Auffüllzeichen', () => {
    expect(base64url(new Uint8Array([251, 255, 191]))).toBe('-_-_');
    expect(base64url(new Uint8Array([1]))).toBe('AQ');
  });
});
