export {
  BOOKS,
  TOTAL_CHAPTERS,
  getBook,
  getBookByNumber,
  isBookId,
  type Book,
  type BookGenre,
  type BookId,
  type Testament,
} from './books.js';

export {
  DEFAULT_TRANSLATION_ID,
  VERSE_COUNTS,
  getVerseCount,
  getVerseCountTable,
  isValidChapter,
  isValidVerse,
  requireVerseCount,
  type VerseCountTable,
} from './verseCounts.js';
