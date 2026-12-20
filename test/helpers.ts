import { createHmac } from 'node:crypto';
import type { AppConfig } from '../src/config.js';

export const BOT_TOKEN = '123456789:TEST-token_abcdefghijklmnopqrstuvwxyz0123';
export const OWNER_ID = 777000111;

/** Telegram Mini App initData'ni test bot tokeni bilan imzolaydi (rasmiy algoritm). */
export function signInitData(
  fields: Record<string, string>,
  botToken: string = BOT_TOKEN,
): string {
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const dataCheck = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join('\n');
  const hash = createHmac('sha256', secret).update(dataCheck).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}

export function initDataFor(userId: number, authDate = Math.floor(Date.now() / 1000)): string {
  return signInitData({
    auth_date: String(authDate),
    query_id: 'AAEtest',
    user: JSON.stringify({ id: userId, first_name: 'Test', username: 'tester' }),
  });
}

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    botToken: BOT_TOKEN,
    loyverseToken: 'test-loyverse-token-0000',
    allowedUserId: OWNER_ID,
    webAppUrl: 'https://bot.example.uz/',
    loyverseStoreId: null,
    timezone: 'Asia/Tashkent',
    currencyLabel: null,
    topProductsLimit: 20,
    catalogTtlMs: 120_000,
    statsTtlMs: 300_000,
    initDataMaxAgeSec: 86_400,
    host: '127.0.0.1',
    port: 0,
    logLevel: 'silent',
    dataDir: './data-test',
    chromiumPath: null,
    loyverseApiBaseUrl: 'https://api.loyverse.com/v1.0',
    telegramApiRoot: null,
    ...overrides,
  };
}
