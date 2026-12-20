import { Controller, Inject } from '@nestjs/common';
import { z } from 'zod';
import { ALLERGEN_KEYS } from '@boho/domain';
import type { PermissionKey } from '@boho/permissions';
import {
  catalogMetaDtoSchema,
  categoryDtoSchema,
  categoryListSchema,
  courseDtoSchema,
  courseListSchema,
  createCategoryRequestSchema,
  createCourseRequestSchema,
  createLabelRequestSchema,
  createModifierGroupRequestSchema,
  createPosLayoutRequestSchema,
  createPriceListRequestSchema,
  createProductRequestSchema,
  createTaxClassRequestSchema,
  historyListSchema,
  historyParamsSchema,
  idParamsSchema,
  labelDtoSchema,
  labelListSchema,
  modifierGroupDtoSchema,
  modifierGroupListSchema,
  posLayoutDtoSchema,
  posLayoutListSchema,
  priceItemListSchema,
  priceListDtoSchema,
  priceListListSchema,
  pricePreviewDtoSchema,
  pricePreviewQuerySchema,
  productAvailabilityDtoSchema,
  productDtoSchema,
  productListSchema,
  productQuerySchema,
  putPriceItemsRequestSchema,
  setSoldOutRequestSchema,
  taxClassDtoSchema,
  taxClassListSchema,
  taxRateInputSchema,
  updateCategoryRequestSchema,
  updateCourseRequestSchema,
  updateLabelRequestSchema,
  updateModifierGroupRequestSchema,
  updatePosLayoutRequestSchema,
  updatePriceListRequestSchema,
  updateProductRequestSchema,
  updateTaxClassRequestSchema,
} from '@boho/validation';
import { forbidden } from '../../common/api-error.js';
import { tenantOf, type RequestContext } from '../../common/context.js';
import { Body, Ctx, Params, Query } from '../../common/decorators.js';
import { Endpoint } from '../../common/endpoint.js';
import { HistoryService } from './history.service.js';
import { PosLayoutsService } from './layouts.service.js';
import { MasterDataService } from './masterdata.service.js';
import { ModifiersService } from './modifiers.service.js';
import { PriceListsService } from './pricelists.service.js';
import { ProductsService } from './products.service.js';
import { TaxService } from './tax.service.js';

type Id = z.infer<typeof idParamsSchema>;
type In<T extends z.ZodType> = z.infer<T>;
const READ: PermissionKey[] = ['product.edit', 'price.edit'];
const T = ['catalog'];

@Controller()
export class TaxController {
  constructor(@Inject(TaxService) private readonly tax: TaxService) {}

  @Endpoint({ method: 'get', path: '/tax/classes', auth: ['user'], permission: ['settings.edit', ...READ], response: taxClassListSchema, summary: 'Steuerklassen mit Sätzen', tags: ['tax'], requirements: ['TAX-001', 'TAX-002'] })
  list(@Ctx() ctx: RequestContext) {
    return this.tax.list(tenantOf(ctx.principal));
  }

  @Endpoint({ method: 'post', path: '/tax/classes', auth: ['user'], permission: 'settings.edit', body: createTaxClassRequestSchema, response: taxClassDtoSchema, summary: 'Steuerklasse anlegen (Sätze nur aus Konfiguration)', tags: ['tax'], requirements: ['TAX-001', 'GEN-004', 'AUD-004'] })
  create(@Ctx() ctx: RequestContext, @Body() body: In<typeof createTaxClassRequestSchema>) {
    return this.tax.create(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'patch', path: '/tax/classes/:id', auth: ['user'], permission: 'settings.edit', params: idParamsSchema, body: updateTaxClassRequestSchema, response: taxClassDtoSchema, summary: 'Steuerklasse umbenennen oder archivieren', tags: ['tax'], requirements: ['TAX-001', 'DB-008', 'DB-011'] })
  update(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: In<typeof updateTaxClassRequestSchema>) {
    return this.tax.update(ctx, tenantOf(ctx.principal), p.id, body);
  }

