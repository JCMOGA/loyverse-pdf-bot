import type { CatalogResponse, CatalogRow } from '../../src/shared/api-types.js';
import { formatMoney, formatNumber, formatQty, normalizeSearch } from '../../src/shared/format.js';
import { api, ApiError } from './api.js';
import { $, clear, debounce, h, storage, toast } from './dom.js';
import { haptic, popup, tg } from './telegram.js';

type StockFilter = 'all' | 'in' | 'low' | 'out' | 'untracked';
type SortKey = 'name' | 'stock_desc' | 'stock_asc' | 'price_desc' | 'price_asc';

const PAGE = 120;
const NO_CATEGORY = '__none__';

const STOCK_LABEL: Record<StockFilter, string> = {
  all: '',
  in: 'bor',
  low: 'kam qoldiq',
  out: 'tugagan',
  untracked: 'kuzatilmaydi',
};

const STOCK_TITLE: Record<CatalogRow['status'], string> = {
  ok: 'Qoldiq',
  low: 'Kam qoldiq',
  out: 'Tugagan',
  untracked: 'Qoldiq kuzatilmaydi',
};

function compareNullable(a: number | null, b: number | null, dir: 1 | -1): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return (a - b) * dir;
}

function sortRows(rows: CatalogRow[], sort: SortKey): CatalogRow[] {
  if (sort === 'name') return rows; // server allaqachon nom bo'yicha (A–Z, so'ng kirill) saralagan
  const copy = rows.slice();
  const [field, dir] = sort.split('_') as ['stock' | 'price', 'asc' | 'desc'];
  copy.sort((a, b) => compareNullable(a[field], b[field], dir === 'asc' ? 1 : -1));
  return copy;
}

export class ProductsView {
  private rows: CatalogRow[] = [];
  private order = new Map<string, number>();
  private searchText = new Map<string, string>();
  private categories: CatalogResponse['categories'] = [];
  private filtered: CatalogRow[] = [];
  private rendered = 0;
  private query = '';
  private category = '';
  private stock: StockFilter = 'all';
  private sort: SortKey = storage.get<SortKey>('sort', 'name');
  private onlySelected = false;
  private includeCost = storage.get('includeCost', false);
  private decimals = 2;
  private loadedOnce = false;
  private busy = false;
  readonly selected = new Set<string>();

  private readonly list = $('#list');
  private readonly state = $('#list-state');

  constructor(private readonly onSelectionChange: () => void) {}

  setCurrency(decimals: number): void {
    if (decimals === this.decimals) return;
    this.decimals = decimals;
    if (this.loadedOnce) this.applyFilters(false); // narxlarni to'g'ri kasr bilan qayta chizamiz
  }

