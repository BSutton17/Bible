import type { BookId, Chapter, ChapterCompanion, Testament } from '@bible/shared';

/**
 * The API client.
 *
 * Thin on purpose. The server already returns exactly the shapes the app needs,
 * so there is no translation layer to drift out of sync — the types come
 * straight from @bible/shared, which is the same package the generator
 * validates against.
 */

export interface BookSummary {
  id: BookId;
  name: string;
  testament: Testament;
  genre: string;
  chapterCount: number;
}

export interface StoredCompanionResponse {
  bookId: BookId;
  chapter: number;
  translationId: string;
  promptVersion: string;
  model: string;
  generatedAt: string;
  companion: ChapterCompanion;
}

/** Distinguishes "no companion written yet" from a real failure. */
export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

/**
 * Where the API lives.
 *
 * Empty by default, meaning same-origin — which is true in development thanks
 * to the Vite proxy, and true in production when Netlify proxies /api/* to the
 * API host. Set VITE_API_BASE_URL only when the front end must call the API
 * cross-origin, in which case CORS_ORIGINS on the server has to allow it.
 */
const API_BASE = (import.meta.env['VITE_API_BASE_URL'] ?? '').replace(/\/$/, '');

function url(path: string): string {
  return `${API_BASE}${path}`;
}

async function request<T>(path: string, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url(path), { signal, headers: { accept: 'application/json' } });
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    throw new Error(
      'Could not reach the server. Is the API running? Start it with `npm run dev:api`.',
    );
  }

  if (response.status === 404) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new NotFoundError(body.error ?? 'Not found');
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Request failed (${response.status})`);
  }

  return (await response.json()) as T;
}

export interface JobStatus {
  stage: 'queued' | 'reading' | 'writing' | 'checking' | 'fixing' | 'saving' | 'done' | 'failed';
  message: string;
  background: boolean;
  elapsedMs: number;
  error: string | null;
}

export interface CompanionStatus {
  ready: boolean;
  job: JobStatus | null;
}

async function post<T>(path: string): Promise<T> {
  const response = await fetch(url(path), {
    method: 'POST',
    headers: { accept: 'application/json' },
  });
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok && response.status !== 202) {
    throw new Error(body.error ?? `Request failed (${response.status})`);
  }
  return body;
}

export const api = {
  books: (signal?: AbortSignal) => request<BookSummary[]>('/api/books', signal),

  chapter: (bookId: string, chapter: number, translation = 'web', signal?: AbortSignal) =>
    request<Chapter>(`/api/chapters/${bookId}/${chapter}?translation=${translation}`, signal),

  companion: (bookId: string, chapter: number, translation = 'web', signal?: AbortSignal) =>
    request<StoredCompanionResponse>(
      `/api/companions/${bookId}/${chapter}?translation=${translation}`,
      signal,
    ),

  companionStatus: (bookId: string, chapter: number, translation = 'web', signal?: AbortSignal) =>
    request<CompanionStatus>(
      `/api/companions/${bookId}/${chapter}/status?translation=${translation}`,
      signal,
    ),

  startCompanion: (bookId: string, chapter: number, translation = 'web') =>
    post<CompanionStatus>(
      `/api/companions/${bookId}/${chapter}/generate?translation=${translation}`,
    ),
};
