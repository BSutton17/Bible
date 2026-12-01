import type { BookId } from '../canon/books.js';

/**
 * Reader accounts and saved verses.
 *
 * Deliberately minimal. We store what is needed to greet someone by name and
 * keep their work attached to them — nothing more. A Bible app collects
 * spiritually revealing data by nature (which verses someone saved at 2am says
 * a great deal about them), so the safest field is the one that does not exist.
 */

export interface User {
  /** Google's stable subject id. Never the email — people change those. */
  id: string;
  email: string;
  name: string;
  /** Avatar URL from the identity provider. Null when not supplied. */
  picture: string | null;
  createdAt: string;
}

export interface SavedVerse {
  id: string;
  bookId: BookId;
  chapter: number;
  startVerse: number;
  endVerse: number;
  translationId: string;
  /** The reader's own note. Empty string when they saved without writing one. */
  note: string;
  /** Verse text captured at save time, so the list renders without extra reads. */
  excerpt: string;
  createdAt: string;
  updatedAt: string;
}

/** What the client sends to save a passage. */
export interface SaveVerseInput {
  bookId: BookId;
  chapter: number;
  startVerse: number;
  endVerse: number;
  translationId?: string;
  note?: string;
}
