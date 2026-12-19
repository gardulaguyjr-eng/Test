import { ApiError } from './api';

/** Übersetzbarer Fehlerschlüssel für eine API-Antwort (keine Rohtexte der API anzeigen). */
export function errorKey(e: unknown): string {
  return `errors.${e instanceof ApiError ? e.code : 'INTERNAL_ERROR'}`;
}
