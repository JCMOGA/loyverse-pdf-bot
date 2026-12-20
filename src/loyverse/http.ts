import type { Logger } from '../logger.js';
import { LoyverseApiError } from './errors.js';
import type { SlidingWindowLimiter } from './rate-limiter.js';
import { paginate, withRetry } from './retry.js';
import type { ListReceiptsParams, ListReceiptsResponse, ListStoresResponse, Merchant, Receipt, Store } from './types.js';

export type QueryValue = string | number | boolean | null | undefined;

export interface LoyverseHttpOptions {
  token: string;
  baseUrl: string;
  limiter: SlidingWindowLimiter;
  log?: Logger;
  timeoutMs?: number;
}

/**
 * O'zimizning typed Loyverse v1.0 HTTP klienti.
 * `bob6664569/loyverse` da yo'q endpointlarni yopadi: /merchant/, /stores, /receipts.
 * Xususiyatlari: umumiy rate limiter, timeout, 429/5xx/tarmoq xatolarida qayta urinish,
 * JSON bo'lmagan javoblarni to'g'ri qayta ishlash.
 */
export class LoyverseHttp {
  private readonly timeoutMs: number;

  constructor(private readonly opts: LoyverseHttpOptions) {
    this.timeoutMs = opts.timeoutMs ?? 30_000;
  }

  async get<T>(path: string, query: Record<string, QueryValue> = {}): Promise<T> {
    return withRetry(`GET ${path}`, () => this.once<T>(path, query), this.opts.log);
  }

  private async once<T>(path: string, query: Record<string, QueryValue>): Promise<T> {
    const url = new URL(this.opts.baseUrl + path);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
    }

    await this.opts.limiter.acquire();
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.opts.token}`,
          Accept: 'application/json',
          'User-Agent': 'loyverse-pdf-bot/1.0',
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const reason = (err as Error)?.name === 'TimeoutError' ? 'timeout' : (err as Error)?.message;
      throw new LoyverseApiError(`Loyverse bilan aloqa xatosi (${path}): ${reason}`, 0);
    }

    const text = await res.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        if (res.ok) throw new LoyverseApiError(`Loyverse JSON boʻlmagan javob qaytardi (${path})`, 502);
      }
    }
    if (!res.ok) throw LoyverseApiError.fromResponse(res.status, body, res.headers.get('retry-after'));
    return body as T;
  }

  getMerchant(): Promise<Merchant> {
    // Spetsifikatsiyada yo'l aynan `/merchant/` (oxirida slash bilan).
    return this.get<Merchant>('/merchant/');
  }

  async listStores(): Promise<Store[]> {
    const res = await this.get<ListStoresResponse>('/stores');
    return res.stores ?? [];
  }

  /** Cheklar sahifama-sahifa (limit=250) — xotirani tejash uchun generator. */
  receiptPages(params: Omit<ListReceiptsParams, 'cursor' | 'limit'>): AsyncGenerator<Receipt[]> {
    return paginate(async (cursor) => {
      const res = await this.get<ListReceiptsResponse>('/receipts', { ...params, limit: 250, cursor });
      return { data: res.receipts ?? [], cursor: res.cursor };
    });
  }
}
