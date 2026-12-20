/**
 * Server (Fastify) va Mini App o'rtasidagi DTO tiplari.
 * Bu fayl faqat tiplardan iborat — ikkala tomonda ham xavfsiz import qilinadi.
 */

export interface CurrencyInfo {
  code: string;
  decimals: number;
  /** Ko'rsatiladigan belgi, masalan "soʻm". */
  label: string;
}

export interface MetaResponse {
  business: string;
  store: { id: string; name: string };
  currency: CurrencyInfo;
  timezone: string;
  /** Statistika uchun tanlash mumkin bo'lgan oylar (eng yangisi birinchi). */
  months: Array<{ key: string; label: string }>;
  user: { firstName: string };
}

export type StockStatus = 'ok' | 'low' | 'out' | 'untracked';

export interface CatalogRow {
  /** variant_id */
  id: string;
  itemId: string;
  name: string;
  /** Variant opsiyalari, masalan "XL / Qizil"; bitta variantli tovarda null. */
  variant: string | null;
  sku: string | null;
  barcode: string | null;
  categoryId: string | null;
  category: string | null;
  /** Filialdagi narx; erkin narx (VARIABLE) bo'lsa null. */
  price: number | null;
  cost: number | null;
  /** Filialdagi qoldiq; qoldiq kuzatilmasa null. */
  stock: number | null;
  lowStock: number | null;
  status: StockStatus;
  soldByWeight: boolean;
  availableForSale: boolean;
}

export interface CatalogResponse {
  updatedAt: string;
  /** Keshdagi maʼlumot eskirgan va fonda yangilanmoqda — Mini App `?wait=1` bilan qayta soʻraydi. */
  stale: boolean;
  categories: Array<{ id: string; name: string; count: number }>;
  rows: CatalogRow[];
}

export interface CatalogPdfRequest {
  ids: string[];
  includeCost: boolean;
  /** Mini App'dagi filtrlar matni — PDF sarlavhasida ko'rsatiladi. */
  filterLabel?: string;
}

export interface PdfSentResponse {
  ok: true;
  fileName: string;
  rows?: number;
}

export interface PaymentBreakdown {
  name: string;
  amount: number;
  count: number;
}

export interface DailyBreakdown {
  /** yyyy-MM-dd (mahalliy vaqt) */
  date: string;
  salesCount: number;
  netSales: number;
  grossProfit: number;
}

export interface TopProduct {
  key: string;
  name: string;
  variant: string | null;
  sku: string | null;
  quantity: number;
  netSales: number;
  grossProfit: number;
  /** Oy sof savdosidagi ulushi, 0..1 */
  share: number;
}

export interface MonthStats {
  month: string;
  label: string;
  /** Davr boshi va oxiri (mahalliy vaqt, ISO). */
  from: string;
  to: string;
  /** Oy hali tugamagan (joriy oy). */
  partial: boolean;
  days: number;
  salesCount: number;
  refundsCount: number;
  grossSales: number;
  refunds: number;
  discounts: number;
  netSales: number;
  costOfGoods: number;
  grossProfit: number;
  /** 0..1, sof savdo 0 bo'lsa null */
  margin: number | null;
  avgTicket: number | null;
  avgDailySales: number | null;
  itemsSold: number;
  taxes: number;
  payments: PaymentBreakdown[];
  daily: DailyBreakdown[];
  topProducts: TopProduct[];
}

export interface StatsResponse {
  generatedAt: string;
  timezone: string;
  business: string;
  store: string;
  currency: CurrencyInfo;
  current: MonthStats;
  /** O'tgan oy (to'liq). */
  previous: MonthStats;
  /**
   * O'tgan oyning xuddi shu o'tgan vaqt oralig'i (masalan 1–20-sana 15:00 gacha).
   * Faqat joriy oy tugamagan bo'lsa; taqqoslash (%) shu bilan qilinadi.
   */
  previousSamePeriod: MonthStats | null;
}

export interface StatsPdfRequest {
  month: string;
}

export interface ApiErrorResponse {
  error: string;
  message: string;
}
