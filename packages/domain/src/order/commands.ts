import type { FinanceStamp, RegisterCommand } from '../register/types.js';
import type { Discount } from '../pricing.js';
import type { ComponentSnapshot, ModifierSnapshot, ProductSnapshot, ServiceType } from './types.js';

/**
 * Befehle (OFF-003): auf dem Gerät mit UUIDv7 erzeugt, beliebig oft sendbar, wirken genau einmal
 * (Duplikaterkennung im Journal, `@boho/offline-sync`). Das Zod-Schema steht in `@boho/validation`.
 */
export interface NewComponent {
  componentId: string;
  slotId: string;
  product: ComponentSnapshot;
  surchargeCents: number;
  modifiers: ModifierSnapshot[];
  courseId: string | null;
}
export interface NewLine {
  lineId: string;
  product: ProductSnapshot;
  quantity: number;
  modifiers: ModifierSnapshot[];
  note: string | null;
  kitchenNote: string | null;
  seat: number | null;
  courseId: string | null;
  hold: boolean;
  components: NewComponent[] | null;
}
export interface LineChanges {
  quantity?: number;
  note?: string | null;
  kitchenNote?: string | null;
  seat?: number | null;
  courseId?: string | null;
  modifiers?: ModifierSnapshot[];
}

export type Command =
  | { type: 'order.open'; orderId: string; serviceType: ServiceType; tableIds: string[]; guestCount: number | null; customerName: string | null; pickupAt: string | null }
  | { type: 'order.setGuests'; orderId: string; guestCount: number }
  | { type: 'order.addLine'; orderId: string; line: NewLine }
  | { type: 'order.updateLine'; orderId: string; lineId: string; changes: LineChanges }
  | { type: 'order.removeLine'; orderId: string; lineId: string }
  | { type: 'order.holdLines'; orderId: string; lineIds: string[]; held: boolean }
  | { type: 'order.send'; orderId: string; sendId: string; lineIds: string[] | null }
  | { type: 'order.fireCourse'; orderId: string; sendId: string; courseId: string }
  | { type: 'order.resend'; orderId: string; sendId: string; ofSendId: string }
  | { type: 'order.voidLine'; orderId: string; lineId: string; quantity: number; reason: string }
  | { type: 'order.returnLine'; orderId: string; lineId: string; quantity: number; reason: string }
  | { type: 'order.setLineDiscount'; orderId: string; lineId: string; discount: Discount | null; reason: string }
  | { type: 'order.setDiscount'; orderId: string; discount: Discount | null; reason: string }
  | { type: 'order.setAllergyNote'; orderId: string; seat: number | null; note: string | null }
  | { type: 'order.move'; orderId: string; toTableIds: string[] }
  | { type: 'order.moveLines'; orderId: string; lineIds: string[]; toOrderId: string }
  | { type: 'order.merge'; orderId: string; intoOrderId: string }
  | { type: 'order.transfer'; orderId: string; toEmployeeId: string }
  | { type: 'order.cancel'; orderId: string; reason: string }
  | { type: 'table.setStatus'; tableId: string; status: 'FREE' | 'CLEANING' }
  | RegisterCommand;
export type CommandType = Command['type'];

export interface CommandEnvelope<C extends Command = Command> {
  eventId: string;
  schemaVersion: number;
  /** Zeitpunkt auf dem Gerät (UTC, ISO 8601) */
  issuedAt: string;
  deviceId: string;
  /** angemeldeter Mitarbeiter bzw. Benutzer */
  actorId: string;
  /** Manager-Freigabe (POS-016): von der Bridge nach PIN-Prüfung gesetzt */
  approvedBy: string | null;
  command: C;
  /** Fakten der Bridge für Kassenbefehle (Steuersätze, Geschäftstag, Nummernkreis …), DEC-064 */
  stamp?: FinanceStamp;
}
