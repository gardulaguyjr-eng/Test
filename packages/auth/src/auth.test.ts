import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { SignJWT, importPKCS8 } from 'jose';
import { describe, expect, it } from 'vitest';
import {
  AUDIENCE,
  DEFAULT_ARGON2_PARAMS,
  FieldCipher,
  TokenSigner,
  base32Decode,
  base32Encode,
  checkPasswordPolicy,
  checkPinPolicy,
  generatePairingCode,
  generateRecoveryCodes,
  generateTotpSecret,
  hashSecret,
  hotp,
  isLocked,
  isValidDevicePublicKey,
  needsRehash,
  normalizeCode,
  parseArgon2Params,
  registerFailure,
  registerSuccess,
  sha256,
  totp,
  verifyDeviceAssertion,
  verifySecret,
  verifyTotp,
} from './index.js';

describe('[AUTH-001] Argon2id', () => {
  it('[AUTH-001] hasht mit Argon2id und mindestens den OWASP-Parametern', async () => {
    const h = await hashSecret('correct horse battery staple');
    const p = parseArgon2Params(h);
    expect(p?.algorithm).toBe('argon2id');
    expect(p?.memoryCost).toBeGreaterThanOrEqual(19_456);
    expect(p?.timeCost).toBeGreaterThanOrEqual(2);
    expect(await verifySecret(h, 'correct horse battery staple')).toBe(true);
    expect(await verifySecret(h, 'wrong')).toBe(false);
    expect(await verifySecret('not-a-hash', 'x')).toBe(false);
  });

  it('[AUTH-001] erkennt veraltete Parameter (needsRehash)', async () => {
    const weak = await hashSecret('x'.repeat(12), { memoryCost: 8192, timeCost: 1, parallelism: 1 });
    expect(needsRehash(weak, DEFAULT_ARGON2_PARAMS)).toBe(true);
    const strong = await hashSecret('x'.repeat(12));
    expect(needsRehash(strong)).toBe(false);
  });
});

describe('[AUTH-002] Passwortrichtlinie', () => {
  it.each([
    ['kurz', ['TOO_SHORT']],
    ['password1234', ['COMMON']],
    ['123456789012', ['COMMON']],
    ['aaaaaaaaaaaaaaa', ['COMMON', 'REPETITIVE']],
    ['Lange Passphrase ohne Zwang', []],
  ])('[AUTH-002] %s', (pw, expected) => {
    expect(checkPasswordPolicy(pw).sort()).toEqual([...expected].sort());
  });

  it('[AUTH-002] keine erzwungenen Zeichenklassen, aber E-Mail-Teil verboten', () => {
    expect(checkPasswordPolicy('nurkleinbuchstabenlang')).toEqual([]);
    expect(checkPasswordPolicy('marie.dupont-geheim', { email: 'marie.dupont@example.com' })).toContain('CONTAINS_EMAIL');
  });

  it('[AUTH-002] Länge wird in Zeichen gezählt, maximal 128', () => {
    expect(checkPasswordPolicy('é'.repeat(6) + 'abcdef')).toEqual([]);
    expect(checkPasswordPolicy('ab1'.repeat(50))).toContain('TOO_LONG');
  });
});

describe('[AUTH-006] TOTP (RFC 6238)', () => {
  const rfcSecret = Buffer.from('12345678901234567890');
  it.each([
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ])('[AUTH-006] RFC-Testvektor T=%i', (t, expected) => {
    expect(hotp(rfcSecret, BigInt(Math.floor(t / 30)), 8)).toBe(expected);
  });

  it('[AUTH-006] akzeptiert ±1 Zeitschritt und verhindert Wiederverwendung', () => {
    const secret = generateTotpSecret();
    const now = 1_800_000_000_000;
    const code = totp(secret, now);
    const step = verifyTotp(secret, code, { nowMs: now });
    expect(step).not.toBeNull();
    expect(verifyTotp(secret, code, { nowMs: now + 30_000 })).not.toBeNull();
    expect(verifyTotp(secret, code, { nowMs: now + 90_000 })).toBeNull();
    expect(verifyTotp(secret, code, { nowMs: now, lastUsedStep: step })).toBeNull();
    expect(verifyTotp(secret, 'abcdef', { nowMs: now })).toBeNull();
  });

  it('base32 ist umkehrbar', () => {
    const bytes = randomBytes(20);
    expect(Buffer.from(base32Decode(base32Encode(bytes)))).toEqual(bytes);
    expect(() => base32Decode('!!')).toThrow(TypeError);
  });
});

describe('[AUTH-007] [AUTH-011] Codes', () => {
  it('[AUTH-007] erzeugt 10 eindeutige Wiederherstellungscodes', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
  });

  it('[AUTH-011] Kopplungscode ohne verwechselbare Zeichen, normalisierbar', () => {
    const code = generatePairingCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
    expect(normalizeCode(code.toLowerCase())).toBe(code.replace('-', ''));
    expect(sha256('x')).toHaveLength(64);
  });
});

