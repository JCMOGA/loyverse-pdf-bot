import type { MonthStats } from './api-types.js';
import { type Change, computeChange, computePointChange, formatMoney, formatNumber, formatPercent, formatQty } from './format.js';

/** O'sish yaxshimi (up), yomonmi (down) yoki betarafmi (neutral) — o'zgarish rangini belgilaydi. */
export type Polarity = 'up' | 'down' | 'neutral';
export type MetricKind = 'money' | 'count' | 'qty' | 'percent';
export type Tone = 'good' | 'bad' | 'neutral';

type NumericKey = {
  [K in keyof MonthStats]: MonthStats[K] extends number | null ? K : never;
}[keyof MonthStats];

export interface MetricDef {
  key: NumericKey;
  label: string;
  kind: MetricKind;
  polarity: Polarity;
  /** Ikkala davrda ham 0 bo'lsa jadvalda ko'rsatilmaydi. */
  hideIfZero?: boolean;
}

export const METRICS: readonly MetricDef[] = [
  { key: 'netSales', label: 'Sof savdo', kind: 'money', polarity: 'up' },
  { key: 'grossSales', label: 'Yalpi savdo', kind: 'money', polarity: 'up' },
  { key: 'refunds', label: 'Qaytarishlar', kind: 'money', polarity: 'down' },
  { key: 'discounts', label: 'Chegirmalar', kind: 'money', polarity: 'neutral' },
  { key: 'costOfGoods', label: 'Tannarx', kind: 'money', polarity: 'neutral' },
  { key: 'grossProfit', label: 'Yalpi foyda', kind: 'money', polarity: 'up' },
  { key: 'margin', label: 'Marja', kind: 'percent', polarity: 'up' },
  { key: 'salesCount', label: 'Sotuv cheklari', kind: 'count', polarity: 'up' },
  { key: 'refundsCount', label: 'Qaytarish cheklari', kind: 'count', polarity: 'down' },
  { key: 'avgTicket', label: 'Oʻrtacha chek', kind: 'money', polarity: 'up' },
  { key: 'itemsSold', label: 'Sotilgan miqdor', kind: 'qty', polarity: 'up' },
  { key: 'avgDailySales', label: 'Oʻrtacha kunlik savdo', kind: 'money', polarity: 'up' },
  { key: 'taxes', label: 'Soliqlar', kind: 'money', polarity: 'neutral', hideIfZero: true },
];

/** KPI kartochkalari (Mini App va PDF). */
export const KPI_KEYS: readonly NumericKey[] = ['netSales', 'grossProfit', 'salesCount', 'avgTicket'];

export function metricDef(key: NumericKey): MetricDef {
  return METRICS.find((m) => m.key === key) as MetricDef;
}

export function metricValue(stats: MonthStats, def: MetricDef): number | null {
  return stats[def.key] as number | null;
}

export function formatMetric(def: MetricDef, value: number | null, moneyDecimals: number): string {
  if (value === null) return '—';
  switch (def.kind) {
    case 'money':
      return formatMoney(value, moneyDecimals);
    case 'count':
      return formatNumber(value, 0);
    case 'qty':
      return formatQty(value);
    case 'percent':
      return formatPercent(value);
  }
}

export function metricChange(def: MetricDef, current: number | null, base: number | null): Change {
  return def.kind === 'percent' ? computePointChange(current, base) : computeChange(current, base);
}

export function changeTone(def: MetricDef, change: Change): Tone {
  if (def.polarity === 'neutral' || change.direction === 'flat' || change.direction === 'na') return 'neutral';
  const good = (change.direction === 'up') === (def.polarity === 'up');
  return good ? 'good' : 'bad';
}

/** Ikkala davrda 0 bo'lgan ixtiyoriy ko'rsatkichlarni chiqarib tashlaydi. */
export function visibleMetrics(...periods: Array<MonthStats | null>): MetricDef[] {
  return METRICS.filter(
    (def) => !def.hideIfZero || periods.some((p) => p !== null && (metricValue(p, def) ?? 0) !== 0),
  );
}
