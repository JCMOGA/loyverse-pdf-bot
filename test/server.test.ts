import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { pino } from 'pino';
import { buildServer } from '../src/http/server.js';
import { shiftMonthKey, currentMonthKey } from '../src/services/months.js';
import type { CatalogService } from '../src/services/catalog.js';
import type { ReportService } from '../src/services/reports.js';
import type { StatsService } from '../src/services/stats.js';
import { initDataFor, OWNER_ID, signInitData, testConfig } from './helpers.js';

const calls: Array<{ fn: string; args: unknown[] }> = [];

const catalog = {
  getContext: async () => ({
    business: 'Gʻalaba Savdo',
    storeId: 'store-1',
    storeName: 'Chilonzor filiali',
    currency: { code: 'UZS', decimals: 2, label: 'soʻm' },
  }),
  getCatalogQuick: async () => ({ data: { updatedAt: '2026-12-20T10:00:00.000Z', categories: [], rows: [] }, stale: false }),
  getCatalogFresh: async () => ({ data: { updatedAt: '2026-12-20T10:00:00.000Z', categories: [], rows: [] }, stale: false }),
} as unknown as CatalogService;

const stats = {
  getStats: async (month: string, force: boolean) => {
    calls.push({ fn: 'getStats', args: [month, force] });
    return { month };
  },
} as unknown as StatsService;

const reports = {
  sendCatalogPdf: async (...args: unknown[]) => {
    calls.push({ fn: 'sendCatalogPdf', args });
    return { ok: true, fileName: 'Tovarlar.pdf', rows: (args[0] as string[]).length };
  },
  sendStatsPdf: async (...args: unknown[]) => {
    calls.push({ fn: 'sendStatsPdf', args });
    return { ok: true, fileName: 'Statistika.pdf' };
  },
} as unknown as ReportService;

const config = testConfig();
let app: Awaited<ReturnType<typeof buildServer>>;

before(async () => {
  app = await buildServer({ config, log: pino({ level: 'silent' }), catalog, stats, reports });
  await app.ready();
});
after(async () => {
  await app.close();
});

const auth = (initData: string) => ({ authorization: `tma ${initData}` });

describe('API avtorizatsiyasi', () => {
  test('initData yoʻq → 401', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/meta' });
    assert.equal(res.statusCode, 401);
    assert.equal(res.json().error, 'unauthorized');
  });

  test('foiz-kodlangan yoʻl (/%61pi/...) tekshiruvni chetlab oʻta olmaydi', async () => {
    for (const url of ['/%61pi/meta', '/%61%70%69/catalog', '/api/%6deta', '/API/meta', '//api/meta', '/./api/meta', '/x/../api/meta', '/api/%2e%2e/api/meta']) {
      const res = await app.inject({ method: 'GET', url });
      assert.notEqual(res.statusCode, 200, `${url} → ${res.statusCode}`);
      assert.ok(!res.body.includes('Chilonzor'), `${url} maʼlumot qaytardi`);
    }
    const pdf = await app.inject({ method: 'POST', url: '/%61pi/stats/pdf', payload: { month: currentMonthKey('Asia/Tashkent') } });
    assert.notEqual(pdf.statusCode, 200);
    assert.equal(calls.filter((c) => c.fn === 'sendStatsPdf').length, 0);
  });

  test('notoʻgʻri imzo → 401', async () => {
    const good = initDataFor(OWNER_ID);
    const tampered = good.replace(encodeURIComponent('"first_name":"Test"'), encodeURIComponent('"first_name":"Hack"'));
    assert.notEqual(tampered, good);
    const res = await app.inject({ method: 'GET', url: '/api/meta', headers: auth(tampered) });
    assert.equal(res.statusCode, 401);
  });

  test('boshqa bot tokeni bilan imzolangan → 401', async () => {
    const foreign = signInitData(
      { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: OWNER_ID, first_name: 'X' }) },
      '987654321:OTHER-token_abcdefghijklmnopqrstuvwxyz01',
    );
    const res = await app.inject({ method: 'GET', url: '/api/meta', headers: auth(foreign) });
    assert.equal(res.statusCode, 401);
  });

  test('eskirgan initData → 401 (aniq xabar bilan)', async () => {
    const old = initDataFor(OWNER_ID, Math.floor(Date.now() / 1000) - 2 * 86_400);
    const res = await app.inject({ method: 'GET', url: '/api/meta', headers: auth(old) });
    assert.equal(res.statusCode, 401);
    assert.match(res.json().message, /eskirgan/);
  });

  test('boshqa foydalanuvchi (toʻgʻri imzo bilan) → 403', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/meta', headers: auth(initDataFor(123)) });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().error, 'forbidden');
  });

  test('egasi → 200', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/meta', headers: auth(initDataFor(OWNER_ID)) });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.store.name, 'Chilonzor filiali');
    assert.equal(body.months.length, 13);
    assert.equal(res.headers['cache-control'], 'no-store');
  });

  test('/healthz avtorizatsiyasiz ishlaydi', async () => {
    const res = await app.inject({ method: 'GET', url: '/healthz' });
    assert.equal(res.statusCode, 200);
  });
});

describe('API validatsiyasi', () => {
  test('PDF: boʻsh ids → 400, servis chaqirilmaydi', async () => {
    const before = calls.length;
    const res = await app.inject({
      method: 'POST',
      url: '/api/catalog/pdf',
      headers: auth(initDataFor(OWNER_ID)),
      payload: { ids: [] },
    });
    assert.equal(res.statusCode, 400);
    assert.equal(calls.length, before);
  });

  test('PDF: tanlangan tovarlar servisga uzatiladi', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/catalog/pdf',
      headers: auth(initDataFor(OWNER_ID)),
      payload: { ids: ['v1', 'v2'], includeCost: true },
    });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { ok: true, fileName: 'Tovarlar.pdf', rows: 2 });
    const last = calls.at(-1);
    assert.equal(last?.fn, 'sendCatalogPdf');
    assert.deepEqual(last?.args.slice(0, 2), [['v1', 'v2'], true]);
  });

  test('statistika: kelajak oy va notoʻgʻri format → 400', async () => {
    const next = shiftMonthKey(currentMonthKey('Asia/Tashkent'), 1);
    for (const month of [next, '2026-13', 'abc', '1999-01']) {
      const res = await app.inject({ method: 'GET', url: `/api/stats?month=${month}`, headers: auth(initDataFor(OWNER_ID)) });
      assert.equal(res.statusCode, 400, month);
    }
  });

  test('statistika: joriy oy (standart)', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/stats', headers: auth(initDataFor(OWNER_ID)) });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().month, currentMonthKey('Asia/Tashkent'));
  });
});

const publicBuilt = existsSync(new URL('../public/index.html', import.meta.url));

describe('Mini App statik fayllari', { skip: !publicBuilt && 'public/ yigʻilmagan (npm run build:webapp)' }, () => {
  test('index.html: CSP va no-cache', async () => {
    const res = await app.inject({ method: 'GET', url: '/' });
    assert.equal(res.statusCode, 200);
    assert.match(String(res.headers['content-security-policy']), /script-src 'self' https:\/\/telegram\.org/);
    assert.equal(res.headers['cache-control'], 'no-cache');
    assert.match(res.body, /telegram-web-app\.js/);
  });
});
