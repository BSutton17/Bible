import { DEFAULT_TRANSLATION_ID, type BookId, type Chapter } from '@bible/shared';

import { chapters } from '../db/mongo.js';
import { ChapterNotFoundError, type ChapterRepository } from './chapterRepository.js';

/**
 * Scripture text served from MongoDB.
 *
 * Same interface as the filesystem repository, so nothing upstream changes.
 *
 * Chapters are held in memory once read. The whole canon is roughly 5 MB per
 * translation, and the text is immutable — the World English Bible is not going
 * to change under us — so there is no reason for a reader moving through a book
 * to make repeated round trips to Atlas for the same verses.
 */
export class MongoChapterRepository implements ChapterRepository {
  readonly #cache = new Map<string, Chapter>();

  static idOf(translationId: string, bookId: string, chapter: number): string {
    return `${translationId}/${bookId}/${chapter}`;
  }

  async getChapter(
    bookId: BookId,
    chapter: number,
    translationId: string = DEFAULT_TRANSLATION_ID,
  ): Promise<Chapter> {
    const id = MongoChapterRepository.idOf(translationId, bookId, chapter);

    const cached = this.#cache.get(id);
    if (cached) return cached;

    const collection = await chapters();
    const doc = await collection.findOne({ _id: id });
    if (!doc) throw new ChapterNotFoundError(bookId, chapter, translationId);

    const record: Chapter = {
      translationId: doc.translationId,
      bookId: doc.bookId as BookId,
      bookName: doc.bookName,
      chapter: doc.chapter,
      verseCount: doc.verseCount,
      verses: doc.verses,
    };

    this.#cache.set(id, record);
    return record;
  }
}
