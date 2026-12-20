import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Logger } from '../logger.js';
import type { LoyverseClient } from '../loyverse/client.js';
import type { ListReceiptsParams, Receipt } from '../loyverse/types.js';
import type { MonthWindow } from './months.js';

/** Statistika uchun kerakli maydonlargina saqlanadigan ixcham chek yozuvi. */
export interface ReceiptLineRecord {
  itemId: string | null;
  variantId: string | null;
  name: string;
  variant: string | null;
  sku: string | null;
  quantity: number;
  /** gross_total_money: modifikatorlar bilan, chegirma va ADDED soliqsiz. */
  gross: number;
  /** Qatordagi jami chegirma (chek darajasidagi ulush bilan). */
  discount: number;
  /** cost_total */
  cost: number;
}

export interface ReceiptRecord {
  number: string;
  type: 'SALE' | 'REFUND';
  /** Sotuv vaqti, epoch ms (receipt_date, bo'lmasa created_at). */
  ts: number;
  cancelled: boolean;
  totalMoney: number;
  totalTax: number;
  totalDiscount: number;
  lines: ReceiptLineRecord[];
  payments: Array<{ name: string; amount: number }>;
}

const num = (v: number | null | undefined): number => (typeof v === 'number' && Number.isFinite(v) ? Math.abs(v) : 0);

export function toReceiptRecord(r: Receipt): ReceiptRecord {
  const ts = Date.parse(r.receipt_date || r.created_at);
  return {
    number: r.receipt_number,
    type: r.receipt_type === 'REFUND' ? 'REFUND' : 'SALE',
    ts: Number.isFinite(ts) ? ts : Date.parse(r.created_at),
    cancelled: Boolean(r.cancelled_at),
    totalMoney: num(r.total_money),
    totalTax: num(r.total_tax),
    totalDiscount: num(r.total_discount),
    lines: (r.line_items ?? []).map((l) => ({
      itemId: l.item_id ?? null,
      variantId: l.variant_id ?? null,
      name: l.item_name?.trim() || '(nomsiz)',
      variant: l.variant_name?.trim() || null,
      sku: l.sku?.trim() || null,
      quantity: num(l.quantity),
      gross: num(l.gross_total_money),
      discount: num(l.total_discount),
      cost: num(l.cost_total),
    })),
    payments: (r.payments ?? []).map((p) => ({
      name: p.name?.trim() || p.type || "Nomaʼlum",
      amount: num(p.money_amount),
    })),
  };
}

/** Offline kassalar keyinroq sinxronlanishi mumkin: oy tugagach yana 3 kun shu oy cheklari kutiladi. */
const SYNC_LAG_MS = 3 * 24 * 3_600_000;
/** Inkremental sinxronda vaqt farqlari uchun ustma-ust oraliq. */
const OVERLAP_MS = 10 * 60_000;
const FILE_VERSION = 1;
/** Xotirada saqlanadigan oylar soni (qolganlari diskda, kerak bo'lsa qayta o'qiladi). */
const MAX_MONTHS_IN_MEMORY = 6;

interface MonthState {
  records: Map<string, ReceiptRecord>;
  /** Oxirgi muvaffaqiyatli sinxron boshlangan vaqt (epoch ms). */
  syncedAt: number | null;
  inflight: Promise<void> | null;
}

interface PersistedMonth {
  version: number;
  storeId: string;
  month: string;
  syncedAt: number;
  receipts: ReceiptRecord[];
}

export interface MonthReceipts {
  records: ReceiptRecord[];
  syncedAt: number;
}

/**
 * Oy bo'yicha cheklar keshi:
 *  - birinchi marta: oyning barcha cheklari (created_at oralig'i, limit=250 pagination);
 *  - keyin: faqat o'zgarganlari (`updated_at_min`) — yangi, bekor qilingan cheklar;
 *  - diskka (DATA_DIR/receipts/<store>/<YYYY-MM>.json) saqlanadi, qayta ishga tushganda
 *    o'tgan oylarni qayta yuklash shart emas.
 */
export class ReceiptStore {
  /** Oy holatlari (LRU tartibida). Promise saqlanadi: parallel so'rovlar diskdagi keshni birga kutadi. */
  private readonly months = new Map<string, Promise<MonthState>>();

  constructor(
    private readonly client: LoyverseClient,
    private readonly dataDir: string,
    private readonly log: Logger,
  ) {}

