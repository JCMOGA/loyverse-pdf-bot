import type { Logger } from '../logger.js';
import type { LoyverseClient } from '../loyverse/client.js';
import type { Category, InventoryLevel, Item, Store } from '../loyverse/types.js';
import type { CatalogRow, CurrencyInfo, StockStatus } from '../shared/api-types.js';
import { SwrCache } from './swr-cache.js';

export interface StoreContext {
  business: string;
  storeId: string;
  storeName: string;
  currency: CurrencyInfo;
}

export interface CatalogSnapshot {
  updatedAt: string;
  rows: CatalogRow[];
  categories: Array<{ id: string; name: string; count: number }>;
  byId: Map<string, CatalogRow>;
}

/**
 * Nom bo'yicha tartib: lotin A–Z (Ch → C, Sh → S; Oʻ/Gʻ — O/G yonida), so'ng kirill, raqamlar sonli.
 * ICU 'uz' tartibi rasmiy alifboga ko'ra Oʻ, Gʻ, Sh, Ch ni oxiriga qo'yadi — brend nomlari
 * aralash katalogda ("Chupa Chups", "Shirin") va Loyverse ro'yxati bilan solishtirishda noqulay.
 */
const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

function stockStatus(stock: number | null, lowStock: number | null): StockStatus {
  if (stock === null) return 'untracked';
  if (stock <= 0) return 'out';
  if (lowStock !== null && stock <= lowStock) return 'low';
  return 'ok';
}

/**
 * Loyverse tovarlari (item -> variantlar), kategoriyalar va filial qoldiqlarini
 * variant darajasidagi tekis jadvalga aylantiradi. Sof funksiya — testlanadi.
 */
export function buildCatalogRows(
  items: Item[],
  categories: Category[],
  inventory: InventoryLevel[],
  storeId: string,
): CatalogRow[] {
  const categoryNames = new Map(categories.filter((c) => !c.deleted_at).map((c) => [c.id, c.name]));
  const stockByVariant = new Map<string, number>();
  for (const level of inventory) {
    if (level.store_id !== storeId) continue;
    stockByVariant.set(level.variant_id, (stockByVariant.get(level.variant_id) ?? 0) + Number(level.in_stock ?? 0));
  }

  const rows: CatalogRow[] = [];
  for (const item of items) {
    if (item.deleted_at) continue;
    // Kompozit tovar (ishlab chiqarishsiz) qoldig'i komponentlarda yuritiladi.
    const tracked = Boolean(item.track_stock) && !(item.is_composite && !item.use_production);
    const categoryId = item.category_id ?? null;

    for (const v of item.variants ?? []) {
      if (v.deleted_at) continue;
      const override = v.stores?.find((s) => s.store_id === storeId);
      const pricing = override?.pricing_type ?? v.default_pricing_type ?? (v.default_price != null ? 'FIXED' : 'VARIABLE');
      const price = pricing === 'FIXED' ? (override?.price ?? v.default_price ?? null) : null;
      const stock = tracked ? (stockByVariant.get(v.variant_id) ?? 0) : null;
      const lowStock = override?.low_stock ?? null;
      const variantName = [v.option1_value, v.option2_value, v.option3_value].filter((x) => x && x.trim()).join(' / ');

      rows.push({
        id: v.variant_id,
        itemId: item.id,
        name: item.item_name?.trim() || '(nomsiz)',
        variant: variantName || null,
        sku: v.sku?.trim() || null,
        barcode: v.barcode?.trim() || null,
        categoryId: categoryId && categoryNames.has(categoryId) ? categoryId : null,
        category: (categoryId && categoryNames.get(categoryId)) || null,
        price: typeof price === 'number' ? price : null,
        cost: typeof v.cost === 'number' ? v.cost : null,
        stock,
        lowStock,
        status: stockStatus(stock, lowStock),
        soldByWeight: Boolean(item.sold_by_weight),
        availableForSale: override?.available_for_sale ?? true,
      });
    }
  }

  rows.sort((a, b) => collator.compare(a.name, b.name) || collator.compare(a.variant ?? '', b.variant ?? ''));
  return rows;
}

export function currencyLabelFor(code: string, override: string | null): string {
  if (override) return override;
  return code.toUpperCase() === 'UZS' ? 'soʻm' : code.toUpperCase();
}

export interface CatalogServiceOptions {
  storeId: string | null;
  currencyLabel: string | null;
  ttlMs: number;
}

export class CatalogService {
  private readonly contextCache: SwrCache<StoreContext>;
  private readonly catalogCache: SwrCache<CatalogSnapshot>;

