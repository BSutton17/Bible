import { randomUUID } from 'node:crypto';

import type { BookId, SavedVerse } from '@bible/shared';

import { getDb } from '../db/mongo.js';

/**
 * Saved verses and the reader's notes on them.
 *
 * Every method takes a userId and puts it in the query filter rather than
 * checking ownership after the fact. That is the difference between an access
 * rule and a habit: a find-then-compare can be forgotten in one branch, while a
 * filter that omits the user simply returns nothing.
 *
 * Notes are personal writing about Scripture — often the most private thing in
 * the whole product. They are never returned by any endpoint that is not scoped
 * to their author.
 */

export interface SavedVerseDoc {
  _id: string;
  userId: string;
  bookId: string;
  chapter: number;
  startVerse: number;
  endVerse: number;
  translationId: string;
  note: string;
  excerpt: string;
  createdAt: string;
  updatedAt: string;
}

export async function savedVerses() {
  return (await getDb()).collection<SavedVerseDoc>('saved_verses');
}

export async function ensureSavedVerseIndexes(): Promise<void> {
  const collection = await savedVerses();
  await Promise.all([
    // The list view: everything a reader saved, newest first.
    collection.createIndex({ userId: 1, createdAt: -1 }, { name: 'user_recent' }),
    // Saving the same passage twice updates the note instead of duplicating.
    collection.createIndex(
      { userId: 1, translationId: 1, bookId: 1, chapter: 1, startVerse: 1, endVerse: 1 },
      { unique: true, name: 'user_passage' },
    ),
  ]);
}

export interface SaveInput {
  bookId: BookId;
  chapter: number;
  startVerse: number;
  endVerse: number;
  translationId: string;
  note: string;
  excerpt: string;
}

export async function listSaved(userId: string): Promise<SavedVerse[]> {
  const collection = await savedVerses();
  const docs = await collection.find({ userId }).sort({ createdAt: -1 }).limit(500).toArray();
  return docs.map(toSavedVerse);
}

/** Saves a passage, or updates the note if this reader already saved it. */
export async function saveVerse(userId: string, input: SaveInput): Promise<SavedVerse> {
  const collection = await savedVerses();
  const now = new Date().toISOString();

  const filter = {
    userId,
    translationId: input.translationId,
    bookId: input.bookId,
    chapter: input.chapter,
    startVerse: input.startVerse,
    endVerse: input.endVerse,
  };

  await collection.updateOne(
    filter,
    {
      $set: { note: input.note, excerpt: input.excerpt, updatedAt: now },
      $setOnInsert: { _id: randomUUID(), createdAt: now },
    },
    { upsert: true },
  );

  const doc = await collection.findOne(filter);
  if (!doc) throw new Error('Saved verse vanished immediately after being written');
  return toSavedVerse(doc);
}

export async function updateNote(
  userId: string,
  id: string,
  note: string,
): Promise<SavedVerse | undefined> {
  const collection = await savedVerses();
  await collection.updateOne(
    { _id: id, userId },
    { $set: { note, updatedAt: new Date().toISOString() } },
  );
  const doc = await collection.findOne({ _id: id, userId });
  return doc ? toSavedVerse(doc) : undefined;
}

export async function removeSaved(userId: string, id: string): Promise<boolean> {
  const collection = await savedVerses();
  const result = await collection.deleteOne({ _id: id, userId });
  return result.deletedCount === 1;
}

function toSavedVerse(doc: SavedVerseDoc): SavedVerse {
  return {
    id: doc._id,
    bookId: doc.bookId as BookId,
    chapter: doc.chapter,
    startVerse: doc.startVerse,
    endVerse: doc.endVerse,
    translationId: doc.translationId,
    note: doc.note,
    excerpt: doc.excerpt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}
