import { Controller, Inject } from '@nestjs/common';
import type { z } from 'zod';
import type { PermissionKey } from '@boho/permissions';
import {
  areaDtoSchema,
  areaListSchema,
  combinationDtoSchema,
  combinationListSchema,
  createAreaRequestSchema,
  createCombinationRequestSchema,
  createPrinterRequestSchema,
  createStationRequestSchema,
  createTableRequestSchema,
  floorQuerySchema,
  idParamsSchema,
  locationQuerySchema,
  printerDtoSchema,
  printerListSchema,
  putAreaLayoutRequestSchema,
  putStationRoutesRequestSchema,
  stationDtoSchema,
  stationListSchema,
  tableDtoSchema,
  tableListSchema,
  tableQuerySchema,
  testPagePreviewSchema,
  testPageQuerySchema,
  updateAreaRequestSchema,
  updateCombinationRequestSchema,
  updatePrinterRequestSchema,
  updateStationRequestSchema,
  updateTableRequestSchema,
} from '@boho/validation';
import { tenantOf, type RequestContext } from '../../common/context.js';
import { Body, Ctx, Params, Query } from '../../common/decorators.js';
import { Endpoint } from '../../common/endpoint.js';
import { FloorService } from './floor.service.js';
import { StationsService } from './stations.service.js';

type Id = z.infer<typeof idParamsSchema>;
type In<T extends z.ZodType> = z.infer<T>;
/** Lesen: Tischplan-Pflege, Preis-/Artikelpflege (Bereichspreise, Stationen am Artikel) und Einstellungen. */
const READ: PermissionKey[] = ['table.layout.edit', 'settings.edit', 'product.edit', 'price.edit'];
const T = ['floor'];
const S = ['stations'];

@Controller()
export class FloorController {
  constructor(@Inject(FloorService) private readonly floor: FloorService) {}

  @Endpoint({ method: 'get', path: '/floor/areas', auth: ['user'], permission: READ, query: floorQuerySchema, response: areaListSchema, summary: 'Bereiche/Räume mit Kapazität und Summe der Tischplätze', tags: T, requirements: ['TBL-001'] })
  listAreas(@Ctx() ctx: RequestContext, @Query() q: In<typeof floorQuerySchema>) {
    return this.floor.listAreas(tenantOf(ctx.principal), q);
  }

  @Endpoint({ method: 'post', path: '/floor/areas', auth: ['user'], permission: 'table.layout.edit', body: createAreaRequestSchema, response: areaDtoSchema, summary: 'Bereich anlegen (Typ, Kapazität, wetterabhängig)', tags: T, requirements: ['TBL-001', 'I18N-004', 'AUD-004'] })
  createArea(@Ctx() ctx: RequestContext, @Body() body: In<typeof createAreaRequestSchema>) {
    return this.floor.createArea(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'patch', path: '/floor/areas/:id', auth: ['user'], permission: 'table.layout.edit', params: idParamsSchema, body: updateAreaRequestSchema, response: areaDtoSchema, summary: 'Bereich ändern oder archivieren (nur ohne aktive Tische)', tags: T, requirements: ['TBL-001', 'DB-008', 'DB-011', 'GEN-007'] })
  updateArea(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: In<typeof updateAreaRequestSchema>) {
    return this.floor.updateArea(ctx, tenantOf(ctx.principal), p.id, body);
  }

  @Endpoint({ method: 'put', path: '/floor/areas/:id/layout', auth: ['user'], permission: 'table.layout.edit', params: idParamsSchema, body: putAreaLayoutRequestSchema, response: tableListSchema, summary: 'Tischpositionen aus dem grafischen Editor speichern (eine Transaktion)', tags: T, requirements: ['TBL-002', 'DB-008', 'AUD-004'] })
  putLayout(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: In<typeof putAreaLayoutRequestSchema>) {
    return this.floor.putLayout(ctx, tenantOf(ctx.principal), p.id, body);
  }

  @Endpoint({ method: 'get', path: '/floor/tables', auth: ['user'], permission: READ, query: tableQuerySchema, response: tableListSchema, summary: 'Tische eines Standorts oder Bereichs', tags: T, requirements: ['TBL-002', 'TBL-003'] })
  listTables(@Ctx() ctx: RequestContext, @Query() q: In<typeof tableQuerySchema>) {
    return this.floor.listTables(tenantOf(ctx.principal), q);
  }

  @Endpoint({ method: 'post', path: '/floor/tables', auth: ['user'], permission: 'table.layout.edit', body: createTableRequestSchema, response: tableDtoSchema, summary: 'Tisch anlegen (Form, Größe, Position, Plätze, Attribute)', tags: T, requirements: ['TBL-002', 'TBL-003', 'AUD-004'] })
  createTable(@Ctx() ctx: RequestContext, @Body() body: In<typeof createTableRequestSchema>) {
    return this.floor.createTable(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'patch', path: '/floor/tables/:id', auth: ['user'], permission: 'table.layout.edit', params: idParamsSchema, body: updateTableRequestSchema, response: tableDtoSchema, summary: 'Tisch ändern, verschieben oder archivieren', tags: T, requirements: ['TBL-002', 'TBL-003', 'DB-008', 'DB-011', 'GEN-007'] })
  updateTable(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: In<typeof updateTableRequestSchema>) {
    return this.floor.updateTable(ctx, tenantOf(ctx.principal), p.id, body);
  }

  @Endpoint({ method: 'get', path: '/floor/combinations', auth: ['user'], permission: READ, query: floorQuerySchema, response: combinationListSchema, summary: 'Feste Tischkombinationen', tags: T, requirements: ['TBL-004'] })
  listCombinations(@Ctx() ctx: RequestContext, @Query() q: In<typeof floorQuerySchema>) {
    return this.floor.listCombinations(tenantOf(ctx.principal), q);
  }

