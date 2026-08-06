import { CachingCompanionStore } from './companions/cachingStore.js';
import { MongoCompanionStore } from './companions/mongoStore.js';
import { FileCompanionStore, type CompanionStore } from './companions/store.js';
import { isMongoConfigured } from './db/mongo.js';
import { FileChapterRepository, type ChapterRepository } from './scripture/chapterRepository.js';
import { MongoChapterRepository } from './scripture/mongoChapterRepository.js';

/**
 * Chooses where data lives.
 *
 * Atlas when it is configured, the filesystem otherwise. The fallback is not a
 * leftover — it is what keeps `npm test`, CI, and a fresh clone working with no
 * database, no credentials, and no network. Storage choice is a deployment
 * concern, and nothing above this file should be able to tell the difference.
 *
 * Every companion store is wrapped in the in-memory cache, so a chapter a
 * reader has already opened is served without a round trip either way.
 */

export function createChapterRepository(): ChapterRepository {
  return isMongoConfigured() ? new MongoChapterRepository() : new FileChapterRepository();
}

export function createCompanionStore(): CompanionStore {
  const backing = isMongoConfigured() ? new MongoCompanionStore() : new FileCompanionStore();
  return new CachingCompanionStore(backing);
}

/** One line for the startup log, so it is never a mystery which is in use. */
export function describeStorage(): string {
  return isMongoConfigured()
    ? 'MongoDB Atlas (in-memory cache in front)'
    : 'filesystem under data/ (in-memory cache in front) — set MONGODB_URI to use Atlas';
}
