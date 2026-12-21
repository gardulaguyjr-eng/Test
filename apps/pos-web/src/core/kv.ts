/**
 * Kleiner Schlüssel-Wert-Speicher für Gerätedaten (Geräteschlüssel, Warteschlange). Im Browser
 * IndexedDB, damit auch nicht exportierbare Schlüssel (CryptoKey) erhalten bleiben; in Tests im Speicher.
 */
export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

export class MemoryStore implements KeyValueStore {
  private readonly data = new Map<string, unknown>();
  async get<T>(key: string) {
    return structuredClone(this.data.get(key)) as T | undefined;
  }
  async set(key: string, value: unknown) {
    this.data.set(key, structuredClone(value));
  }
  async delete(key: string) {
    this.data.delete(key);
  }
}

const STORE = 'kv';
const req = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

export async function openIdbStore(name = 'boho-pos'): Promise<KeyValueStore> {
  const open = indexedDB.open(name, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(STORE);
  const db = await req(open);
  const tx = (mode: IDBTransactionMode) => db.transaction(STORE, mode).objectStore(STORE);
  return {
    get: <T>(key: string) => req(tx('readonly').get(key)) as Promise<T | undefined>,
    set: async (key, value) => {
      await req(tx('readwrite').put(value, key));
    },
    delete: async (key) => {
      await req(tx('readwrite').delete(key));
    },
  };
}
