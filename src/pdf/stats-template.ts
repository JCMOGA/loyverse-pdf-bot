import type { DailyBreakdown, MonthStats, StatsResponse, TopProduct } from '../shared/api-types.js';
import {
  computeChange,
  formatDate,
  formatDateTime,
  formatDayWithWeekday,
  formatMoney,
  formatNumber,
  formatPercent,
  formatQty,
} from '../shared/format.js';
import {
  type MetricDef,
  KPI_KEYS,
  changeTone,
  formatMetric,
  metricChange,
  metricDef,
  metricValue,
  visibleMetrics,
} from '../shared/metrics.js';
import type { PdfDocument } from './catalog-template.js';
import { type RawHtml, documentHtml, html } from './html.js';

const CSS = `
.kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 4px 0 6px; }
.kpi { border: 1px solid #e1e4e8; border-radius: 6px; padding: 8px 10px; }
.kpi-label { color: #555; font-size: 7.8pt; }
.kpi-value { font-size: 13.5pt; font-weight: 700; margin-top: 2px; white-space: nowrap; }
.kpi-value small { font-size: 7.6pt; font-weight: 400; color: #666; }
.kpi-delta { font-size: 7.6pt; margin-top: 3px; }
.kpi-base { font-size: 7.2pt; color: #777; margin-top: 1px; }
.cmp td:first-child { font-weight: 500; }
.cmp .delta { font-weight: 600; }
.two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
`;

function deltaCell(def: MetricDef, cur: number | null, base: number | null): RawHtml {
  const change = metricChange(def, cur, base);
  const tone = changeTone(def, change);
  const arrow = change.direction === 'up' ? '▲ ' : change.direction === 'down' ? '▼ ' : '';
  return html`<span class="delta ${tone}">${arrow}${change.text}</span>`;
}

function periodShort(s: MonthStats): string {
  const from = formatDate(s.from);
  const to = formatDate(s.to);
  return `${from.slice(0, 5)}–${to.slice(0, 5)}`;
}

function topTable(rows: TopProduct[], dec: number): RawHtml {
  if (rows.length === 0) return html`<p class="muted">Bu davrda sotuv boʻlmagan.</p>`;
  return html`
<table class="data">
  <thead>
    <tr>
      <th class="idx">№</th><th>Tovar</th><th>SKU</th>
      <th class="num">Miqdor</th><th class="num">Sof savdo</th><th class="num">Yalpi foyda</th><th class="num">Ulush</th>
    </tr>
  </thead>
  <tbody>
    ${rows.map(
      (p, i) => html`
    <tr>
      <td class="idx">${i + 1}</td>
      <td>${p.name}${p.variant ? html`<div class="muted small">${p.variant}</div>` : ''}</td>
      <td>${p.sku ?? '—'}</td>
      <td class="num">${formatQty(p.quantity)}</td>
      <td class="num">${formatMoney(p.netSales, dec)}</td>
      <td class="num">${formatMoney(p.grossProfit, dec)}</td>
      <td class="num">${formatPercent(p.share)}</td>
    </tr>`,
    )}
  </tbody>
</table>`;
}

function dailyTable(rows: DailyBreakdown[], total: MonthStats, dec: number): RawHtml {
  return html`
<table class="data">
  <thead>
    <tr>
      <th>Sana</th><th class="num">Cheklar</th><th class="num">Sof savdo</th>
      <th class="num">Yalpi foyda</th><th class="num">Oʻrtacha chek</th>
    </tr>
  </thead>
  <tbody>
    ${rows.map(
      (d) => html`
    <tr>
      <td>${formatDayWithWeekday(d.date)}</td>
      <td class="num">${formatNumber(d.salesCount)}</td>
      <td class="num">${formatMoney(d.netSales, dec)}</td>
      <td class="num">${formatMoney(d.grossProfit, dec)}</td>
      <td class="num">${d.salesCount > 0 ? formatMoney(d.netSales / d.salesCount, dec) : '—'}</td>
    </tr>`,
    )}
  </tbody>
  <tfoot>
    <tr>
      <td>Jami</td>
      <td class="num">${formatNumber(total.salesCount)}</td>
      <td class="num">${formatMoney(total.netSales, dec)}</td>
      <td class="num">${formatMoney(total.grossProfit, dec)}</td>
      <td class="num">${formatMoney(total.avgTicket, dec)}</td>
    </tr>
  </tfoot>
</table>`;
}

