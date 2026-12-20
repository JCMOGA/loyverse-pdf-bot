import Loyverse, { type RequestOptions } from 'loyverse';
import type { Logger } from '../logger.js';
import type { SlidingWindowLimiter } from './rate-limiter.js';
import { paginate, withRetry } from './retry.js';
import type { Category, InventoryLevel, Item } from './types.js';

/**
 * `bob6664569/loyverse` (npm: loyverse@0.1.7) ustidagi adapter.
 *
 * Kutubxonadan foydalaniladigan qismlar:  items.list, categories.list, inventory.getLevels.
 *
 * Kutubxonada aniqlangan kamchiliklar va bu yerda qanday yopilgani:
 *  1. `categories.listAll()` / `inventory.listAll()` hech narsa qaytarmaydi: umumiy `paginate()`
 *     javobdan doim `.items` kalitini o'qiydi, Loyverse esa `categories` / `inventory_levels`
 *     qaytaradi.  -> Bitta sahifali `list()`/`getLevels()` + o'zimizning cursor sikli.
 *  2. `inventory.getLevels()` tipida `cursor` yo'q (runtime'da bor).  -> tipni kengaytiramiz.
 *  3. Retry faqat 429 uchun; 5xx, JSON bo'lmagan javob va tarmoq xatolari qayta urinilmaydi,
 *     timeout ham yo'q.  -> har bir sahifa `withRetry` bilan o'raladi.
 *  4. Hisob bo'yicha 300 so'rov/300s limitiga oldindan rioya qilinmaydi.  -> `request()` ni
 *     meros orqali o'rab, o'z HTTP klientimiz bilan umumiy limiterdan o'tkazamiz.
 *  5. Item/Variant tiplari to'liq emas, Receipt/Store/Merchant esa umuman yo'q.
 *     -> `./types.ts` dagi to'liq tiplar va `./http.ts` dagi o'z klientimiz.
 */
class ThrottledLoyverse extends Loyverse {
  readonly #limiter: SlidingWindowLimiter;

  constructor(token: string, limiter: SlidingWindowLimiter, baseUrl: string) {
    super(token, {
      // Kutubxonaning ichki 429-retry'i: 5s, 10s, 20s, 40s.
      retryConfig: {
        maxRetries: 4,
        initialDelay: 5_000,
        maxDelay: 60_000,
        getDelay(attempt: number) {
          const delay = Math.min(this.maxDelay, this.initialDelay * 2 ** (attempt - 1));
          return delay + Math.random() * 0.1 * delay;
        },
      },
    });
    this.#limiter = limiter;
    // Kutubxonada base URL qattiq yozilgan. Faqat mock/test serveri uchun almashtiramiz.
    if (baseUrl !== 'https://api.loyverse.com/v1.0') Reflect.set(this, 'baseURL', baseUrl);
  }

  override async request(method: string, path: string, options?: RequestOptions): Promise<unknown> {
    await this.#limiter.acquire();
    return super.request(method, path, options);
  }
}

const PAGE_LIMIT = 250;

export class LoyverseLibraryAdapter {
  private readonly lib: ThrottledLoyverse;

  constructor(
    token: string,
    limiter: SlidingWindowLimiter,
    baseUrl: string,
    private readonly log?: Logger,
  ) {
    this.lib = new ThrottledLoyverse(token, limiter, baseUrl);
  }

  /** Barcha (o'chirilmagan) tovarlar variantlari bilan. */
  itemPages(): AsyncGenerator<Item[]> {
    return paginate(async (cursor) => {
      const res = await withRetry('items.list', () => this.lib.items.list({ limit: PAGE_LIMIT, cursor }), this.log);
      // Kutubxona tipi to'liq emas — spetsifikatsiyadagi to'liq `Item` tipiga keltiramiz.
      return { data: (res.items ?? []) as unknown as Item[], cursor: res.cursor };
    });
  }

  categoryPages(): AsyncGenerator<Category[]> {
    return paginate(async (cursor) => {
      const res = (await withRetry(
        'categories.list',
        () => this.lib.categories.list({ limit: PAGE_LIMIT, cursor }),
        this.log,
      )) as { categories?: Category[]; cursor?: string };
      return { data: res.categories ?? [], cursor: res.cursor };
    });
  }

  inventoryPages(storeId: string): AsyncGenerator<InventoryLevel[]> {
    return paginate(async (cursor) => {
      const res = (await withRetry(
        'inventory.getLevels',
        () => this.lib.inventory.getLevels({ store_ids: storeId, limit: PAGE_LIMIT, cursor }),
        this.log,
      )) as { inventory_levels?: InventoryLevel[]; cursor?: string };
      return { data: res.inventory_levels ?? [], cursor: res.cursor };
    });
  }
}
