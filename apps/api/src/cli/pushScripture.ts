/**
 * Push ingested Scripture into MongoDB Atlas.
 *
 *   npm run push:scripture --workspace=@bible/api
 *   npm run push:scripture --workspace=@bible/api -- web
 *
 * Run `npm run ingest` first — that fetches and normalizes the text onto disk.
 * This uploads it. Keeping the two steps apart means re-uploading never
 * re-downloads 31,000 verses, and a bad upload can be retried without touching
 * the upstream source.
 *
 * Safe to run repeatedly: every write is an upsert keyed on translation, book,
 * and chapter, so a re-run repairs rather than duplicates.
 */

import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { BOOKS, type Chapter } from '@bible/shared';

import { SCRIPTURE_DIR } from '../config.js';
import { chapters, closeMongo, ensureIndexes, isMongoConfigured, type ChapterDoc } from '../db/mongo.js';
import { MongoChapterRepository } from '../scripture/mongoChapterRepository.js';

/** Atlas is happiest with batches in this range; larger risks the 16MB limit. */
const BATCH_SIZE = 200;

async function listTranslations(): Promise<string[]> {
  const entries = await readdir(SCRIPTURE_DIR, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
}

async function pushTranslation(translationId: string): Promise<number> {
  const collection = await chapters();
  let pushed = 0;
  let batch: ChapterDoc[] = [];

  const flush = async (): Promise<void> => {
    if (batch.length === 0) return;
    await collection.bulkWrite(
      batch.map((doc) => ({
        replaceOne: { filter: { _id: doc._id }, replacement: doc, upsert: true },
      })),
      { ordered: false },
    );
    pushed += batch.length;
    batch = [];
    process.stdout.write('.');
  };

  for (const book of BOOKS) {
    for (let chapter = 1; chapter <= book.chapterCount; chapter += 1) {
      const path = join(SCRIPTURE_DIR, translationId, book.id, `${chapter}.json`);

      let parsed: Chapter;
      try {
        parsed = JSON.parse(await readFile(path, 'utf8')) as Chapter;
      } catch {
        throw new Error(
          `Missing ${translationId}/${book.id}/${chapter}.json. Run \`npm run ingest\` first.`,
        );
      }

      batch.push({
        _id: MongoChapterRepository.idOf(translationId, book.id, chapter),
        translationId: parsed.translationId,
        bookId: parsed.bookId,
        bookName: parsed.bookName,
        chapter: parsed.chapter,
        verseCount: parsed.verseCount,
        verses: parsed.verses,
      });

      if (batch.length >= BATCH_SIZE) await flush();
    }
  }

  await flush();
  process.stdout.write('\n');
  return pushed;
}

async function main(): Promise<void> {
  if (!isMongoConfigured()) {
    console.error(
      'MONGODB_URI is not set. Add your Atlas connection string to .env first.\n' +
        'Without it the app reads Scripture from data/ on disk, which also works.',
    );
    process.exitCode = 1;
    return;
  }

  const requested = process.argv.slice(2);
  const translations = requested.length > 0 ? requested : await listTranslations();

  console.log('Creating indexes...');
  await ensureIndexes();

  let total = 0;
  for (const translationId of translations) {
    console.log(`\nPushing ${translationId}`);
    const pushed = await pushTranslation(translationId);
    console.log(`  ${pushed} chapters`);
    total += pushed;
  }

  const collection = await chapters();
  const stored = await collection.countDocuments();

  console.log(`\nPushed ${total} chapters. Collection now holds ${stored}.`);
  if (stored !== 1189 * translations.length && requested.length === 0) {
    console.warn(
      `Expected ${1189 * translations.length} (1,189 per translation) — worth checking.`,
    );
  }
}

main()
  .catch((error: unknown) => {
    console.error(`\nPush failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  })
  .finally(() => closeMongo());
