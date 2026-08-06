import type { BookId } from '../canon/books.js';

/**
 * The normalized shape every translation is flattened into. The reader UI and
 * the AI pipeline only ever see this — never an upstream API's response shape.
 */

export interface Verse {
  /** 1-based verse number within the chapter. */
  number: number;
  text: string;
}

export interface Chapter {
  translationId: string;
  bookId: BookId;
  bookName: string;
  /** 1-based chapter number within the book. */
  chapter: number;
  /** Always equals `verses.length`. Stored so consumers need not recount. */
  verseCount: number;
  verses: Verse[];
}

export interface TranslationManifest {
  id: string;
  name: string;
  abbreviation: string;
  license: 'public-domain' | 'licensed';
  attribution: string;
  /** ISO timestamp of the ingestion run that produced this copy. */
  ingestedAt: string;
  bookCount: number;
  chapterCount: number;
  verseCount: number;
}