  @Endpoint({ method: 'post', path: '/tax/classes/:id/rates', auth: ['user'], permission: 'settings.edit', params: idParamsSchema, body: taxRateInputSchema, response: taxClassDtoSchema, summary: 'Steuersatz mit Gültigkeitszeitraum hinzufügen (ohne Überschneidung)', tags: ['tax'], requirements: ['TAX-001', 'TAX-002', 'AUD-004'] })
  addRate(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: In<typeof taxRateInputSchema>) {
    return this.tax.addRate(ctx, tenantOf(ctx.principal), p.id, body);
  }

  @Endpoint({ method: 'post', path: '/tax/rates/:id/archive', auth: ['user'], permission: 'settings.edit', status: 200, params: idParamsSchema, response: taxClassDtoSchema, summary: 'Steuersatz archivieren (Sätze sind unveränderlich)', tags: ['tax'], requirements: ['TAX-001', 'DB-011', 'AUD-004'] })
  archiveRate(@Ctx() ctx: RequestContext, @Params() p: Id) {
    return this.tax.archiveRate(ctx, tenantOf(ctx.principal), p.id);
  }
}

@Controller()
export class MasterDataController {
  constructor(@Inject(MasterDataService) private readonly md: MasterDataService) {}

  @Endpoint({ method: 'get', path: '/catalog/meta', auth: ['user'], permission: READ, response: catalogMetaDtoSchema, summary: 'Allergen-Katalog (14 EU-Hauptallergene)', tags: T, requirements: ['CAT-007'] })
  meta() {
    return { allergenKeys: [...ALLERGEN_KEYS] };
  }

  @Endpoint({ method: 'get', path: '/catalog/categories', auth: ['user'], permission: READ, response: categoryListSchema, summary: 'Kategorien', tags: T, requirements: ['CAT-001'] })
  listCategories(@Ctx() ctx: RequestContext) {
    return this.md.listCategories(tenantOf(ctx.principal));
  }

  @Endpoint({ method: 'post', path: '/catalog/categories', auth: ['user'], permission: 'product.edit', body: createCategoryRequestSchema, response: categoryDtoSchema, summary: 'Kategorie anlegen', tags: T, requirements: ['CAT-001', 'I18N-004', 'GEN-007'] })
  createCategory(@Ctx() ctx: RequestContext, @Body() body: In<typeof createCategoryRequestSchema>) {
    return this.md.createCategory(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'patch', path: '/catalog/categories/:id', auth: ['user'], permission: 'product.edit', params: idParamsSchema, body: updateCategoryRequestSchema, response: categoryDtoSchema, summary: 'Kategorie ändern oder archivieren', tags: T, requirements: ['CAT-001', 'DB-008', 'DB-011', 'GEN-007'] })
  updateCategory(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: In<typeof updateCategoryRequestSchema>) {
    return this.md.updateCategory(ctx, tenantOf(ctx.principal), p.id, body);
  }

  @Endpoint({ method: 'get', path: '/catalog/courses', auth: ['user'], permission: READ, response: courseListSchema, summary: 'Gänge (Vorspeise, Hauptgang, Dessert …)', tags: T, requirements: ['POS-009'] })
  listCourses(@Ctx() ctx: RequestContext) {
    return this.md.listCourses(tenantOf(ctx.principal));
  }

  @Endpoint({ method: 'post', path: '/catalog/courses', auth: ['user'], permission: 'product.edit', body: createCourseRequestSchema, response: courseDtoSchema, summary: 'Gang anlegen', tags: T, requirements: ['POS-009', 'I18N-004'] })
  createCourse(@Ctx() ctx: RequestContext, @Body() body: In<typeof createCourseRequestSchema>) {
    return this.md.createCourse(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'patch', path: '/catalog/courses/:id', auth: ['user'], permission: 'product.edit', params: idParamsSchema, body: updateCourseRequestSchema, response: courseDtoSchema, summary: 'Gang ändern oder archivieren', tags: T, requirements: ['POS-009', 'DB-008', 'DB-011'] })
  updateCourse(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: In<typeof updateCourseRequestSchema>) {
    return this.md.updateCourse(ctx, tenantOf(ctx.principal), p.id, body);
  }

