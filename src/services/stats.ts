import { DateTime } from 'luxon';
import type { Logger } from '../logger.js';
import type { DailyBreakdown, MonthStats, PaymentBreakdown, StatsResponse, TopProduct } from '../shared/api-types.js';
import type { CatalogService } from './catalog.js';
import { monthWindow, shiftMonthKey } from './months.js';
import type { ReceiptRecord, ReceiptStore } from './receipts-store.js';

export interface AggregateWindow {
  key: string;
  label: string;
  /** Davr boshi (inklyuziv). */
  from: DateTime;
  /** Davr oxiri (eksklyuziv). */
  to: DateTime;
  partial: boolean;
}

const round2 = (v: number) => Math.round(v * 100) / 100;
const round3 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Ko'rsatkichlar ta'rifi (Loyverse "Savdo xulosasi" hisobotiga mos):
 *  - Yalpi savdo   = SALE qatorlari gross_total_money yig'indisi
 *  - Qaytarishlar  = REFUND qatorlari gross_total_money yig'indisi
 *  - Chegirmalar   = SALE chegirmalari − REFUND chegirmalari
 *  - Sof savdo     = Yalpi savdo − Qaytarishlar − Chegirmalar
 *  - Tannarx       = SALE cost_total − REFUND cost_total
 *  - Yalpi foyda   = Sof savdo − Tannarx;  Marja = Yalpi foyda / Sof savdo
 *  - O'rtacha chek = SALE cheklarining sof savdosi / SALE cheklar soni
 * Bekor qilingan (cancelled_at) cheklar hisobga olinmaydi. Barcha summalar musbat keladi,
 * REFUND belgisini o'zimiz qo'yamiz.
 */
export function aggregate(records: ReceiptRecord[], win: AggregateWindow, timezone: string, topLimit: number): MonthStats {
  const fromMs = win.from.toMillis();
  const toMs = win.to.toMillis();

  // Kunlik chegaralar (DST'ga ham to'g'ri ishlaydi).
  const dayStarts: number[] = [];
  const dayKeys: string[] = [];
  for (let d = win.from.setZone(timezone).startOf('day'); d.toMillis() < toMs; d = d.plus({ days: 1 })) {
    dayStarts.push(d.toMillis());
    dayKeys.push(d.toISODate() as string);
  }
  const daily: DailyBreakdown[] = dayKeys.map((date) => ({ date, salesCount: 0, netSales: 0, grossProfit: 0 }));
  const dayIndex = (ts: number): number => {
    let lo = 0;
    let hi = dayStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((dayStarts[mid] as number) <= ts) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };

  let salesCount = 0;
  let refundsCount = 0;
  let grossSales = 0;
  let refunds = 0;
  let discounts = 0;
  let costOfGoods = 0;
  let itemsSold = 0;
  let taxes = 0;
  let saleNet = 0;

  const payments = new Map<string, PaymentBreakdown>();
  const products = new Map<string, TopProduct & { cost: number }>();

  for (const r of records) {
    if (r.cancelled || r.ts < fromMs || r.ts >= toMs) continue;
    const sign = r.type === 'REFUND' ? -1 : 1;
    const day = daily[dayIndex(r.ts)];
    let receiptNet = 0;
    let receiptCost = 0;

    for (const line of r.lines) {
      const net = line.gross - line.discount;
      receiptNet += net;
      receiptCost += line.cost;
      if (sign > 0) grossSales += line.gross;
      else refunds += line.gross;
      discounts += sign * line.discount;
      itemsSold += sign * line.quantity;

      const key = line.variantId ?? line.itemId ?? `${line.name}|${line.variant ?? ''}`;
      let p = products.get(key);
      if (!p) {
        p = { key, name: line.name, variant: line.variant, sku: line.sku, quantity: 0, netSales: 0, grossProfit: 0, share: 0, cost: 0 };
        products.set(key, p);
      }
      p.quantity += sign * line.quantity;
      p.netSales += sign * net;
      p.cost += sign * line.cost;
    }

    costOfGoods += sign * receiptCost;
    taxes += sign * r.totalTax;
    if (sign > 0) {
      salesCount++;
      saleNet += receiptNet;
    } else {
      refundsCount++;
    }
    if (day) {
      if (sign > 0) day.salesCount++;
      day.netSales += sign * receiptNet;
      day.grossProfit += sign * (receiptNet - receiptCost);
    }

    for (const pay of r.payments) {
      let b = payments.get(pay.name);
      if (!b) {
        b = { name: pay.name, amount: 0, count: 0 };
        payments.set(pay.name, b);
      }
      b.amount += sign * pay.amount;
      if (sign > 0) b.count++;
    }
  }

  const netSales = grossSales - refunds - discounts;
  const grossProfit = netSales - costOfGoods;
  const days = dayKeys.length;

  const topProducts: TopProduct[] = [...products.values()]
    .filter((p) => p.netSales !== 0 || p.quantity !== 0)
    .sort((a, b) => b.netSales - a.netSales || b.quantity - a.quantity)
    .slice(0, topLimit)
    .map(({ cost, ...p }) => ({
      ...p,
      quantity: round3(p.quantity),
      netSales: round2(p.netSales),
      grossProfit: round2(p.netSales - cost),
      share: netSales > 0 ? p.netSales / netSales : 0,
    }));

  return {
    month: win.key,
    label: win.label,
    from: win.from.setZone(timezone).toISO() as string,
    to: win.to.setZone(timezone).minus({ milliseconds: 1 }).toISO() as string,
    partial: win.partial,
    days,
    salesCount,
    refundsCount,
    grossSales: round2(grossSales),
    refunds: round2(refunds),
    discounts: round2(discounts),
    netSales: round2(netSales),
    costOfGoods: round2(costOfGoods),
    grossProfit: round2(grossProfit),
    margin: netSales > 0 ? grossProfit / netSales : null,
    avgTicket: salesCount > 0 ? round2(saleNet / salesCount) : null,
    avgDailySales: days > 0 ? round2(netSales / days) : null,
    itemsSold: round3(itemsSold),
    taxes: round2(taxes),
    payments: [...payments.values()]
      .map((p) => ({ ...p, amount: round2(p.amount) }))
      .sort((a, b) => b.amount - a.amount),
    daily: daily.map((d) => ({ ...d, netSales: round2(d.netSales), grossProfit: round2(d.grossProfit) })),
    topProducts,
  };
}

