import { toLocalParts } from './business-date.js';

/**
 * Zeitfenster für Preislisten (CAT-010) und Verfügbarkeit (CAT-011). Wochentage nach ISO 8601
 * (1 = Montag … 7 = Sonntag), Uhrzeiten als "HH:MM" in Ortszeit des Standorts. Ein Fenster mit
 * `from` > `to` läuft über Mitternacht; es gehört dann zu dem Wochentag, an dem es beginnt.
 */
export interface TimeWindow {
  days: readonly number[];
  from: string;
  to: string;
}

/** Gültigkeit als Kalenderdaten (YYYY-MM-DD) in Ortszeit, beide Grenzen einschließlich. */
export interface DateRange {
  validFrom?: string | null;
  validTo?: string | null;
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseHhMm(value: string): number {
  const m = HHMM.exec(value);
  if (!m) throw new RangeError(`invalid time of day: ${value}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

export function validateTimeWindow(window: TimeWindow): void {
  parseHhMm(window.from);
  parseHhMm(window.to);
  if (window.days.length === 0) throw new RangeError('time window needs at least one weekday');
  for (const d of window.days) {
    if (!Number.isInteger(d) || d < 1 || d > 7) throw new RangeError(`invalid ISO weekday: ${d}`);
  }
  if (window.from === window.to) throw new RangeError('time window must not be empty');
}

export interface LocalMoment {
  /** ISO-Wochentag 1–7 */
  weekday: number;
  /** Minuten seit Mitternacht Ortszeit */
  minuteOfDay: number;
  /** Kalenderdatum Ortszeit YYYY-MM-DD */
  date: string;
}

export function localMoment(instant: Date, timeZone: string): LocalMoment {
  if (Number.isNaN(instant.getTime())) throw new RangeError('invalid instant');
  const p = toLocalParts(instant, timeZone);
  const utcMidnight = Date.UTC(p.year, p.month - 1, p.day);
  const jsDay = new Date(utcMidnight).getUTCDay(); // 0 = Sonntag
  return {
    weekday: jsDay === 0 ? 7 : jsDay,
    minuteOfDay: p.hour * 60 + p.minute,
    date: new Date(utcMidnight).toISOString().slice(0, 10),
  };
}

function previousWeekday(weekday: number): number {
  return weekday === 1 ? 7 : weekday - 1;
}

export function isInWindow(window: TimeWindow, moment: LocalMoment): boolean {
  const from = parseHhMm(window.from);
  const to = parseHhMm(window.to);
  if (from < to) {
    return window.days.includes(moment.weekday) && moment.minuteOfDay >= from && moment.minuteOfDay < to;
  }
  // über Mitternacht: Abendteil am Starttag, Morgenteil am Folgetag
  if (moment.minuteOfDay >= from) return window.days.includes(moment.weekday);
  if (moment.minuteOfDay < to) return window.days.includes(previousWeekday(moment.weekday));
  return false;
}

/** Leere oder fehlende Fensterliste bedeutet „immer“. */
export function isInSchedule(windows: readonly TimeWindow[] | null | undefined, moment: LocalMoment): boolean {
  if (!windows || windows.length === 0) return true;
  return windows.some((w) => isInWindow(w, moment));
}

export function isInDateRange(range: DateRange, date: string): boolean {
  for (const v of [range.validFrom, range.validTo]) {
    if (v != null && !ISO_DATE.test(v)) throw new RangeError(`invalid date: ${v}`);
  }
  if (range.validFrom != null && date < range.validFrom) return false;
  if (range.validTo != null && date > range.validTo) return false;
  return true;
}
