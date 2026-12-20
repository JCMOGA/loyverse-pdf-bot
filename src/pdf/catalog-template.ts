import type { CatalogRow, CurrencyInfo } from '../shared/api-types.js';
import { formatDateTime, formatMoney, formatNumber, formatQty } from '../shared/format.js';
import { documentHtml, html } from './html.js';

export interface CatalogPdfData {
  business: string;
  store: string;
  currency: CurrencyInfo;
  rows: CatalogRow[];
  includeCost: boolean;
  /** Mahalliy ISO vaqt. */
  generatedAt: string;
  /** Katalog Loyverse'dan olingan vaqt (mahalliy ISO). */
  dataAt: string;
  filterLabel?: string | undefined;
}

export interface PdfDocument {
  /** Chromium alohida chizadigan HTML hujjat(lar), tartib bilan; bittadan ko'p bo'lsa — bitta PDF'ga birlashtiriladi. */
  parts: string[];
  landscape: boolean;
  title: string;
  footer: string;
  /** Tagged (accessible) PDF. Katta jadvalda hajm ~13×, xotira va vaqt sezilarli oshadi. */
  tagged: boolean;
}

/**
 * Bitta Chromium hujjatidagi qatorlar soni. Chromium chop etishda xotira sahifalar soniga
 * proporsional (~4 MB/sahifa): 1000 qator ≈ 48 sahifa ≈ 400 MB. Katta katalog shu o'lchamdagi
 * bo'laklarda chiziladi, shuning uchun 20 000 qator ham 2 GB limitga sig'adi.
 * Juft son — zebra chiziqlar bo'laklar chegarasida buzilmaydi.
 */
export const CATALOG_CHUNK_ROWS = 1000;

export function catalogPdf(d: CatalogPdfData, chunkRows = CATALOG_CHUNK_ROWS): PdfDocument {
  const dec = d.currency.decimals;
  const money = (v: number | null) => formatMoney(v, dec);
  const title = 'Tovarlar roʻyxati';

  let totalStock = 0;
  let totalValue = 0;
  let totalCostValue = 0;
  for (const r of d.rows) {
    const qty = r.stock !== null && r.stock > 0 ? r.stock : 0;
    totalStock += qty;
    if (r.price !== null) totalValue += qty * r.price;
    if (r.cost !== null) totalCostValue += qty * r.cost;
  }

  const header = html`
<header class="doc-header">
  <div>
    <h1 class="doc-title">${title}</h1>
    <div class="doc-sub">${d.business} · ${d.store}</div>
  </div>
  <div class="doc-meta">
    PDF sanasi: ${formatDateTime(d.generatedAt)}<br>
    Qoldiqlar holati: ${formatDateTime(d.dataAt)}
    ${d.filterLabel ? html`<br>Filtr: ${d.filterLabel}` : ''}
  </div>
</header>

<div class="summary">
  <span>Pozitsiyalar: <b>${formatNumber(d.rows.length)}</b></span>
  <span>Jami qoldiq: <b>${formatQty(totalStock)}</b></span>
  <span>Sotuv narxidagi summa: <b>${money(totalValue)} ${d.currency.label}</b></span>
  ${d.includeCost ? html`<span>Tannarxdagi summa: <b>${money(totalCostValue)} ${d.currency.label}</b></span>` : ''}
</div>`;

  const thead = html`
  <thead>
    <tr>
      <th class="idx">№</th>
      <th>Tovar</th>
      <th>SKU / shtrix-kod</th>
      <th>Kategoriya</th>
      ${d.includeCost ? html`<th class="num">Tannarx</th>` : ''}
      <th class="num">Narx</th>
      <th class="num">Qoldiq</th>
      <th class="num">Summa</th>
      ${d.includeCost ? html`<th class="num">Tannarx summasi</th>` : ''}
    </tr>
  </thead>`;

  const row = (r: CatalogRow, n: number) => {
    const qty = r.stock !== null && r.stock > 0 ? r.stock : 0;
    return html`
    <tr>
      <td class="idx">${n}</td>
      <td>${r.name}${r.variant ? html`<div class="muted small">${r.variant}</div>` : ''}</td>
      <td>${r.sku ?? '—'}${r.barcode && r.barcode !== r.sku ? html`<div class="muted small">${r.barcode}</div>` : ''}</td>
      <td>${r.category ?? html`<span class="muted">—</span>`}</td>
      ${d.includeCost ? html`<td class="num">${money(r.cost)}</td>` : ''}
      <td class="num">${r.price === null ? html`<span class="muted small">erkin narx</span>` : money(r.price)}</td>
      <td class="num">${
        r.stock === null
          ? html`<span class="muted">—</span>`
          : html`<span class="${r.stock <= 0 ? 'neg' : ''}">${formatQty(r.stock)}</span>`
      }</td>
      <td class="num">${r.price !== null && qty > 0 ? money(qty * r.price) : html`<span class="muted">—</span>`}</td>
      ${d.includeCost ? html`<td class="num">${r.cost !== null && qty > 0 ? money(qty * r.cost) : html`<span class="muted">—</span>`}</td>` : ''}
    </tr>`;
  };

  const tfoot = html`
  <tfoot>
    <tr>
      <td></td>
      <td colspan="${d.includeCost ? 4 : 3}">Jami: ${formatNumber(d.rows.length)} ta pozitsiya</td>
      <td></td>
      <td class="num">${formatQty(totalStock)}</td>
      <td class="num">${money(totalValue)}</td>
      ${d.includeCost ? html`<td class="num">${money(totalCostValue)}</td>` : ''}
    </tr>
  </tfoot>`;

  const note = html`
<p class="note">
  Narx va qoldiqlar «${d.store}» doʻkoni boʻyicha. Jami qoldiq va summalar faqat musbat qoldiqlar boʻyicha hisoblangan;
  «—» — qoldiq kuzatilmaydigan tovar. Pul birligi: ${d.currency.label} (${d.currency.code}).
</p>`;

  // Sarlavha va xulosa — faqat birinchi bo'lakda, jami qatori va izoh — faqat oxirgisida;
  // jadval sarlavhasi har sahifada takrorlanadi, tartib raqami bo'laklar bo'ylab davom etadi.
  const size = Math.max(1, Math.floor(chunkRows));
  const count = Math.max(1, Math.ceil(d.rows.length / size));
  const parts: string[] = [];
  for (let c = 0; c < count; c++) {
    const from = c * size;
    const rows = d.rows.slice(from, from + size);
    const body = html`${c === 0 ? header : ''}
<table class="data">${thead}
  <tbody>${rows.map((r, i) => row(r, from + i + 1))}
  </tbody>${c === count - 1 ? tfoot : ''}
</table>${c === count - 1 ? note : ''}`;
    parts.push(documentHtml({ title, body }));
  }

  return {
    parts,
    landscape: d.includeCost,
    title,
    footer: `${d.business} · ${title} · ${formatDateTime(d.generatedAt)}`,
    // Narx-navo roʻyxati: hajm va xotira muhimroq (tagged 1000 qator = 3,4 MB, untagged = 0,26 MB).
    tagged: false,
  };
}

/** Fayl nomi: tovarlar_2026-12-20_1504.pdf */
export function pdfFileName(prefix: string, isoLocal: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(isoLocal);
  return `${prefix}_${m ? `${m[1]}_${m[2]}${m[3]}` : 'hisobot'}.pdf`;
}

