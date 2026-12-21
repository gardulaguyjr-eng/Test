/** Fehler der Bridge mit HTTP-Status und stabilem Code (wie `ApiError` der Cloud). */
export class BridgeError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(code);
  }
}
