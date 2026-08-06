/**
 * The 66-book Protestant canon.
 *
 * `id` is a stable slug used in URLs, cache keys, and database rows. Once a book
 * ships, its id is frozen forever — renaming one would orphan every stored
 * summary and every bookmark a reader has made.
 *
 * `number` matches the canonical book ordering used by our text source, so the
 * ingestion pipeline can map source files onto these records without a lookup
 * table that could silently drift.
 */

export type Testament = 'old' | 'new';

/**
 * Literary genre, which meaningfully changes how a chapter should be read and
 * how the companion should pace itself. The developer prompt asks the model to
 * slow down for covenant language and speed up through genealogies and legal
 * lists; genre is the signal that lets us tell it which mode it is likely in.
 */
export type BookGenre =
  | 'torah'
  | 'history'
  | 'wisdom'
  | 'prophecy'
  | 'gospel'
  | 'acts'
  | 'epistle'
  | 'apocalyptic';

/** [number, id, name, testament, genre, chapterCount, aliases] */
const BOOK_TABLE = [
  [1, 'genesis', 'Genesis', 'old', 'torah', 50, ['gen', 'ge', 'gn']],
  [2, 'exodus', 'Exodus', 'old', 'torah', 40, ['exo', 'ex', 'exod']],
  [3, 'leviticus', 'Leviticus', 'old', 'torah', 27, ['lev', 'le', 'lv']],
  [4, 'numbers', 'Numbers', 'old', 'torah', 36, ['num', 'nu', 'nm', 'nb']],
  [5, 'deuteronomy', 'Deuteronomy', 'old', 'torah', 34, ['deut', 'dt', 'de']],
  [6, 'joshua', 'Joshua', 'old', 'history', 24, ['josh', 'jos', 'jsh']],
  [7, 'judges', 'Judges', 'old', 'history', 21, ['judg', 'jdg', 'jg']],
  [8, 'ruth', 'Ruth', 'old', 'history', 4, ['rth', 'ru']],
  [9, '1-samuel', '1 Samuel', 'old', 'history', 31, ['1sam', '1sa', '1s', 'first samuel']],
  [10, '2-samuel', '2 Samuel', 'old', 'history', 24, ['2sam', '2sa', '2s', 'second samuel']],
  [11, '1-kings', '1 Kings', 'old', 'history', 22, ['1kgs', '1ki', '1k', 'first kings']],
  [12, '2-kings', '2 Kings', 'old', 'history', 25, ['2kgs', '2ki', '2k', 'second kings']],
  [13, '1-chronicles', '1 Chronicles', 'old', 'history', 29, ['1chr', '1ch', 'first chronicles']],
  [14, '2-chronicles', '2 Chronicles', 'old', 'history', 36, ['2chr', '2ch', 'second chronicles']],
  [15, 'ezra', 'Ezra', 'old', 'history', 10, ['ezr', 'ez']],
  [16, 'nehemiah', 'Nehemiah', 'old', 'history', 13, ['neh', 'ne']],
  [17, 'esther', 'Esther', 'old', 'history', 10, ['est', 'es', 'esth']],
  [18, 'job', 'Job', 'old', 'wisdom', 42, ['jb']],
  [19, 'psalms', 'Psalms', 'old', 'wisdom', 150, ['psalm', 'ps', 'psa', 'pslm', 'pss']],
  [20, 'proverbs', 'Proverbs', 'old', 'wisdom', 31, ['prov', 'pro', 'prv', 'pr']],
  [21, 'ecclesiastes', 'Ecclesiastes', 'old', 'wisdom', 12, ['eccl', 'ecc', 'ec', 'qoh']],
  [22, 'song-of-solomon', 'Song of Solomon', 'old', 'wisdom', 8, ['song', 'sos', 'sng', 'canticles', 'song of songs']],
  [23, 'isaiah', 'Isaiah', 'old', 'prophecy', 66, ['isa', 'is']],
  [24, 'jeremiah', 'Jeremiah', 'old', 'prophecy', 52, ['jer', 'je', 'jr']],
  [25, 'lamentations', 'Lamentations', 'old', 'prophecy', 5, ['lam', 'la']],
  [26, 'ezekiel', 'Ezekiel', 'old', 'prophecy', 48, ['ezek', 'eze', 'ezk']],
  [27, 'daniel', 'Daniel', 'old', 'prophecy', 12, ['dan', 'da', 'dn']],
  [28, 'hosea', 'Hosea', 'old', 'prophecy', 14, ['hos', 'ho']],
  [29, 'joel', 'Joel', 'old', 'prophecy', 3, ['jl', 'joe']],
  [30, 'amos', 'Amos', 'old', 'prophecy', 9, ['am', 'amo']],
  [31, 'obadiah', 'Obadiah', 'old', 'prophecy', 1, ['obad', 'ob']],
  [32, 'jonah', 'Jonah', 'old', 'prophecy', 4, ['jon', 'jnh']],
  [33, 'micah', 'Micah', 'old', 'prophecy', 7, ['mic', 'mc']],
  [34, 'nahum', 'Nahum', 'old', 'prophecy', 3, ['nah', 'na']],
  // "hb" is deliberately absent here and from Hebrews: it is genuinely
  // ambiguous between the two, and silently guessing would send a reader to the
  // wrong book. "hab" and "heb" are unambiguous and widely used.
  [35, 'habakkuk', 'Habakkuk', 'old', 'prophecy', 3, ['hab']],
  [36, 'zephaniah', 'Zephaniah', 'old', 'prophecy', 3, ['zeph', 'zep', 'zp']],
  [37, 'haggai', 'Haggai', 'old', 'prophecy', 2, ['hag', 'hg']],
  [38, 'zechariah', 'Zechariah', 'old', 'prophecy', 14, ['zech', 'zec', 'zc']],
  [39, 'malachi', 'Malachi', 'old', 'prophecy', 4, ['mal', 'ml']],
  [40, 'matthew', 'Matthew', 'new', 'gospel', 28, ['matt', 'mt', 'mat']],
  [41, 'mark', 'Mark', 'new', 'gospel', 16, ['mrk', 'mk', 'mr']],
  [42, 'luke', 'Luke', 'new', 'gospel', 24, ['luk', 'lk']],
  [43, 'john', 'John', 'new', 'gospel', 21, ['jhn', 'jn', 'joh']],
  [44, 'acts', 'Acts', 'new', 'acts', 28, ['act', 'ac', 'acts of the apostles']],
  [45, 'romans', 'Romans', 'new', 'epistle', 16, ['rom', 'ro', 'rm']],
  [46, '1-corinthians', '1 Corinthians', 'new', 'epistle', 16, ['1cor', '1co', 'first corinthians']],
  [47, '2-corinthians', '2 Corinthians', 'new', 'epistle', 13, ['2cor', '2co', 'second corinthians']],
  [48, 'galatians', 'Galatians', 'new', 'epistle', 6, ['gal', 'ga']],
  [49, 'ephesians', 'Ephesians', 'new', 'epistle', 6, ['eph', 'ephes']],
  [50, 'philippians', 'Philippians', 'new', 'epistle', 4, ['phil', 'php', 'pp']],
  [51, 'colossians', 'Colossians', 'new', 'epistle', 4, ['col', 'co']],
  [52, '1-thessalonians', '1 Thessalonians', 'new', 'epistle', 5, ['1thess', '1th', 'first thessalonians']],
  [53, '2-thessalonians', '2 Thessalonians', 'new', 'epistle', 3, ['2thess', '2th', 'second thessalonians']],
  [54, '1-timothy', '1 Timothy', 'new', 'epistle', 6, ['1tim', '1ti', 'first timothy']],
  [55, '2-timothy', '2 Timothy', 'new', 'epistle', 4, ['2tim', '2ti', 'second timothy']],
  [56, 'titus', 'Titus', 'new', 'epistle', 3, ['tit', 'ti']],
  [57, 'philemon', 'Philemon', 'new', 'epistle', 1, ['philem', 'phm', 'pm']],
  [58, 'hebrews', 'Hebrews', 'new', 'epistle', 13, ['heb']],
  [59, 'james', 'James', 'new', 'epistle', 5, ['jas', 'jm']],
  [60, '1-peter', '1 Peter', 'new', 'epistle', 5, ['1pet', '1pe', '1pt', 'first peter']],
  [61, '2-peter', '2 Peter', 'new', 'epistle', 3, ['2pet', '2pe', '2pt', 'second peter']],
  [62, '1-john', '1 John', 'new', 'epistle', 5, ['1jn', '1jo', '1joh', 'first john']],
  [63, '2-john', '2 John', 'new', 'epistle', 1, ['2jn', '2jo', '2joh', 'second john']],
  [64, '3-john', '3 John', 'new', 'epistle', 1, ['3jn', '3jo', '3joh', 'third john']],
  [65, 'jude', 'Jude', 'new', 'epistle', 1, ['jud', 'jd']],
  [66, 'revelation', 'Revelation', 'new', 'apocalyptic', 22, ['rev', 're', 'apocalypse', 'revelations']],
] as const satisfies readonly (readonly [
  number,
  string,
  string,
  Testament,
  BookGenre,
  number,
  readonly string[],
])[];