  constructor(
    private readonly client: LoyverseClient,
    private readonly opts: CatalogServiceOptions,
    private readonly log: Logger,
  ) {
    this.contextCache = new SwrCache(() => this.loadContext(), 6 * 3_600_000, (err) =>
      log.warn({ err }, "Doʻkon maʼlumotlarini yangilab boʻlmadi"),
    );
    this.catalogCache = new SwrCache(() => this.loadCatalog(), opts.ttlMs, (err) =>
      log.warn({ err }, "Katalogni fonda yangilab boʻlmadi, eski maʼlumot ishlatilmoqda"),
    );
  }

  async getContext(): Promise<StoreContext> {
    return (await this.contextCache.getQuick()).data;
  }

  /** Darhol (kesh) + eskirgan bo'lsa fonda yangilash. */
  getCatalogQuick() {
    return this.catalogCache.getQuick();
  }

  /** Yangi ma'lumotni kutish; `force` — TTL'dan qat'i nazar Loyverse'dan qayta yuklash. */
  getCatalogFresh(force = false) {
    return this.catalogCache.getFresh(force);
  }

  /** PDF uchun: foydalanuvchi ko'rgan (keshdagi) ma'lumotdan, berilgan tartibda. */
  async rowsByIds(ids: string[]): Promise<{ rows: CatalogRow[]; missing: number; updatedAt: string }> {
    const snapshot = this.catalogCache.peek()?.data ?? (await this.catalogCache.getQuick()).data;
    const rows: CatalogRow[] = [];
    const seen = new Set<string>();
    let missing = 0;
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const row = snapshot.byId.get(id);
      if (row) rows.push(row);
      else missing++;
    }
    return { rows, missing, updatedAt: snapshot.updatedAt };
  }

  private async loadContext(): Promise<StoreContext> {
    const [merchant, stores] = await Promise.all([this.client.getMerchant(), this.client.listStores()]);
    const store = this.pickStore(stores.filter((s) => !s.deleted_at));
    const code = merchant.currency?.code ?? 'UZS';
    return {
      business: merchant.business_name?.trim() || 'Loyverse',
      storeId: store.id,
      storeName: store.name?.trim() || 'Filial',
      currency: {
        code,
        decimals: merchant.currency?.decimal_places ?? 2,
        label: currencyLabelFor(code, this.opts.currencyLabel),
      },
    };
  }

  private pickStore(stores: Store[]): Store {
    const list = stores.map((s) => `${s.id} (${s.name})`).join(', ');
    if (this.opts.storeId) {
      const found = stores.find((s) => s.id === this.opts.storeId);
      if (!found) throw new Error(`LOYVERSE_STORE_ID=${this.opts.storeId} topilmadi. Mavjud doʻkonlar: ${list || "yoʻq"}`);
      return found;
    }
    if (stores.length === 0) throw new Error("Loyverse hisobida faol doʻkon topilmadi");
    if (stores.length > 1) {
      this.log.warn({ stores: list }, "Bir nechta doʻkon bor — eng eskisi tanlandi. Aniq tanlash uchun .env da LOYVERSE_STORE_ID ni kiriting");
    }
    // API ro'yxatni created_at bo'yicha kamayish tartibida qaytaradi — oxirgisi eng eskisi.
    return stores[stores.length - 1] as Store;
  }

  private async loadCatalog(): Promise<CatalogSnapshot> {
    const started = Date.now();
    const ctx = await this.getContext();
    const [items, categories, inventory] = await Promise.all([
      this.client.listAllItems(),
      this.client.listAllCategories(),
      this.client.listInventory(ctx.storeId),
    ]);
    const rows = buildCatalogRows(items, categories, inventory, ctx.storeId);

    const counts = new Map<string, number>();
    for (const r of rows) if (r.categoryId) counts.set(r.categoryId, (counts.get(r.categoryId) ?? 0) + 1);
    const categoryList = categories
      .filter((c) => !c.deleted_at && counts.has(c.id))
      .map((c) => ({ id: c.id, name: c.name, count: counts.get(c.id) ?? 0 }))
      .sort((a, b) => collator.compare(a.name, b.name));

    this.log.info(
      { items: items.length, variants: rows.length, categories: categoryList.length, ms: Date.now() - started },
      'Katalog Loyverse’dan yuklandi',
    );
    return { updatedAt: new Date().toISOString(), rows, categories: categoryList, byId: new Map(rows.map((r) => [r.id, r])) };
  }
}
