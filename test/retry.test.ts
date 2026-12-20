import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { LoyverseApiError, parseRetryAfter } from '../src/loyverse/errors.js';
import { SlidingWindowLimiter } from '../src/loyverse/rate-limiter.js';
import { collect, paginate, withRetry } from '../src/loyverse/retry.js';
import { SwrCache } from '../src/services/swr-cache.js';

const FAST = { rateLimitAttempts: 3, transientAttempts: 2, baseDelayMs: 1, maxDelayMs: 5 };

describe('withRetry', () => {
  test('429 va 5xx qayta urinadi, keyin muvaffaqiyat', async () => {
    let calls = 0;
    const result = await withRetry(
      'test',
      async () => {
        calls++;
        if (calls === 1) throw new LoyverseApiError('rate', 429, 'RATE_LIMITED', 1);
        if (calls === 2) throw new LoyverseApiError('oops', 503);
        return 'ok';
      },
      undefined,
      { ...FAST, transientAttempts: 3 },
    );
    assert.equal(result, 'ok');
    assert.equal(calls, 3);
  });

  test('401 darhol xato (qayta urinmaydi)', async () => {
    let calls = 0;
    await assert.rejects(
      withRetry('test', async () => {
        calls++;
        throw new LoyverseApiError('unauthorized', 401);
      }, undefined, FAST),
      (err: unknown) => err instanceof LoyverseApiError && err.status === 401,
    );
    assert.equal(calls, 1);
  });

  test('kutubxona xatosi (LoyverseError) bizning turga oʻgiriladi', async () => {
    let calls = 0;
    await assert.rejects(
      withRetry('test', async () => {
        calls++;
        throw Object.assign(new Error('Payment required'), { name: 'LoyverseError', status: 402 });
      }, undefined, FAST),
      (err: unknown) => err instanceof LoyverseApiError && err.status === 402,
    );
    assert.equal(calls, 1);
  });

  test('Retry-After sarlavhasi', () => {
    assert.equal(parseRetryAfter('7'), 7000);
    assert.equal(parseRetryAfter(null), null);
    assert.equal(parseRetryAfter('9999'), 300_000);
  });
});

describe('paginate', () => {
  test('cursor tugaguncha barcha sahifalar', async () => {
    const pages: Record<string, { data: number[]; cursor?: string }> = {
      start: { data: [1, 2], cursor: 'c2' },
      c2: { data: [3], cursor: 'c3' },
      c3: { data: [4] },
    };
    const all = await collect(paginate(async (cursor) => pages[cursor ?? 'start'] as { data: number[]; cursor?: string }));
    assert.deepEqual(all, [1, 2, 3, 4]);
  });

  test('takrorlangan cursor → cheksiz siklning oldi olinadi', async () => {
    await assert.rejects(collect(paginate(async () => ({ data: [1], cursor: 'same' }))), /takrorlandi/);
  });
});

describe('SlidingWindowLimiter', () => {
  test('oynadagi limitdan oshmaydi', async () => {
    const limiter = new SlidingWindowLimiter(3, 200);
    const started = Date.now();
    for (let i = 0; i < 4; i++) await limiter.acquire();
    assert.ok(Date.now() - started >= 180, '4-soʻrov oyna boʻshashini kutishi kerak');
  });
});

describe('SwrCache', () => {
  test('bir vaqtdagi soʻrovlar bitta yuklashga birlashadi; xatoda eski qiymat', async () => {
    let loads = 0;
    let fail = false;
    const cache = new SwrCache(async () => {
      loads++;
      await new Promise((r) => setTimeout(r, 10));
      if (fail) throw new Error('down');
      return loads;
    }, 0);
    const [a, b] = await Promise.all([cache.getFresh(), cache.getFresh()]);
    assert.equal(loads, 1);
    assert.equal(a.data, 1);
    assert.equal(b.data, 1);

    fail = true;
    await new Promise((r) => setTimeout(r, 2));
    const stale = await cache.getFresh();
    assert.equal(stale.stale, true);
    assert.equal(stale.data, 1);
    await assert.rejects(cache.getFresh(true), /down/);
  });
});