  @Endpoint({ method: 'get', path: '/catalog/labels', auth: ['user'], permission: READ, response: labelListSchema, summary: 'Eigene Kennzeichnungen (vegan, vegetarisch, scharf …)', tags: T, requirements: ['CAT-007'] })
  listLabels(@Ctx() ctx: RequestContext) {
    return this.md.listLabels(tenantOf(ctx.principal));
  }

  @Endpoint({ method: 'post', path: '/catalog/labels', auth: ['user'], permission: 'product.edit', body: createLabelRequestSchema, response: labelDtoSchema, summary: 'Kennzeichnung anlegen', tags: T, requirements: ['CAT-007', 'I18N-004'] })
  createLabel(@Ctx() ctx: RequestContext, @Body() body: In<typeof createLabelRequestSchema>) {
    return this.md.createLabel(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'patch', path: '/catalog/labels/:id', auth: ['user'], permission: 'product.edit', params: idParamsSchema, body: updateLabelRequestSchema, response: labelDtoSchema, summary: 'Kennzeichnung ändern oder archivieren', tags: T, requirements: ['CAT-007', 'DB-008', 'DB-011'] })
  updateLabel(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: In<typeof updateLabelRequestSchema>) {
    return this.md.updateLabel(ctx, tenantOf(ctx.principal), p.id, body);
  }
}

@Controller()
export class ProductsController {
  constructor(
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(ModifiersService) private readonly modifiers: ModifiersService,
  ) {}

  @Endpoint({ method: 'get', path: '/catalog/modifier-groups', auth: ['user'], permission: READ, response: modifierGroupListSchema, summary: 'Modifiergruppen mit Optionen', tags: T, requirements: ['CAT-004'] })
  listGroups(@Ctx() ctx: RequestContext) {
    return this.modifiers.list(tenantOf(ctx.principal));
  }

  @Endpoint({ method: 'post', path: '/catalog/modifier-groups', auth: ['user'], permission: 'product.edit', body: createModifierGroupRequestSchema, response: modifierGroupDtoSchema, summary: 'Modifiergruppe anlegen', tags: T, requirements: ['CAT-004', 'CAT-005', 'CAT-007', 'I18N-004'] })
  createGroup(@Ctx() ctx: RequestContext, @Body() body: In<typeof createModifierGroupRequestSchema>) {
    return this.modifiers.create(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'patch', path: '/catalog/modifier-groups/:id', auth: ['user'], permission: 'product.edit', params: idParamsSchema, body: updateModifierGroupRequestSchema, response: modifierGroupDtoSchema, summary: 'Modifiergruppe ändern; fehlende Optionen werden archiviert', tags: T, requirements: ['CAT-004', 'CAT-015', 'GEN-006', 'GEN-007', 'DB-008'] })
  updateGroup(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: In<typeof updateModifierGroupRequestSchema>) {
    return this.modifiers.update(ctx, tenantOf(ctx.principal), p.id, body);
  }

  @Endpoint({ method: 'get', path: '/catalog/products', auth: ['user'], permission: READ, query: productQuerySchema, response: productListSchema, summary: 'Artikel suchen und auflisten', tags: T, requirements: ['CAT-002', 'NFR-004', 'I18N-005'] })
  list(@Ctx() ctx: RequestContext, @Query() q: In<typeof productQuerySchema>) {
    return this.products.list(tenantOf(ctx.principal), q);
  }

  @Endpoint({ method: 'get', path: '/catalog/products/:id', auth: ['user'], permission: READ, params: idParamsSchema, response: productDtoSchema, summary: 'Artikel mit Varianten, Modifiern und Menü', tags: T, requirements: ['CAT-002', 'CAT-003', 'CAT-006'] })
  get(@Ctx() ctx: RequestContext, @Params() p: Id) {
    return this.products.get(tenantOf(ctx.principal), p.id);
  }

