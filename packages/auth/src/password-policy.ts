import { COMMON_PASSWORDS } from './common-passwords.js';

/**
 * Passwortrichtlinie (AUTH-002): mindestens 12 Zeichen, keine Zeichenklassen-Pflicht,
 * Prüfung gegen eine lokal vorgehaltene Liste häufiger/kompromittierter Passwörter.
 */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export type PasswordViolation = 'TOO_SHORT' | 'TOO_LONG' | 'COMMON' | 'CONTAINS_EMAIL' | 'REPETITIVE';

export function checkPasswordPolicy(password: string, context: { email?: string } = {}): PasswordViolation[] {
  const violations: PasswordViolation[] = [];
  const length = [...password].length;
  if (length < PASSWORD_MIN_LENGTH) violations.push('TOO_SHORT');
  if (length > PASSWORD_MAX_LENGTH) violations.push('TOO_LONG');
  const normalized = password.toLowerCase().replace(/\s+/g, '');
  if (COMMON_PASSWORDS.has(normalized) || isSequenceOrRepeat(normalized)) violations.push('COMMON');
  if (context.email) {
    const local = context.email.toLowerCase().split('@')[0] ?? '';
    if (local.length >= 4 && normalized.includes(local)) violations.push('CONTAINS_EMAIL');
  }
  if (new Set(password).size < 4) violations.push('REPETITIVE');
  return violations;
}

function isSequenceOrRepeat(value: string): boolean {
  if (value.length === 0) return false;
  if (/^(.)\1+$/.test(value)) return true;
  const sequences = ['0123456789012345678901234567890', 'abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz', 'qwertyuiopasdfghjklzxcvbnmqwertyuiop', 'azertyuiopqsdfghjklmwxcvbnazertyuiop', 'qwertzuiopasdfghjklyxcvbnmqwertzuiop'];
  return sequences.some((s) => s.includes(value) || [...s].reverse().join('').includes(value));
}
