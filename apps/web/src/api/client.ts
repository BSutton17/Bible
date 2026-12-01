import type {
  BookId,
  Chapter,
  ChapterCompanion,
  SaveVerseInput,
  SavedVerse,
  Testament,
  User,
} from '@bible/shared';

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
    response = await fetch(url(path), {
      signal,
      headers: { accept: 'application/json' },
      // Sends the session cookie. Required for anything reader-specific.
      credentials: 'include',
    });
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

async function send<T>(method: string, path: string, payload?: unknown): Promise<T> {
  const response = await fetch(url(path), {
    method,
    headers: {
      accept: 'application/json',
      ...(payload === undefined ? {} : { 'content-type': 'application/json' }),
    },
    credentials: 'include',
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });

  if (response.status === 204) return undefined as T;

  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok && response.status !== 202) {
    if (response.status === 401) throw new UnauthorizedError(body.error ?? 'Sign in to do that.');
    throw new Error(body.error ?? `Request failed (${response.status})`);
  }
  return body;
}

/** Thrown when an action needs a signed-in reader. */
export class UnauthorizedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnauthorizedError';
  }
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
    send<CompanionStatus>(
      'POST',
      `/api/companions/${bookId}/${chapter}/generate?translation=${translation}`,
    ),

  authConfig: (signal?: AbortSignal) =>
    request<{ enabled: boolean; googleClientId: string | null }>('/api/auth/config', signal),

  me: (signal?: AbortSignal) => request<{ user: User | null }>('/api/auth/me', signal),

  signInWithGoogle: (credential: string) =>
    send<{ user: User }>('POST', '/api/auth/google', { credential }),

  signOut: () => send<{ user: null }>('POST', '/api/auth/signout'),

  listSaved: (signal?: AbortSignal) =>
    request<{ saved: SavedVerse[] }>('/api/saved', signal),

  saveVerse: (input: SaveVerseInput) => send<{ saved: SavedVerse }>('POST', '/api/saved', input),

  updateNote: (id: string, note: string) =>
    send<{ saved: SavedVerse }>('PATCH', `/api/saved/${id}`, { note }),

  removeSaved: (id: string) => send<void>('DELETE', `/api/saved/${id}`),
};
