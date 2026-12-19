'use client';
import { createContext, useContext } from 'react';
import type { SessionInfo } from './api';

export const SessionCtx = createContext<SessionInfo | null>(null);
export function useSession(): SessionInfo {
  const s = useContext(SessionCtx);
  if (!s) throw new Error('SessionCtx missing');
  return s;
}