  mount(): void {
    const q = $('#q') as HTMLInputElement;
    q.addEventListener(
      'input',
      debounce(() => {
        this.query = q.value;
        this.applyFilters();
      }, 150),
    );
    // "Qidirish" tugmasi klaviaturani yopadi.
    q.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') q.blur();
    });

    const cat = $('#f-category') as HTMLSelectElement;
    cat.addEventListener('change', () => {
      this.category = cat.value;
      this.applyFilters();
    });

    const stock = $('#f-stock') as HTMLSelectElement;
    stock.addEventListener('change', () => {
      this.stock = stock.value as StockFilter;
      this.applyFilters();
    });

    const sort = $('#f-sort') as HTMLSelectElement;
    sort.value = this.sort;
    sort.addEventListener('change', () => {
      this.sort = sort.value as SortKey;
      storage.set('sort', this.sort);
      this.applyFilters();
    });

    const only = $('#only-selected') as HTMLInputElement;
    only.addEventListener('change', () => {
      this.onlySelected = only.checked;
      this.applyFilters();
    });

    const cost = $('#include-cost') as HTMLInputElement;
    cost.checked = this.includeCost;
    cost.addEventListener('change', () => {
      this.includeCost = cost.checked;
      storage.set('includeCost', this.includeCost);
    });

    $('#btn-select-all').addEventListener('click', () => this.toggleSelectAll());
    $('#btn-clear').addEventListener('click', () => {
      this.selected.clear();
      this.syncCheckboxes();
      if (this.onlySelected) this.applyFilters();
      this.selectionChanged();
    });
    $('#btn-refresh').addEventListener('click', () => void this.load('force'));

    // Belgilash: hodisalarni ro'yxat darajasida ushlaymiz (minglab qatorda ham tez).
    this.list.addEventListener('change', (ev) => {
      const input = ev.target as HTMLInputElement;
      const li = input.closest('li');
      const id = li?.dataset.id;
      if (!li || !id) return;
      if (input.checked) this.selected.add(id);
      else this.selected.delete(id);
      li.classList.toggle('sel', input.checked);
      haptic('select');
      this.selectionChanged();
    });

    new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) this.renderMore();
    }, { rootMargin: '800px' }).observe($('#sentinel'));
  }

  async load(mode: 'quick' | 'wait' | 'force' = 'quick'): Promise<void> {
    if (!this.loadedOnce) this.showState('Tovarlar yuklanmoqda…');
    // Fonda yangilash ('wait') paytida roʻyxat bilan ishlashga xalal bermaymiz.
    if (mode === 'force') this.list.classList.add('dim');
    try {
      const data = await api.catalog(mode);
      this.setData(data);
      if (mode === 'force') toast('Roʻyxat yangilandi', 'ok');
      if (data.stale && mode === 'quick') void this.load('wait');
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Tovarlarni yuklab boʻlmadi';
      if (this.loadedOnce) toast(message, 'error');
      else this.showState(message, true);
    } finally {
      this.list.classList.remove('dim');
    }
  }

  private setData(data: CatalogResponse): void {
    this.rows = data.rows;
    this.categories = data.categories;
    this.order = new Map(data.rows.map((r, i) => [r.id, i]));
    this.searchText = new Map(
      data.rows.map((r) => [r.id, normalizeSearch([r.name, r.variant, r.sku, r.barcode, r.category].filter(Boolean).join(' '))]),
    );
    // O'chib ketgan tovarlarni tanlovdan olib tashlaymiz.
    for (const id of [...this.selected]) if (!this.order.has(id)) this.selected.delete(id);
    this.loadedOnce = true;

    const time = new Date(data.updatedAt);
    $('#updated-at').textContent = Number.isNaN(time.getTime())
      ? ''
      : time.toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' });
    this.renderCategoryOptions();
    this.applyFilters(false);
    this.selectionChanged();
  }

  private renderCategoryOptions(): void {
    const select = $('#f-category') as HTMLSelectElement;
    const current = this.category;
    const noCategory = this.rows.filter((r) => r.categoryId === null).length;
    clear(select);
    select.append(h('option', { value: '' }, `Barcha kategoriyalar (${formatNumber(this.rows.length)})`));
    for (const c of this.categories) select.append(h('option', { value: c.id }, `${c.name} (${formatNumber(c.count)})`));
    if (noCategory > 0) select.append(h('option', { value: NO_CATEGORY }, `Kategoriyasiz (${formatNumber(noCategory)})`));
    const exists = [...select.options].some((o) => o.value === current);
    select.value = exists ? current : '';
    this.category = select.value;
  }

  private applyFilters(scrollTop = true): void {
    const tokens = normalizeSearch(this.query).split(' ').filter(Boolean);
    const out = this.rows.filter((r) => {
      if (this.category === NO_CATEGORY ? r.categoryId !== null : this.category !== '' && r.categoryId !== this.category) return false;
      if (this.stock === 'in' && !(r.stock !== null && r.stock > 0)) return false;
      if ((this.stock === 'low' || this.stock === 'out' || this.stock === 'untracked') && r.status !== this.stock) return false;
      if (this.onlySelected && !this.selected.has(r.id)) return false;
      if (tokens.length > 0) {
        const text = this.searchText.get(r.id) ?? '';
        for (const t of tokens) if (!text.includes(t)) return false;
      }
      return true;
    });
    this.filtered = sortRows(out, this.sort);
    this.rendered = 0;
    clear(this.list);
    this.renderMore();
    if (scrollTop) window.scrollTo({ top: 0 });

    $('#count-found').textContent = formatNumber(this.filtered.length);
    if (this.filtered.length === 0) {
      this.showState(this.rows.length === 0 ? 'Loyverse’da tovar topilmadi.' : 'Filtr boʻyicha tovar topilmadi.');
    } else {
      this.showState('');
    }
    this.updateSelectAllLabel();
  }

  private renderMore(): void {
    if (this.rendered >= this.filtered.length) return;
    const chunk = this.filtered.slice(this.rendered, this.rendered + PAGE);
    const frag = document.createDocumentFragment();
    for (const r of chunk) frag.append(this.rowEl(r));
    this.list.append(frag);
    this.rendered += chunk.length;
  }

  private rowEl(r: CatalogRow): HTMLLIElement {
    const checked = this.selected.has(r.id);
    const meta = [r.variant, r.sku ? `SKU ${r.sku}` : null, r.category].filter(Boolean).join(' · ');
    // Holat faqat rang bilan emas, belgi bilan ham ko'rsatiladi.
    const icon = r.status === 'out' ? '✕ ' : r.status === 'low' ? '⚠ ' : '';
    const stockText = r.stock === null ? 'Qoldiq: —' : `${icon}Qoldiq: ${formatQty(r.stock)}`;
    return h(
      'li',
      { class: checked ? 'row sel' : 'row', 'data-id': r.id },
      h(
        'label',
        null,
        h('input', { type: 'checkbox', class: 'cb', checked, 'aria-label': r.variant ? `${r.name} ${r.variant}` : r.name }),
        h('span', { class: 'info' }, h('span', { class: 'name' }, r.name), meta ? h('span', { class: 'meta' }, meta) : null),
        h(
          'span',
          { class: 'nums' },
          h('span', { class: 'price' }, r.price === null ? 'erkin narx' : formatMoney(r.price, this.decimals)),
          h('span', { class: `stock st-${r.status}`, title: STOCK_TITLE[r.status] }, stockText),
        ),
      ),
    );
  }

  private toggleSelectAll(): void {
    if (this.filtered.length === 0) return;
    const all = this.filtered.every((r) => this.selected.has(r.id));
    for (const r of this.filtered) {
      if (all) this.selected.delete(r.id);
      else this.selected.add(r.id);
    }
    haptic('select');
    this.syncCheckboxes();
    if (this.onlySelected && all) this.applyFilters();
    this.selectionChanged();
  }

  private syncCheckboxes(): void {
    for (const li of this.list.children as HTMLCollectionOf<HTMLLIElement>) {
      const on = this.selected.has(li.dataset.id ?? '');
      li.classList.toggle('sel', on);
      const cb = li.querySelector<HTMLInputElement>('input.cb');
      if (cb) cb.checked = on;
    }
  }

  private selectionChanged(): void {
    $('#count-selected').textContent = formatNumber(this.selected.size);
    ($('#btn-clear') as HTMLButtonElement).hidden = this.selected.size === 0;
    this.updateSelectAllLabel();
    this.onSelectionChange();
  }

  private updateSelectAllLabel(): void {
    const btn = $('#btn-select-all') as HTMLButtonElement;
    const all = this.filtered.length > 0 && this.filtered.every((r) => this.selected.has(r.id));
    btn.textContent = all ? 'Tanlovni bekor qilish' : `Barchasini tanlash (${formatNumber(this.filtered.length)})`;
    btn.disabled = this.filtered.length === 0;
  }

  private showState(message: string, isError = false): void {
    this.state.textContent = message;
    this.state.classList.toggle('error', isError);
    this.state.hidden = message === '';
  }

  /** Filtr matni (PDF sarlavhasi uchun) — faqat tanlov joriy filtr ichida bo'lsa. */
  private filterLabel(): string | undefined {
    const parts: string[] = [];
    if (this.category === NO_CATEGORY) parts.push('Kategoriya: yoʻq');
    else if (this.category) parts.push(`Kategoriya: ${this.categories.find((c) => c.id === this.category)?.name ?? ''}`);
    if (this.stock !== 'all') parts.push(`Qoldiq: ${STOCK_LABEL[this.stock]}`);
    if (this.query.trim()) parts.push(`Qidiruv: «${this.query.trim()}»`);
    if (parts.length === 0) return undefined;
    const inFilter = new Set(this.filtered.map((r) => r.id));
    for (const id of this.selected) if (!inFilter.has(id)) return undefined;
    return parts.join(' · ');
  }

  get selectedCount(): number {
    return this.selected.size;
  }

  get isBusy(): boolean {
    return this.busy;
  }

  /** "PDF qilish": tanlanganlar joriy saralash tartibida. */
  async exportPdf(setProgress: (on: boolean) => void): Promise<void> {
    if (this.busy || this.selected.size === 0) return;
    const ids = sortRows(this.rows, this.sort)
      .filter((r) => this.selected.has(r.id))
      .map((r) => r.id);
    this.busy = true;
    setProgress(true);
    try {
      const filterLabel = this.filterLabel();
      const res = await api.catalogPdf({ ids, includeCost: this.includeCost, ...(filterLabel ? { filterLabel } : {}) });
      haptic('success');
      popup(
        'PDF yuborildi ✅',
        `${formatNumber(res.rows ?? ids.length)} ta tovar boʻyicha «${res.fileName}» chatga yuborildi.`,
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
