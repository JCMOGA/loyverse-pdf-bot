import type { StatsResponse } from '../shared/api-types.js';
import { formatDate, formatMoney, formatNumber, formatPercent } from '../shared/format.js';
import { changeTone, metricChange, metricDef, metricValue } from '../shared/metrics.js';

function period(fromIso: string, toIso: string): string {
  return `${formatDate(fromIso).slice(0, 5)}–${formatDate(toIso).slice(0, 5)}`;
}

/** /stats uchun qisqa matnli xulosa (parse_mode'siz oddiy matn — escape muammosi yo'q). */
export function statsSummaryText(s: StatsResponse): string {
  const dec = s.currency.decimals;
  const cur = s.current;
  const base = s.previousSamePeriod ?? s.previous;
  const money = (v: number | null) => `${formatMoney(v, dec)} ${s.currency.label}`;

  const delta = (key: 'netSales' | 'grossProfit' | 'salesCount' | 'avgTicket'): string => {
    const def = metricDef(key);
    const change = metricChange(def, metricValue(cur, def), metricValue(base, def));
    if (change.direction === 'na') return '';
    const icon = change.direction === 'flat' ? '•' : changeTone(def, change) === 'good' ? (change.direction === 'up' ? '🟢▲' : '🟢▼') : change.direction === 'up' ? '🔴▲' : '🔴▼';
    return `  ${icon} ${change.text}`;
  };

  const lines = [
    `📊 ${cur.label} — ${period(cur.from, cur.to)}${cur.partial ? ' (joriy oy)' : ''}`,
    `Taqqoslash: ${base.label}, ${period(base.from, base.to)}`,
    '',
    `💰 Sof savdo: ${money(cur.netSales)}${delta('netSales')}`,
    `📈 Yalpi foyda: ${money(cur.grossProfit)}${delta('grossProfit')} (marja ${formatPercent(cur.margin)})`,
    `🧾 Sotuv cheklari: ${formatNumber(cur.salesCount)}${delta('salesCount')}`,
    `🛒 Oʻrtacha chek: ${money(cur.avgTicket)}${delta('avgTicket')}`,
    `↩️ Qaytarishlar: ${money(cur.refunds)} (${formatNumber(cur.refundsCount)} ta chek)`,
  ];

  if (cur.payments.length > 0) {
    lines.push('', '💳 Toʻlovlar:');
    for (const p of cur.payments.slice(0, 5)) lines.push(`   ${p.name}: ${money(p.amount)}`);
  }
  if (cur.topProducts.length > 0) {
    lines.push('', '🏆 Top 5 tovar:');
    cur.topProducts.slice(0, 5).forEach((p, i) => {
      lines.push(`   ${i + 1}. ${p.name}${p.variant ? ` (${p.variant})` : ''} — ${money(p.netSales)}`);
    });
  }
  lines.push('', `Oʻtgan oy (${s.previous.label}) jami sof savdo: ${money(s.previous.netSales)}`);
  return lines.join('\n');
}

export function welcomeText(firstName: string, business: string | null, store: string | null): string {
  return [
    `Assalomu alaykum, ${firstName}! 👋`,
    business ? `Bu — «${business}» (${store}) uchun shaxsiy Loyverse bot.` : 'Bu — shaxsiy Loyverse bot.',
    '',
    '📦 Tovarlar — qidirish, filtrlash, belgilash va PDF qilish',
    '📊 Oylik statistika — joriy va oʻtgan oy, top tovarlar, PDF',
    '',
    'Mini App’ni pastdagi tugma yoki chap pastdagi «Ochish» menyusi orqali oching.',
    'Buyruqlar: /stats — oylik xulosa, /help — yordam.',
  ].join('\n');
}

export const HELP_TEXT = [
  'ℹ️ Yordam',
  '',
  '• Mini App → «Tovarlar»: qidiruv, kategoriya va qoldiq filtrlari, belgilash yoki «Barchasini tanlash», soʻng «PDF qilish».',
  '• Mini App → «Oylik statistika»: oy tanlang, «Statistika PDF» tugmasini bosing.',
  '• /stats — joriy oy xulosasi va PDF tugmalari.',
  '',
  'PDF fayllar shu chatga yuboriladi. Maʼlumotlar Loyverse’dan olinadi.',
].join('\n');
