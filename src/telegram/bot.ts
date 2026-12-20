import { Bot, GrammyError, HttpError, InlineKeyboard, InputFile, type Context } from 'grammy';
import type { AppConfig } from '../config.js';
import type { Logger } from '../logger.js';
import { describeLoyverseError, LoyverseApiError } from '../loyverse/errors.js';
import type { CatalogService } from '../services/catalog.js';
import { currentMonthKey, isMonthKey, shiftMonthKey } from '../services/months.js';
import { type PdfSender, type ReportService, UserFacingError } from '../services/reports.js';
import type { StatsService } from '../services/stats.js';
import { monthLabel } from '../shared/format.js';
import { HELP_TEXT, statsSummaryText, welcomeText } from './messages.js';

export function createBot(config: AppConfig): Bot {
  return new Bot(config.botToken, config.telegramApiRoot ? { client: { apiRoot: config.telegramApiRoot } } : undefined);
}

/** PDF'larni faqat egasining shaxsiy chatiga yuboradi — chat ID so'rovdan olinmaydi. */
export class TelegramPdfSender implements PdfSender {
  constructor(
    private readonly bot: Bot,
    private readonly ownerChatId: number,
  ) {}

  async sendPdf(pdf: Buffer, fileName: string, caption: string): Promise<void> {
    await this.bot.api.sendChatAction(this.ownerChatId, 'upload_document').catch(() => undefined);
    await this.bot.api.sendDocument(this.ownerChatId, new InputFile(pdf, fileName), { caption: caption.slice(0, 1024) });
  }
}

export function describeError(err: unknown): string {
  if (err instanceof UserFacingError) return err.message;
  if (err instanceof LoyverseApiError) return describeLoyverseError(err);
  if (err instanceof GrammyError) {
    if (err.error_code === 403) return 'Telegram: bot bloklangan yoki chat ochilmagan. Botga /start yuboring.';
    return `Telegram xatosi: ${err.description}`;
  }
  if (err instanceof HttpError) return 'Telegram serveriga ulanib boʻlmadi.';
  return 'Kutilmagan xato yuz berdi. Server loglarini tekshiring.';
}

export interface BotDeps {
  config: AppConfig;
  catalog: CatalogService;
  stats: StatsService;
  reports: ReportService;
  log: Logger;
}

export function setupBot(bot: Bot, { config, catalog, stats, reports, log }: BotDeps): void {
  // 1) Kirish nazorati: faqat ALLOWED_TELEGRAM_USER_ID va faqat shaxsiy chat.
  bot.use(async (ctx, next) => {
    const fromId = ctx.from?.id;
    const chatType = ctx.chat?.type;
    if (chatType && chatType !== 'private') {
      log.warn({ chatId: ctx.chat?.id, chatType, fromId }, 'Guruh/kanal xabari — bot u yerdan chiqib ketadi');
      await ctx.leaveChat().catch(() => undefined);
      return;
    }
    if (fromId !== config.allowedUserId) {
      log.warn({ fromId, username: ctx.from?.username, updateId: ctx.update.update_id }, 'Ruxsatsiz foydalanuvchi — eʼtiborsiz qoldirildi');
      return;
    }
    await next();
  });

  const appKeyboard = () => new InlineKeyboard().webApp('📱 Mini App’ni ochish', config.webAppUrl);

  const statsKeyboard = (month: string) =>
    new InlineKeyboard()
      .text(`📄 ${monthLabel(month)} PDF`, `stats_pdf:${month}`)
      .text(`📄 ${monthLabel(shiftMonthKey(month, -1))} PDF`, `stats_pdf:${shiftMonthKey(month, -1)}`)
      .row()
      .webApp('📱 Mini App', config.webAppUrl);

  const reply = async (ctx: Context, err: unknown) => {
    if (!(err instanceof UserFacingError)) log.error({ err }, 'Bot amalida xato');
    await ctx.reply(`⚠️ ${describeError(err)}`).catch(() => undefined);
  };

  bot.command('start', async (ctx) => {
    let business: string | null = null;
    let store: string | null = null;
    try {
      const c = await catalog.getContext();
      business = c.business;
      store = c.storeName;
    } catch (err) {
      log.warn({ err }, 'Doʻkon maʼlumotini olib boʻlmadi');
    }
    await ctx.reply(welcomeText(ctx.from?.first_name ?? 'doʻstim', business, store), { reply_markup: appKeyboard() });
    await configureOwnerChat(bot, config, log);
  });

  bot.command('help', (ctx) => ctx.reply(HELP_TEXT, { reply_markup: appKeyboard() }));

  bot.command('stats', async (ctx) => {
    const month = currentMonthKey(config.timezone);
    await ctx.replyWithChatAction('typing').catch(() => undefined);
    try {
      const s = await stats.getStats(month);
      await ctx.reply(statsSummaryText(s), { reply_markup: statsKeyboard(month) });
    } catch (err) {
      await reply(ctx, err);
    }
  });

  bot.callbackQuery(/^stats_pdf:(\d{4}-\d{2})$/, async (ctx) => {
    const month = ctx.match[1] as string;
    await ctx.answerCallbackQuery({ text: 'PDF tayyorlanmoqda…' }).catch(() => undefined);
    if (!isMonthKey(month)) return;
    try {
      await reports.sendStatsPdf(month);
    } catch (err) {
      await reply(ctx, err);
    }
  });

  bot.on('message', (ctx) => ctx.reply('Buyruqlar: /stats, /help. Tovarlar va PDF — Mini App’da.', { reply_markup: appKeyboard() }));

  bot.catch(({ error, ctx }) => {
    log.error({ err: error, updateId: ctx.update.update_id }, 'grammY ishlovchisida xato');
  });
}

/** Faqat egasi uchun buyruqlar ro'yxati va "Ochish" menyu tugmasi (Mini App). */
export async function configureOwnerChat(bot: Bot, config: AppConfig, log: Logger): Promise<void> {
  const scope = { type: 'chat' as const, chat_id: config.allowedUserId };
  try {
    await bot.api.setMyCommands(
      [
        { command: 'start', description: 'Boshlash va Mini App' },
        { command: 'stats', description: 'Oylik statistika xulosasi' },
        { command: 'help', description: 'Yordam' },
      ],
      { scope },
    );
    await bot.api.setChatMenuButton({
      chat_id: config.allowedUserId,
      menu_button: { type: 'web_app', text: 'Ochish', web_app: { url: config.webAppUrl } },
    });
  } catch (err) {
    log.warn({ err: (err as Error).message }, 'Menyu tugmasini sozlab boʻlmadi — botga /start yuboring');
  }
}