export interface StatsServiceOptions {
  timezone: string;
  ttlMs: number;
  topLimit: number;
}

export class StatsService {
  constructor(
    private readonly catalog: CatalogService,
    private readonly receipts: ReceiptStore,
    private readonly opts: StatsServiceOptions,
    private readonly log: Logger,
  ) {}

  async getStats(monthKey: string, force = false): Promise<StatsResponse> {
    const { timezone, ttlMs, topLimit } = this.opts;
    const ctx = await this.catalog.getContext();
    const now = DateTime.now().setZone(timezone);
    const cur = monthWindow(monthKey, timezone, now);
    if (cur.start > now) throw new RangeError('Kelajakdagi oy uchun statistika yoʻq');
    const prev = monthWindow(shiftMonthKey(monthKey, -1), timezone, now);

    const started = Date.now();
    const [curData, prevData] = await Promise.all([
      this.receipts.getMonth(ctx.storeId, cur, { ttlMs, force }),
      this.receipts.getMonth(ctx.storeId, prev, { ttlMs, force }),
    ]);

    const current = aggregate(
      curData.records,
      { key: cur.key, label: cur.label, from: cur.start, to: cur.until, partial: cur.partial },
      timezone,
      topLimit,
    );
    const previous = aggregate(
      prevData.records,
      { key: prev.key, label: prev.label, from: prev.start, to: prev.end, partial: false },
      timezone,
      topLimit,
    );

    let previousSamePeriod: MonthStats | null = null;
    if (cur.partial) {
      // O'tgan oyning xuddi shuncha o'tgan vaqti: masalan 1-dek 00:00 → 20-dek 15:00 bo'lsa, 1-noy → 20-noy 15:00.
      const elapsed = cur.until.toMillis() - cur.start.toMillis();
      const cutoff = DateTime.fromMillis(Math.min(prev.start.toMillis() + elapsed, prev.end.toMillis()), { zone: timezone });
      previousSamePeriod = aggregate(
        prevData.records,
        { key: prev.key, label: prev.label, from: prev.start, to: cutoff, partial: true },
        timezone,
        topLimit,
      );
    }

    this.log.debug({ month: monthKey, ms: Date.now() - started }, 'Statistika hisoblandi');
    return {
      generatedAt: now.toISO() as string,
      timezone,
      business: ctx.business,
      store: ctx.storeName,
      currency: ctx.currency,
      current,
      previous,
      previousSamePeriod,
    };
  }
}