  @Endpoint({ method: 'post', path: '/catalog/products', auth: ['user'], permission: 'product.edit', body: createProductRequestSchema, response: productDtoSchema, summary: 'Artikel, Variante, offenen Artikel oder Menü anlegen', tags: T, requirements: ['CAT-002', 'CAT-003', 'CAT-005', 'CAT-006', 'CAT-007', 'CAT-008', 'CAT-011', 'CAT-018', 'I18N-004'] })
  create(@Ctx() ctx: RequestContext, @Body() body: In<typeof createProductRequestSchema>) {
    return this.products.create(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'patch', path: '/catalog/products/:id', auth: ['user'], permission: 'product.edit', params: idParamsSchema, body: updateProductRequestSchema, response: productDtoSchema, summary: 'Artikel ändern oder archivieren', tags: T, requirements: ['CAT-002', 'CAT-003', 'CAT-006', 'DB-008', 'DB-011', 'GEN-006', 'GEN-007'] })
  update(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: In<typeof updateProductRequestSchema>) {
    return this.products.update(ctx, tenantOf(ctx.principal), p.id, body);
  }

  @Endpoint({ method: 'put', path: '/catalog/products/:id/sold-out', auth: ['user'], permission: 'product.soldout.toggle', params: idParamsSchema, body: setSoldOutRequestSchema, response: productAvailabilityDtoSchema, summary: 'Artikel am Standort als ausverkauft markieren oder wieder freigeben', tags: T, requirements: ['CAT-012', 'AUD-004'] })
  setSoldOut(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: In<typeof setSoldOutRequestSchema>) {
    return this.products.setSoldOut(ctx, tenantOf(ctx.principal), p.id, body);
  }
}

@Controller()
export class PriceListsController {
  constructor(@Inject(PriceListsService) private readonly lists: PriceListsService) {}

  @Endpoint({ method: 'get', path: '/catalog/price-lists', auth: ['user'], permission: READ, response: priceListListSchema, summary: 'Preislisten', tags: T, requirements: ['CAT-009', 'CAT-010'] })
  list(@Ctx() ctx: RequestContext) {
    return this.lists.list(tenantOf(ctx.principal));
  }

  @Endpoint({ method: 'post', path: '/catalog/price-lists', auth: ['user'], permission: 'price.edit', body: createPriceListRequestSchema, response: priceListDtoSchema, summary: 'Preisliste je Bereich, Verkaufsart und Zeitfenster anlegen', tags: T, requirements: ['CAT-009', 'CAT-010', 'AUD-004'] })
  create(@Ctx() ctx: RequestContext, @Body() body: In<typeof createPriceListRequestSchema>) {
    return this.lists.create(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'patch', path: '/catalog/price-lists/:id', auth: ['user'], permission: 'price.edit', params: idParamsSchema, body: updatePriceListRequestSchema, response: priceListDtoSchema, summary: 'Preisliste ändern oder archivieren', tags: T, requirements: ['CAT-009', 'CAT-010', 'DB-008', 'DB-011'] })
  update(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: In<typeof updatePriceListRequestSchema>) {
    return this.lists.update(ctx, tenantOf(ctx.principal), p.id, body);
  }

  @Endpoint({ method: 'get', path: '/catalog/price-lists/:id/items', auth: ['user'], permission: READ, params: idParamsSchema, response: priceItemListSchema, summary: 'Preise einer Preisliste', tags: T, requirements: ['CAT-009'] })
  items(@Ctx() ctx: RequestContext, @Params() p: Id) {
    return this.lists.items(tenantOf(ctx.principal), p.id);
  }

  @Endpoint({ method: 'put', path: '/catalog/price-lists/:id/items', auth: ['user'], permission: 'price.edit', params: idParamsSchema, body: putPriceItemsRequestSchema, response: priceItemListSchema, summary: 'Preise einer Liste ersetzen (auditiert, nur neue Positionen betroffen)', tags: T, requirements: ['CAT-009', 'CAT-015', 'AUD-004', 'DB-008'] })
  putItems(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: In<typeof putPriceItemsRequestSchema>) {
    return this.lists.putItems(ctx, tenantOf(ctx.principal), p.id, body);
  }

