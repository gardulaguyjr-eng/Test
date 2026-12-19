import { Controller, Inject } from '@nestjs/common';
import { z } from 'zod';
import {
  auditListSchema,
  auditQuerySchema,
  auditVerifyResponseSchema,
  createEmployeeRequestSchema,
  createLocationRequestSchema,
  createRoleRequestSchema,
  createTenantRequestSchema,
  createUserRequestSchema,
  employeeDtoSchema,
  employeeListSchema,
  idParamsSchema,
  locationDtoSchema,
  locationListSchema,
  permissionCatalogSchema,
  putSettingRequestSchema,
  roleDtoSchema,
  roleListSchema,
  setPinRequestSchema,
  setRolesRequestSchema,
  settingDtoSchema,
  settingKeyParamsSchema,
  settingListSchema,
  tenantDtoSchema,
  tenantListSchema,
  updateEmployeeRequestSchema,
  updateRoleRequestSchema,
  updateUserRequestSchema,
  userDtoSchema,
  userListSchema,
  uuidSchema,
} from '@boho/validation';
import { tenantOf, type RequestContext } from '../../common/context.js';
import { Body, Ctx, Params, Query } from '../../common/decorators.js';
import { Endpoint } from '../../common/endpoint.js';
import { EmployeesService } from './employees.service.js';
import { AuditQueryService, LocationsService, PlatformService, SettingsService } from './misc.service.js';
import { RolesService } from './roles.service.js';
import { UsersService } from './users.service.js';

type Id = z.infer<typeof idParamsSchema>;
const settingsQuerySchema = z.strictObject({ locationId: uuidSchema.optional() });

@Controller()
export class UsersController {
  constructor(@Inject(UsersService) private readonly users: UsersService) {}

  @Endpoint({ method: 'get', path: '/users', auth: ['user'], permission: 'user.manage', response: userListSchema, summary: 'Benutzer des Mandanten', tags: ['users'], requirements: ['TEN-004', 'PERM-006'] })
  list(@Ctx() ctx: RequestContext) {
    return this.users.list(tenantOf(ctx.principal));
  }

  @Endpoint({ method: 'post', path: '/users', auth: ['user'], permission: 'user.manage', body: createUserRequestSchema, response: userDtoSchema, summary: 'Benutzer anlegen und Rollen zuweisen', tags: ['users'], requirements: ['TEN-004', 'PERM-003', 'AUTH-002', 'AUD-004'] })
  create(@Ctx() ctx: RequestContext, @Body() body: z.infer<typeof createUserRequestSchema>) {
    return this.users.create(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'patch', path: '/users/:id', auth: ['user'], permission: 'user.manage', params: idParamsSchema, body: updateUserRequestSchema, response: userDtoSchema, summary: 'Mitgliedschaft aktivieren/deaktivieren, Ablaufdatum, Sprache', tags: ['users'], requirements: ['PERM-009', 'DB-008', 'I18N-001'] })
  update(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: z.infer<typeof updateUserRequestSchema>) {
    return this.users.update(ctx, tenantOf(ctx.principal), p.id, body);
  }

  @Endpoint({ method: 'put', path: '/users/:id/roles', auth: ['user'], permission: 'user.manage', params: idParamsSchema, body: setRolesRequestSchema, response: userDtoSchema, summary: 'Rollenzuweisungen je Standort ersetzen', tags: ['users'], requirements: ['PERM-003', 'PERM-008', 'SEC-017'] })
  setRoles(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: z.infer<typeof setRolesRequestSchema>) {
    return this.users.setRoles(ctx, tenantOf(ctx.principal), p.id, body.roleAssignments);
  }

  @Endpoint({ method: 'post', path: '/users/:id/unlock', auth: ['user'], permission: 'user.manage', status: 200, params: idParamsSchema, response: userDtoSchema, summary: 'Gesperrtes Konto entsperren', tags: ['users'], requirements: ['AUTH-008'] })
  unlock(@Ctx() ctx: RequestContext, @Params() p: Id) {
    return this.users.unlock(ctx, tenantOf(ctx.principal), p.id);
  }
}

