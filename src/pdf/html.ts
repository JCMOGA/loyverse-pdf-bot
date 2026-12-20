/** HTML maxsus belgilarini xavfsiz ko'rinishga o'tkazadi (Loyverse'dan kelgan nomlar uchun ham). */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * CSS satr literali (`content: "..."` uchun). Harf/raqam va xavfsiz tinish belgilaridan boshqa
 * hamma narsa (qo'shtirnoq, `\`, `<`, `;`, `{`, boshqaruv belgilari...) `\HEX ` ko'rinishida
 * yoziladi — Loyverse'dagi nom `</style>` yoki `"; } ...` bo'lsa ham CSS'dan chiqib keta olmaydi.
 */
export function cssString(value: string): string {
  let out = '"';
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    const safe = /[\p{L}\p{N} .,·:()\-–—/#№+]/u.test(ch) && code !== 0x2028 && code !== 0x2029;
    out += safe ? ch : `\\${code.toString(16)} `;
  }
  return `${out}"`;
}

/** Tagged template: barcha interpolatsiyalar avtomatik escape qilinadi, `raw()` bundan mustasno. */
export class RawHtml {
  constructor(readonly value: string) {}
  toString(): string {
    return this.value;
  }
}

export const raw = (value: string): RawHtml => new RawHtml(value);

export function html(strings: TemplateStringsArray, ...values: unknown[]): RawHtml {
  let out = strings[0] ?? '';
  values.forEach((v, i) => {
    out += renderValue(v) + (strings[i + 1] ?? '');
  });
  return new RawHtml(out);
}

function renderValue(v: unknown): string {
  if (v instanceof RawHtml) return v.value;
  if (Array.isArray(v)) return v.map(renderValue).join('');
  if (v === null || v === undefined || v === false) return '';
  return escapeHtml(v);
}

const BASE_CSS = `
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body {
  margin: 0;
  font-family: "Noto Sans", "DejaVu Sans", "Liberation Sans", Arial, sans-serif;
  font-size: 8.8pt;
  line-height: 1.35;
  color: #191919;
}
.doc-header {
  display: flex; justify-content: space-between; align-items: flex-end; gap: 16px;
  border-bottom: 1.5px solid #191919; padding-bottom: 6px; margin-bottom: 10px;
}
.doc-title { margin: 0; font-size: 15pt; font-weight: 700; letter-spacing: -0.2px; }
.doc-sub { margin-top: 2px; color: #555; font-size: 9pt; }
.doc-meta { text-align: right; color: #555; font-size: 8pt; line-height: 1.5; white-space: nowrap; }
.summary { display: flex; flex-wrap: wrap; gap: 4px 18px; margin: 0 0 10px; font-size: 8.5pt; color: #333; }
.summary b { color: #191919; }
h2 { font-size: 10.5pt; margin: 16px 0 6px; break-after: avoid; page-break-after: avoid; }
h2 .muted { font-weight: 400; }
table.data { width: 100%; border-collapse: collapse; }
table.data th {
  background: #f1f3f5; color: #333; font-weight: 600; font-size: 7.8pt; text-align: left;
  padding: 5px 6px; border-bottom: 1px solid #c2c2c2; vertical-align: bottom;
}
table.data td { padding: 4px 6px; border-bottom: 1px solid #e7e7e7; vertical-align: top; }
table.data tbody tr:nth-child(even) td { background: #fafafa; }
table.data .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
table.data .idx { width: 1%; color: #777; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
table.data tfoot td { font-weight: 700; border-top: 1.2px solid #191919; border-bottom: none; background: #fff; }
thead { display: table-header-group; }
tfoot { display: table-row-group; }
tr { break-inside: avoid; page-break-inside: avoid; }
.muted { color: #666; }
.small { font-size: 7.4pt; }
.neg { color: #c92a2a; font-weight: 600; }
.good { color: #006c10; }
.bad { color: #dc3c3d; }
.neutral { color: #555; }
.keep { break-inside: avoid; page-break-inside: avoid; }
.note { margin-top: 14px; color: #666; font-size: 7.4pt; line-height: 1.45; }
`;

export interface DocumentParts {
  title: string;
  css?: string;
  body: RawHtml;
}

export function documentHtml({ title, css = '', body }: DocumentParts): string {
  return `<!DOCTYPE html>
<html lang="uz">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">
<title>${escapeHtml(title)}</title>
<style>${BASE_CSS}${css}</style>
</head>
<body>${body.value}</body>
</html>`;
}
