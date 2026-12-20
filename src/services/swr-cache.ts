export interface CacheEntry<T> {
  data: T;
  loadedAt: number;
}

export interface CacheRead<T> extends CacheEntry<T> {
  stale: boolean;
}

/**
 * Oddiy "stale-while-revalidate" kesh: bir vaqtda faqat bitta yuklash ishlaydi,
 * xato bo'lsa eski qiymat saqlanib qoladi.
 */
export class SwrCache<T> {
  private entry: CacheEntry<T> | null = null;
  private inflight: Promise<CacheEntry<T>> | null = null;

  constructor(
    private readonly loader: () => Promise<T>,
    private readonly ttlMs: number,
    private readonly onBackgroundError: (err: unknown) => void = () => {},
  ) {}

  /** Keshdagi qiymatni darhol qaytaradi; eskirgan bo'lsa fonda yangilaydi. Kesh bo'sh bo'lsa kutadi. */
  async getQuick(): Promise<CacheRead<T>> {
    if (!this.entry) return { ...(await this.refresh()), stale: false };
    const stale = this.isStale(this.entry);
    if (stale) this.refresh().catch(this.onBackgroundError);
    return { ...this.entry, stale };
  }

  /** Yangi ma'lumot kerak: eskirgan bo'lsa yangilanishini kutadi (xato bo'lsa — eski qiymat). */
  async getFresh(force = false): Promise<CacheRead<T>> {
    if (this.entry && !force && !this.isStale(this.entry) && !this.inflight) return { ...this.entry, stale: false };
    try {
      return { ...(await this.refresh()), stale: false };
    } catch (err) {
      if (this.entry && !force) {
        this.onBackgroundError(err);
        return { ...this.entry, stale: true };
      }
      throw err;
    }
  }

  peek(): CacheEntry<T> | null {
    return this.entry;
  }

  private isStale(entry: CacheEntry<T>): boolean {
    return Date.now() - entry.loadedAt > this.ttlMs;
  }

  private refresh(): Promise<CacheEntry<T>> {
    // Allaqachon ketayotgan yuklash bo'lsa (hatto majburiy yangilashda ham) — shunga qo'shilamiz.
    if (this.inflight) return this.inflight;
    const run = this.loader()
      .then((data) => {
        this.entry = { data, loadedAt: Date.now() };
        return this.entry;
      })
      .finally(() => {
        if (this.inflight === run) this.inflight = null;
      });
    this.inflight = run;
    return run;
  }
}
