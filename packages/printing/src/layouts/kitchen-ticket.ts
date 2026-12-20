import { translate, type Locale } from '@boho/translations';
import type { Block, PrintDocument } from '../document.js';
import { formatDateTime } from './format.js';

/** Kennzeichnungen am Bonanfang (PRT-010, PRT-011) */
export const TICKET_FLAGS = ['EMERGENCY', 'RETRY', 'REPRINT', 'VOID', 'RESEND'] as const;
export type TicketFlag = (typeof TICKET_FLAGS)[number];

export interface KitchenTicketItem {
  quantity: number;
  /** Küchenbonname (CAT-002) */
  name: string;
  modifiers: string[];
  note?: string | null;
  seat?: number | null;
  allergenKeys: string[];
  courseKey?: string | null;
}
export interface KitchenTicketCourse {
  key: string;
  name: string;
  sortOrder: number;
}
export interface KitchenTicketInput {
  stationName: string;
  serviceType: 'TABLE' | 'COUNTER' | 'TAKEAWAY';
  tableNames: string[];
  customerName?: string | null;
  guestCount?: number | null;
  staffName: string;
  createdAt: Date | string;
  orderNumber: string;
  ticketNumber: string;
  flags: TicketFlag[];
  courses: KitchenTicketCourse[];
  items: KitchenTicketItem[];
  /** Allergiehinweis zum ganzen Tisch (z. B. aus der Reservierung) */
  orderAllergyNote?: string | null;
}
export interface LayoutOptions {
  locale: Locale;
  timeZone: string;
}

/** Einzelbon: ein Bon je Position; Sammelbon: ein Bon je Senden (PRT-007). */
export function splitTickets(input: KitchenTicketInput, mode: 'SINGLE' | 'COLLECTIVE'): KitchenTicketInput[] {
  if (mode === 'COLLECTIVE' || input.items.length <= 1) return [input];
  return input.items.map((item, i) => ({ ...input, ticketNumber: `${input.ticketNumber}-${i + 1}`, items: [item] }));
}

/** Küchenbon (PRT-008, PRT-009, PRT-010, PRT-011). */
export function buildKitchenTicket(input: KitchenTicketInput, opts: LayoutOptions): PrintDocument {
  const t = (key: string, vars?: Record<string, string | number>) => translate(opts.locale, `print.${key}`, vars);
  const allergen = (k: string) => translate(opts.locale, `allergens.${k}`);
  const { date, time } = formatDateTime(input.createdAt, opts.timeZone);
  const blocks: Block[] = [];

  // Kennzeichnungen groß und invertiert zuerst, damit sie beim Abreißen sofort auffallen
  for (const f of TICKET_FLAGS.filter((x) => input.flags.includes(x))) {
    blocks.push({ kind: 'text', text: t(`flags.${f}`), style: { align: 'center', bold: true, size: 'large', invert: true } });
  }
  blocks.push({ kind: 'text', text: input.stationName, style: { align: 'center', bold: true, size: 'wide' } });

  const where =
    input.serviceType === 'TABLE'
      ? input.tableNames.length > 1 ? t('kitchen.tables', { names: input.tableNames.join('+') }) : t('kitchen.table', { name: input.tableNames[0] ?? '?' })
      : input.serviceType === 'COUNTER' ? t('kitchen.counter') : t('kitchen.takeaway');
  blocks.push({ kind: 'columns', left: where, right: time, style: { bold: true, size: 'large' } });
  if (input.customerName) blocks.push({ kind: 'text', text: input.customerName, style: { bold: true } });
  blocks.push({ kind: 'columns', left: input.guestCount ? t('kitchen.guests', { count: input.guestCount }) : '', right: t('kitchen.staff', { name: input.staffName }) });
  blocks.push({ kind: 'columns', left: t('kitchen.order', { number: input.orderNumber }), right: t('kitchen.ticket', { number: input.ticketNumber }) });
  blocks.push({ kind: 'text', text: date, style: { align: 'right' } });

  // Allergieblock oben (PRT-009): alle Allergene des Bons und der Tischhinweis
  const keys = [...new Set(input.items.flatMap((i) => i.allergenKeys))].sort();
  if (keys.length || input.orderAllergyNote) {
    blocks.push({ kind: 'text', text: t('kitchen.allergyTitle'), style: { align: 'center', bold: true, size: 'wide', invert: true } });
    if (keys.length) blocks.push({ kind: 'text', text: keys.map(allergen).join(', '), style: { bold: true, invert: true } });
    if (input.orderAllergyNote) blocks.push({ kind: 'text', text: input.orderAllergyNote, style: { bold: true, invert: true } });
  }
  blocks.push({ kind: 'rule', char: '=' });

  const courseOf = new Map(input.courses.map((c) => [c.key, c]));
  const groups = new Map<string, KitchenTicketItem[]>();
  for (const item of input.items) {
    const key = item.courseKey && courseOf.has(item.courseKey) ? item.courseKey : '';
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const ordered = [...groups.keys()].sort((a, b) => (courseOf.get(a)?.sortOrder ?? Number.MAX_SAFE_INTEGER) - (courseOf.get(b)?.sortOrder ?? Number.MAX_SAFE_INTEGER));
  const showCourses = ordered.length > 1 || ordered[0] !== '';
  ordered.forEach((key, gi) => {
    if (showCourses) {
      if (gi > 0) blocks.push({ kind: 'feed', lines: 1 });
      blocks.push({ kind: 'text', text: `-- ${courseOf.get(key)?.name ?? t('kitchen.noCourse')} --`, style: { align: 'center', bold: true } });
    }
    for (const item of groups.get(key)!) {
      const seat = item.seat ? ` ${t('kitchen.seat', { seat: item.seat })}` : '';
      blocks.push({ kind: 'text', text: `${item.quantity} x ${item.name}${seat}`, style: { bold: true, size: 'tall' } });
      for (const m of item.modifiers) blocks.push({ kind: 'text', text: `   + ${m}` });
      if (item.note) blocks.push({ kind: 'text', text: `   ${t('kitchen.note', { text: item.note })}`, style: { bold: true } });
      if (item.allergenKeys.length) blocks.push({ kind: 'text', text: `! ${t('kitchen.allergyItem', { list: [...item.allergenKeys].sort().map(allergen).join(', ') })}`, style: { bold: true, invert: true } });
    }
  });
  blocks.push({ kind: 'rule', char: '=' });
  return { blocks };
}
