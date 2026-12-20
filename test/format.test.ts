import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  computeChange,
  computePointChange,
  formatCompact,
  formatDayWithWeekday,
  formatMoney,
  formatPercent,
  formatQty,
  monthLabel,
  normalizeSearch,
} from '../src/shared/format.js';

const NB = '\u00A0';

describe('raqam formatlari (oʻzbekcha uslub)', () => {
  test('pul: NBSP minglik, vergul kasr, haqiqiy minus', () => {
    assert.equal(formatMoney(1_250_000.5, 2), `1${NB}250${NB}000,50`);
    assert.equal(formatMoney(1_250_000, 2), `1${NB}250${NB}000`);
    assert.equal(formatMoney(-5000, 0), `\u22125${NB}000`);
    assert.equal(formatMoney(null, 2), '—');
  });

  test('ixcham koʻrinish', () => {
    assert.equal(formatCompact(1_234_567), '1,2 mln');
    assert.equal(formatCompact(2_500_000_000), '2,5 mlrd');
    assert.equal(formatCompact(450_300), '450 ming');
    assert.equal(formatCompact(45_300), `45${NB}300`);
  });

  test('miqdor va foiz', () => {
    assert.equal(formatQty(2.5), '2,5');
    assert.equal(formatQty(3), '3');
    assert.equal(formatPercent(0.2543), '25,4%');
    assert.equal(formatPercent(null), '—');
  });

  test('oʻzgarish: belgisi va yoʻnalishi', () => {
    assert.deepEqual(computeChange(110, 100), { ratio: 0.1, direction: 'up', text: '+10%' });
    assert.equal(computeChange(90, 100).text, '\u221210%');
    assert.equal(computeChange(90, 100).direction, 'down');
    assert.equal(computeChange(5, 0).text, 'yangi');
    assert.equal(computeChange(0, 0).direction, 'flat');
    assert.equal(computePointChange(0.262, 0.25).text, '+1,2 f.p.');
  });

  test('sana va oy nomlari', () => {
    assert.equal(monthLabel('2026-12'), 'Dekabr 2026');
    assert.equal(formatDayWithWeekday('2026-12-01'), '01.12 (Se)');
  });
});

describe('qidiruv normalizatsiyasi', () => {
  test('oʻ/gʻ ning barcha yozilishlari bir xil topiladi', () => {
    const variants = ['Oʻzbekiston Gʻisht', "O'zbekiston g'isht", 'O‘ZBEKISTON G`isht', 'Oʼzbekiston  gʼisht'];
    const normalized = new Set(variants.map(normalizeSearch));
    assert.equal(normalized.size, 1);
  });

  test('kirill matni saqlanadi', () => {
    assert.equal(normalizeSearch('Ҳолва  ЎЗБЕК'), 'ҳолва ўзбек');
  });
});
