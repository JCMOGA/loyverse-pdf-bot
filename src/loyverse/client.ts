import type { Logger } from '../logger.js';
import { LoyverseHttp } from './http.js';
import { LoyverseLibraryAdapter } from './library.js';
import { SlidingWindowLimiter } from './rate-limiter.js';
import { collect } from './retry.js';
import type { Category, InventoryLevel, Item, ListReceiptsParams, Merchant, Receipt, Store } from './types.js';

export interface LoyverseClientOptions {
  token: string;
  baseUrl: string;
  log?: Logger;
}

/**
 * Ilova ishlatadigan yagona Loyverse fasadi.
 *
 *  | Ma'lumot              | Manba                                   |
 *  |-----------------------|-----------------------------------------|
 *  | Tovarlar + variantlar | bob6664569/loyverse  items.list         |
 *  | Kategoriyalar         | bob6664569/loyverse  categories.list    |
 *  | Ombor qoldiqlari      | bob6664569/loyverse  inventory.getLevels|
 *  | Merchant (valyuta)    | o'z typed klient     GET /merchant/     |
 *  | Do'konlar (filial)    | o'z typed klient     GET /stores        |
 *  | Cheklar (sotuvlar)    | o'z typed klient     GET /receipts      |
 */
export class LoyverseClient {
  private readonly http: LoyverseHttp;
  private readonly lib: LoyverseLibraryAdapter;

  constructor(opts: LoyverseClientOptions) {
    const limiter = new SlidingWindowLimiter(280, 300_000);
    this.http = new LoyverseHttp({ token: opts.token, baseUrl: opts.baseUrl, limiter, ...(opts.log ? { log: opts.log } : {}) });
    this.lib = new LoyverseLibraryAdapter(opts.token, limiter, opts.baseUrl, opts.log);
  }

  /* ---- bob6664569/loyverse orqali ---- */

  listAllItems(): Promise<Item[]> {
    return collect(this.lib.itemPages());
  }

  listAllCategories(): Promise<Category[]> {
    return collect(this.lib.categoryPages());
  }

  listInventory(storeId: string): Promise<InventoryLevel[]> {
    return collect(this.lib.inventoryPages(storeId));
  }

  /* ---- o'z typed klientimiz orqali (kutubxonada yo'q) ---- */

  getMerchant(): Promise<Merchant> {
    return this.http.getMerchant();
  }

  listStores(): Promise<Store[]> {
    return this.http.listStores();
  }

  receiptPages(params: Omit<ListReceiptsParams, 'cursor' | 'limit'>): AsyncGenerator<Receipt[]> {
    return this.http.receiptPages(params);
  }
}