/** Union of every valid book slug. Lets the compiler catch typos in references. */
export type BookId = (typeof BOOK_TABLE)[number][1];

export interface Book {
  id: BookId;
  /** Canonical position, 1–66. Also the book number used by the text source. */
  number: number;
  name: string;
  testament: Testament;
  genre: BookGenre;
  chapterCount: number;
  /** Extra spellings the reference parser accepts, beyond id and name. */
  aliases: readonly string[];
}

export const BOOKS: readonly Book[] = BOOK_TABLE.map(
  ([number, id, name, testament, genre, chapterCount, aliases]) => ({
    id,
    number,
    name,
    testament,
    genre,
    chapterCount,
    aliases,
  }),
);

const BY_ID = new Map<string, Book>(BOOKS.map((book) => [book.id, book]));
const BY_NUMBER = new Map<number, Book>(BOOKS.map((book) => [book.number, book]));

export function getBook(id: BookId): Book;
export function getBook(id: string): Book | undefined;
export function getBook(id: string): Book | undefined {
  return BY_ID.get(id);
}

export function getBookByNumber(bookNumber: number): Book | undefined {
  return BY_NUMBER.get(bookNumber);
}

export function isBookId(value: string): value is BookId {
  return BY_ID.has(value);
}

/** Total chapters in the canon. Used as a completeness assertion by ingestion. */
export const TOTAL_CHAPTERS = BOOKS.reduce((sum, book) => sum + book.chapterCount, 0);
