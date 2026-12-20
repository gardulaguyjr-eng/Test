import { Module, type DynamicModule, type Provider } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import type { NotificationProvider } from '@boho/integrations';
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
import { AdminControllers, AdminServices } from './modules/admin/index.js';
import { CatalogControllers, CatalogServices } from './modules/catalog/index.js';
import { FloorControllers, FloorServices } from './modules/floor/index.js';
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
}

@Module({})
export class AppModule {
  static register(options: AppModuleOptions): DynamicModule {
    const configProvider: Provider = { provide: APP_CONFIG, useValue: options.config };
    const withConfig = <T>(cls: new (c: AppConfig) => T): Provider => ({ provide: cls, useFactory: (c: AppConfig) => new cls(c), inject: [APP_CONFIG] });
    return {
      module: AppModule,
      controllers: [HealthController, AuthController, DevicesController, ...AdminControllers, ...CatalogControllers, ...FloorControllers],
      providers: [
        configProvider,
        withConfig(DatabaseService),
        withConfig(RedisService),
        withConfig(SecurityService),
        { provide: NOTIFICATION_PROVIDER, useValue: options.notifications ?? new LogNotificationProvider() },
        AuditService,
        PermissionService,
        RateLimitService,
        SessionService,
        AuthService,
        DevicesService,
        ...AdminServices,
        ...CatalogServices,
        ...FloorServices,
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
    };
  }
}
