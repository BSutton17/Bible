import { MongoClient, type Collection, type Db } from 'mongodb';

import { getConfig } from '../config.js';

/**
 * MongoDB connection and schema.
 *
 * One client for the process. The driver pools connections internally, so
 * creating a client per request — the classic mistake — buys nothing and
 * exhausts the Atlas connection limit under load.
 *
 * Documents are stored close to the shape the application already uses. A
 * companion is a deeply nested object (sections holding quote arrays, debate
 * notes holding viewpoint arrays); shredding that across relational tables and
 * reassembling it on every read would be work performed for no one's benefit.
 */

export interface ChapterDoc {
  _id: string; // `${translationId}/${bookId}/${chapter}`
  translationId: string;
  bookId: string;
  bookName: string;
  chapter: number;
  verseCount: number;
  verses: { number: number; text: string }[];
}

export interface CompanionDoc {
  /** `${promptFingerprint}/${model}/${translationId}/${bookId}/${chapter}` */
  _id: string;
  bookId: string;
  chapter: number;
  translationId: string;
  promptFingerprint: string;
  promptVersion: string;
  schemaVersion: number;
  model: string;
  generatedAt: string;
  companion: unknown;
}

/**
 * Superseded companions, kept rather than overwritten. A good companion is
 * expensive and not reproducible — the model will not write the same chapter
 * twice — so a regeneration should never be able to destroy one.
 */
export interface CompanionVersionDoc extends Omit<CompanionDoc, '_id'> {
  _id: string;
  supersededAt: string;
}

let client: MongoClient | undefined;
let database: Db | undefined;

export function isMongoConfigured(): boolean {
  return Boolean(getConfig().MONGODB_URI);
}

export async function getDb(): Promise<Db> {
  if (database) return database;

  const config = getConfig();
  if (!config.MONGODB_URI) {
    throw new Error(
      'MONGODB_URI is not set. Add it to .env, or leave it unset to use the ' +
        'filesystem store.',
    );
  }

  client = new MongoClient(config.MONGODB_URI, {
    serverSelectionTimeoutMS: config.MONGODB_TIMEOUT_MS,
    retryWrites: true,
  });

  await client.connect();
  database = client.db(config.MONGODB_DB);
  return database;
}

export async function closeMongo(): Promise<void> {
  await client?.close();
  client = undefined;
  database = undefined;
}

export async function chapters(): Promise<Collection<ChapterDoc>> {
  return (await getDb()).collection<ChapterDoc>('chapters');
}

export async function companions(): Promise<Collection<CompanionDoc>> {
  return (await getDb()).collection<CompanionDoc>('companions');
}

export async function companionVersions(): Promise<Collection<CompanionVersionDoc>> {
  return (await getDb()).collection<CompanionVersionDoc>('companion_versions');
}

/**
 * Creates indexes. Idempotent, so it is safe to run on every boot and on every
 * ingestion.
 *
 * Both hot lookups are by `_id`, which is indexed for free — these cover the
 * secondary access patterns: listing a book's chapters for a table of contents,
 * and finding every companion for a chapter regardless of which prompt version
 * produced it, which is what an admin view needs.
 */
export async function ensureIndexes(): Promise<void> {
  const [chapterCollection, companionCollection, versionCollection] = await Promise.all([
    chapters(),
    companions(),
    companionVersions(),
  ]);

  await Promise.all([
    chapterCollection.createIndex(
      { translationId: 1, bookId: 1, chapter: 1 },
      { unique: true, name: 'translation_book_chapter' },
    ),
    companionCollection.createIndex(
      { bookId: 1, chapter: 1, translationId: 1 },
      { name: 'chapter_lookup' },
    ),
    companionCollection.createIndex({ promptFingerprint: 1 }, { name: 'prompt_fingerprint' }),
    versionCollection.createIndex(
      { bookId: 1, chapter: 1, supersededAt: -1 },
      { name: 'version_history' },
    ),
  ]);
}
