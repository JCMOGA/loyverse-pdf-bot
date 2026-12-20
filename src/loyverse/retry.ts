import type { Logger } from '../logger.js';
import { LoyverseApiError } from './errors.js';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface RetryPolicy {
  /** 429 uchun maksimal urinishlar (birinchisi bilan). */
  rateLimitAttempts: number;
  /** 5xx / tarmoq xatolari uchun maksimal urinishlar. */
  transientAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  rateLimitAttempts: 6,
  transientAttempts: 4,
  baseDelayMs: 1_000,
  maxDelayMs: 60_000,
};

/**
 * Loyverse so'rovini qayta urinish bilan bajaradi:
 *  - 429: Retry-After bo'lsa shunga, bo'lmasa eksponensial kutish (5s, 10s, 20s ...);
 *  - 5xx / tarmoq / timeout: 1s, 2s, 4s ...;
 *  - 4xx (401, 402, 403, 404 ...): darhol xato.
 */
export async function withRetry<T>(
  label: string,
  fn: () => Promise<T>,
  log?: Logger,
  policy: RetryPolicy = DEFAULT_RETRY_POLICY,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (raw) {
      const err = LoyverseApiError.fromLibrary(raw);
      const max = err.status === 429 ? policy.rateLimitAttempts : policy.transientAttempts;
      if (!err.retryable || attempt >= max) throw err;
      const base = err.status === 429 ? policy.baseDelayMs * 5 : policy.baseDelayMs;
      const backoff = Math.min(policy.maxDelayMs, base * 2 ** (attempt - 1));
      const delay = Math.round((err.retryAfterMs ?? backoff) * (1 + Math.random() * 0.1));
      log?.warn({ label, status: err.status, attempt, delayMs: delay }, 'Loyverse soʻrovi qayta urinilmoqda');
      await sleep(delay);
    }
  }
}

export interface Page<T> {
  data: T[];
  cursor?: string | null;
}

/**
 * Cursor asosidagi pagination: oxirgi sahifada `cursor` bo'lmaydi.
 * Har bir sahifa alohida (qayta urinish bilan) olinadi, shuning uchun
 * o'rtadagi sahifa xatosi butun ro'yxatni boshidan yuklashni talab qilmaydi.
 */
export async function* paginate<T>(fetchPage: (cursor: string | undefined) => Promise<Page<T>>): AsyncGenerator<T[]> {
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < 20_000; page++) {
    const res = await fetchPage(cursor);
    yield res.data;
    const next = res.cursor || undefined;
    if (!next) return;
    if (seen.has(next)) throw new LoyverseApiError('Loyverse pagination cursor takrorlandi', 0);
    seen.add(next);
    cursor = next;
  }
  throw new LoyverseApiError('Loyverse pagination juda uzun (20 000 sahifadan oshdi)', 0);
}

export async function collect<T>(pages: AsyncIterable<T[]>): Promise<T[]> {
  const out: T[] = [];
  for await (const page of pages) out.push(...page);
  return out;
}
