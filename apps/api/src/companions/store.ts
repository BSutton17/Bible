import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { COMPANION_SCHEMA_VERSION, type BookId, type StoredCompanion } from '@bible/shared';

import { GENERATED_DIR } from '../config.js';

/**
 * Where generated companions live.
 *
 * This is the piece that makes the product affordable. The canon is a fixed
 * 1,189 chapters, and a companion for Genesis 1 is identical for every reader —
 * so each chapter is generated roughly once, ever, and the marginal cost of the
 * hundred-thousandth reader approaches zero. Everything reader-specific
 * (progress, which characters they have met, callbacks to what they read last
 * week) is composed on top at request time rather than baked in here.
 *
 * The interface exists because this will become a Postgres table. A filesystem
 * store is right for prompt iteration — you can read the output, diff two
 * revisions in git, and hand a bad generation to someone. It is wrong for
 * production, and swapping it should touch nothing but the wiring.
 */

export interface CompanionKey {
  bookId: BookId;
  chapter: number;
  translationId: string;
  /** Content hash of the prompt stack. Changes when any prompt text changes. */
  promptFingerprint: string;
  model: string;
}

export interface CompanionStore {
  get(key: CompanionKey): Promise<StoredCompanion | undefined>;
  put(key: CompanionKey, record: StoredCompanion): Promise<void>;
}

/** Model ids can contain characters that are awkward in paths. */
function safeSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export class FileCompanionStore implements CompanionStore {
  readonly #root: string;

  constructor(root: string = GENERATED_DIR) {
    this.#root = root;
  }

  #pathFor(key: CompanionKey): string {
    return join(
      this.#root,
      `${safeSegment(key.promptFingerprint)}--${safeSegment(key.model)}`,
      safeSegment(key.translationId),
      key.bookId,
      `${key.chapter}.json`,
    );
  }

  async get(key: CompanionKey): Promise<StoredCompanion | undefined> {
    try {
      const raw = await readFile(this.#pathFor(key), 'utf8');
      const record = JSON.parse(raw) as StoredCompanion;

      // A stored record written against an older schema may be missing fields
      // the app now renders, so treat it as a miss rather than risk a blank
      // section in the reader.
      if (record.schemaVersion !== COMPANION_SCHEMA_VERSION) return undefined;

      return record;
    } catch {
      return undefined;
    }
  }

  async put(key: CompanionKey, record: StoredCompanion): Promise<void> {
    const path = this.#pathFor(key);
    await mkdir(dirname(path), { recursive: true });

    // Regeneration keeps the previous version instead of destroying it. A good
    // companion is expensive and not reproducible — the model will not write the
    // same chapter twice — so overwriting one on a `--force` you meant to run on
    // a different chapter would lose it permanently. Disk is cheaper than that.
    try {
      const previous = await readFile(path, 'utf8');
      const archive = join(
        dirname(path),
        '_versions',
        `${key.chapter}.${Date.now()}.json`,
      );
      await mkdir(dirname(archive), { recursive: true });
      await writeFile(archive, previous, 'utf8');
    } catch {
      // Nothing there yet; first generation of this chapter.
    }

    await writeFile(path, JSON.stringify(record, null, 2), 'utf8');
  }
}
