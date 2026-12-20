import { DateTime } from 'luxon';
import type { Logger } from '../logger.js';
import { catalogPdf, pdfFileName } from '../pdf/catalog-template.js';
import type { PdfRenderer } from '../pdf/renderer.js';
import { statsPdf } from '../pdf/stats-template.js';
import type { PdfSentResponse } from '../shared/api-types.js';
import { formatDateTime, formatMoney, formatNumber } from '../shared/format.js';
import type { CatalogService } from './catalog.js';
import type { StatsService } from './stats.js';

/** PDF faylni egasining Telegram chatiga yuboruvchi (bot API orqali). */
export interface PdfSender {
  sendPdf(pdf: Buffer, fileName: string, caption: string): Promise<void>;
}

export class UserFacingError extends Error {
  override name = 'UserFacingError';
  constructor(
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
  }
}

export const MAX_PDF_ROWS = 20_000;

/** PDF yaratish + chatga yuborish — Mini App ham, bot ham shu xizmatdan foydalanadi. */
export class ReportService {
  constructor(
    private readonly catalog: CatalogService,
    private readonly stats: StatsService,
    private readonly renderer: PdfRenderer,
    private readonly sender: PdfSender,
    private readonly timezone: string,
    private readonly log: Logger,
  ) {}

  async sendCatalogPdf(ids: string[], includeCost: boolean, filterLabel?: string): Promise<PdfSentResponse> {
    if (ids.length === 0) throw new UserFacingError('Hech qanday tovar tanlanmagan.');
    if (ids.length > MAX_PDF_ROWS) throw new UserFacingError(`Bir PDF uchun koʻpi bilan ${formatNumber(MAX_PDF_ROWS)} ta tovar.`);

    const ctx = await this.catalog.getContext();
    const { rows, missing, updatedAt } = await this.catalog.rowsByIds(ids);
    if (rows.length === 0) throw new UserFacingError('Tanlangan tovarlar topilmadi. Roʻyxatni yangilab, qayta tanlang.');

    const now = DateTime.now().setZone(this.timezone);
    const dataAt = DateTime.fromISO(updatedAt).setZone(this.timezone).toISO() as string;
    const doc = catalogPdf({
      business: ctx.business,
      store: ctx.storeName,
      currency: ctx.currency,
      rows,
      includeCost,
      generatedAt: now.toISO() as string,
      dataAt,
      filterLabel: filterLabel?.trim() || undefined,
    });
    const pdf = await this.renderer.render(doc.parts, { landscape: doc.landscape, footerText: doc.footer, title: doc.title, tagged: doc.tagged });
    const fileName = pdfFileName('tovarlar', now.toISO() as string);

    const lines = [
      `📦 Tovarlar roʻyxati — ${formatNumber(rows.length)} ta pozitsiya`,
      `${ctx.business} · ${ctx.storeName}`,
      `Qoldiqlar holati: ${formatDateTime(dataAt)}`,
    ];
    if (missing > 0) lines.push(`⚠️ ${missing} ta tovar topilmadi (oʻchirilgan boʻlishi mumkin)`);
    await this.sender.sendPdf(pdf, fileName, lines.join('\n'));
    this.log.info({ rows: rows.length, missing, includeCost, bytes: pdf.length }, 'Tovarlar PDF yuborildi');
    return { ok: true, fileName, rows: rows.length };
  }

  async sendStatsPdf(month: string): Promise<PdfSentResponse> {
    const stats = await this.stats.getStats(month);
    const doc = statsPdf(stats);
    const pdf = await this.renderer.render(doc.parts, { landscape: doc.landscape, footerText: doc.footer, title: doc.title, tagged: doc.tagged });
    const fileName = pdfFileName(`statistika_${month}`, stats.generatedAt);
    const cur = stats.current;
    const caption = [
      `📊 ${doc.title}${cur.partial ? ' (joriy oy)' : ''}`,
      `${stats.business} · ${stats.store}`,
      `Sof savdo: ${formatMoney(cur.netSales, stats.currency.decimals)} ${stats.currency.label} · Cheklar: ${formatNumber(cur.salesCount)}`,
    ].join('\n');
    await this.sender.sendPdf(pdf, fileName, caption);
    this.log.info({ month, bytes: pdf.length }, 'Statistika PDF yuborildi');
    return { ok: true, fileName };
  }
}
