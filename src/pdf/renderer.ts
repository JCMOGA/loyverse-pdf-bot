import { existsSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import puppeteer, { type Browser } from 'puppeteer-core';
import type { Logger } from '../logger.js';
import { cssString } from './html.js';

const CANDIDATES = [
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
];

export function resolveChromiumPath(configured: string | null): string {
  if (configured) {
    if (!existsSync(configured)) throw new Error(`CHROMIUM_PATH=${configured} mavjud emas`);
    return configured;
  }
  const found = CANDIDATES.find((p) => existsSync(p));
  if (!found) throw new Error('Chromium topilmadi. CHROMIUM_PATH ni kiriting (Docker image ichida /usr/bin/chromium).');
  return found;
}

export interface RenderOptions {
  landscape?: boolean;
  /** Har bir sahifa pastidagi chap matn (oddiy matn, HTML emas). */
  footerText: string;
  /** PDF metamaʼlumotidagi sarlavha (bo'laklar birlashtirilganda yoziladi). */
  title: string;
  /**
   * Tagged (accessible) PDF. Chromium har bir jadval katagi uchun tuzilma elementi yozadi:
   * katta jadvalda fayl ~13 baravar katta, chop etish ~2 baravar sekin. Standart: true.
   * Bir nechta bo'lak birlashtirilganda tuzilma saqlanmaydi.
   */
  tagged?: boolean;
}

/** Bo'lakning global sahifa raqamlari: oldingi bo'laklardagi sahifalar soni va jami (noma'lum bo'lsa null). */
export interface PageNumbering {
  offset: number;
  total: number | null;
}

const PAGE_MARGIN = '12mm 10mm 15mm 10mm';
const FOOTER_STYLE = 'font-family: "Noto Sans", "DejaVu Sans", "Liberation Sans", Arial, sans-serif; font-size: 6.5pt; color: #666;';

/**
 * Sahifa o'lchami, chetlari va pastki kolontitul — CSS @page margin box'lari bilan (Chromium 131+).
 * Chromium'ning displayHeaderFooter shablonidan farqli o'laroq raqamlashni bo'lakdan bo'lakka davom
 * ettirish mumkin: CSS Paged Media bo'yicha `counter-increment` @page kontekstida avtomatik +1 o'rniga
 * ishlaydi, ya'ni birinchi sahifa = offset + 1.
 */
export function pageCss(opts: Pick<RenderOptions, 'landscape' | 'footerText'>, { offset, total }: PageNumbering): string {
  const pages = total === null ? 'counter(pages)' : `"${Math.trunc(total)}"`;
  return `
@page {
  size: A4 ${opts.landscape ? 'landscape' : 'portrait'};
  margin: ${PAGE_MARGIN};
  @bottom-left { content: ${cssString(opts.footerText)}; ${FOOTER_STYLE} }
  @bottom-right { content: "Sahifa " counter(page) " / " ${pages}; ${FOOTER_STYLE} }
}
${offset > 0 ? `@page :first { counter-increment: page ${Math.trunc(offset) + 1}; }` : ''}`;
}

/** Hujjat <head> iga sahifa uslubini qo'shadi (documentHtml har doim </head> yozadi). */
function withPageCss(html: string, css: string): string {
  const style = `<style>${css}</style>`;
  const at = html.indexOf('</head>');
  return at === -1 ? style + html : html.slice(0, at) + style + html.slice(at);
}

async function pageCount(pdf: Uint8Array): Promise<number> {
  return (await PDFDocument.load(pdf, { updateMetadata: false })).getPageCount();
}

async function mergePdfs(parts: Uint8Array[], title: string): Promise<{ bytes: Uint8Array; pages: number }> {
  const out = await PDFDocument.create({ updateMetadata: false });
  for (const bytes of parts) {
    const src = await PDFDocument.load(bytes, { updateMetadata: false });
    for (const page of await out.copyPages(src, src.getPageIndices())) out.addPage(page);
  }
  const now = new Date();
  out.setTitle(title);
  out.setLanguage('uz');
  out.setCreator('loyverse-pdf-bot');
  out.setProducer('Chromium + pdf-lib');
  out.setCreationDate(now);
  out.setModificationDate(now);
  return { bytes: await out.save(), pages: out.getPageCount() };
}

/**
 * HTML -> PDF (Chromium). Xotirani tejash uchun:
 *  - brauzer faqat kerak bo'lganda ishga tushadi va 90 s bo'sh turgach yopiladi;
 *  - bir vaqtning o'zida faqat bitta PDF yasaladi (navbat);
 *  - katta hujjat bo'laklarda chiziladi va pdf-lib bilan birlashtiriladi (Chromium chop etishda
 *    xotira sahifalar soniga proporsional — bitta 7000 qatorli jadval 2,5 GB dan oshadi).
 * Xavfsizlik: sahifada JavaScript o'chirilgan, tashqi so'rovlar bloklangan.
 */
export class PdfRenderer {
  private browser: Browser | null = null;
  private launching: Promise<Browser> | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly executablePath: string,
    private readonly log: Logger,
    private readonly idleMs = 90_000,
  ) {}

  /** `parts` — bitta hujjat yoki ketma-ket bo'laklar (masalan katta jadval). */
  render(parts: string[], opts: RenderOptions): Promise<Buffer> {
    if (parts.length === 0) return Promise.reject(new Error('PDF uchun HTML berilmadi'));
    const job = this.queue.then(() => this.renderNow(parts, opts));
    this.queue = job.catch(() => undefined);
    return job;
  }

  async close(): Promise<void> {
    this.clearIdle();
    const browser = this.browser ?? (await this.launching?.catch(() => null)) ?? null;
    this.browser = null;
    this.launching = null;
    await browser?.close().catch(() => undefined);
  }

  private async renderNow(parts: string[], opts: RenderOptions): Promise<Buffer> {
    this.clearIdle();
    const started = Date.now();
    try {
      if (parts.length === 1) {
        const pdf = await this.print(parts[0]!, opts, { offset: 0, total: null });
        this.log.debug({ ms: Date.now() - started, bytes: pdf.length }, 'PDF yaratildi');
        return Buffer.from(pdf);
      }

      // 1-o'tish: har bo'lakning sahifalar soni — "Sahifa X / Y" dagi Y va har bo'lak boshidagi X uchun.
      // Kolontitul matni sahifalashga ta'sir qilmaydi, shuning uchun 2-o'tishda sahifalar soni o'zgarmaydi.
      const counts: number[] = [];
      for (const part of parts) counts.push(await pageCount(await this.print(part, opts, { offset: 0, total: null })));
      const total = counts.reduce((a, b) => a + b, 0);

      // 2-o'tish: global raqamlar bilan.
      const printed: Uint8Array[] = [];
      let offset = 0;
      for (const [i, part] of parts.entries()) {
        printed.push(await this.print(part, opts, { offset, total }));
        offset += counts[i]!;
      }
      const merged = await mergePdfs(printed, opts.title);
      if (merged.pages !== total) this.log.warn({ expected: total, actual: merged.pages }, 'PDF boʻlaklari sahifalar soni ikki oʻtishda farq qildi');
      this.log.debug({ ms: Date.now() - started, bytes: merged.bytes.length, parts: parts.length, pages: merged.pages }, 'PDF yaratildi (boʻlaklab)');
      return Buffer.from(merged.bytes);
    } finally {
      this.scheduleIdleClose();
    }
  }

  private async print(html: string, opts: RenderOptions, numbering: PageNumbering): Promise<Uint8Array> {
    const browser = await this.getBrowser();
    const page = await browser.newPage();
    try {
      await page.setJavaScriptEnabled(false);
      await page.setRequestInterception(true);
      page.on('request', (req) => {
        const url = req.url();
        if (url.startsWith('data:') || url.startsWith('about:')) void req.continue();
        else void req.abort();
      });
      await page.setContent(withPageCss(html, pageCss(opts, numbering)), { waitUntil: 'load', timeout: 60_000 });
      return await page.pdf({
        preferCSSPageSize: true,
        printBackground: true,
        tagged: opts.tagged ?? true,
        timeout: 180_000,
      });
    } finally {
      await page.close().catch(() => undefined);
    }
  }

  private async getBrowser(): Promise<Browser> {
    if (this.browser?.connected) return this.browser;
    if (!this.launching) {
      this.launching = puppeteer
        .launch({
          executablePath: this.executablePath,
          headless: true,
          protocolTimeout: 240_000,
          // Jarayon signallarini o'zimiz boshqaramiz (index.ts → toza to'xtash).
          handleSIGINT: false,
          handleSIGTERM: false,
          handleSIGHUP: false,
          args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu',
            '--disable-extensions',
            '--font-render-hinting=none',
            '--no-first-run',
            '--no-default-browser-check',
            '--mute-audio',
          ],
        })
        .then((browser) => {
          this.browser = browser;
          browser.on('disconnected', () => {
            if (this.browser === browser) this.browser = null;
          });
          this.log.info('Chromium ishga tushdi');
          return browser;
        })
        .finally(() => {
          this.launching = null;
        });
    }
    return this.launching;
  }

  private scheduleIdleClose(): void {
    this.clearIdle();
    this.idleTimer = setTimeout(() => {
      const browser = this.browser;
      this.browser = null;
      if (browser) {
        this.log.debug('Chromium boʻsh turgani uchun yopildi');
        void browser.close().catch(() => undefined);
      }
    }, this.idleMs);
    this.idleTimer.unref();
  }

  private clearIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }
}
