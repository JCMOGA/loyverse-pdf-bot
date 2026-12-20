import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyReply, type FastifyRequest, LogController } from 'fastify';
import { GrammyError, HttpError } from 'grammy';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { Logger } from '../logger.js';
import { describeLoyverseError, LoyverseApiError } from '../loyverse/errors.js';
import type { CatalogService } from '../services/catalog.js';
import { currentMonthKey, isMonthKey, recentMonths, shiftMonthKey } from '../services/months.js';
import { MAX_PDF_ROWS, type ReportService, UserFacingError } from '../services/reports.js';
import type { StatsService } from '../services/stats.js';
import type { ApiErrorResponse, CatalogResponse, MetaResponse } from '../shared/api-types.js';
import { describeError } from '../telegram/bot.js';
import { type TelegramWebAppUser, validateInitData } from '../telegram/init-data.js';

declare module 'fastify' {
  interface FastifyRequest {
    tgUser?: TelegramWebAppUser;
  }
}

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');

const MAX_MONTHS_BACK = 36;

const CatalogQuery = z.object({
  wait: z.enum(['0', '1']).optional(),
  force: z.enum(['0', '1']).optional(),
});

const CatalogPdfBody = z.object({
  ids: z.array(z.string().min(1).max(64)).min(1).max(MAX_PDF_ROWS),
  includeCost: z.boolean().default(false),
  filterLabel: z.string().max(300).optional(),
});

const StatsQuery = z.object({
  month: z.string().optional(),
  force: z.enum(['0', '1']).optional(),
});

const StatsPdfBody = z.object({ month: z.string() });

