import { mkdir } from 'node:fs/promises';
import { DateTime } from 'luxon';
import { ConfigError, loadConfig } from './config.js';
import { buildServer } from './http/server.js';
import { createLogger } from './logger.js';
import { LoyverseClient } from './loyverse/client.js';
import { describeLoyverseError } from './loyverse/errors.js';
import { PdfRenderer, resolveChromiumPath } from './pdf/renderer.js';
import { CatalogService } from './services/catalog.js';
import { currentMonthKey } from './services/months.js';
import { ReceiptStore } from './services/receipts-store.js';
import { ReportService } from './services/reports.js';
import { StatsService } from './services/stats.js';
import { configureOwnerChat, createBot, setupBot, TelegramPdfSender } from './telegram/bot.js';

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(err.message);
      process.exit(1);
    }
    throw err;
  }

  const log = createLogger(config.logLevel);
  await mkdir(config.dataDir, { recursive: true, mode: 0o700 });

  const loyverse = new LoyverseClient({
    token: config.loyverseToken,
    baseUrl: config.loyverseApiBaseUrl,
    log: log.child({ mod: 'loyverse' }),
  });
  const catalog = new CatalogService(
    loyverse,
    { storeId: config.loyverseStoreId, currencyLabel: config.currencyLabel, ttlMs: config.catalogTtlMs },
    log.child({ mod: 'catalog' }),
  );
  const receipts = new ReceiptStore(loyverse, config.dataDir, log.child({ mod: 'receipts' }));
  const stats = new StatsService(
    catalog,
    receipts,
    { timezone: config.timezone, ttlMs: config.statsTtlMs, topLimit: config.topProductsLimit },
    log.child({ mod: 'stats' }),
  );
  const renderer = new PdfRenderer(resolveChromiumPath(config.chromiumPath), log.child({ mod: 'pdf' }));

  const bot = createBot(config);
  const reports = new ReportService(
    catalog,
    stats,
    renderer,
    new TelegramPdfSender(bot, config.allowedUserId),
    config.timezone,
    log.child({ mod: 'reports' }),
  );
  setupBot(bot, { config, catalog, stats, reports, log: log.child({ mod: 'bot' }) });

  const server = await buildServer({ config, log, catalog, stats, reports });
  await server.listen({ host: config.host, port: config.port });

  let stopping = false;
  const shutdown = async (code: number) => {
    if (stopping) return;
    stopping = true;
    log.info('Toʻxtatilmoqda…');
    // `docker stop` 10 s dan keyin SIGKILL yuboradi — undan oldin o'zimiz chiqamiz
    // (masalan Telegram javob bermay, bot.stop() dagi oxirgi getUpdates osilib qolsa).
    const force = setTimeout(() => {
      log.warn('Toʻxtatish 8 soniyada tugamadi — majburiy chiqish');
      process.exit(code);
    }, 8_000);
    force.unref();
    const step = async (name: string, fn: () => Promise<unknown>) => {
      const started = Date.now();
      await fn().catch((err: unknown) => log.warn({ err, step: name }, 'Toʻxtatishda xato'));
      log.debug({ step: name, ms: Date.now() - started }, 'Toʻxtatish bosqichi tugadi');
    };
    await Promise.all([
      step('bot', () => (bot.isRunning() ? bot.stop() : Promise.resolve())),
      step('http', () => server.close()),
      step('pdf', () => renderer.close()),
    ]);
    log.info('Toʻxtatildi');
    process.exit(code);
  };
  process.once('SIGTERM', () => void shutdown(0));
  process.once('SIGINT', () => void shutdown(0));
  process.on('unhandledRejection', (err) => log.error({ err }, 'unhandledRejection'));

  // Telegram long polling (webhook shart emas). Token noto'g'ri bo'lsa — aniq xabar bilan chiqamiz.
  bot
    .start({
      drop_pending_updates: true,
      allowed_updates: ['message', 'callback_query'],
      onStart: (me) => {
        log.info({ bot: `@${me.username}`, webApp: config.webAppUrl }, 'Telegram bot ishga tushdi');
        void configureOwnerChat(bot, config, log);
      },
    })
    .catch((err) => {
      log.fatal({ err: (err as Error).message }, 'Telegram botni ishga tushirib boʻlmadi (BOT_TOKEN, tarmoq yoki boshqa nusxa ishlayotganini tekshiring)');
      void shutdown(1);
    });

  // Isitish: Loyverse token/do'konni tekshirish, katalog va joriy oy statistikasini oldindan yuklash.
  void (async () => {
    try {
      const ctx = await catalog.getContext();
      log.info({ business: ctx.business, store: ctx.storeName, currency: ctx.currency.code }, 'Loyverse ulanishi tekshirildi');
      await catalog.getCatalogFresh();
      await stats.getStats(currentMonthKey(config.timezone, DateTime.now()));
    } catch (err) {
      log.error({ err }, `Loyverse isitish bosqichida xato: ${describeLoyverseError(err)}`);
    }
  })();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
