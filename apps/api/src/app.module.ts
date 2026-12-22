import { Module, type DynamicModule, type Provider } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { SimulatedPaymentProvider, TestFileScanner, type FileScanner, type NotificationProvider, type ObjectStorage } from '@boho/integrations';
import { ClamAvScanner, LocalFsObjectStorage } from '@boho/integrations/node';
import { AuthGuard } from './common/auth.guard.js';
import { ApiExceptionFilter } from './common/exception.filter.js';
import { ResponseInterceptor } from './common/response.interceptor.js';
import type { AppConfig } from './config.js';
import { AuditService } from './infra/audit.service.js';
import { DatabaseService } from './infra/database.service.js';
import { LogNotificationProvider, NOTIFICATION_PROVIDER } from './infra/notifications.js';
import { PermissionService } from './infra/permission.service.js';
import { RateLimitService } from './infra/rate-limit.service.js';
import { RedisService } from './infra/redis.service.js';
import { SecurityService } from './infra/security.service.js';
import { FILE_SCANNER, OBJECT_STORAGE } from './infra/tokens.js';
import { AdminControllers, AdminServices } from './modules/admin/index.js';
import { CatalogControllers, CatalogServices } from './modules/catalog/index.js';
import { FloorControllers, FloorServices } from './modules/floor/index.js';
import { FinanceControllers, FinanceServices } from './modules/finance/index.js';
import { VouchersControllers, VouchersServices } from './modules/vouchers/index.js';
import { DepositsControllers, DepositsServices } from './modules/deposits/index.js';
import { CustomersControllers, CustomersServices } from './modules/customers/index.js';
import { FilesControllers, FilesServices } from './modules/files/index.js';
import { SyncControllers, SyncServices } from './modules/sync/index.js';
import { PAYMENT_PROVIDERS, PaymentsControllers, PaymentsServices, providerRegistry, type PaymentProviders } from './modules/payments/index.js';
import { AuthController } from './modules/auth/auth.controller.js';
import { AuthService } from './modules/auth/auth.service.js';
import { SessionService } from './modules/auth/session.service.js';
import { DevicesController } from './modules/devices/devices.controller.js';
import { DevicesService } from './modules/devices/devices.service.js';
import { HealthController } from './modules/health/health.controller.js';

export const APP_CONFIG = Symbol('APP_CONFIG');


export interface AppModuleOptions {
  config: AppConfig;
  notifications?: NotificationProvider;
  /** Nur für Tests: Scanner bzw. Speicher ersetzen */
  fileScanner?: FileScanner;
  objectStorage?: ObjectStorage;
  /** Nur für Tests: Zahlungsanbieter ersetzen */
  paymentProviders?: PaymentProviders;
}

/** Simulator nur außerhalb der Produktion und nur mit eigenem Webhook-Geheimnis (PAY-023, DEC-066) */
function defaultPaymentProviders(c: AppConfig): PaymentProviders {
  if (c.APP_ENV === 'production' || !c.PAYMENT_SIMULATOR_WEBHOOK_SECRET) return providerRegistry({});
  return providerRegistry({ SIMULATOR: new SimulatedPaymentProvider({ testAmountRules: true, terminalApproveAfterMs: c.PAYMENT_SIMULATOR_APPROVE_MS, webhookSecret: c.PAYMENT_SIMULATOR_WEBHOOK_SECRET }) });
}

@Module({})
export class AppModule {
  static register(options: AppModuleOptions): DynamicModule {
    const configProvider: Provider = { provide: APP_CONFIG, useValue: options.config };
    const withConfig = <T>(cls: new (c: AppConfig) => T): Provider => ({ provide: cls, useFactory: (c: AppConfig) => new cls(c), inject: [APP_CONFIG] });
    return {
      module: AppModule,
      controllers: [HealthController, AuthController, DevicesController, ...AdminControllers, ...CatalogControllers, ...FloorControllers, ...FilesControllers, ...SyncControllers, ...FinanceControllers, ...PaymentsControllers, ...VouchersControllers, ...DepositsControllers, ...CustomersControllers],
      providers: [
        configProvider,
        withConfig(DatabaseService),
        withConfig(RedisService),
        withConfig(SecurityService),
        { provide: NOTIFICATION_PROVIDER, useValue: options.notifications ?? new LogNotificationProvider() },
        {
          provide: FILE_SCANNER,
          useValue: options.fileScanner ?? (options.config.FILE_SCANNER === 'clamav' ? new ClamAvScanner({ host: options.config.CLAMAV_HOST, port: options.config.CLAMAV_PORT }) : new TestFileScanner()),
        },
        { provide: OBJECT_STORAGE, useValue: options.objectStorage ?? new LocalFsObjectStorage(options.config.FILE_STORAGE_DIR) },
        AuditService,
        PermissionService,
        RateLimitService,
        SessionService,
        AuthService,
        DevicesService,
        ...AdminServices,
        ...CatalogServices,
        ...FloorServices,
        ...FinanceServices,
        ...VouchersServices,
        ...DepositsServices,
        ...CustomersServices,
        ...FilesServices,
        ...SyncServices,
        ...PaymentsServices,
        { provide: PAYMENT_PROVIDERS, useValue: options.paymentProviders ?? defaultPaymentProviders(options.config) },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
    };
  }
}
