/**
 * Formatlash yordamchilari — server (PDF, bot) va Mini App uchun umumiy.
 * Hech qanday Node/brauzerga xos API ishlatilmaydi.
 * O'zbekcha uslub: minglik ajratkich — bo'shliq (NBSP), kasr — vergul: 1 250 000,50
 */

const NBSP = '\u00A0';
const MINUS = '\u2212';

export const MONTHS_UZ = [
  'Yanvar',
  'Fevral',
  'Mart',
  'Aprel',
  'May',
  'Iyun',
  'Iyul',
  'Avgust',
  'Sentabr',
  'Oktabr',
  'Noyabr',
  'Dekabr',
] as const;

/** ISO hafta kuni (1 = Dushanba ... 7 = Yakshanba) bo'yicha qisqa nom. */
export const WEEKDAYS_SHORT_UZ = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'] as const;

export function formatNumber(value: number, maxDecimals = 0, minDecimals = 0): string {
  if (!Number.isFinite(value)) return '—';
  const fixed = Math.abs(value).toFixed(maxDecimals);
  const [rawInt = '0', rawFrac = ''] = fixed.split('.');
  let frac = rawFrac.replace(/0+$/, '');
  if (frac.length < minDecimals) frac = frac.padEnd(minDecimals, '0');
  const intPart = rawInt.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  const body = frac ? `${intPart},${frac}` : intPart;
  return value < 0 && /[1-9]/.test(body) ? `${MINUS}${body}` : body;
}

/** Pul: butun bo'lsa kasrsiz, aks holda valyutaning kasr xonalari bilan (12 500 yoki 12 500,50). */
export function formatMoney(value: number | null | undefined, decimals: number): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(decimals));
  const whole = Number.isInteger(rounded);
  return formatNumber(value, whole ? 0 : decimals, whole ? 0 : decimals);
}

/** Ixcham ko'rinish (KPI kartochkalari uchun): 125 400 000 -> "125,4 mln", 1 250 000 000 -> "1,25 mlrd". */
export function formatCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${formatNumber(value / 1e9, 2)} mlrd`;
  if (abs >= 1e6) return `${formatNumber(value / 1e6, 1)} mln`;
  if (abs >= 1e5) return `${formatNumber(value / 1e3, 0)} ming`;
  return formatNumber(value, 0);
}

/** Miqdor: vaznli tovarlar uchun 3 xonagacha (1,5 kg -> "1,5"). */
export function formatQty(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return formatNumber(value, 3, 0);
}

export function formatPercent(ratio: number | null | undefined, decimals = 1): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return '—';
  return `${formatNumber(ratio * 100, decimals, 0)}%`;
}

export type ChangeDirection = 'up' | 'down' | 'flat' | 'na';

export interface Change {
  /** (joriy - asos) / |asos|; asos 0 bo'lsa null */
  ratio: number | null;
  direction: ChangeDirection;
  text: string;
}

export function computeChange(current: number | null, base: number | null): Change {
  if (current === null || base === null || !Number.isFinite(current) || !Number.isFinite(base)) {
    return { ratio: null, direction: 'na', text: '—' };
  }
  if (base === 0) {
    return current === 0 ? { ratio: 0, direction: 'flat', text: '0%' } : { ratio: null, direction: 'na', text: 'yangi' };
  }
  const ratio = (current - base) / Math.abs(base);
  if (Math.abs(ratio) < 0.0005) return { ratio: 0, direction: 'flat', text: '0%' };
  const sign = ratio > 0 ? '+' : MINUS;
  return {
    ratio,
    direction: ratio > 0 ? 'up' : 'down',
    text: `${sign}${formatNumber(Math.abs(ratio) * 100, 1, 0)}%`,
  };
}

/** Ulushlar (marja) uchun: farq foiz punktlarida, masalan "+1,2 f.p.". */
export function computePointChange(current: number | null, base: number | null): Change {
  if (current === null || base === null || !Number.isFinite(current) || !Number.isFinite(base)) {
    return { ratio: null, direction: 'na', text: '—' };
  }
  const diff = (current - base) * 100;
  if (Math.abs(diff) < 0.05) return { ratio: 0, direction: 'flat', text: '0 f.p.' };
  return {
    ratio: diff / 100,
    direction: diff > 0 ? 'up' : 'down',
    text: `${diff > 0 ? '+' : MINUS}${formatNumber(Math.abs(diff), 1, 0)} f.p.`,
  };
}

/** "2026-12" -> "Dekabr 2026" */
export function monthLabel(monthKey: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return monthKey;
  return `${MONTHS_UZ[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
}

interface DateParts {
  y: string;
  mo: string;
  d: string;
  h: string | undefined;
  mi: string | undefined;
}

/** Mahalliy ISO satrdan ("2026-12-20T15:04:05.000+05:00") qismlarni oladi — brauzer vaqt zonasiga bog'liq emas. */
function parts(isoLocal: string): DateParts | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(isoLocal);
  if (!m) return null;
  return { y: m[1] as string, mo: m[2] as string, d: m[3] as string, h: m[4], mi: m[5] };
}

/** -> "20.12.2026" */
export function formatDate(isoLocal: string): string {
  const p = parts(isoLocal);
  return p ? `${p.d}.${p.mo}.${p.y}` : isoLocal;
}

/** -> "20.12.2026 15:04" */
export function formatDateTime(isoLocal: string): string {
  const p = parts(isoLocal);
  if (!p) return isoLocal;
  return p.h ? `${p.d}.${p.mo}.${p.y} ${p.h}:${p.mi}` : `${p.d}.${p.mo}.${p.y}`;
}

/** "2026-12-01" -> "01.12 (Se)" */
export function formatDayWithWeekday(isoDate: string): string {
  const p = parts(isoDate);
  if (!p) return isoDate;
  const jsDay = new Date(Date.UTC(Number(p.y), Number(p.mo) - 1, Number(p.d))).getUTCDay();
  const isoWeekday = ((jsDay + 6) % 7) + 1;
  return `${p.d}.${p.mo} (${WEEKDAYS_SHORT_UZ[isoWeekday - 1]})`;
}

/** Davr: "01.12.2026 – 20.12.2026" */
export function formatPeriod(fromIsoLocal: string, toIsoLocal: string): string {
  return `${formatDate(fromIsoLocal)} – ${formatDate(toIsoLocal)}`;
}

/**
 * Qidiruv uchun normallashtirish: kichik harf, o'zbek apostrof variantlarini
 * (ʻ ʼ ‘ ’ ` ´) bitta "'" ga keltirish, ortiqcha bo'shliqlarni olib tashlash.
 */
export function normalizeSearch(text: string): string {
  return text
    .toLocaleLowerCase('uz')
    .replace(/[\u02BB\u02BC\u2018\u2019\u0060\u00B4]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}
