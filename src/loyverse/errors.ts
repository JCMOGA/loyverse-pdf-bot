import type { LoyverseErrorBody } from './types.js';

/**
 * Ilova ichida yagona Loyverse xato turi. Ham o'z HTTP klientimiz, ham
 * `bob6664569/loyverse` kutubxonasi xatolari shu turga keltiriladi.
 */
export class LoyverseApiError extends Error {
  override name = 'LoyverseApiError';

  constructor(
    message: string,
    /** HTTP status; tarmoq/timeout xatosida 0. */
    readonly status: number,
    readonly code: string | null = null,
    /** Server `Retry-After` sarlavhasi (ms), bo'lsa. */
    readonly retryAfterMs: number | null = null,
  ) {
    super(message);
  }

  get retryable(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }

  static fromResponse(status: number, body: unknown, retryAfterHeader: string | null): LoyverseApiError {
    const first = (body as LoyverseErrorBody | null)?.errors?.[0];
    const message = first?.details || first?.code || `HTTP ${status}`;
    return new LoyverseApiError(
      `Loyverse API xatosi ${status}: ${message}`,
      status,
      first?.code ?? null,
      parseRetryAfter(retryAfterHeader),
    );
  }

  /** `loyverse` kutubxonasining `LoyverseError` (status, errors) obyektini o'giradi. */
  static fromLibrary(err: unknown): LoyverseApiError {
    if (err instanceof LoyverseApiError) return err;
    const e = err as { name?: string; message?: string; status?: unknown; errors?: Array<{ code?: string }> } | null;
    if (e && e.name === 'LoyverseError' && typeof e.status === 'number') {
      // Kutubxona tarmoq/JSON xatolarini ham 500 deb qaytaradi — ular qayta urinishga arziydi.
      return new LoyverseApiError(`Loyverse API xatosi ${e.status}: ${e.message ?? ''}`, e.status, e.errors?.[0]?.code ?? null);
    }
    return new LoyverseApiError(`Loyverse bilan aloqa xatosi: ${(err as Error | null)?.message ?? String(err)}`, 0);
  }
}

export function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 300_000);
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.min(Math.max(0, date - Date.now()), 300_000);
  return null;
}

/** Foydalanuvchiga (Mini App / bot) ko'rsatiladigan tushunarli matn. */
export function describeLoyverseError(err: unknown): string {
  if (!(err instanceof LoyverseApiError)) return 'Kutilmagan xato yuz berdi. Server loglarini tekshiring.';
  if (err.status === 401) return 'Loyverse API token notoʻgʻri yoki bekor qilingan (LOYVERSE_API_TOKEN ni tekshiring).';
  if (err.status === 402) return 'Loyverse hisobidagi obuna muddati tugagan (402). API ishlashi uchun obunani faollashtiring.';
  if (err.status === 403) return 'Loyverse token uchun ruxsat yetarli emas (403).';
  if (err.status === 429) return 'Loyverse soʻrov limiti (300 soʻrov / 5 daqiqa) toʻldi. 1–2 daqiqadan soʻng qayta urinib koʻring.';
  if (err.status === 0 || err.status >= 500) return 'Loyverse serveriga ulanib boʻlmadi. Birozdan soʻng qayta urinib koʻring.';
  return `Loyverse soʻrovi bajarilmadi (${err.status}${err.code ? ` ${err.code}` : ''}).`;
}
