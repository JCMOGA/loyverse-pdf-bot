import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Category, InventoryLevel, Item } from '../src/loyverse/types.js';
import { buildCatalogRows, currencyLabelFor } from '../src/services/catalog.js';

const STORE = 'store-1';
const OTHER = 'store-2';

const categories: Category[] = [
  { id: 'c1', name: 'Ichimliklar' },
  { id: 'c2', name: 'Oʻchirilgan', deleted_at: '2026-01-01T00:00:00Z' },
];

const items: Item[] = [
  {
    id: 'i1',
    item_name: 'Choy',
    category_id: 'c1',
    track_stock: true,
    variants: [
      { variant_id: 'v1', item_id: 'i1', sku: '1001', option1_value: 'Koʻk', default_pricing_type: 'FIXED', default_price: 12_000, cost: 8_000, stores: [{ store_id: STORE, price: 13_000, low_stock: 5 }] },
      { variant_id: 'v2', item_id: 'i1', sku: '1002', option1_value: 'Qora', default_price: 11_000, stores: [{ store_id: OTHER, price: 99 }] },
    ],
  },
  {
    id: 'i2',
    item_name: 'Ҳолва',
    category_id: 'c2',
    track_stock: true,
    variants: [{ variant_id: 'v3', item_id: 'i2', default_pricing_type: 'VARIABLE', default_price: null }],
  },
  { id: 'i3', item_name: 'Xizmat', track_stock: false, variants: [{ variant_id: 'v4', item_id: 'i3', default_price: 5_000 }] },
  {
    id: 'i4',
    item_name: 'Toʻplam',
    track_stock: true,
    is_composite: true,
    use_production: false,
    variants: [{ variant_id: 'v5', item_id: 'i4', default_price: 50_000 }],
  },
  { id: 'i5', item_name: 'Eski tovar', deleted_at: '2026-01-01T00:00:00Z', variants: [{ variant_id: 'v6', item_id: 'i5' }] },
  {
    id: 'i6',
    item_name: 'Asal',
    track_stock: true,
    variants: [
      { variant_id: 'v7', item_id: 'i6', default_price: 70_000 },
      { variant_id: 'v8', item_id: 'i6', default_price: 1, deleted_at: '2026-01-01T00:00:00Z' },
    ],
  },
];

const inventory: InventoryLevel[] = [
  { variant_id: 'v1', store_id: STORE, in_stock: 3 },
  { variant_id: 'v1', store_id: OTHER, in_stock: 1000 },
  { variant_id: 'v2', store_id: STORE, in_stock: 40 },
  { variant_id: 'v3', store_id: STORE, in_stock: -2 },
  { variant_id: 'v5', store_id: STORE, in_stock: 7 },
];

describe('buildCatalogRows', () => {
  const rows = buildCatalogRows(items, categories, inventory, STORE);
  const byId = new Map(rows.map((r) => [r.id, r]));

  test('oʻchirilgan tovar va variantlar chiqmaydi', () => {
    assert.deepEqual([...byId.keys()].sort(), ['v1', 'v2', 'v3', 'v4', 'v5', 'v7']);
  });

  test('filial narxi va qoldigʻi (boshqa filial hisobga olinmaydi)', () => {
    const v1 = byId.get('v1');
    assert.equal(v1?.price, 13_000);
    assert.equal(v1?.stock, 3);
    assert.equal(v1?.status, 'low'); // 3 ≤ low_stock 5
    assert.equal(v1?.variant, 'Koʻk');
    assert.equal(v1?.category, 'Ichimliklar');
    assert.equal(byId.get('v2')?.price, 11_000); // filialda override yoʻq → default
    assert.equal(byId.get('v2')?.status, 'ok');
  });

  test('erkin narx, manfiy qoldiq, kuzatilmaydigan va kompozit tovarlar', () => {
    const v3 = byId.get('v3');
    assert.equal(v3?.price, null);
    assert.equal(v3?.status, 'out');
    assert.equal(v3?.categoryId, null); // kategoriya oʻchirilgan
    assert.equal(byId.get('v4')?.status, 'untracked');
    assert.equal(byId.get('v5')?.stock, null); // ishlab chiqarishsiz kompozit
    assert.equal(byId.get('v7')?.stock, 0); // inventarda yozuv yoʻq → 0
    assert.equal(byId.get('v7')?.status, 'out');
  });

  test('nom boʻyicha tartib: lotin A–Z, soʻng kirill; variantlar ichida ham', () => {
    assert.deepEqual(
      rows.map((r) => [r.name, r.variant]),
      [
        ['Asal', null],
        ['Choy', 'Koʻk'],
        ['Choy', 'Qora'],
        ['Toʻplam', null],
        ['Xizmat', null],
        ['Ҳолва', null],
      ],
    );
  });

  test('pul birligi yozuvi', () => {
    assert.equal(currencyLabelFor('UZS', null), 'soʻm');
    assert.equal(currencyLabelFor('usd', null), 'USD');
    assert.equal(currencyLabelFor('UZS', 'сўм'), 'сўм');
  });
});
