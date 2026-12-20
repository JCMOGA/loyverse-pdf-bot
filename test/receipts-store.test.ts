import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { DateTime } from 'luxon';
import { pino } from 'pino';
import type { LoyverseClient } from '../src/loyverse/client.js';
import type { ListReceiptsParams, Receipt } from '../src/loyverse/types.js';
import { currentMonthKey, monthWindow } from '../src/services/months.js';
import { ReceiptStore, type ReceiptRecord } from '../src/services/receipts-store.js';

const TZ = 'Asia/Tashkent';
const STORE = 'store-1';
const dirs: string[] = [];
after(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true });
});

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'lv-receipts-'));
  dirs.push(dir);
  return dir;
}

async function persist(dir: string, month: string, syncedAt: number, receipts: ReceiptRecord[]): Promise<void> {
  const file = path.join(dir, 'receipts', STORE, `${month}.json`);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify({ version: 1, storeId: STORE, month, syncedAt, receipts }));
}

const record = (number: string, ts: number): ReceiptRecord => ({
  number, type: 'SALE', ts, cancelled: false, totalMoney: 1000, totalTax: 0, totalDiscount: 0, lines: [], payments: [],
});

function fakeClient(pages: Receipt[][] = [[]]) {
  const calls: Array<Omit<ListReceiptsParams, 'cursor' | 'limit'>> = [];
  const client = {
    async *receiptPages(params: Omit<ListReceiptsParams, 'cursor' | 'limit'>) {
      calls.push(params);
      await new Promise((r) => setTimeout(r, 20));
      for (const p of pages) yield p;
    },
  } as unknown as LoyverseClient;
  return { client, calls };
}

const silent = pino({ level: 'silent' });

describe('ReceiptStore', () => {
  test('yopilgan oy diskdan oʻqiladi, parallel soʻrovlar Loyverse’ga bormaydi', async () => {
    const dir = await tempDir();
    const win = monthWindow('2026-11', TZ, DateTime.fromISO('2026-12-20T15:00', { zone: TZ }));
    await persist(dir, '2026-11', Date.parse('2026-12-10T00:00:00Z'), [record('1-1', win.start.toMillis() + 3_600_000)]);
    const { client, calls } = fakeClient();
    const store = new ReceiptStore(client, dir, silent);
    const opts = { ttlMs: 60_000, force: false };
    const [a, b] = await Promise.all([store.getMonth(STORE, win, opts), store.getMonth(STORE, win, opts)]);
    assert.equal(calls.length, 0);
    assert.equal(a.records.length, 1);
    assert.equal(b.records.length, 1);
  });

  test('joriy oy: inkremental (updated_at_min) va bitta umumiy soʻrov', async () => {
    const dir = await tempDir();
    const win = monthWindow(currentMonthKey(TZ), TZ);
    const syncedAt = Date.now() - 3_600_000;
    await persist(dir, win.key, syncedAt, [record('1-1', win.start.toMillis() + 1000)]);
    const newReceipt = {
      receipt_number: '1-2', receipt_type: 'SALE', created_at: new Date(win.start.toMillis() + 5000).toISOString(),
      total_money: 500, line_items: [], payments: [],
    } as unknown as Receipt;
    const { client, calls } = fakeClient([[newReceipt]]);
    const store = new ReceiptStore(client, dir, silent);
    const opts = { ttlMs: 60_000, force: false };
    const [a] = await Promise.all([store.getMonth(STORE, win, opts), store.getMonth(STORE, win, opts)]);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.updated_at_min, new Date(syncedAt - 10 * 60_000).toISOString());
    assert.equal(calls[0]?.created_at_min, new Date(win.start.toMillis()).toISOString());
    assert.equal(a.records.length, 2);

    // Diskka yangilangan holda yozildi
    const saved = JSON.parse(await readFile(path.join(dir, 'receipts', STORE, `${win.key}.json`), 'utf8'));
    assert.equal(saved.receipts.length, 2);
  });

  test('force: yopilgan oy ham qayta tekshiriladi (inkremental)', async () => {
    const dir = await tempDir();
    const win = monthWindow('2026-11', TZ, DateTime.fromISO('2026-12-20T15:00', { zone: TZ }));
    await persist(dir, '2026-11', Date.parse('2026-12-10T00:00:00Z'), []);
    const { client, calls } = fakeClient();
    const store = new ReceiptStore(client, dir, silent);
    await store.getMonth(STORE, win, { ttlMs: 60_000, force: true });
    assert.equal(calls.length, 1);
    assert.ok(calls[0]?.updated_at_min);
    assert.ok(calls[0]?.created_at_max, 'yopilgan oy uchun yuqori chegara ham beriladi');
  });
});
