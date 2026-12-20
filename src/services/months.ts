import { DateTime } from 'luxon';
import { monthLabel } from '../shared/format.js';

export interface MonthWindow {
  key: string;
  label: string;
  /** Oy boshi (mahalliy vaqt). */
  start: DateTime;
  /** Keyingi oy boshi (eksklyuziv chegara). */
  end: DateTime;
  /** Hisob-kitob chegarasi: joriy oyda "hozir", aks holda `end`. */
  until: DateTime;
  partial: boolean;
}

const MONTH_KEY = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isMonthKey(value: string): boolean {
  return MONTH_KEY.test(value);
}

export function currentMonthKey(timezone: string, now: DateTime = DateTime.now()): string {
  return now.setZone(timezone).toFormat('yyyy-MM');
}

export function shiftMonthKey(key: string, deltaMonths: number): string {
  const [y, m] = key.split('-').map(Number) as [number, number];
  return DateTime.utc(y, m, 1).plus({ months: deltaMonths }).toFormat('yyyy-MM');
}

export function monthWindow(key: string, timezone: string, now: DateTime = DateTime.now()): MonthWindow {
  const m = MONTH_KEY.exec(key);
  if (!m) throw new RangeError(`Oy formati notoʻgʻri: ${key} (kutilgan: YYYY-MM)`);
  const start = DateTime.fromObject({ year: Number(m[1]), month: Number(m[2]), day: 1 }, { zone: timezone });
  const end = start.plus({ months: 1 });
  const localNow = now.setZone(timezone);
  const partial = localNow >= start && localNow < end;
  const until = partial ? localNow : localNow < start ? start : end;
  return { key, label: monthLabel(key), start, end, until, partial };
}

/** Oxirgi `count` oy (joriydan boshlab, kamayish tartibida). */
export function recentMonths(timezone: string, count = 12, now: DateTime = DateTime.now()): Array<{ key: string; label: string }> {
  const current = currentMonthKey(timezone, now);
  return Array.from({ length: count }, (_, i) => {
    const key = shiftMonthKey(current, -i);
    return { key, label: monthLabel(key) };
  });
}