  async getMonth(storeId: string, win: MonthWindow, opts: { ttlMs: number; force: boolean }): Promise<MonthReceipts> {
    const state = await this.state(storeId, win.key);
    const fetchUntil = win.end.toMillis() + SYNC_LAG_MS;
    const now = Date.now();
    // Kechikish oynasi yopilgandan keyin sinxronlangan oy — yakuniy, qayta so'ralmaydi.
    const settled = state.syncedAt !== null && state.syncedAt > fetchUntil + OVERLAP_MS;
    const fresh = state.syncedAt !== null && now - state.syncedAt < opts.ttlMs;
    if (state.syncedAt === null || opts.force || (!settled && !fresh)) {
      await this.sync(storeId, win, state);
    }

    const from = win.start.toMillis();
    const to = win.end.toMillis();
    const records: ReceiptRecord[] = [];
    for (const r of state.records.values()) if (r.ts >= from && r.ts < to) records.push(r);
    return { records, syncedAt: state.syncedAt ?? now };
  }

  private state(storeId: string, month: string): Promise<MonthState> {
    const key = `${storeId}:${month}`;
    let state = this.months.get(key);
    if (state) {
      // LRU: oxirgi ishlatilganni oxiriga o'tkazamiz.
      this.months.delete(key);
    } else {
      // Muhim: holat faqat diskdagi kesh o'qib bo'lingach tayyor bo'ladi. Aks holda parallel
      // so'rov bo'sh holatni ko'rib, butun oyni Loyverse'dan qayta yuklab yuborardi.
      state = this.readFile(storeId, month).then((persisted) => {
        const fresh: MonthState = { records: new Map(), syncedAt: null, inflight: null };
        if (persisted) {
          for (const r of persisted.receipts) fresh.records.set(r.number, r);
          fresh.syncedAt = persisted.syncedAt;
        }
        return fresh;
      });
    }
    this.months.set(key, state);
    while (this.months.size > MAX_MONTHS_IN_MEMORY) {
      const oldest = this.months.keys().next().value as string;
      this.months.delete(oldest);
    }
    return state;
  }

  private sync(storeId: string, win: MonthWindow, state: MonthState): Promise<void> {
    if (state.inflight) return state.inflight;
    const run = (async () => {
      const startedAt = Date.now();
      const incremental = state.syncedAt !== null;
      const params: Omit<ListReceiptsParams, 'cursor' | 'limit'> = {
        store_id: storeId,
        created_at_min: new Date(win.start.toMillis()).toISOString(),
      };
      const fetchUntil = win.end.toMillis() + SYNC_LAG_MS;
      if (fetchUntil < startedAt) params.created_at_max = new Date(fetchUntil).toISOString();
      if (incremental) params.updated_at_min = new Date((state.syncedAt as number) - OVERLAP_MS).toISOString();

      let fetched = 0;
      for await (const page of this.client.receiptPages(params)) {
        for (const receipt of page) {
          if (!receipt?.receipt_number) continue;
          state.records.set(receipt.receipt_number, toReceiptRecord(receipt));
          fetched++;
        }
      }
      state.syncedAt = startedAt;
      this.log.info(
        { month: win.key, incremental, fetched, total: state.records.size, ms: Date.now() - startedAt },
        'Cheklar sinxronlandi',
      );
      await this.writeFile(storeId, win.key, state).catch((err) =>
        this.log.warn({ err }, "Cheklar keshini diskka yozib boʻlmadi"),
      );
    })().finally(() => {
      state.inflight = null;
    });
    state.inflight = run;
    return run;
  }

  private filePath(storeId: string, month: string): string {
    const safeStore = storeId.replace(/[^A-Za-z0-9_-]/g, '_');
    return path.join(this.dataDir, 'receipts', safeStore, `${month}.json`);
  }

  private async readFile(storeId: string, month: string): Promise<PersistedMonth | null> {
    const file = this.filePath(storeId, month);
    try {
      const data = JSON.parse(await readFile(file, 'utf8')) as PersistedMonth;
      if (data.version !== FILE_VERSION || data.storeId !== storeId || !Array.isArray(data.receipts)) return null;
      return data;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') this.log.warn({ err, file }, "Cheklar kesh fayli oʻqilmadi");
      return null;
    }
  }

  private async writeFile(storeId: string, month: string, state: MonthState): Promise<void> {
    const file = this.filePath(storeId, month);
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const payload: PersistedMonth = {
      version: FILE_VERSION,
      storeId,
      month,
      syncedAt: state.syncedAt as number,
      receipts: [...state.records.values()],
    };
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(payload), { mode: 0o600 });
    await rename(tmp, file);
  }
}
