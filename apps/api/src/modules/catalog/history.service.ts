import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '@boho/database';
import type { HISTORY_RESOURCE_TYPES } from '@boho/validation';
import { notFound } from '../../common/api-error.js';
import { DatabaseService } from '../../infra/database.service.js';
import { AuditQueryService } from '../admin/misc.service.js';

type HistoryType = (typeof HISTORY_RESOURCE_TYPES)[number];

/** Prüft die Existenz im eigenen Mandanten (RLS), damit fremde oder unbekannte IDs 404 liefern. */
const EXISTS: Record<HistoryType, (tx: Tx, id: string) => Promise<unknown>> = {
  tax_class: (tx, id) => tx.taxClass.findUnique({ where: { id }, select: { id: true } }),
  category: (tx, id) => tx.category.findUnique({ where: { id }, select: { id: true } }),
  course: (tx, id) => tx.course.findUnique({ where: { id }, select: { id: true } }),
  label: (tx, id) => tx.productLabel.findUnique({ where: { id }, select: { id: true } }),
  modifier_group: (tx, id) => tx.modifierGroup.findUnique({ where: { id }, select: { id: true } }),
  product: (tx, id) => tx.product.findUnique({ where: { id }, select: { id: true } }),
  price_list: (tx, id) => tx.priceList.findUnique({ where: { id }, select: { id: true } }),
  pos_layout: (tx, id) => tx.posLayout.findUnique({ where: { id }, select: { id: true } }),
  area: (tx, id) => tx.area.findUnique({ where: { id }, select: { id: true } }),
  table: (tx, id) => tx.diningTable.findUnique({ where: { id }, select: { id: true } }),
  table_combination: (tx, id) => tx.tableCombination.findUnique({ where: { id }, select: { id: true } }),
  production_station: (tx, id) => tx.productionStation.findUnique({ where: { id }, select: { id: true } }),
  printer: (tx, id) => tx.printer.findUnique({ where: { id }, select: { id: true } }),
};

@Injectable()
export class HistoryService {
  constructor(
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(AuditQueryService) private readonly audit: AuditQueryService,
  ) {}

  async list(tenantId: string, resourceType: HistoryType, id: string) {
    const exists = await this.db.tenant(tenantId, (tx) => EXISTS[resourceType](tx, id));
    if (!exists) throw notFound();
    return this.audit.list(tenantId, { resourceType, resourceId: id, limit: 200 });
  }
}
