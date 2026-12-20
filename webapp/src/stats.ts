import type { MetaResponse, MonthStats, StatsResponse, TopProduct } from '../../src/shared/api-types.js';
import {
  formatCompact,
  formatDate,
  formatDayWithWeekday,
  formatMoney,
  formatNumber,
  formatPercent,
  formatQty,
} from '../../src/shared/format.js';
import {
  type MetricDef,
  KPI_KEYS,
  changeTone,
  formatMetric,
  metricChange,
  metricDef,
  metricValue,
  visibleMetrics,
} from '../../src/shared/metrics.js';
import { api, ApiError } from './api.js';
import { $, clear, h, toast } from './dom.js';
import { haptic, popup, tg } from './telegram.js';

function periodShort(s: MonthStats): string {
  return `${formatDate(s.from).slice(0, 5)}–${formatDate(s.to).slice(0, 5)}`;
}

function delta(def: MetricDef, cur: number | null, base: number | null): HTMLElement {
  const change = metricChange(def, cur, base);
  const tone = changeTone(def, change);
  const arrow = change.direction === 'up' ? '▲ ' : change.direction === 'down' ? '▼ ' : '';
  return h('span', { class: `delta ${tone}` }, `${arrow}${change.text}`);
}

export class StatsView {
  private data: StatsResponse | null = null;
  private month = '';
  private topMode: 'current' | 'previous' = 'current';
  private loading = false;
  private busy = false;
  private requestSeq = 0;

  constructor(private readonly onReady: () => void) {}

  mount(meta: MetaResponse): void {
    const select = $('#s-month') as HTMLSelectElement;
    clear(select);
    for (const m of meta.months) select.append(h('option', { value: m.key }, m.label));
    this.month = meta.months[0]?.key ?? '';
    select.value = this.month;
    select.addEventListener('change', () => {
      this.month = select.value;
      void this.load();
    });
    $('#s-refresh').addEventListener('click', () => void this.load(true));
    for (const btn of document.querySelectorAll<HTMLButtonElement>('.seg-btn')) {
      btn.addEventListener('click', () => {
        this.topMode = btn.dataset.top === 'previous' ? 'previous' : 'current';
        for (const b of document.querySelectorAll('.seg-btn')) {
          b.classList.toggle('active', b === btn);
          b.setAttribute('aria-pressed', String(b === btn));
        }
        this.renderTop();
      });
    }
  }

  get monthKey(): string {
    return this.month;
  }

  get monthLabel(): string {
    return this.data?.current.label ?? '';
  }

  get ready(): boolean {
    return this.data !== null && !this.loading;
  }

  get isBusy(): boolean {
    return this.busy;
  }

  async ensureLoaded(): Promise<void> {
    if (!this.month) return; // meta hali kelmagan — mount() dan keyin chaqiriladi
    if (!this.data && !this.loading) await this.load();
  }

  async load(force = false): Promise<void> {
    const seq = ++this.requestSeq;
    this.loading = true;
    this.onReady();
    const content = $('#s-content');
    content.classList.add('dim');
    if (!this.data) this.state('Statistika hisoblanmoqda… Birinchi marta cheklar yuklanayotgani uchun biroz vaqt olishi mumkin.');
    try {
      const data = await api.stats(this.month, force);
      if (seq !== this.requestSeq) return; // eski javob
      this.data = data;
      this.state('');
      this.render();
      if (force) toast('Statistika yangilandi', 'ok');
    } catch (err) {
      if (seq !== this.requestSeq) return;
      const message = err instanceof ApiError ? err.message : 'Statistikani yuklab boʻlmadi';
      if (this.data) toast(message, 'error');
      else this.state(message, true);
    } finally {
      if (seq === this.requestSeq) {
        this.loading = false;
        content.classList.remove('dim');
        this.onReady();
      }
    }
  }

  private state(message: string, isError = false): void {
    const el = $('#s-state');
    el.textContent = message;
    el.hidden = message === '';
    el.classList.toggle('error', isError);
    $('#s-content').hidden = this.data === null;
  }

