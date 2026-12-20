import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DateTime } from 'luxon';
import { pino } from 'pino';
import type { CatalogService } from '../src/services/catalog.js';
import { currentMonthKey, type MonthWindow } from '../src/services/months.js';
import type { ReceiptRecord, ReceiptStore } from '../src/services/receipts-store.js';
import { toReceiptRecord } from '../src/services/receipts-store.js';
import { aggregate, StatsService } from '../src/services/stats.js';

const TZ = 'Asia/Tashkent';
const local = (iso: string) => DateTime.fromISO(iso, { zone: TZ }).toMillis();

function rec(p: Partial<ReceiptRecord> & Pick<ReceiptRecord, 'number' | 'ts'>): ReceiptRecord {
  return { type: 'SALE', cancelled: false, totalMoney: 0, totalTax: 0, totalDiscount: 0, lines: [], payments: [], ...p };
}

const line = (variantId: string, name: string, quantity: number, gross: number, discount: number, cost: number) => ({
  itemId: `item-${variantId}`,
  variantId,
  name,
  variant: null,
  sku: null,
  quantity,
  gross,
  discount,
  cost,
});

const RECORDS: ReceiptRecord[] = [
  rec({
    number: '1-1001',
    ts: local('2026-12-01T10:00'),
    lines: [line('A', 'Choy', 2, 20_000, 2_000, 12_000)],
    payments: [{ name: 'Naqd', amount: 18_000 }],
  }),
  rec({
    number: '1-1002',
    ts: local('2026-12-02T12:00'),
    totalTax: 1_000,
    lines: [line('A', 'Choy', 1, 10_000, 0, 6_000), line('B', 'Gʻalla', 3, 30_000, 3_000, 15_000)],
    payments: [{ name: 'Uzcard', amount: 37_000 }],
  }),
  rec({
    number: '1-1003',
    type: 'REFUND',
    ts: local('2026-12-02T18:00'),
    lines: [line('A', 'Choy', 1, 10_000, 1_000, 6_000)],
    payments: [{ name: 'Naqd', amount: 9_000 }],
  }),
  // Bekor qilingan — hisobga olinmaydi
  rec({ number: '1-1004', cancelled: true, ts: local('2026-12-03T09:00'), lines: [line('A', 'Choy', 5, 50_000, 0, 30_000)] }),
  // Davrdan tashqarida (to eksklyuziv; 30-noyabr 23:59 mahalliy)
  rec({ number: '1-1005', ts: local('2026-12-04T00:00'), lines: [line('A', 'Choy', 1, 10_000, 0, 6_000)] }),
  rec({ number: '1-0999', ts: local('2026-11-30T23:59'), lines: [line('A', 'Choy', 1, 10_000, 0, 6_000)] }),
];

const WINDOW = {
  key: '2026-12',
  label: 'Dekabr 2026',
  from: DateTime.fromISO('2026-12-01T00:00', { zone: TZ }),
  to: DateTime.fromISO('2026-12-04T00:00', { zone: TZ }),
  partial: true,
};

describe('aggregate (Loyverse "Savdo xulosasi" taʼriflari)', () => {
  const s = aggregate(RECORDS, WINDOW, TZ, 10);

  test('asosiy summalar', () => {
    assert.equal(s.grossSales, 60_000);
    assert.equal(s.refunds, 10_000);
    assert.equal(s.discounts, 4_000); // (2 000 + 3 000) − 1 000
    assert.equal(s.netSales, 46_000);
    assert.equal(s.costOfGoods, 27_000);
    assert.equal(s.grossProfit, 19_000);
    assert.ok(Math.abs((s.margin ?? 0) - 19_000 / 46_000) < 1e-9);
    assert.equal(s.taxes, 1_000);
  });

  test('cheklar soni, oʻrtacha chek, miqdor', () => {
    assert.equal(s.salesCount, 2);
    assert.equal(s.refundsCount, 1);
    assert.equal(s.avgTicket, 27_500); // (18 000 + 37 000) / 2
    assert.equal(s.itemsSold, 5);
    assert.equal(s.days, 3);
    assert.equal(s.avgDailySales, 15_333.33);
  });

  test('toʻlov turlari (qaytarish ayiriladi)', () => {
    assert.deepEqual(s.payments, [
      { name: 'Uzcard', amount: 37_000, count: 1 },
      { name: 'Naqd', amount: 9_000, count: 1 },
    ]);
  });

  test('kunlik kesim mahalliy vaqt boʻyicha', () => {
    assert.deepEqual(
      s.daily.map((d) => [d.date, d.salesCount, d.netSales, d.grossProfit]),
      [
        ['2026-12-01', 1, 18_000, 6_000],
        ['2026-12-02', 1, 28_000, 13_000],
        ['2026-12-03', 0, 0, 0],
      ],
    );
  });

  test('top tovarlar sof savdo boʻyicha', () => {
    assert.deepEqual(
      s.topProducts.map((p) => [p.key, p.quantity, p.netSales, p.grossProfit]),
      [
        ['B', 3, 27_000, 12_000],
        ['A', 2, 19_000, 7_000],
      ],
    );
    assert.ok(Math.abs((s.topProducts[0]?.share ?? 0) - 27_000 / 46_000) < 1e-9);
  });

  test('boʻsh davr: nolga boʻlish yoʻq', () => {
    const empty = aggregate([], WINDOW, TZ, 10);
    assert.equal(empty.netSales, 0);
    assert.equal(empty.margin, null);
    assert.equal(empty.avgTicket, null);
    assert.equal(empty.topProducts.length, 0);
  });
});

