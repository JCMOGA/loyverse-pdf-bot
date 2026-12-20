import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DateTime } from 'luxon';
import { currentMonthKey, isMonthKey, monthWindow, recentMonths, shiftMonthKey } from '../src/services/months.js';

const TZ = 'Asia/Tashkent';
const NOW = DateTime.fromISO('2026-12-20T15:04:00', { zone: TZ });

describe('oylar', () => {
  test('format tekshiruvi', () => {
    assert.ok(isMonthKey('2026-01'));
    assert.ok(!isMonthKey('2026-13'));
    assert.ok(!isMonthKey('26-01'));
  });

  test('yil chegarasidan oʻtish', () => {
    assert.equal(shiftMonthKey('2026-01', -1), '2025-12');
    assert.equal(shiftMonthKey('2026-12', 1), '2027-01');
    assert.equal(shiftMonthKey('2026-03', -12), '2025-03');
  });

  test('joriy oy mahalliy vaqt boʻyicha (UTC emas)', () => {
    // 31-dekabr 20:30 UTC = 1-yanvar 01:30 Toshkent
    const utcEve = DateTime.fromISO('2026-12-31T20:30:00Z');
    assert.equal(currentMonthKey(TZ, utcEve), '2027-01');
  });

  test('joriy oy oynasi: qisman, hozirgacha', () => {
    const w = monthWindow('2026-12', TZ, NOW);
    assert.equal(w.partial, true);
    assert.equal(w.start.toISO(), '2026-12-01T00:00:00.000+05:00');
    assert.equal(w.end.toISO(), '2027-01-01T00:00:00.000+05:00');
    assert.equal(w.until.toMillis(), NOW.toMillis());
    assert.equal(w.label, 'Dekabr 2026');
  });

  test('oʻtgan oy oynasi: toʻliq', () => {
    const w = monthWindow('2026-11', TZ, NOW);
    assert.equal(w.partial, false);
    assert.equal(w.until.toMillis(), w.end.toMillis());
  });

  test('oxirgi 13 oy, eng yangisi birinchi', () => {
    const list = recentMonths(TZ, 13, NOW);
    assert.equal(list.length, 13);
    assert.equal(list[0]?.key, '2026-12');
    assert.equal(list[12]?.key, '2025-12');
  });
});
