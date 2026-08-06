import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { DEFAULT_TRANSLATION_ID, type BookId, type Chapter } from '@bible/shared';

import { SCRIPTURE_DIR } from '../config.js';

/**
 * Reads ingested Scripture from disk.
 *
 * Deliberately behind an interface. Today the text is public-domain JSON on the
 * local filesystem; a licensed translation will arrive over HTTP with quotas and
 * caching rules attached. Everything upstream of this — the reader, the prompt
 * builder, the validator — should never need to know which is which.
 */

export interface ChapterRepository {
  getChapter(bookId: BookId, chapter: number, translationId?: string): Promise<Chapter>;
}

export class ChapterNotFoundError extends Error {
  constructor(bookId: BookId, chapter: number, translationId: string) {
    super(
      `${bookId} ${chapter} is not available in "${translationId}". ` +
        'If the text has not been ingested yet, run `npm run ingest`.',
    );
    this.name = 'ChapterNotFoundError';
  }
}

export class FileChapterRepository implements ChapterRepository {
  /**
   * The whole canon is roughly 5 MB of text per translation, so chapters are
   * held in memory once read rather than re-parsed on every request. A reader
   * moving through a book hits the same chapter repeatedly — reader pane,
   * prompt assembly, verse popovers — and disk I/O for that is pure waste.
   */
  readonly #cache = new Map<string, Chapter>();

  async getChapter(
    bookId: BookId,
    chapter: number,
    translationId: string = DEFAULT_TRANSLATION_ID,
  ): Promise<Chapter> {
    const key = `${translationId}/${bookId}/${chapter}`;
    const cached = this.#cache.get(key);
    if (cached) return cached;

    const path = join(SCRIPTURE_DIR, translationId, bookId, `${chapter}.json`);

    let raw: string;
    try {
      raw = await readFile(path, 'utf8');
    } catch {
      throw new ChapterNotFoundError(bookId, chapter, translationId);
    }

    const parsed = JSON.parse(raw) as Chapter;
    this.#cache.set(key, parsed);
    return parsed;
  }
}

/** Renders a chapter as numbered lines for the model's user message. */
export function toNumberedText(chapter: Chapter): string {
  return chapter.verses.map((verse) => `${verse.number}. ${verse.text}`).join('\n');
}