@Controller()
export class RolesController {
  constructor(@Inject(RolesService) private readonly roles: RolesService) {}

  @Endpoint({ method: 'get', path: '/permissions', auth: ['user'], permission: ['role.manage', 'user.manage'], response: permissionCatalogSchema, summary: 'Permission-Katalog', tags: ['roles'], requirements: ['PERM-001'] })
  catalog() {
    return this.roles.catalog();
  }

  @Endpoint({ method: 'get', path: '/roles', auth: ['user'], permission: ['role.manage', 'user.manage'], response: roleListSchema, summary: 'Rollen des Mandanten', tags: ['roles'], requirements: ['PERM-002', 'PERM-010'] })
  list(@Ctx() ctx: RequestContext) {
    return this.roles.list(tenantOf(ctx.principal));
  }

  @Endpoint({ method: 'post', path: '/roles', auth: ['user'], permission: 'role.manage', body: createRoleRequestSchema, response: roleDtoSchema, summary: 'Eigene Rolle anlegen', tags: ['roles'], requirements: ['PERM-004', 'PERM-010', 'DB-012'] })
  create(@Ctx() ctx: RequestContext, @Body() body: z.infer<typeof createRoleRequestSchema>) {
    return this.roles.create(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'patch', path: '/roles/:id', auth: ['user'], permission: 'role.manage', params: idParamsSchema, body: updateRoleRequestSchema, response: roleDtoSchema, summary: 'Eigene Rolle ändern (Systemrollen unveränderlich)', tags: ['roles'], requirements: ['PERM-008', 'PERM-010', 'DB-008'] })
  update(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: z.infer<typeof updateRoleRequestSchema>) {
    return this.roles.update(ctx, tenantOf(ctx.principal), p.id, body);
  }
}

@Controller()
export class EmployeesController {
  constructor(@Inject(EmployeesService) private readonly employees: EmployeesService) {}

  @Endpoint({ method: 'get', path: '/employees', auth: ['user'], permission: 'user.manage', response: employeeListSchema, summary: 'Mitarbeiter (Kasse)', tags: ['employees'], requirements: ['STF-001'] })
  list(@Ctx() ctx: RequestContext) {
    return this.employees.list(tenantOf(ctx.principal));
  }

  @Endpoint({ method: 'post', path: '/employees', auth: ['user'], permission: 'user.manage', body: createEmployeeRequestSchema, response: employeeDtoSchema, summary: 'Mitarbeiter mit PIN anlegen', tags: ['employees'], requirements: ['STF-001', 'STF-002', 'AUTH-013'] })
  create(@Ctx() ctx: RequestContext, @Body() body: z.infer<typeof createEmployeeRequestSchema>) {
    return this.employees.create(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'patch', path: '/employees/:id', auth: ['user'], permission: 'user.manage', params: idParamsSchema, body: updateEmployeeRequestSchema, response: employeeDtoSchema, summary: 'Mitarbeiter ändern, aktiv/inaktiv', tags: ['employees'], requirements: ['STF-001', 'DB-008'] })
  update(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: z.infer<typeof updateEmployeeRequestSchema>) {
    return this.employees.update(ctx, tenantOf(ctx.principal), p.id, body);
  }

  @Endpoint({ method: 'put', path: '/employees/:id/pin', auth: ['user'], permission: 'user.manage', params: idParamsSchema, body: setPinRequestSchema, response: employeeDtoSchema, summary: 'PIN neu setzen (hebt Sperre auf)', tags: ['employees'], requirements: ['AUTH-013'] })
  setPin(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: z.infer<typeof setPinRequestSchema>) {
    return this.employees.setPin(ctx, tenantOf(ctx.principal), p.id, body.pin);
  }

  @Endpoint({ method: 'put', path: '/employees/:id/roles', auth: ['user'], permission: 'user.manage', params: idParamsSchema, body: setRolesRequestSchema, response: employeeDtoSchema, summary: 'Rollenzuweisungen eines Mitarbeiters ersetzen', tags: ['employees'], requirements: ['STF-002', 'PERM-003', 'PERM-008'] })
  setRoles(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: z.infer<typeof setRolesRequestSchema>) {
    return this.employees.setRoles(ctx, tenantOf(ctx.principal), p.id, body.roleAssignments);
  }
}

