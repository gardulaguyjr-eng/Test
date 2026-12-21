import type { KitchenTicketDraft } from '@boho/domain';
import { splitTickets, type KitchenTicketInput, type TicketFlag } from '@boho/printing';
import { translate, type Locale } from '@boho/translations';
import type { MasterDataSnapshot } from '@boho/validation';

export interface PlannedJob {
  id: string;
  ticketId: string;
  stationId: string;
  printerId: string;
  locale: Locale;
  payload: KitchenTicketInput;
}

/**
 * Druckroute eines Küchenbon-Entwurfs (PRT-006, PRT-007, PRT-008): Station → Drucker. Routen mit
 * dem Bereich des (ersten) Tisches haben Vorrang vor allgemeinen Routen. Stationen nur mit KDS-Ausgabe
 * drucken nicht (KDS folgt in Phase 5). Ergebnis ist deterministisch (Job-IDs aus Bon, Drucker, Teil).
 */
export function planKitchenJobs(draft: KitchenTicketDraft, md: MasterDataSnapshot): PlannedJob[] {
  if (!draft.stationId) return [];
  const station = md.stations.find((s) => s.id === draft.stationId);
  if (!station || station.output === 'KDS') return [];
  const tables = draft.tableIds.map((id) => md.tables.find((t) => t.id === id));
  const areaId = tables[0]?.areaId ?? null;
  const areaRoutes = station.routes.filter((r) => areaId !== null && r.areaId === areaId);
  const routes = areaRoutes.length > 0 ? areaRoutes : station.routes.filter((r) => r.areaId === null);
  const printerIds = [...new Set(routes.map((r) => r.printerId))].filter((id) => md.printers.some((p) => p.id === id && p.active));
  if (printerIds.length === 0) return [];
  const locale: Locale = station.locale ?? md.defaultLocale;
  const staffName = md.staff.find((s) => s.employeeId === draft.staffId)?.displayName ?? '?';
  const seatLabel = (seat: number) => translate(locale, 'print.kitchen.seat', { seat });
  const input: KitchenTicketInput = {
    stationName: station.name[locale],
    serviceType: draft.serviceType,
    tableNames: tables.map((t, i) => t?.name ?? draft.tableIds[i]!),
    customerName: draft.customerName,
    guestCount: draft.guestCount,
    staffName,
    createdAt: draft.createdAt,
    orderNumber: String(draft.orderNumber),
    ticketNumber: String(draft.ticketNumber),
    flags: draft.flags.map((f): TicketFlag => f),
    courses: md.courses.map((c) => ({ key: c.id, name: c.name[locale], sortOrder: c.sortOrder })),
    items: draft.items.map((i) => ({ quantity: i.quantity, name: i.name, modifiers: i.modifiers, note: i.note, seat: i.seat, allergenKeys: i.allergenKeys, courseKey: i.courseId })),
    orderAllergyNote: draft.allergyNotes.map((n) => (n.seat === null ? n.note : `${n.note} ${seatLabel(n.seat)}`)).join(' / ') || null,
  };
  const parts = splitTickets(input, station.ticketMode);
  return printerIds.flatMap((printerId) =>
    parts.map((payload, i) => ({ id: `${draft.ticketId}:${printerId}:${i + 1}`, ticketId: draft.ticketId, stationId: station.id, printerId, locale, payload })),
  );
}
