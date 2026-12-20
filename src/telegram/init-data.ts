import { createHmac, timingSafeEqual } from 'node:crypto';

export interface TelegramWebAppUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export interface ValidInitData {
  user: TelegramWebAppUser;
  authDate: number;
}

export type InitDataFailure = 'missing' | 'malformed' | 'bad_hash' | 'expired' | 'no_user';

export type InitDataResult = { ok: true; data: ValidInitData } | { ok: false; reason: InitDataFailure };

/**
 * Telegram Mini App `initData` ni tekshiradi (rasmiy algoritm):
 *   secret_key       = HMAC_SHA256(key = "WebAppData", data = bot_token)
 *   data_check_string = "hash" dan boshqa barcha maydonlar, kalit bo'yicha saralangan, "\n" bilan
 *   hash             = hex(HMAC_SHA256(key = secret_key, data = data_check_string))
 * Qo'shimcha: `auth_date` eskirmagan bo'lishi kerak (replay hujumidan himoya).
 */
export function validateInitData(
  raw: string | undefined,
  botToken: string,
  maxAgeSec: number,
  nowSec: number = Math.floor(Date.now() / 1000),
): InitDataResult {
  if (!raw) return { ok: false, reason: 'missing' };
  if (raw.length > 8192) return { ok: false, reason: 'malformed' };

  const params = new URLSearchParams(raw);
  const hash = params.get('hash');
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) return { ok: false, reason: 'malformed' };

  const pairs: Array<[string, string]> = [];
  for (const [key, value] of params) if (key !== 'hash') pairs.push([key, value]);
  pairs.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const digest = (list: Array<[string, string]>) =>
    createHmac('sha256', secret)
      .update(list.map(([k, v]) => `${k}=${v}`).join('\n'))
      .digest();
  const expected = Buffer.from(hash, 'hex');

  let valid = timingSafeEqual(digest(pairs), expected);
  // Ba'zi mijozlar uchun: `signature` (Ed25519, uchinchi tomon tekshiruvi uchun) hisobga olinmagan variant.
  if (!valid && pairs.some(([k]) => k === 'signature')) {
    valid = timingSafeEqual(digest(pairs.filter(([k]) => k !== 'signature')), expected);
  }
  if (!valid) return { ok: false, reason: 'bad_hash' };

  const authDate = Number(params.get('auth_date'));
  if (!Number.isInteger(authDate) || authDate <= 0) return { ok: false, reason: 'malformed' };
  if (authDate > nowSec + 300) return { ok: false, reason: 'malformed' };
  if (nowSec - authDate > maxAgeSec) return { ok: false, reason: 'expired' };

  let user: TelegramWebAppUser | null = null;
  try {
    const parsed = JSON.parse(params.get('user') ?? 'null') as Partial<TelegramWebAppUser> | null;
    if (parsed && Number.isSafeInteger(parsed.id)) user = parsed as TelegramWebAppUser;
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (!user) return { ok: false, reason: 'no_user' };

  return { ok: true, data: { user, authDate } };
}
