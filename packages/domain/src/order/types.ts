import type { Discount, MenuTaxSplitMethod } from '../pricing.js';
import type { RegisterEvent, RegisterState } from '../register/types.js';

/**
 * Bestell-Domäne (POS-001…022, TBL-005…007): Datentypen. Positionen tragen einen Snapshot von Name,
 * Preis, Steuerklasse, Station und Allergenen (OFF-020, DB-013); spätere Stammdatenänderungen ändern sie nicht.
 */
export const ORDER_SCHEMA_VERSION = 1 as const;

export type ServiceType = 'TABLE' | 'COUNTER' | 'TAKEAWAY';
/** Küchenzustand einer sendbaren Einheit (Position oder Menübestandteil) */
export type KitchenState = 'PENDING' | 'HELD' | 'SENT';

export interface ProductSnapshot {
  /** null bei offenen Artikeln */
  productId: string | null;
  variantId: string | null;
  sku: string | null;
  name: string;
  kitchenName: string;
  taxClassId: string;
  stationId: string | null;
  allergenKeys: string[];
  /** Einzelpreis ohne Modifier, aus Preisliste oder manuell (CAT-014) */
  unitPriceCents: number;
  priceListId: string | null;
  openItem: boolean;
  manualPrice: boolean;
  /** nur bei Menüs (TAX-005); fehlt es, gilt `PROPORTIONAL_REFERENCE_PRICE` (DEC-063) */
  menuTaxSplit?: MenuTaxSplitMethod;
  /** Verkauf gibt je Einheit einen Gutschein aus (Modul 3.6b) */
  voucher?: boolean;
}
export interface ModifierSnapshot {
  optionId: string;
  groupId: string;
  name: string;
  kitchenName: string;
  priceDeltaCents: number;
  quantity: number;
  allergenKeys: string[];
}
export interface ComponentSnapshot {
  productId: string;
  variantId: string | null;
  name: string;
  kitchenName: string;
  taxClassId: string;
  stationId: string | null;
  allergenKeys: string[];
  /** Einzelpreis des Bestandteils, Gewicht der Steueraufteilung (TAX-005); fehlt er bei einem Bestandteil, gilt für das ganze Menü die Steuerklasse des Menüartikels */
  referencePriceCents?: number;
}
/** Bestandteil eines Menüs (POS-013): eigener Gang und eigener Küchenzustand */
export interface MenuComponent {
  componentId: string;
  slotId: string;
  product: ComponentSnapshot;
  surchargeCents: number;
  modifiers: ModifierSnapshot[];
  courseId: string | null;
  kitchen: KitchenState;
  sentAt: string | null;
}
export interface LineDiscount {
  discount: Discount;
  reason: string;
}
export interface OrderLine {
  lineId: string;
  product: ProductSnapshot;
  quantity: number;
  modifiers: ModifierSnapshot[];
  /** Freitext (z. B. für den Beleg) */
  note: string | null;
  /** Küchenhinweis (Bon/KDS) */
  kitchenNote: string | null;
  seat: number | null;
  courseId: string | null;
  /** bei Menüs: Zustand der Bestandteile; die Position selbst ist dann nur Preisträger */
  kitchen: KitchenState;
  components: MenuComponent[] | null;
  voidedQuantity: number;
  returnedQuantity: number;
  discount: LineDiscount | null;
  addedBy: string;
  addedAt: string;
  sentAt: string | null;
}
export interface AllergyNote {
  /** null = ganzer Tisch */
  seat: number | null;
  note: string;
}
export interface SendRecord {
  sendId: string;
  at: string;
  ticketIds: string[];
  /** gesendete Einheiten (für den Nachdruck, POS-010) */
  units: { lineId: string; componentId: string | null }[];
}
/** CLOSED: vollständig abgerechnet und geschlossen (POS-024) */
export type OrderStatus = 'OPEN' | 'CANCELLED' | 'MERGED' | 'CLOSED';
export interface Order {
  orderId: string;
  number: number;
  serviceType: ServiceType;
  tableIds: string[];
  guestCount: number | null;
  customerName: string | null;
  pickupAt: string | null;
  status: OrderStatus;
  /** verantwortlicher Mitarbeiter (POS-020) */
  ownerId: string;
  openedAt: string;
  lastActivityAt: string;
  lines: OrderLine[];
  discount: LineDiscount | null;
  allergyNotes: AllergyNote[];
  sends: SendRecord[];
  version: number;
}
export type TableStatus = 'FREE' | 'OCCUPIED' | 'CLEANING';
export interface TableState {
  tableId: string;
  status: TableStatus;
  orderIds: string[];
  /** letzte Bestellaktivität (TBL-010) */
  lastActivityAt: string | null;
}
/** Zustand eines Standorts; führend auf der Bridge (Modul 2.8), Kopie in der Cloud */
export interface LocationState {
  locationId: string;
  orders: Record<string, Order>;
  tables: Record<string, TableState>;
  nextOrderNumber: number;
  nextTicketNumber: number;
  /** Kassenzustand (Phase 3); fehlt in älteren Zuständen und wird bei Bedarf angelegt */
  register?: RegisterState;
}

export type TicketFlag = 'RESEND' | 'VOID' | 'REPRINT';
export interface KitchenTicketItem {
  lineId: string;
  componentId: string | null;
  quantity: number;
  name: string;
  modifiers: string[];
  note: string | null;
  seat: number | null;
  courseId: string | null;
  allergenKeys: string[];
}
/** Entwurf eines Küchenbons; Bridge ergänzt Stationsname, Druckerroute und Sprache (PRT-006, PRT-008) */
export interface KitchenTicketDraft {
  ticketId: string;
  ticketNumber: number;
  sendId: string;
  orderId: string;
  orderNumber: number;
  stationId: string | null;
  serviceType: ServiceType;
  tableIds: string[];
  customerName: string | null;
  guestCount: number | null;
  staffId: string;
  createdAt: string;
  flags: TicketFlag[];
  items: KitchenTicketItem[];
  allergyNotes: AllergyNote[];
}

/** Hinweis für den Audit-Log; geschrieben von der Bridge in derselben Transaktion (AUD-004) */
export interface AuditHint {
  action: string;
  resourceType: 'order' | 'order_line' | 'table' | 'bill' | 'invoice' | 'payment' | 'cash_session' | 'cash_movement' | 'voucher';
  resourceId: string;
  before: unknown;
  after: unknown;
  reason: string | null;
  approvedBy: string | null;
}
export type DomainEvent =
  | { type: 'order.changed'; orderId: string; version: number }
  | { type: 'table.changed'; tableId: string; status: TableStatus }
  | { type: 'kitchen.ticket'; ticket: KitchenTicketDraft }
  | { type: 'audit'; audit: AuditHint }
  | RegisterEvent;
