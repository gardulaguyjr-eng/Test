/** Captcha-Prüfung (RES/GV öffentliche Formulare, ab Phase 4). Anbieter: DEC offen. */
export interface CaptchaVerifier {
  verify(token: string, remoteIp?: string): Promise<boolean>;
}

/** Nur für Tests: akzeptiert genau ein festes Test-Token. */
export class TestCaptchaVerifier implements CaptchaVerifier {
  constructor(private readonly acceptedToken = 'test-pass') {}
  verify(token: string): Promise<boolean> {
    return Promise.resolve(token === this.acceptedToken);
  }
}

/**
 * Malwareprüfung für Uploads (SEC-011, SEC-019). Produktiv: ClamAV (`ClamAvScanner` in
 * `@boho/integrations/node`). Ist der Scanner nicht erreichbar, wirft `scan` – die Datei wird dann
 * nicht angenommen (kein „ungeprüft freigeben“).
 */
export interface FileScanner {
  /** Name für den Nachweis am Datensatz, z. B. `clamav` oder `test` */
  readonly engine: string;
  scan(content: Uint8Array, filename: string): Promise<{ clean: boolean; signature?: string }>;
}

/** EICAR-Testsignatur wird erkannt, alles andere gilt als sauber. Nur für Entwicklung und Tests. */
export class TestFileScanner implements FileScanner {
  readonly engine = 'test';
  scan(content: Uint8Array, _filename: string): Promise<{ clean: boolean; signature?: string }> {
    const text = new TextDecoder().decode(content);
    return Promise.resolve(text.includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE') ? { clean: false, signature: 'EICAR' } : { clean: true });
  }
}

/**
 * Fiskalisierungs-Schnittstelle (ACC-0xx, DEC-018): heute gibt es in Luxemburg keine
 * Pflicht; die Noop-Variante hält den Einbaupunkt frei.
 */
export interface FiscalAdapter {
  readonly name: string;
  signReceipt(payload: { tenantId: string; receiptId: string; totalCents: number }): Promise<{ signature: string | null }>;
}

export class NoopFiscalAdapter implements FiscalAdapter {
  readonly name = 'noop';
  signReceipt(): Promise<{ signature: string | null }> {
    return Promise.resolve({ signature: null });
  }
}

/**
 * Ablage für Dateien (Bilder, später PDF und Exporte). Schlüssel werden vom System erzeugt, nie aus
 * Benutzereingaben übernommen. Entwicklung: `LocalFsObjectStorage`; S3-kompatibel nach der
 * Hosting-Entscheidung (Q-TEC-01).
 */
export interface ObjectStorage {
  put(key: string, content: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
}

export class InMemoryObjectStorage implements ObjectStorage {
  private readonly files = new Map<string, Uint8Array>();
  put(key: string, content: Uint8Array): Promise<void> {
    this.files.set(key, content);
    return Promise.resolve();
  }
  get(key: string): Promise<Uint8Array | null> {
    return Promise.resolve(this.files.get(key) ?? null);
  }
}