export function statsPdf(s: StatsResponse): PdfDocument {
  const dec = s.currency.decimals;
  const cur = s.current;
  const prevFull = s.previous;
  const base = s.previousSamePeriod ?? s.previous;
  const title = `Oylik statistika — ${cur.label}`;
  const baseLabel = s.previousSamePeriod ? `${prevFull.label}, shu davr (${periodShort(base)})` : prevFull.label;
  const metrics = visibleMetrics(cur, base, prevFull);

  // To'lov turlari: joriy va taqqoslash davri birlashmasi.
  const paymentNames = [...new Set([...cur.payments.map((p) => p.name), ...base.payments.map((p) => p.name)])];
  const payRows = paymentNames
    .map((name) => ({
      name,
      cur: cur.payments.find((p) => p.name === name),
      base: base.payments.find((p) => p.name === name),
    }))
    .sort((a, b) => (b.cur?.amount ?? 0) - (a.cur?.amount ?? 0));
  const payTotal = cur.payments.reduce((sum, p) => sum + p.amount, 0);

  const body = html`
<header class="doc-header">
  <div>
    <h1 class="doc-title">${title}</h1>
    <div class="doc-sub">${s.business} · ${s.store}</div>
  </div>
  <div class="doc-meta">
    Davr: ${formatDate(cur.from)} – ${formatDate(cur.to)}${cur.partial ? ` (joriy oy, ${cur.days} kun)` : ''}<br>
    Taqqoslash: ${baseLabel}<br>
    PDF sanasi: ${formatDateTime(s.generatedAt)}
  </div>
</header>

<section class="kpis keep">
  ${KPI_KEYS.map((key) => {
    const def = metricDef(key);
    const value = metricValue(cur, def);
    const baseValue = metricValue(base, def);
    return html`
  <div class="kpi">
    <div class="kpi-label">${def.label}</div>
    <div class="kpi-value">${formatMetric(def, value, dec)}${def.kind === 'money' ? html` <small>${s.currency.label}</small>` : ''}</div>
    <div class="kpi-delta">${deltaCell(def, value, baseValue)}</div>
    <div class="kpi-base">${s.previousSamePeriod ? periodShort(base) : prevFull.label}: ${formatMetric(def, baseValue, dec)}</div>
  </div>`;
  })}
</section>

<h2>Asosiy koʻrsatkichlar <span class="muted small">(${s.currency.label})</span></h2>
<table class="data cmp keep">
  <thead>
    <tr>
      <th>Koʻrsatkich</th>
      <th class="num">${cur.label}<br><span class="muted small">${periodShort(cur)}</span></th>
      ${s.previousSamePeriod ? html`<th class="num">${prevFull.label}<br><span class="muted small">${periodShort(base)}</span></th>` : ''}
      <th class="num">Oʻzgarish</th>
      <th class="num">${prevFull.label}<br><span class="muted small">toʻliq oy</span></th>
    </tr>
  </thead>
  <tbody>
    ${metrics.map((def) => {
      const value = metricValue(cur, def);
      const baseValue = metricValue(base, def);
      return html`
    <tr>
      <td>${def.label}</td>
      <td class="num">${formatMetric(def, value, dec)}</td>
      ${s.previousSamePeriod ? html`<td class="num">${formatMetric(def, baseValue, dec)}</td>` : ''}
      <td class="num">${deltaCell(def, value, baseValue)}</td>
      <td class="num">${formatMetric(def, metricValue(prevFull, def), dec)}</td>
    </tr>`;
    })}
  </tbody>
</table>

<h2>Toʻlov turlari</h2>
${
  payRows.length === 0
    ? html`<p class="muted">Toʻlovlar yoʻq.</p>`
    : html`
<table class="data keep">
  <thead>
    <tr>
      <th>Toʻlov turi</th>
      <th class="num">Cheklar</th>
      <th class="num">${cur.label}</th>
      <th class="num">Ulush</th>
      <th class="num">${s.previousSamePeriod ? `${prevFull.label} (shu davr)` : prevFull.label}</th>
      <th class="num">Oʻzgarish</th>
    </tr>
  </thead>
  <tbody>
    ${payRows.map((p) => {
      const change = computeChange(p.cur?.amount ?? 0, p.base?.amount ?? 0);
      return html`
    <tr>
      <td>${p.name}</td>
      <td class="num">${formatNumber(p.cur?.count ?? 0)}</td>
      <td class="num">${formatMoney(p.cur?.amount ?? 0, dec)}</td>
      <td class="num">${formatPercent(payTotal > 0 ? (p.cur?.amount ?? 0) / payTotal : null)}</td>
      <td class="num">${formatMoney(p.base?.amount ?? 0, dec)}</td>
      <td class="num"><span class="neutral">${change.text}</span></td>
    </tr>`;
    })}
  </tbody>
</table>`
}

<h2>Top ${cur.topProducts.length || ''} tovar — ${cur.label} <span class="muted small">(sof savdo boʻyicha)</span></h2>
${topTable(cur.topProducts, dec)}

<h2>Top ${prevFull.topProducts.length || ''} tovar — ${prevFull.label} <span class="muted small">(toʻliq oy)</span></h2>
${topTable(prevFull.topProducts, dec)}

<h2>Kunlik savdo — ${cur.label}</h2>
${dailyTable(cur.daily, cur, dec)}

<h2>Kunlik savdo — ${prevFull.label}</h2>
${dailyTable(prevFull.daily, prevFull, dec)}

<p class="note">
  Sof savdo = yalpi savdo − qaytarishlar − chegirmalar (qoʻshiladigan soliqlarsiz). Yalpi foyda = sof savdo − tannarx.
  Oʻrtacha chek = sotuv cheklarining sof savdosi / sotuv cheklari soni. Bekor qilingan cheklar hisobga olinmagan.
  ${s.previousSamePeriod ? `Oʻzgarish foizlari oʻtgan oyning xuddi shu davriga (${periodShort(base)}) nisbatan hisoblangan. ` : ''}Manba: Loyverse cheklari, vaqt zonasi ${s.timezone}.
</p>`;

  return {
    parts: [documentHtml({ title, css: CSS, body })],
    landscape: false,
    title,
    footer: `${s.business} · ${title} · ${formatDateTime(s.generatedAt)}`,
    // 4–5 sahifa: accessible (tagged) PDF arzon.
    tagged: true,
  };
}
