import { randomUUID, type KeyObject } from 'node:crypto';
import { SignJWT, jwtVerify, errors as joseErrors, importSPKI, importJWK, type JWTPayload, type CryptoKey, type JWK } from 'jose';

/** Arten von Tokens der API. */
export type TokenType = 'user' | 'employee' | 'platform' | 'device' | 'mfa_challenge';

export interface AccessClaims {
  typ: TokenType;
  /** Subjekt: userId, employeeId oder deviceId */
  sub: string;
  /** Sitzung (Widerruf, AUTH-012/015) */
  sid?: string;
  /** Mandant */
  tid?: string;
  /** Mitgliedschaft */
  mid?: string;
  /** Gerät */
  did?: string;
  /** Standort (Gerätebindung) */
  lid?: string;
  /** Zweck einer MFA-Challenge */
  purpose?: 'verify' | 'setup';
}

export const ISSUER = 'boho-os';
export const AUDIENCE = 'boho-api';

export class TokenSigner {
  private readonly key: Uint8Array;

  constructor(secret: string) {
    if (Buffer.byteLength(secret) < 32) throw new RangeError('token secret must be at least 32 bytes');
    this.key = new TextEncoder().encode(secret);
  }

  async sign(claims: AccessClaims, ttlSeconds: number, nowSeconds = Math.floor(Date.now() / 1000)): Promise<string> {
    const { sub, ...rest } = claims;
    return new SignJWT({ ...rest })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(sub)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt(nowSeconds)
      .setExpirationTime(nowSeconds + ttlSeconds)
      .setJti(randomUUID()) // eindeutig, auch bei gleichen Claims in derselben Sekunde
      .sign(this.key);
  }

  /** Verifiziert Signatur, Aussteller, Zielgruppe, Ablauf und – falls angegeben – den Typ. */
  async verify(token: string, expected?: TokenType | TokenType[], currentDate?: Date): Promise<AccessClaims & JWTPayload> {
    const { payload } = await jwtVerify(token, this.key, {
      issuer: ISSUER,
      audience: AUDIENCE,
      algorithms: ['HS256'],
      ...(currentDate ? { currentDate } : {}),
    });
    const claims = payload as AccessClaims & JWTPayload;
    if (typeof claims.sub !== 'string' || typeof claims.typ !== 'string') throw new TokenError('malformed');
    if (expected) {
      const list = Array.isArray(expected) ? expected : [expected];
      if (!list.includes(claims.typ)) throw new TokenError('wrong_type');
    }
    return claims;
  }
}

export class TokenError extends Error {
  constructor(public readonly reason: string) {
    super(`token error: ${reason}`);
  }
}

export function isJoseError(err: unknown): boolean {
  return err instanceof joseErrors.JOSEError;
}

/**
 * Gerätebehauptung (AUTH-011): Das Gerät signiert mit seinem privaten Ed25519-Schlüssel ein
 * kurzlebiges JWT (iss = deviceId, aud = boho-api). Die API prüft mit dem registrierten
 * öffentlichen Schlüssel (SPKI-PEM).
 */
export async function verifyDeviceAssertion(
  assertion: string,
  publicKeyPem: string,
  deviceId: string,
  maxAgeSeconds = 120,
  /** Empfänger: Cloud-API (Standard) oder Local Bridge eines Standorts */
  audience: string = AUDIENCE,
): Promise<JWTPayload> {
  const key = await importSPKI(publicKeyPem, 'EdDSA');
  const { payload } = await jwtVerify(assertion, key, {
    issuer: deviceId,
    audience,
    algorithms: ['EdDSA'],
    maxTokenAge: `${maxAgeSeconds}s`,
  });
  if (typeof payload.exp !== 'number' || payload.exp - (payload.iat ?? 0) > maxAgeSeconds) {
    throw new TokenError('assertion_lifetime_too_long');
  }
  return payload;
}

/**
 * Erzeugt eine Gerätebehauptung (Gegenstück zu `verifyDeviceAssertion`): die Local Bridge meldet
 * sich damit bei der Cloud an (Modul 2.9). Lebensdauer 60 s, eindeutige jti gegen Wiederholung.
 */
export function signDeviceAssertion(deviceId: string, privateKey: KeyObject | CryptoKey, audience: string = AUDIENCE): Promise<string> {
  return new SignJWT({ typ: 'device_assertion' })
    .setProtectedHeader({ alg: 'EdDSA' })
    .setIssuer(deviceId)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime('60s')
    .setJti(randomUUID())
    .sign(privateKey);
}

/** Prüft, ob ein öffentlicher Schlüssel ein gültiger Ed25519-SPKI-PEM ist. */
export async function isValidDevicePublicKey(pem: string): Promise<boolean> {
  try {
    await importSPKI(pem, 'EdDSA');
    return true;
  } catch {
    return false;
  }
}

export type { CryptoKey, JWK };
export { importJWK };
