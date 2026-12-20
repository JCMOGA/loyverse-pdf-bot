import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { describe, test } from 'node:test';
import { validateInitData } from '../src/telegram/init-data.js';
import { BOT_TOKEN, initDataFor, OWNER_ID, signInitData } from './helpers.js';

const NOW = 1_800_000_000;
const MAX_AGE = 86_400;
const user = JSON.stringify({ id: OWNER_ID, first_name: 'Ali', username: 'ali' });

describe('validateInitData', () => {
  test('toʻgʻri imzo → foydalanuvchi qaytadi', () => {
    const r = validateInitData(initDataFor(OWNER_ID, NOW - 10), BOT_TOKEN, MAX_AGE, NOW);
    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.data.user.id, OWNER_ID);
      assert.equal(r.data.authDate, NOW - 10);
    }
  });

  test('boʻsh yoki yoʻq → missing', () => {
    assert.deepEqual(validateInitData(undefined, BOT_TOKEN, MAX_AGE, NOW), { ok: false, reason: 'missing' });
    assert.deepEqual(validateInitData('', BOT_TOKEN, MAX_AGE, NOW), { ok: false, reason: 'missing' });
  });

  test('hash yoʻq yoki formati notoʻgʻri → malformed', () => {
    assert.equal(validateInitData('auth_date=1&user=%7B%7D', BOT_TOKEN, MAX_AGE, NOW).ok, false);
    const r = validateInitData('auth_date=1&hash=zz', BOT_TOKEN, MAX_AGE, NOW);
    assert.deepEqual(r, { ok: false, reason: 'malformed' });
    assert.deepEqual(validateInitData(`a=${'x'.repeat(9000)}`, BOT_TOKEN, MAX_AGE, NOW), { ok: false, reason: 'malformed' });
  });

  test('maydon oʻzgartirilsa → bad_hash', () => {
    const good = signInitData({ auth_date: String(NOW), user });
    const tampered = good.replace('ali', 'eve');
    assert.deepEqual(validateInitData(tampered, BOT_TOKEN, MAX_AGE, NOW), { ok: false, reason: 'bad_hash' });
  });

  test('boshqa bot tokeni → bad_hash', () => {
    const r = validateInitData(initDataFor(OWNER_ID, NOW), '1:another_token_abcdefghijklmnopqrstuvwxyz', MAX_AGE, NOW);
    assert.deepEqual(r, { ok: false, reason: 'bad_hash' });
  });

  test('eskirgan auth_date → expired', () => {
    const r = validateInitData(initDataFor(OWNER_ID, NOW - MAX_AGE - 1), BOT_TOKEN, MAX_AGE, NOW);
    assert.deepEqual(r, { ok: false, reason: 'expired' });
  });

  test('kelajakdagi auth_date (>5 daqiqa) → malformed', () => {
    const r = validateInitData(initDataFor(OWNER_ID, NOW + 3600), BOT_TOKEN, MAX_AGE, NOW);
    assert.deepEqual(r, { ok: false, reason: 'malformed' });
  });

  test('user maydoni yoʻq → no_user', () => {
    const r = validateInitData(signInitData({ auth_date: String(NOW), query_id: 'q' }), BOT_TOKEN, MAX_AGE, NOW);
    assert.deepEqual(r, { ok: false, reason: 'no_user' });
  });

  test('signature maydoni: hash unga kiritilgan va kiritilmagan holatlar', () => {
    // 1) signature data-check-string ichida (rasmiy algoritm: hash'dan boshqa hamma maydon)
    const withSig = signInitData({ auth_date: String(NOW), user, signature: 'c2lnbmF0dXJl' });
    assert.equal(validateInitData(withSig, BOT_TOKEN, MAX_AGE, NOW).ok, true);

    // 2) hash signature'siz hisoblangan (ba'zi mijozlar)
    const secret = createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
    const fields: Record<string, string> = { auth_date: String(NOW), user };
    const dcs = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
    const hash = createHmac('sha256', secret).update(dcs).digest('hex');
    const raw = new URLSearchParams({ ...fields, signature: 'c2ln', hash }).toString();
    assert.equal(validateInitData(raw, BOT_TOKEN, MAX_AGE, NOW).ok, true);
  });
});