describe('toReceiptRecord', () => {
  test('qaytarish summalari musbat, receipt_date ustun', () => {
    const r = toReceiptRecord({
      receipt_number: '2-0001',
      receipt_type: 'REFUND',
      created_at: '2026-12-02T10:00:00.000Z',
      receipt_date: '2026-12-01T10:00:00.000Z',
      cancelled_at: null,
      total_money: -9_000,
      total_discount: 1_000,
      line_items: [
        { item_name: ' Choy ', variant_name: '', quantity: -1, gross_total_money: -10_000, total_money: -9_000, total_discount: 1_000, cost_total: 6_000 },
      ],
      payments: [{ name: 'Naqd', type: 'CASH', money_amount: -9_000 }],
    } as Parameters<typeof toReceiptRecord>[0]);
    assert.equal(r.type, 'REFUND');
    assert.equal(r.ts, Date.parse('2026-12-01T10:00:00.000Z'));
    assert.equal(r.totalMoney, 9_000);
    assert.deepEqual(r.lines[0], { itemId: null, variantId: null, name: 'Choy', variant: null, sku: null, quantity: 1, gross: 10_000, discount: 1_000, cost: 6_000 });
    assert.deepEqual(r.payments, [{ name: 'Naqd', amount: 9_000 }]);
  });
});

describe('StatsService: oʻtgan oyning "shu davri"', () => {
  test('joriy oy oʻtgan oyning xuddi shuncha vaqti bilan taqqoslanadi', async () => {
    const now = DateTime.now().setZone(TZ);
    const month = currentMonthKey(TZ, now);
    // Har kuni 00:30 da bitta sotuv (joriy va oʻtgan oy)
    const prevStart = now.startOf('month').minus({ months: 1 });
    const records: ReceiptRecord[] = [];
    for (let d = prevStart.plus({ minutes: 30 }); d < now; d = d.plus({ days: 1 })) {
      records.push(rec({ number: d.toISO() as string, ts: d.toMillis(), lines: [line('A', 'Choy', 1, 1_000, 0, 500)] }));
    }
    const catalog = { getContext: async () => ({ business: 'B', storeId: 's1', storeName: 'S', currency: { code: 'UZS', decimals: 2, label: 'soʻm' } }) } as unknown as CatalogService;
    const receipts = {
      getMonth: async (_store: string, win: MonthWindow) => ({
        records: records.filter((r) => r.ts >= win.start.toMillis() && r.ts < win.end.toMillis()),
        syncedAt: Date.now(),
      }),
    } as unknown as ReceiptStore;
    const service = new StatsService(catalog, receipts, { timezone: TZ, ttlMs: 0, topLimit: 5 }, pino({ level: 'silent' }));
    const res = await service.getStats(month);

    assert.equal(res.current.partial, true);
    assert.equal(res.previous.partial, false);
    assert.equal(res.previous.salesCount, prevStart.daysInMonth);
    assert.ok(res.previousSamePeriod);
    if (now.day <= (prevStart.daysInMonth ?? 28)) {
      assert.equal(res.previousSamePeriod.salesCount, res.current.salesCount);
    }
    await assert.rejects(service.getStats(now.plus({ months: 1 }).toFormat('yyyy-MM')), RangeError);
  });
});
