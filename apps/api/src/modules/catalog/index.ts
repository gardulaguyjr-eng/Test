import { HistoryController, MasterDataController, PosLayoutsController, PriceListsController, ProductsController, TaxController } from './catalog.controller.js';
import { HistoryService } from './history.service.js';
import { CatalogImportController } from './import/import.controller.js';
import { CatalogImportService } from './import/import.service.js';
import { PosLayoutsService } from './layouts.service.js';
import { MasterDataService } from './masterdata.service.js';
import { ModifiersService } from './modifiers.service.js';
import { PriceListsService } from './pricelists.service.js';
import { ProductsService } from './products.service.js';
import { TaxService } from './tax.service.js';

export const CatalogControllers = [TaxController, MasterDataController, ProductsController, PriceListsController, PosLayoutsController, HistoryController, CatalogImportController];
export const CatalogServices = [TaxService, MasterDataService, ModifiersService, ProductsService, PriceListsService, PosLayoutsService, HistoryService, CatalogImportService];
