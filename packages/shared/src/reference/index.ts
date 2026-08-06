import { BOOKS, getBook, type BookId } from '../canon/books.js';
import { DEFAULT_TRANSLATION_ID, getVerseCount } from '../canon/verseCounts.js';

/**
 * Scripture reference parsing and formatting.
 *
 * Readers type references in every imaginable shape — "Jn 3:16", "1 cor 13",
 * "Song of Songs 2:1-4", "II Kings 5". Anything we reject is a reader who
 * failed to find the passage they wanted, so the parser is deliberately
 * forgiving about input and strict about output.
 */

export interface ScriptureReference {
  bookId: BookId;
  chapter: number;
  /** Absent means the whole chapter. */
  startVerse?: number;
  /** Absent with a startVerse present means a single verse. */
  endVerse?: number;
}

/** Ordinal prefixes readers actually type, mapped to their canonical digit. */
const ORDINAL_PREFIXES: Record<string, string> = {
  i: '1',
  ii: '2',
  iii: '3',
  first: '1',
  second: '2',
  third: '3',
  '1st': '1',
  '2nd': '2',
  '3rd': '3',
};

function normalize(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[.,'’]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Collapses "ii kings", "2nd kings", and "2kings" onto a single key. */
function canonicalizeBookKey(raw: string): string {
  const normalized = normalize(raw);
  const withSpacedPrefix = normalized.replace(/^(\d)\s*(?=[a-z])/, '$1 ');
  const [head, ...rest] = withSpacedPrefix.split(' ');

  if (head !== undefined && rest.length > 0) {
    const mapped = ORDINAL_PREFIXES[head];
    if (mapped !== undefined) return `${mapped} ${rest.join(' ')}`;
  }
  return withSpacedPrefix;
}

const BOOK_LOOKUP = new Map<string, BookId>();
for (const book of BOOKS) {
  const keys = [book.id, book.id.replace(/-/g, ' '), book.name, ...book.aliases];
  for (const key of keys) {
    BOOK_LOOKUP.set(canonicalizeBookKey(key), book.id);
    // Also accept the space-free form, e.g. "1corinthians".
    BOOK_LOOKUP.set(canonicalizeBookKey(key).replace(/ /g, ''), book.id);
  }
}

export function resolveBookName(raw: string): BookId | undefined {
  const key = canonicalizeBookKey(raw);
  return BOOK_LOOKUP.get(key) ?? BOOK_LOOKUP.get(key.replace(/ /g, ''));
}

const REFERENCE_PATTERN =
  /^\s*(?<book>(?:[1-3]|i{1,3}|first|second|third|1st|2nd|3rd)?\s*[a-z][a-z\s]*?)\s*(?<chapter>\d+)(?:\s*[:.]\s*(?<start>\d+)(?:\s*[-–—]\s*(?<end>\d+))?)?\s*$/i;

/**
 * Tidies raw input before matching.
 *
 * The subtle part is the period. Readers write abbreviations with one ("Ps. 23")
 * and also use it as a chapter/verse separator ("John 3.16"), so we can only
 * strip the ones that follow a letter. Removing all of them would turn
 * "John 3.16" into "John 316".
 */
function prepare(input: string): string {
  return input
    .toLowerCase()
    .replace(/(?<=[a-z])\./g, '')
    .replace(/[,'’]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parses a human-typed reference. Returns undefined rather than throwing:
 * unparseable input is an ordinary event in a search box, not an exception.
 */
export function parseReference(input: string): ScriptureReference | undefined {
  const prepared = prepare(input);
  const match = REFERENCE_PATTERN.exec(prepared);
  if (!match?.groups) {
    // A bare book name means chapter 1 — "Jude" and "Philemon" have only one.
    const bookId = resolveBookName(input);
    return bookId ? { bookId, chapter: 1 } : undefined;
  }

  const { book, chapter, start, end } = match.groups;
  if (book === undefined || chapter === undefined) return undefined;

  const bookId = resolveBookName(book);
  if (bookId === undefined) return undefined;

  const bookMeta = getBook(bookId);
  const chapterNumber = Number.parseInt(chapter, 10);
  if (!bookMeta || chapterNumber < 1 || chapterNumber > bookMeta.chapterCount) return undefined;

  const reference: ScriptureReference = { bookId, chapter: chapterNumber };

  if (start !== undefined) {
    reference.startVerse = Number.parseInt(start, 10);
    if (end !== undefined) reference.endVerse = Number.parseInt(end, 10);
  }

  return reference;
}

/** True when the reference points at verses that actually exist. */
export function isResolvable(
  reference: ScriptureReference,
  translationId: string = DEFAULT_TRANSLATION_ID,
): boolean {
  const verseCount = getVerseCount(reference.bookId, reference.chapter, translationId);
  if (verseCount === undefined) return false;

  const { startVerse, endVerse } = reference;
  if (startVerse !== undefined && (startVerse < 1 || startVerse > verseCount)) return false;
  if (endVerse !== undefined && (endVerse > verseCount || endVerse < (startVerse ?? 1))) {
    return false;
  }
  return true;
}

/** Renders a reference for display, using an en dash for ranges as typography asks. */
export function formatReference(reference: ScriptureReference): string {
  const name = getBook(reference.bookId)?.name ?? reference.bookId;
  const base = `${name} ${reference.chapter}`;

  if (reference.startVerse === undefined) return base;
  if (reference.endVerse === undefined || reference.endVerse === reference.startVerse) {
    return `${base}:${reference.startVerse}`;
  }
  return `${base}:${reference.startVerse}–${reference.endVerse}`;
}

/** Verse-range label used above each companion section, e.g. "12–17". */
export function formatVerseRange(startVerse: number, endVerse: number): string {
  return startVerse === endVerse ? `${startVerse}` : `${startVerse}–${endVerse}`;
}

/** Stable URL path for a chapter. Kept in one place so links never drift. */
export function toChapterPath(bookId: BookId, chapter: number): string {
  return `/read/${bookId}/${chapter}`;
}