@Controller()
export class TenantAdminController {
  constructor(
    @Inject(LocationsService) private readonly locations: LocationsService,
    @Inject(AuditQueryService) private readonly audit: AuditQueryService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  @Endpoint({ method: 'get', path: '/locations', auth: ['user'], response: locationListSchema, summary: 'Standorte des Mandanten', tags: ['locations'], requirements: ['TEN-003'] })
  listLocations(@Ctx() ctx: RequestContext) {
    return this.locations.list(tenantOf(ctx.principal));
  }

  @Endpoint({ method: 'post', path: '/locations', auth: ['user'], permission: 'settings.edit', body: createLocationRequestSchema, response: locationDtoSchema, summary: 'Standort anlegen', tags: ['locations'], requirements: ['TEN-003', 'GEN-002', 'GEN-003'] })
  createLocation(@Ctx() ctx: RequestContext, @Body() body: z.infer<typeof createLocationRequestSchema>) {
    return this.locations.create(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'get', path: '/audit-logs', auth: ['user'], permission: 'audit.view', query: auditQuerySchema, response: auditListSchema, summary: 'Audit-Log des Mandanten', tags: ['audit'], requirements: ['AUD-001', 'AUD-002'] })
  listAudit(@Ctx() ctx: RequestContext, @Query() q: z.infer<typeof auditQuerySchema>) {
    return this.audit.list(tenantOf(ctx.principal), q);
  }

  @Endpoint({ method: 'get', path: '/audit-logs/verify', auth: ['user'], permission: 'audit.view', response: auditVerifyResponseSchema, summary: 'Hash-Kette des Audit-Logs prüfen', tags: ['audit'], requirements: ['AUD-003'] })
  verifyAudit(@Ctx() ctx: RequestContext) {
    return this.audit.verify(tenantOf(ctx.principal));
  }

  @Endpoint({ method: 'get', path: '/settings', auth: ['user'], permission: 'settings.edit', query: settingsQuerySchema, response: settingListSchema, summary: 'Wirksame Einstellungen', tags: ['settings'], requirements: ['GEN-004', 'TEN-004'] })
  listSettings(@Ctx() ctx: RequestContext, @Query() q: z.infer<typeof settingsQuerySchema>) {
    return this.settings.list(tenantOf(ctx.principal), q.locationId ?? null);
  }

  @Endpoint({ method: 'put', path: '/settings/:key', auth: ['user'], permission: 'settings.edit', params: settingKeyParamsSchema, body: putSettingRequestSchema, response: settingDtoSchema, summary: 'Neue Version einer Einstellung mit Gültigkeitsdatum', tags: ['settings'], requirements: ['GEN-004', 'AUD-004'] })
  putSetting(@Ctx() ctx: RequestContext, @Params() p: z.infer<typeof settingKeyParamsSchema>, @Body() body: z.infer<typeof putSettingRequestSchema>) {
    return this.settings.put(ctx, tenantOf(ctx.principal), p.key, body);
  }
}

@Controller()
export class PlatformController {
  constructor(@Inject(PlatformService) private readonly platform: PlatformService) {}

  @Endpoint({ method: 'get', path: '/platform/tenants', auth: ['platform'], permission: 'tenant.manage', response: tenantListSchema, summary: 'Mandanten (Plattform)', tags: ['platform'], requirements: ['TEN-005', 'PERM-002'] })
  list() {
    return this.platform.list();
  }

  @Endpoint({ method: 'post', path: '/platform/tenants', auth: ['platform'], permission: 'tenant.manage', body: createTenantRequestSchema, response: tenantDtoSchema, summary: 'Mandant mit Standort und Inhaber anlegen', tags: ['platform'], requirements: ['TEN-005', 'TEN-003', 'AUD-004'] })
  create(@Ctx() ctx: RequestContext, @Body() body: z.infer<typeof createTenantRequestSchema>) {
    return this.platform.create(ctx, body);
  }
}
