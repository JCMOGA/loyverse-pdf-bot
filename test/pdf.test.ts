import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { catalogPdf, type CatalogPdfData } from '../src/pdf/catalog-template.js';
import { cssString } from '../src/pdf/html.js';
import { pageCss } from '../src/pdf/renderer.js';
import type { CatalogRow } from '../src/shared/api-types.js';

describe('cssString', () => {
  test('oʻzbek/kirill harflari va oddiy belgilar oʻzgarmaydi', () => {
    assert.equal(cssString('Gʻalaba Savdo MChJ · Tovarlar roʻyxati · 20.12.2026 21:31'), '"Gʻalaba Savdo MChJ · Tovarlar roʻyxati · 20.12.2026 21:31"');
    assert.equal(cssString('Ҳолва — 1–2'), '"Ҳолва — 1–2"');
  });

  test('CSS’dan chiqib ketish imkoni yoʻq (qoʻshtirnoq, \\, </style>, ; { } yangi qator)', () => {
    const out = cssString('a"; } body { display:none } </style><script>x</script>\\\n\u2028');
    const inner = out.slice(1, -1);
    assert.ok(out.startsWith('"') && out.endsWith('"'));
    for (const bad of ['"', ';', '{', '}', '<', '>', '\n', '\u2028']) assert.ok(!inner.includes(bad), `xom ${JSON.stringify(bad)} qolmasligi kerak`);
    // Har bir qochirilgan belgi: \HEX + bitta probel (CSS shu probelni yutadi).
    assert.ok(inner.includes('\\22 ') && inner.includes('\\3c ') && inner.includes('\\5c ') && inner.includes('\\a '));
    // Teskari slesh faqat qochirish boshlovchisi sifatida uchraydi.
    assert.ok(!/\\(?![0-9a-f]+ )/.test(inner));
  });
});

describe('pageCss', () => {
  const opts = { footerText: 'Doʻkon "X"', landscape: true };

  test('bitta hujjat: Chromium jami sahifani oʻzi hisoblaydi', () => {
    const css = pageCss(opts, { offset: 0, total: null });
    assert.match(css, /size: A4 landscape;/);
    assert.match(css, /content: "Sahifa " counter\(page\) " \/ " counter\(pages\);/);
    assert.ok(!css.includes('counter-increment'));
    assert.ok(css.includes('"Doʻkon \\22 X\\22 "'));
  });

  test('bo‘lak: birinchi sahifa = offset + 1, jami — aniq son', () => {
    const css = pageCss({ ...opts, landscape: false }, { offset: 48, total: 334 });
    assert.match(css, /size: A4 portrait;/);
    assert.match(css, /@page :first \{ counter-increment: page 49; \}/);
    assert.match(css, /counter\(page\) " \/ " "334";/);
  });
});

describe('catalogPdf bo‘laklari', () => {
  const rows: CatalogRow[] = Array.from({ length: 2500 }, (_, i) => ({
    id: `v${i}`,
    itemId: `i${i}`,
    name: `Tovar ${i + 1}`,
    variant: null,
    sku: String(10000 + i),
    barcode: null,
    categoryId: 'c1',
    category: 'Ichimliklar',
    price: 1000,
    cost: 700,
    stock: 2,
    lowStock: null,
    status: 'ok',
    soldByWeight: false,
    availableForSale: true,
  }));
  const data: CatalogPdfData = {
    business: 'Gʻalaba',
    store: 'Chilonzor',
    currency: { code: 'UZS', decimals: 2, label: 'soʻm' },
    rows,
    includeCost: false,
    generatedAt: '2026-12-20T15:04:00.000+05:00',
    dataAt: '2026-12-20T15:00:00.000+05:00',
  };
  const count = (s: string, re: RegExp) => s.match(re)?.length ?? 0;

  test('1000 qatordan: 3 ta hujjat, sarlavha boshida, jami oxirida, raqamlash davom etadi', () => {
    const doc = catalogPdf(data, 1000);
    assert.equal(doc.parts.length, 3);
    assert.equal(doc.tagged, false);
    assert.deepEqual(
      doc.parts.map((p) => count(p, /<td class="idx">/g)),
      [1000, 1000, 500],
    );
    assert.deepEqual(
      doc.parts.map((p) => [p.includes('class="doc-title"'), p.includes('<tfoot>'), p.includes('class="note"')]),
      [
        [true, false, false],
        [false, false, false],
        [false, true, true],
      ],
    );
    assert.ok(doc.parts.every((p) => p.includes('<thead>') && p.startsWith('<!DOCTYPE html>') && p.includes('</head>')));
    assert.match(doc.parts[1]!, /<td class="idx">1001<\/td>[\s\S]*<td>Tovar 1001<\/td>/);
    assert.match(doc.parts[2]!, /<td class="idx">2500<\/td>/);
    // Xulosa barcha qatorlar boʻyicha (faqat birinchi boʻlakda).
    assert.match(doc.parts[0]!, /Pozitsiyalar: <b>2\u00a0500<\/b>/);
    assert.match(doc.parts[2]!, /Jami: 2\u00a0500 ta pozitsiya/);
  });

  test('kichik roʻyxat — bitta hujjat', () => {
    const doc = catalogPdf({ ...data, rows: rows.slice(0, 7) });
    assert.equal(doc.parts.length, 1);
    const p = doc.parts[0]!;
    assert.ok(p.includes('class="doc-title"') && p.includes('<tfoot>') && p.includes('class="note"'));
    assert.equal(count(p, /<td class="idx">/g), 7);
  });

  test('nomdagi HTML escape qilinadi', () => {
    const doc = catalogPdf({ ...data, rows: [{ ...rows[0]!, name: '<img src=x onerror=alert(1)>' }] });
    assert.ok(!doc.parts[0]!.includes('<img'));
    assert.ok(doc.parts[0]!.includes('&lt;img src=x onerror=alert(1)&gt;'));
  });
});
