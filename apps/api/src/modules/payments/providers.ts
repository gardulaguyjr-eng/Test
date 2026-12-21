import type { PaymentProvider } from '@boho/integrations';

/** Registrierte Zahlungsanbieter (PAY-023). In Produktion ist der Simulator nicht registriert. */
export type ProviderName = 'SIMULATOR';
export const PAYMENT_PROVIDERS = Symbol('PAYMENT_PROVIDERS');
export interface PaymentProviders {
  get(name: ProviderName): PaymentProvider | null;
}
export const providerRegistry = (entries: Partial<Record<ProviderName, PaymentProvider>>): PaymentProviders => ({ get: (n) => entries[n] ?? null });
