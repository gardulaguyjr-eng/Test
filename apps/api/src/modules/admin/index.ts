import { EmployeesController, PlatformController, RolesController, TenantAdminController, UsersController } from './admin.controller.js';
import { EmployeesService } from './employees.service.js';
import { AuditQueryService, LocationsService, PlatformService, SettingsService } from './misc.service.js';
import { RolesService } from './roles.service.js';
import { UsersService } from './users.service.js';

export const AdminControllers = [UsersController, RolesController, EmployeesController, TenantAdminController, PlatformController];
export const AdminServices = [UsersService, RolesService, EmployeesService, LocationsService, AuditQueryService, SettingsService, PlatformService];
