import type { BookId, StoredCompanion } from '@bible/shared';
import { COMPANION_SCHEMA_VERSION } from '@bible/shared';

import { companionVersions, companions, type CompanionDoc } from '../db/mongo.js';
import type { CompanionKey, CompanionStore } from './store.js';

/**
 * Companion storage backed by MongoDB Atlas.
 *
 * Drop-in for FileCompanionStore — same interface, so the generation pipeline,
 * the in-memory cache that fronts it, and the reader are all unaware of which
 * one they are talking to.
 *
 * The `_id` is the full cache identity rather than a generated ObjectId. That
 * makes every read a primary-key lookup with no secondary index involved, and
 * makes it structurally impossible to end up with two companions for the same
 * chapter, translation, model, and prompt.
 */
export class MongoCompanionStore implements CompanionStore {
  static idOf(key: CompanionKey): string {
    return [
      key.promptFingerprint,
      key.model,
      key.translationId,
      key.bookId,
      key.chapter,
    ].join('/');
  }

  async get(key: CompanionKey): Promise<StoredCompanion | undefined> {
    const collection = await companions();
    const doc = await collection.findOne({ _id: MongoCompanionStore.idOf(key) });
    if (!doc) return undefined;

    // A document written against an older schema may be missing fields the app
    // now renders. Treat it as a miss rather than risk a blank section.
    if (doc.schemaVersion !== COMPANION_SCHEMA_VERSION) return undefined;

    return toStoredCompanion(doc);
  }

  async put(key: CompanionKey, record: StoredCompanion): Promise<void> {
    const collection = await companions();
    const _id = MongoCompanionStore.idOf(key);

    // Archive whatever is there before replacing it. Regeneration must never be
    // able to destroy a companion someone was happy with.
    const previous = await collection.findOne({ _id });
    if (previous) {
      const versions = await companionVersions();
      const { _id: previousId, ...rest } = previous;
      await versions.insertOne({
        ...rest,
        _id: `${previousId}@${Date.now()}`,
        supersededAt: new Date().toISOString(),
      });
    }

    const doc: CompanionDoc = {
      _id,
      bookId: record.bookId,
      chapter: record.chapter,
      translationId: record.translationId,
      promptFingerprint: key.promptFingerprint,
      promptVersion: record.promptVersion,
      schemaVersion: record.schemaVersion,
      model: record.model,
      generatedAt: record.generatedAt,
      companion: record.companion,
    };

    await collection.replaceOne({ _id }, doc, { upsert: true });
  }

  /** Prior generations of a chapter, newest first. Powers "restore a version". */
  async history(bookId: BookId, chapter: number): Promise<StoredCompanion[]> {
    const versions = await companionVersions();
    const docs = await versions
      .find({ bookId, chapter })
      .sort({ supersededAt: -1 })
      .limit(20)
      .toArray();

    return docs.map(toStoredCompanion);
  }
}

function toStoredCompanion(doc: {
  bookId: string;
  chapter: number;
  translationId: string;
  promptVersion: string;
  schemaVersion: number;
  model: string;
  generatedAt: string;
  companion: unknown;
}): StoredCompanion {
  return {
    bookId: doc.bookId as BookId,
    chapter: doc.chapter,
    translationId: doc.translationId,
    promptVersion: doc.promptVersion,
    schemaVersion: doc.schemaVersion,
    model: doc.model,
    generatedAt: doc.generatedAt,
    companion: doc.companion as StoredCompanion['companion'],
  };
}
