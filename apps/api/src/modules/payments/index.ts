import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';

export const PaymentsControllers = [PaymentsController];
export const PaymentsServices = [PaymentsService];
export { PAYMENT_PROVIDERS, providerRegistry, type PaymentProviders } from './providers.js';
