const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Sirpanuvchi oyna limiteri. Loyverse limiti: hisob bo'yicha 300 so'rov / 300 soniya.
 * Bir oz zaxira qoldiramiz (standart 280), chunki limit butun hisobga tegishli.
 * Kutubxona (bob6664569/loyverse) va o'z HTTP klientimiz bitta limiterni bo'lishadi.
 */
export class SlidingWindowLimiter {
  private readonly stamps: number[] = [];
  private chain: Promise<void> = Promise.resolve();

  constructor(
    private readonly limit = 280,
    private readonly windowMs = 300_000,
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = defaultSleep,
  ) {}

  acquire(): Promise<void> {
    const next = this.chain.then(() => this.waitForSlot());
    this.chain = next.catch(() => undefined);
    return next;
  }

  private async waitForSlot(): Promise<void> {
    for (;;) {
      const t = this.now();
      while (this.stamps.length > 0 && t - (this.stamps[0] as number) >= this.windowMs) this.stamps.shift();
      if (this.stamps.length < this.limit) {
        this.stamps.push(t);
        return;
      }
      await this.sleep(this.windowMs - (t - (this.stamps[0] as number)) + 5);
    }
  }
}