  private render(): void {
    const s = this.data;
    if (!s) return;
    const dec = s.currency.decimals;
    const cur = s.current;
    const base = s.previousSamePeriod ?? s.previous;

    $('#s-period').textContent = cur.partial
      ? `${periodShort(cur)} (joriy oy, ${cur.days} kun) · taqqoslash: ${s.previous.label}, ${periodShort(base)}`
      : `${periodShort(cur)} · taqqoslash: ${s.previous.label}`;

    // KPI kartochkalari
    const kpis = $('#s-kpis');
    clear(kpis);
    for (const key of KPI_KEYS) {
      const def = metricDef(key);
      const value = metricValue(cur, def);
      const baseValue = metricValue(base, def);
      const shown = def.kind === 'money' ? formatCompact(value) : formatMetric(def, value, dec);
      kpis.append(
        h(
          'div',
          { class: 'kpi' },
          h('div', { class: 'kpi-label' }, def.label),
          h('div', { class: 'kpi-value', title: formatMetric(def, value, dec) }, shown, def.kind === 'money' ? h('small', null, ` ${s.currency.label}`) : null),
          h('div', { class: 'kpi-delta' }, delta(def, value, baseValue)),
          h(
            'div',
            { class: 'kpi-base' },
            `${s.previousSamePeriod ? periodShort(base) : s.previous.label}: ${def.kind === 'money' ? formatCompact(baseValue) : formatMetric(def, baseValue, dec)}`,
          ),
        ),
      );
    }

    // Ko'rsatkichlar ro'yxati
    const metrics = $('#s-metrics');
    clear(metrics);
    for (const def of visibleMetrics(cur, base, s.previous)) {
      const value = metricValue(cur, def);
      const baseValue = metricValue(base, def);
      metrics.append(
        h(
          'div',
          { class: 'mrow' },
          h('div', { class: 'mrow-main' }, h('span', { class: 'mlabel' }, def.label), h('span', { class: 'mval' }, formatMetric(def, value, dec))),
          h(
            'div',
            { class: 'mrow-sub' },
            h('span', null, `${s.previousSamePeriod ? periodShort(base) : s.previous.label}: ${formatMetric(def, baseValue, dec)}`),
            delta(def, value, baseValue),
          ),
        ),
      );
    }

    // To'lov turlari
    const pay = $('#s-payments');
    clear(pay);
    const payTotal = cur.payments.reduce((sum, p) => sum + p.amount, 0);
    if (cur.payments.length === 0) pay.append(h('p', { class: 'hint pad' }, 'Toʻlovlar yoʻq'));
    for (const p of cur.payments) {
      pay.append(
        h(
          'div',
          { class: 'prow' },
          h('span', { class: 'pname' }, p.name, h('small', null, ` · ${formatNumber(p.count)} ta chek`)),
          h('span', { class: 'pval' }, formatMoney(p.amount, dec)),
          h('span', { class: 'pshare' }, formatPercent(payTotal > 0 ? p.amount / payTotal : null)),
        ),
      );
    }

    // Top tovarlar: tugmalarda oy nomlari
    for (const b of document.querySelectorAll<HTMLButtonElement>('.seg-btn')) {
      b.textContent = b.dataset.top === 'previous' ? s.previous.label : cur.label;
    }
    this.renderTop();

    // Kunlik
    const daily = $('#s-daily');
    clear(daily);
    const table = h(
      'table',
      { class: 'tbl' },
      h('thead', null, h('tr', null, h('th', null, 'Sana'), h('th', { class: 'num' }, 'Cheklar'), h('th', { class: 'num' }, 'Sof savdo'))),
      h(
        'tbody',
        null,
        cur.daily.map((d) =>
          h(
            'tr',
            null,
            h('td', null, formatDayWithWeekday(d.date)),
            h('td', { class: 'num' }, formatNumber(d.salesCount)),
            h('td', { class: 'num' }, formatMoney(d.netSales, dec)),
          ),
        ),
      ),
    );
    daily.append(table);
  }

  private renderTop(): void {
    const s = this.data;
    if (!s) return;
    const dec = s.currency.decimals;
    const list: TopProduct[] = this.topMode === 'current' ? s.current.topProducts : s.previous.topProducts;
    const top = $('#s-top');
    clear(top);
    if (list.length === 0) {
      top.append(h('p', { class: 'hint pad' }, 'Bu davrda sotuv boʻlmagan'));
      return;
    }
    list.forEach((p, i) => {
      top.append(
        h(
          'div',
          { class: 'trow' },
          h('span', { class: 'trank' }, String(i + 1)),
          h(
            'span',
            { class: 'tinfo' },
            h('span', { class: 'tname' }, p.variant ? `${p.name} (${p.variant})` : p.name),
            h('span', { class: 'tmeta' }, `Miqdor ${formatQty(p.quantity)} · ulush ${formatPercent(p.share)} · foyda ${formatMoney(p.grossProfit, dec)}`),
          ),
          h('span', { class: 'tval' }, formatMoney(p.netSales, dec)),
        ),
      );
    });
  }

  async exportPdf(setProgress: (on: boolean) => void): Promise<void> {
    if (this.busy || !this.month) return;
    this.busy = true;
    setProgress(true);
    try {
      const res = await api.statsPdf({ month: this.month });
      haptic('success');
      popup(
        'PDF yuborildi ✅',
        `«${res.fileName}» chatga yuborildi.`,
        [
          { id: 'chat', type: 'default', text: 'Chatga oʻtish' },
          { id: 'stay', type: 'cancel' },
        ],
        (id) => {
          if (id === 'chat') tg?.close();
        },
      );
    } catch (err) {
      haptic('error');
      toast(err instanceof ApiError ? err.message : 'PDF yaratib boʻlmadi', 'error');
    } finally {
      this.busy = false;
      setProgress(false);
    }
  }
}