const CSP = [
  "default-src 'self'",
  "script-src 'self' https://telegram.org",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');

export interface ServerDeps {
  config: AppConfig;
  log: Logger;
  catalog: CatalogService;
  stats: StatsService;
  reports: ReportService;
}

export async function buildServer({ config, log, catalog, stats, reports }: ServerDeps) {
  const app = Fastify({
    loggerInstance: log,
    // Fastify'ning har bir so'rov uchun standart logi o'chirilgan — o'zimizning qisqa logimiz bor.
    logController: new LogController({ disableRequestLogging: true }),
    trustProxy: true,
    bodyLimit: 2 * 1024 * 1024,
  });

  const validMonth = (month: string): string => {
    const current = currentMonthKey(config.timezone);
    if (!isMonthKey(month) || month > current || month < shiftMonthKey(current, -MAX_MONTHS_BACK)) {
      throw new UserFacingError(`Oy notoʻgʻri: ${month}. Oxirgi ${MAX_MONTHS_BACK} oydan birini tanlang.`);
    }
    return month;
  };

  // --- Xavfsizlik sarlavhalari va qisqa so'rov logi ---
  // Marshrut turini xom URL matnidan emas, router topgan marshrutdan aniqlaymiz
  // (`/%61pi/...` kabi foiz-kodlangan yo'llar ham to'g'ri aniqlanadi).
  const isApiRoute = (req: FastifyRequest): boolean => req.routeOptions.url?.startsWith('/api/') === true;

  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    if (isApiRoute(req)) {
      reply.header('Cache-Control', 'no-store');
    } else {
      reply.header('Content-Security-Policy', CSP);
      reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    }
    return payload;
  });

  app.addHook('onResponse', async (req, reply) => {
    if (isApiRoute(req) || reply.statusCode >= 400) {
      req.log.info({ method: req.method, url: req.url.split('?')[0], status: reply.statusCode, ms: Math.round(reply.elapsedTime) }, 'soʻrov');
    }
  });

  // --- Telegram initData autentifikatsiyasi ---
  // Faqat /api plaginiga ulanadi: hook marshrut topilgandan keyin ishlaydi, shuning uchun
  // URL qanday yozilganidan (katta-kichik harf, %-kodlash) qat'i nazar har bir API so'roviga qo'llanadi.
  const authenticate = async (req: FastifyRequest, reply: FastifyReply) => {
    const header = req.headers.authorization ?? '';
    const raw = header.startsWith('tma ') ? header.slice(4) : undefined;
    const result = validateInitData(raw, config.botToken, config.initDataMaxAgeSec);
    if (!result.ok) {
      const message =
        result.reason === 'expired'
          ? 'Sessiya eskirgan. Mini App’ni yopib, qayta oching.'
          : 'Avtorizatsiya xatosi. Mini App’ni Telegram ichidan oching.';
      req.log.warn({ reason: result.reason, ip: req.ip }, 'initData rad etildi');
      return reply.code(401).send({ error: 'unauthorized', message } satisfies ApiErrorResponse);
    }
    if (result.data.user.id !== config.allowedUserId) {
      req.log.warn({ userId: result.data.user.id, username: result.data.user.username, ip: req.ip }, 'Ruxsatsiz Mini App foydalanuvchisi');
      return reply.code(403).send({ error: 'forbidden', message: 'Sizga ruxsat berilmagan.' } satisfies ApiErrorResponse);
    }
    req.tgUser = result.data.user;
  };

  app.setErrorHandler((err, req, reply) => {
    let status = 500;
    let code = 'internal';
    let message = describeError(err);
    if (err instanceof z.ZodError) {
      status = 400;
      code = 'bad_request';
      message = 'Soʻrov maʼlumotlari notoʻgʻri.';
    } else if (err instanceof UserFacingError) {
      status = err.statusCode;
      code = 'bad_request';
    } else if (err instanceof LoyverseApiError) {
      status = 502;
      code = 'loyverse';
      message = describeLoyverseError(err);
    } else if (err instanceof GrammyError || err instanceof HttpError) {
      status = 502;
      code = 'telegram';
    } else if (typeof (err as { statusCode?: unknown }).statusCode === 'number' && (err as { statusCode: number }).statusCode < 500) {
      status = (err as { statusCode: number }).statusCode;
      code = 'bad_request';
      message = 'Soʻrov notoʻgʻri.';
    }
    if (status >= 500) req.log.error({ err }, 'API xatosi');
    void reply.code(status).send({ error: code, message } satisfies ApiErrorResponse);
  });

  app.get('/healthz', async () => ({ ok: true }));

  // --- API (har bir marshrut avtorizatsiyadan o'tadi) ---
  await app.register(
    async (api) => {
      api.addHook('onRequest', authenticate);

      api.get('/meta', async (req): Promise<MetaResponse> => {
        const ctx = await catalog.getContext();
        return {
          business: ctx.business,
          store: { id: ctx.storeId, name: ctx.storeName },
          currency: ctx.currency,
          timezone: config.timezone,
          months: recentMonths(config.timezone, 13),
          user: { firstName: req.tgUser?.first_name ?? '' },
        };
      });

      api.get('/catalog', async (req): Promise<CatalogResponse> => {
        const q = CatalogQuery.parse(req.query);
        const read =
          q.force === '1'
            ? await catalog.getCatalogFresh(true)
            : q.wait === '1'
              ? await catalog.getCatalogFresh(false)
              : await catalog.getCatalogQuick();
        return { updatedAt: read.data.updatedAt, stale: read.stale, categories: read.data.categories, rows: read.data.rows };
      });

      api.post('/catalog/pdf', async (req) => {
        const body = CatalogPdfBody.parse(req.body);
        return reports.sendCatalogPdf(body.ids, body.includeCost, body.filterLabel);
      });

      api.get('/stats', async (req) => {
        const q = StatsQuery.parse(req.query);
        const month = validMonth(q.month ?? currentMonthKey(config.timezone));
        return stats.getStats(month, q.force === '1');
      });

      api.post('/stats/pdf', async (req) => {
        const body = StatsPdfBody.parse(req.body);
        return reports.sendStatsPdf(validMonth(body.month));
      });
    },
    { prefix: '/api' },
  );

  // --- Mini App statik fayllari ---
  if (existsSync(PUBLIC_DIR)) {
    await app.register(fastifyStatic, {
      root: PUBLIC_DIR,
      index: ['index.html'],
      cacheControl: false,
      setHeaders(reply, filePath) {
        // index.html har doim yangidan; JS/CSS esa ?v=<hash> bilan versiyalanadi.
        reply.header('Cache-Control', filePath.endsWith('.html') ? 'no-cache' : 'public, max-age=31536000, immutable');
      },
    });
  } else {
    log.warn({ dir: PUBLIC_DIR }, 'Mini App fayllari topilmadi — avval `npm run build:webapp` ni bajaring');
  }

  app.setNotFoundHandler((req, reply) => {
    void reply.code(404).send({ error: 'not_found', message: 'Topilmadi' } satisfies ApiErrorResponse);
  });

  return app;
}
