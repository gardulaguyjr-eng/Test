import { BridgeError } from '../core/errors.js';
import type { PairingHandler } from '../http/lan.controller.js';
import { CloudError } from './cloud-client.js';

export interface PairingDeps {
  pairDevice(body: { code: string; publicKeyPem: string; appVersion?: string }): Promise<{ deviceId: string; locationId: string }>;
  /** lädt die Stammdaten neu, damit das neue Gerät sofort ein Token bekommt */
  refresh(): Promise<unknown>;
  locationId: string;
}

/**
 * Kopplung über die Bridge (Modul 2.10, AUTH-010). Die Cloud prüft Code, Ablauf und Gerätetyp;
 * die Bridge lehnt Geräte eines anderen Standorts ab und reicht Fehlercodes unverändert weiter.
 */
export function createPairingHandler(deps: PairingDeps): PairingHandler {
  return async (body) => {
    let r: { deviceId: string; locationId: string };
    try {
      r = await deps.pairDevice(body);
    } catch (e) {
      if (e instanceof CloudError) throw new BridgeError(e.status >= 500 ? 503 : e.status, e.status >= 500 ? 'CLOUD_UNAVAILABLE' : e.code);
      throw new BridgeError(503, 'CLOUD_UNAVAILABLE');
    }
    if (r.locationId !== deps.locationId) throw new BridgeError(409, 'PAIRING_WRONG_LOCATION');
    await deps.refresh().catch(() => undefined); // Gerät erscheint spätestens beim nächsten Abgleich
    return { deviceId: r.deviceId, locationId: r.locationId };
  };
}
