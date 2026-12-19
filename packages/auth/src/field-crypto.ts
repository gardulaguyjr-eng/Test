import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Feldverschlüsselung AES-256-GCM (SEC-009, DB-014). Format: `<keyId>:<iv>:<tag>:<ciphertext>`
 * (base64url). Mehrere Schlüssel ermöglichen Rotation; verschlüsselt wird immer mit dem aktuellen.
 */
export class FieldCipher {
  private readonly keys: Map<string, Buffer>;

  constructor(
    keys: Record<string, Buffer>,
    private readonly currentKeyId: string,
  ) {
    this.keys = new Map(Object.entries(keys));
    for (const [id, key] of this.keys) {
      if (key.length !== 32) throw new RangeError(`field encryption key ${id} must be 32 bytes`);
      if (!/^[a-z0-9]+$/i.test(id)) throw new RangeError('invalid key id');
    }
    if (!this.keys.has(currentKeyId)) throw new RangeError('current key id not in keyring');
  }

  /** Format der Umgebungsvariable: "v1:<base64>,v2:<base64>"; der letzte Eintrag ist aktuell. */
  static fromEnv(value: string): FieldCipher {
    const entries = value.split(',').map((e) => e.trim()).filter(Boolean);
    if (entries.length === 0) throw new RangeError('no field encryption keys configured');
    const keys: Record<string, Buffer> = {};
    let last = '';
    for (const entry of entries) {
      const idx = entry.indexOf(':');
      if (idx <= 0) throw new RangeError('invalid key entry');
      const id = entry.slice(0, idx);
      keys[id] = Buffer.from(entry.slice(idx + 1), 'base64');
      last = id;
    }
    return new FieldCipher(keys, last);
  }

  encrypt(plaintext: string, aad?: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.keys.get(this.currentKeyId)!, iv);
    if (aad) cipher.setAAD(Buffer.from(aad));
    const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [this.currentKeyId, iv.toString('base64url'), tag.toString('base64url'), ct.toString('base64url')].join(':');
  }

  decrypt(payload: string, aad?: string): string {
    const [keyId, iv, tag, ct] = payload.split(':');
    if (!keyId || !iv || !tag || ct === undefined) throw new TypeError('invalid ciphertext format');
    const key = this.keys.get(keyId);
    if (!key) throw new RangeError(`unknown key id ${keyId}`);
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
    if (aad) decipher.setAAD(Buffer.from(aad));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
  }

  /** true, wenn der Wert mit einem älteren Schlüssel verschlüsselt ist (Rotation, SEC-010). */
  needsReencrypt(payload: string): boolean {
    return payload.split(':')[0] !== this.currentKeyId;
  }
}
