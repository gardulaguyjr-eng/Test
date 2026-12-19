import { hash, verify } from '@node-rs/argon2';
import type { Algorithm } from '@node-rs/argon2';

/** Wert von Algorithm.Argon2id (const enum, mit isolatedModules nicht direkt nutzbar). */
const ARGON2ID = 2 as Algorithm;

/**
 * Argon2id-Parameter (AUTH-001). Mindestwerte nach OWASP Password Storage Cheat Sheet
 * (m = 19 MiB, t = 2, p = 1). Die Parameter stehen im Hash, eine spätere Erhöhung ist möglich.
 */
export interface Argon2Params {
  memoryCost: number; // KiB
  timeCost: number;
  parallelism: number;
}

export const DEFAULT_ARGON2_PARAMS: Argon2Params = { memoryCost: 19_456, timeCost: 2, parallelism: 1 };

export async function hashSecret(secret: string, params: Argon2Params = DEFAULT_ARGON2_PARAMS): Promise<string> {
  return hash(secret, { algorithm: ARGON2ID, ...params });
}

export async function verifySecret(encoded: string, secret: string): Promise<boolean> {
  try {
    return await verify(encoded, secret);
  } catch {
    return false;
  }
}

/** Liest die Parameter aus einem PHC-String ($argon2id$v=19$m=..,t=..,p=..$...). */
export function parseArgon2Params(encoded: string): (Argon2Params & { algorithm: string }) | null {
  const m = /^\$(argon2(?:id|i|d))\$v=\d+\$m=(\d+),t=(\d+),p=(\d+)\$/.exec(encoded);
  if (!m) return null;
  return { algorithm: m[1]!, memoryCost: Number(m[2]), timeCost: Number(m[3]), parallelism: Number(m[4]) };
}

/** true, wenn der Hash schwächer als die aktuellen Parameter ist und neu berechnet werden sollte. */
export function needsRehash(encoded: string, params: Argon2Params = DEFAULT_ARGON2_PARAMS): boolean {
  const p = parseArgon2Params(encoded);
  if (!p) return true;
  return (
    p.algorithm !== 'argon2id' ||
    p.memoryCost < params.memoryCost ||
    p.timeCost < params.timeCost ||
    p.parallelism < params.parallelism
  );
}

/** Ein fester Dummy-Hash, damit Anmeldungen mit unbekannter E-Mail gleich lange dauern. */
let dummyHash: Promise<string> | undefined;
export function getDummyHash(): Promise<string> {
  dummyHash ??= hashSecret('boho-timing-equalizer-not-a-password');
  return dummyHash;
}
