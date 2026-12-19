import { Injectable } from '@nestjs/common';
import { FieldCipher, TokenSigner } from '@boho/auth';
import type { AppConfig } from '../config.js';

/** Laufzeiten (AUTH-003: Access Token höchstens 15 Minuten). */
export const ACCESS_TTL_SECONDS = 15 * 60;
export const CHALLENGE_TTL_SECONDS = 5 * 60;
export const WEB_SESSION_TTL_SECONDS = 7 * 24 * 3600;
export const WEB_SESSION_IDLE_SECONDS = 24 * 3600;
export const EMPLOYEE_SESSION_TTL_SECONDS = 12 * 3600;
export const PAIRING_CODE_TTL_SECONDS = 10 * 60;
export const RESET_TOKEN_TTL_SECONDS = 30 * 60;

@Injectable()
export class SecurityService {
  readonly tokens: TokenSigner;
  readonly cipher: FieldCipher;

  constructor(readonly config: AppConfig) {
    this.tokens = new TokenSigner(config.JWT_SECRET);
    this.cipher = FieldCipher.fromEnv(config.FIELD_ENCRYPTION_KEYS);
  }
}
