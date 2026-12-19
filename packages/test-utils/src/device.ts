import { generateKeyPairSync, type KeyObject } from 'node:crypto';
import { SignJWT } from 'jose';

/** Simuliertes Gerät mit Ed25519-Schlüsselpaar (AUTH-011). */
export interface TestDevice {
  publicKeyPem: string;
  privateKey: KeyObject;
  assertion(deviceId: string, audience?: string): Promise<string>;
}

export function createTestDevice(): TestDevice {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  return {
    publicKeyPem,
    privateKey,
    assertion(deviceId: string, audience = 'boho-api') {
      return new SignJWT({ typ: 'device_assertion' })
        .setProtectedHeader({ alg: 'EdDSA' })
        .setIssuer(deviceId)
        .setAudience(audience)
        .setIssuedAt()
        .setExpirationTime('60s')
        .setJti(crypto.randomUUID())
        .sign(privateKey);
    },
  };
}