  @Endpoint({ method: 'get', path: '/catalog/price-preview', auth: ['user'], permission: READ, query: pricePreviewQuerySchema, response: pricePreviewDtoSchema, summary: 'Preis, Steuersatz und Verfügbarkeit zu einem Zeitpunkt', tags: T, requirements: ['CAT-009', 'CAT-010', 'CAT-011', 'TAX-002', 'GEN-003'] })
  preview(@Ctx() ctx: RequestContext, @Query() q: In<typeof pricePreviewQuerySchema>) {
    return this.lists.preview(tenantOf(ctx.principal), q);
  }
}

@Controller()
export class PosLayoutsController {
  constructor(@Inject(PosLayoutsService) private readonly layouts: PosLayoutsService) {}

  @Endpoint({ method: 'get', path: '/catalog/pos-layouts', auth: ['user'], permission: 'product.edit', response: posLayoutListSchema, summary: 'POS-Tastenlayouts', tags: T, requirements: ['CAT-016'] })
  list(@Ctx() ctx: RequestContext) {
    return this.layouts.list(tenantOf(ctx.principal));
  }

  @Endpoint({ method: 'post', path: '/catalog/pos-layouts', auth: ['user'], permission: 'product.edit', body: createPosLayoutRequestSchema, response: posLayoutDtoSchema, summary: 'POS-Tastenlayout anlegen (Mandant, Standort oder Gerät)', tags: T, requirements: ['CAT-016', 'I18N-004'] })
  create(@Ctx() ctx: RequestContext, @Body() body: In<typeof createPosLayoutRequestSchema>) {
    return this.layouts.create(ctx, tenantOf(ctx.principal), body);
  }

  @Endpoint({ method: 'patch', path: '/catalog/pos-layouts/:id', auth: ['user'], permission: 'product.edit', params: idParamsSchema, body: updatePosLayoutRequestSchema, response: posLayoutDtoSchema, summary: 'POS-Tastenlayout ändern oder archivieren', tags: T, requirements: ['CAT-016', 'DB-008'] })
  update(@Ctx() ctx: RequestContext, @Params() p: Id, @Body() body: In<typeof updatePosLayoutRequestSchema>) {
    return this.layouts.update(ctx, tenantOf(ctx.principal), p.id, body);
  }
}

/** Welche Permission den Änderungsverlauf eines Stammdatentyps öffnet (zusätzlich immer `audit.view`). */
const HISTORY_PERMISSION: Record<In<typeof historyParamsSchema>['resourceType'], PermissionKey> = {
  tax_class: 'settings.edit',
  category: 'product.edit',
  course: 'product.edit',
  label: 'product.edit',
  modifier_group: 'product.edit',
  product: 'product.edit',
  price_list: 'price.edit',
  pos_layout: 'product.edit',
  area: 'table.layout.edit',
  table: 'table.layout.edit',
  table_combination: 'table.layout.edit',
  production_station: 'settings.edit',
  printer: 'settings.edit',
};

@Controller()
export class HistoryController {
  constructor(@Inject(HistoryService) private readonly historyService: HistoryService) {}

  @Endpoint({ method: 'get', path: '/history/:resourceType/:id', auth: ['user'], permission: ['audit.view', 'product.edit', 'price.edit', 'settings.edit', 'table.layout.edit'], params: historyParamsSchema, response: historyListSchema, summary: 'Änderungsverlauf eines Stammdatensatzes (wer, wann, vorher, nachher)', tags: ['history'], requirements: ['GEN-007', 'AUD-004'] })
  history(@Ctx() ctx: RequestContext, @Params() p: In<typeof historyParamsSchema>) {
    if (!ctx.permissions?.has('audit.view') && !ctx.permissions?.has(HISTORY_PERMISSION[p.resourceType])) throw forbidden();
    return this.historyService.list(tenantOf(ctx.principal), p.resourceType, p.id);
  }
}