  @Endpoint({ method: 'post', path: '/floor/combinations', auth: ['user'], permission: 'table.layout.edit', body: createCombinationRequestSchema, response: combinationDtoSchema, summary: 'Tischkombination mit eigener Platzspanne anlegen', tags: T, requirements: ['TBL-004', 'AUD-004'] })
  createCombination(@Ctx() ctx: RequestContext, @Body() body: In<typeof createCombinationRequestSchema>) {
    return this.floor.createCombination(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'patch', path: '/floor/combinations/:id', auth: ['user'], permission: 'table.layout.edit', params: idParamsSchema, body: updateCombinationRequestSchema, response: combinationDtoSchema, summary: 'Tischkombination ändern oder archivieren', tags: T, requirements: ['TBL-004', 'DB-008', 'DB-011', 'GEN-007'] })
  updateCombination(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: In<typeof updateCombinationRequestSchema>) {
    return this.floor.updateCombination(ctx, tenantOf(ctx.principal), p.id, body);
  }
}

@Controller()
export class StationsController {
  constructor(@Inject(StationsService) private readonly stations: StationsService) {}

  @Endpoint({ method: 'get', path: '/stations', auth: ['user'], permission: ['settings.edit', 'product.edit'], response: stationListSchema, summary: 'Produktionsstationen mit Druckrouten', tags: S, requirements: ['PRT-006', 'PRT-007', 'PRT-019'] })
  list(@Ctx() ctx: RequestContext) {
    return this.stations.listStations(tenantOf(ctx.principal));
  }

  @Endpoint({ method: 'post', path: '/stations', auth: ['user'], permission: 'settings.edit', body: createStationRequestSchema, response: stationDtoSchema, summary: 'Produktionsstation anlegen (Ausgabe, Einzel-/Sammelbon)', tags: S, requirements: ['PRT-006', 'PRT-007', 'PRT-019', 'AUD-004'] })
  create(@Ctx() ctx: RequestContext, @Body() body: In<typeof createStationRequestSchema>) {
    return this.stations.createStation(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'patch', path: '/stations/:id', auth: ['user'], permission: 'settings.edit', params: idParamsSchema, body: updateStationRequestSchema, response: stationDtoSchema, summary: 'Produktionsstation ändern oder archivieren', tags: S, requirements: ['PRT-007', 'PRT-019', 'DB-008', 'DB-011', 'GEN-007'] })
  update(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: In<typeof updateStationRequestSchema>) {
    return this.stations.updateStation(ctx, tenantOf(ctx.principal), p.id, body);
  }

  @Endpoint({ method: 'put', path: '/stations/:id/routes', auth: ['user'], permission: 'settings.edit', params: idParamsSchema, body: putStationRoutesRequestSchema, response: stationDtoSchema, summary: 'Druckrouten der Station ersetzen (Standard je Standort, Ausnahme je Bereich)', tags: S, requirements: ['PRT-006', 'AUD-004', 'DB-008'] })
  putRoutes(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: In<typeof putStationRoutesRequestSchema>) {
    return this.stations.putRoutes(ctx, tenantOf(ctx.principal), p.id, body);
  }

  @Endpoint({ method: 'get', path: '/printers', auth: ['user'], permission: 'settings.edit', query: locationQuerySchema, response: printerListSchema, summary: 'Netzwerkdrucker je Standort', tags: S, requirements: ['PRT-001', 'PRT-021'] })
  listPrinters(@Ctx() ctx: RequestContext, @Query() q: In<typeof locationQuerySchema>) {
    return this.stations.listPrinters(tenantOf(ctx.principal), q);
  }

  @Endpoint({ method: 'post', path: '/printers', auth: ['user'], permission: 'settings.edit', body: createPrinterRequestSchema, response: printerDtoSchema, summary: 'Drucker per IP/Hostname anlegen (Codepage, Papierbreite, Ersatzdrucker)', tags: S, requirements: ['PRT-001', 'PRT-016', 'PRT-017', 'PRT-021', 'AUD-004'] })
  createPrinter(@Ctx() ctx: RequestContext, @Body() body: In<typeof createPrinterRequestSchema>) {
    return this.stations.createPrinter(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'patch', path: '/printers/:id', auth: ['user'], permission: 'settings.edit', params: idParamsSchema, body: updatePrinterRequestSchema, response: printerDtoSchema, summary: 'Drucker ändern oder archivieren (nicht, solange Routen ihn nutzen)', tags: S, requirements: ['PRT-005', 'PRT-021', 'DB-008', 'DB-011', 'GEN-007'] })
  updatePrinter(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: In<typeof updatePrinterRequestSchema>) {
    return this.stations.updatePrinter(ctx, tenantOf(ctx.principal), p.id, body);
  }

  @Endpoint({ method: 'get', path: '/printers/:id/test-page', auth: ['user'], permission: 'settings.edit', params: idParamsSchema, query: testPageQuerySchema, response: testPagePreviewSchema, summary: 'Vorschau der Testseite (Sonderzeichen, Lineal, Stile) in Codepage und Papierbreite des Druckers', tags: S, requirements: ['PRT-012', 'PRT-016', 'PRT-017', 'PRT-024'] })
  testPage(@Ctx() ctx: RequestContext, @Params() p: Id, @Query() q: In<typeof testPageQuerySchema>) {
    const own = ctx.principal?.type === 'user' ? ctx.principal.locale : undefined;
    const locale = q.locale ?? (own === 'de' || own === 'en' ? own : 'fr');
    return this.stations.testPagePreview(tenantOf(ctx.principal), p.id, locale);
  }
}
