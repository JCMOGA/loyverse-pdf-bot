import { IANAZone } from 'luxon';
import { z } from 'zod';

/**
 * Barcha sozlamalar faqat muhit o'zgaruvchilaridan (.env) olinadi.
 * Sirli kalitlar (BOT_TOKEN, LOYVERSE_API_TOKEN, ALLOWED_TELEGRAM_USER_ID) kodda yoki
 * loglarda hech qachon ko'rinmaydi.
 */
const optionalString = z
  .string()
  .trim()
  .transform((v) => (v === '' ? undefined : v))
  .optional();

const intFromEnv = (fallback: number, min: number, max: number) =>
  z
    .string()
    .trim()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v === '') return fallback;
      const n = Number(v);
      if (!Number.isInteger(n) || n < min || n > max) {
        ctx.addIssue({ code: 'custom', message: `${min}..${max} oraligʻidagi butun son boʻlishi kerak` });
        return z.NEVER;
      }
      return n;
    });

const httpsUrl = (v: string): boolean => {
  try {
    return new URL(v).protocol === 'https:';
  } catch {
    return false;
  }
};

const EnvSchema = z.object({
  BOT_TOKEN: z
    .string()
    .trim()
    .regex(/^\d+:[A-Za-z0-9_-]{30,}$/, "BotFather bergan token formatida boʻlishi kerak (123456:ABC...)"),
  LOYVERSE_API_TOKEN: z.string().trim().min(16, "Loyverse personal access token boʻsh yoki juda qisqa"),
  ALLOWED_TELEGRAM_USER_ID: z
    .string()
    .trim()
    .regex(/^\d{1,20}$/, "faqat raqamlardan iborat Telegram user ID boʻlishi kerak")
    .transform(Number)
    .refine((n) => Number.isSafeInteger(n) && n > 0, "Telegram user ID notoʻgʻri"),

  PUBLIC_DOMAIN: optionalString,
  WEBAPP_URL: optionalString.refine((v) => v === undefined || httpsUrl(v), {
    message: "Mini App manzili https:// bilan boshlanishi shart",
  }),

  LOYVERSE_STORE_ID: optionalString,
  APP_TIMEZONE: z
    .string()
    .trim()
    .default('Asia/Tashkent')
    .refine((tz) => IANAZone.isValidZone(tz), "IANA vaqt zonasi boʻlishi kerak, masalan Asia/Tashkent"),
  CURRENCY_LABEL: optionalString,
  TOP_PRODUCTS_LIMIT: intFromEnv(20, 5, 100),
  CATALOG_CACHE_TTL_SEC: intFromEnv(120, 0, 86_400),
  STATS_CACHE_TTL_SEC: intFromEnv(300, 0, 86_400),
  INIT_DATA_MAX_AGE_SEC: intFromEnv(86_400, 60, 7 * 86_400),

  HOST: z.string().trim().default('0.0.0.0'),
  PORT: intFromEnv(3000, 1, 65_535),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATA_DIR: z.string().trim().default('./data'),
  CHROMIUM_PATH: optionalString,

  // Faqat test/mock uchun: haqiqiy ishga tushirishda bo'sh qoldiring.
  LOYVERSE_API_BASE_URL: z.string().trim().default('https://api.loyverse.com/v1.0'),
  TELEGRAM_API_ROOT: optionalString,
});

export interface AppConfig {
  botToken: string;
  loyverseToken: string;
  allowedUserId: number;
  webAppUrl: string;
  loyverseStoreId: string | null;
  timezone: string;
  currencyLabel: string | null;
  topProductsLimit: number;
  catalogTtlMs: number;
  statsTtlMs: number;
  initDataMaxAgeSec: number;
  host: string;
  port: number;
  logLevel: string;
  dataDir: string;
  chromiumPath: string | null;
  loyverseApiBaseUrl: string;
  telegramApiRoot: string | null;
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.') || '(env)'}: ${i.message}`);
    throw new ConfigError(`.env sozlamalarida xato:\n${lines.join('\n')}`);
  }
  const e = parsed.data;

  const webAppUrl = e.WEBAPP_URL ?? (e.PUBLIC_DOMAIN ? `https://${e.PUBLIC_DOMAIN}/` : undefined);
  if (!webAppUrl || !httpsUrl(webAppUrl)) {
    throw new ConfigError(
      ".env sozlamalarida xato:\n  - PUBLIC_DOMAIN yoki WEBAPP_URL: Mini App uchun HTTPS domen kerak (masalan PUBLIC_DOMAIN=bot.example.uz)",
    );
  }

  return {
    botToken: e.BOT_TOKEN,
    loyverseToken: e.LOYVERSE_API_TOKEN,
    allowedUserId: e.ALLOWED_TELEGRAM_USER_ID,
    webAppUrl,
    loyverseStoreId: e.LOYVERSE_STORE_ID ?? null,
    timezone: e.APP_TIMEZONE,
    currencyLabel: e.CURRENCY_LABEL ?? null,
    topProductsLimit: e.TOP_PRODUCTS_LIMIT,
    catalogTtlMs: e.CATALOG_CACHE_TTL_SEC * 1000,
    statsTtlMs: e.STATS_CACHE_TTL_SEC * 1000,
    initDataMaxAgeSec: e.INIT_DATA_MAX_AGE_SEC,
    host: e.HOST,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    dataDir: e.DATA_DIR,
    chromiumPath: e.CHROMIUM_PATH ?? null,
    loyverseApiBaseUrl: e.LOYVERSE_API_BASE_URL.replace(/\/+$/, ''),
    telegramApiRoot: e.TELEGRAM_API_ROOT ?? null,
  };
}