describe('[SEC-009] [DB-014] Feldverschlüsselung', () => {
  const k1 = randomBytes(32);
  const k2 = randomBytes(32);

  it('[SEC-009] AES-256-GCM verschlüsselt und erkennt Manipulation', () => {
    const c = new FieldCipher({ v1: k1 }, 'v1');
    const enc = c.encrypt('JBSWY3DPEHPK3PXP', 'user:1');
    expect(enc).not.toContain('JBSWY3DPEHPK3PXP');
    expect(c.decrypt(enc, 'user:1')).toBe('JBSWY3DPEHPK3PXP');
    expect(() => c.decrypt(enc, 'user:2')).toThrow();
    const parts = enc.split(':');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => c.decrypt(parts.join(':'), 'user:1')).toThrow();
  });

  it('[SEC-010] Schlüsselrotation: alte Werte bleiben lesbar', () => {
    const old = new FieldCipher({ v1: k1 }, 'v1').encrypt('secret');
    const rotated = FieldCipher.fromEnv(`v1:${k1.toString('base64')},v2:${k2.toString('base64')}`);
    expect(rotated.decrypt(old)).toBe('secret');
    expect(rotated.needsReencrypt(old)).toBe(true);
    expect(rotated.needsReencrypt(rotated.encrypt('secret'))).toBe(false);
    expect(() => new FieldCipher({ v1: randomBytes(16) }, 'v1')).toThrow(RangeError);
  });
});

describe('[AUTH-003] Tokens', () => {
  const signer = new TokenSigner('x'.repeat(48));

  it('[AUTH-003] Access Token läuft nach der TTL ab', async () => {
    const now = Math.floor(Date.now() / 1000);
    const t = await signer.sign({ typ: 'user', sub: 'u1', sid: 's1', tid: 't1' }, 900, now);
    const claims = await signer.verify(t, 'user');
    expect(claims.exp! - claims.iat!).toBe(900);
    await expect(signer.verify(t, 'user', new Date((now + 901) * 1000))).rejects.toThrow();
  });

  it('[AUTH-003] falscher Typ, falsches Geheimnis und Manipulation werden abgelehnt', async () => {
    const t = await signer.sign({ typ: 'mfa_challenge', sub: 'u1' }, 300);
    await expect(signer.verify(t, 'user')).rejects.toThrow();
    await expect(new TokenSigner('y'.repeat(48)).verify(t)).rejects.toThrow();
    await expect(signer.verify(t.slice(0, -2) + 'aa')).rejects.toThrow();
    expect(() => new TokenSigner('short')).toThrow(RangeError);
  });
});

describe('[AUTH-011] Gerätebehauptung (Ed25519)', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pub = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const priv = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  async function assertion(iss: string, ttl = 60, aud = AUDIENCE): Promise<string> {
    const key = await importPKCS8(priv, 'EdDSA');
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({}).setProtectedHeader({ alg: 'EdDSA' }).setIssuer(iss).setAudience(aud).setIssuedAt(now).setExpirationTime(now + ttl).sign(key);
  }

  it('[AUTH-011] gültige Behauptung wird akzeptiert', async () => {
    expect(await isValidDevicePublicKey(pub)).toBe(true);
    expect(await isValidDevicePublicKey('nope')).toBe(false);
    await expect(verifyDeviceAssertion(await assertion('dev-1'), pub, 'dev-1')).resolves.toBeTruthy();
  });

  it('[AUTH-011] falsches Gerät, falsche Zielgruppe oder zu lange Gültigkeit werden abgelehnt', async () => {
    await expect(verifyDeviceAssertion(await assertion('dev-2'), pub, 'dev-1')).rejects.toThrow();
    await expect(verifyDeviceAssertion(await assertion('dev-1', 60, 'other'), pub, 'dev-1')).rejects.toThrow();
    await expect(verifyDeviceAssertion(await assertion('dev-1', 3600), pub, 'dev-1')).rejects.toThrow();
  });
});

describe('[AUTH-008] Sperre nach Fehlversuchen', () => {
  it('[AUTH-008] 5 Fehlversuche → 15 min, danach steigend bis 24 h', () => {
    const now = new Date('2026-01-01T12:00:00Z');
    let s = { ...registerSuccess(), lockedNow: false };
    for (let i = 0; i < 4; i++) s = registerFailure(s, undefined, now);
    expect(s.lockedNow).toBe(false);
    s = registerFailure(s, undefined, now);
    expect(s.lockedNow).toBe(true);
    expect(s.lockedUntil!.getTime() - now.getTime()).toBe(15 * 60_000);
    expect(isLocked(s, now)).toBe(true);
    expect(isLocked(s, new Date(now.getTime() + 15 * 60_000 + 1))).toBe(false);
    for (let i = 0; i < 5; i++) s = registerFailure(s, undefined, now);
    expect(s.lockedUntil!.getTime() - now.getTime()).toBe(30 * 60_000);
    let big = { failedCount: 4, lockCount: 20, lockedUntil: null };
    const r = registerFailure(big, undefined, now);
    expect(r.lockedUntil!.getTime() - now.getTime()).toBe(24 * 60 * 60_000);
    big = registerSuccess() as typeof big;
    expect(big.lockCount).toBe(0);
  });
});

describe('[AUTH-013] PIN-Regeln', () => {
  it.each([
    ['1234', ['TRIVIAL']],
    ['0000', ['TRIVIAL']],
    ['9876', ['TRIVIAL']],
    ['12a4', ['FORMAT']],
    ['123', ['FORMAT']],
    ['1234567', ['FORMAT']],
    ['4831', []],
    ['290517', []],
  ])('[AUTH-013] %s', (pin, expected) => {
    expect(checkPinPolicy(pin)).toEqual(expected);
  });
});
