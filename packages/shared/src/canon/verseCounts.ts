import { getBook, type BookId } from './books.js';
import { VERSE_COUNTS, type VerseCountTable } from './verseCounts.generated.js';

/**
 * Verse counts are *derived* from the ingested Scripture text rather than typed
 * by hand (see tools/ingest). That matters more than it looks: these numbers are
 * what the AI output validator checks section ranges against, so a single wrong
 * entry would either let a broken verse range ship to a reader or reject a
 * correct one. Deriving them from the same text the reader sees keeps the two
 * permanently in lockstep.
 *
 * They are per-translation because versification genuinely differs between
 * translations. A companion generated from the WEB must be validated against
 * WEB numbering.
 */

export const DEFAULT_TRANSLATION_ID = 'web';

export function getVerseCountTable(translationId: string): VerseCountTable | undefined {
  return VERSE_COUNTS[translationId];
}

export function getVerseCount(
  bookId: BookId,
  chapter: number,
  translationId: string = DEFAULT_TRANSLATION_ID,
): number | undefined {
  return VERSE_COUNTS[translationId]?.[bookId]?.[chapter - 1];
}

/** Throwing variant for paths where a missing count is a programming error. */
export function requireVerseCount(
  bookId: BookId,
  chapter: number,
  translationId: string = DEFAULT_TRANSLATION_ID,
): number {
  const count = getVerseCount(bookId, chapter, translationId);
  if (count === undefined) {
    throw new Error(
      `No verse count for ${bookId} ${chapter} in "${translationId}". ` +
        'Has the text been ingested? Run `npm run ingest`.',
    );
  }
  return count;
}

export function isValidChapter(bookId: string, chapter: number): boolean {
  const book = getBook(bookId);
  if (!book) return false;
  return Number.isInteger(chapter) && chapter >= 1 && chapter <= book.chapterCount;
}

export function isValidVerse(
  bookId: BookId,
  chapter: number,
  verse: number,
  translationId: string = DEFAULT_TRANSLATION_ID,
): boolean {
  const count = getVerseCount(bookId, chapter, translationId);
  if (count === undefined) return false;
  return Number.isInteger(verse) && verse >= 1 && verse <= count;
}

export { VERSE_COUNTS, type VerseCountTable };
