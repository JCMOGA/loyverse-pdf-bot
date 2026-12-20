import type {
  ApiErrorResponse,
  CatalogPdfRequest,
  CatalogResponse,
  MetaResponse,
  PdfSentResponse,
  StatsPdfRequest,
  StatsResponse,
} from '../../src/shared/api-types.js';
import { tg } from './telegram.js';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: {
        Authorization: `tma ${tg?.initData ?? ''}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new ApiError('Serverga ulanib boʻlmadi. Internetni tekshiring.', 0);
  }
  const data = (await res.json().catch(() => null)) as T | ApiErrorResponse | null;
  if (!res.ok) {
    const message = (data as ApiErrorResponse | null)?.message ?? `Server xatosi (${res.status})`;
    throw new ApiError(message, res.status);
  }
  return data as T;
}

export const api = {
  meta: () => request<MetaResponse>('GET', '/api/meta'),
  catalog: (mode: 'quick' | 'wait' | 'force' = 'quick') =>
    request<CatalogResponse>('GET', mode === 'quick' ? '/api/catalog' : `/api/catalog?${mode}=1`),
  catalogPdf: (body: CatalogPdfRequest) => request<PdfSentResponse>('POST', '/api/catalog/pdf', body),
  stats: (month: string, force = false) =>
    request<StatsResponse>('GET', `/api/stats?month=${encodeURIComponent(month)}${force ? '&force=1' : ''}`),
  statsPdf: (body: StatsPdfRequest) => request<PdfSentResponse>('POST', '/api/stats/pdf', body),
};
