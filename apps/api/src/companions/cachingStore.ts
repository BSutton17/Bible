import type { StoredCompanion } from '@bible/shared';

import type { CompanionKey, CompanionStore } from './store.js';

/**
 * An in-memory layer in front of any CompanionStore.
 *
 * A reader moving through a chapter hits the same companion repeatedly — the
 * reader pane, a verse popover, a jump back from a cross reference — and going
 * to disk (later, to a database over the network) for each of those is waste.
 * Once a chapter is loaded it stays resident.
 *
 * This is deliberately a decorator rather than logic inside FileCompanionStore.
 * The same wrapper will front the Mongo-backed store without modification, and
 * it keeps the "where do bytes live" concern separate from the "what have we
 * seen recently" concern.
 *
 * Companions are immutable for a given key, so there is no staleness problem:
 * changing a prompt changes the fingerprint, which changes the key. A cached
 * entry can never be the wrong answer for the key that fetched it.
 */

/**
 * Roughly 8 KB of JSON per companion, so 400 entries is a few megabytes — small
 * next to a Node process, and larger than any single reading session.
 */
const DEFAULT_MAX_ENTRIES = 400;

export class CachingCompanionStore implements CompanionStore {
  readonly #inner: CompanionStore;
  readonly #maxEntries: number;
  /** Insertion-ordered, so the oldest key is always first. */
  readonly #entries = new Map<string, StoredCompanion>();

  /** Counters worth watching: a low hit rate means the cache is mis-sized. */
  #hits = 0;
  #misses = 0;

  constructor(inner: CompanionStore, maxEntries: number = DEFAULT_MAX_ENTRIES) {
    this.#inner = inner;
    this.#maxEntries = maxEntries;
  }

  static keyOf(key: CompanionKey): string {
    return [
      key.promptFingerprint,
      key.model,
      key.translationId,
      key.bookId,
      key.chapter,
    ].join('/');
  }

  async get(key: CompanionKey): Promise<StoredCompanion | undefined> {
    const cacheKey = CachingCompanionStore.keyOf(key);

    const cached = this.#entries.get(cacheKey);
    if (cached) {
      // Re-insert to move this entry to the most-recently-used end.
      this.#entries.delete(cacheKey);
      this.#entries.set(cacheKey, cached);
      this.#hits += 1;
      return cached;
    }

    this.#misses += 1;
    const record = await this.#inner.get(key);
    if (record) this.#remember(cacheKey, record);
    return record;
  }

  async put(key: CompanionKey, record: StoredCompanion): Promise<void> {
    await this.#inner.put(key, record);
    this.#remember(CachingCompanionStore.keyOf(key), record);
  }

  #remember(cacheKey: string, record: StoredCompanion): void {
    this.#entries.delete(cacheKey);
    this.#entries.set(cacheKey, record);

    while (this.#entries.size > this.#maxEntries) {
      const oldest = this.#entries.keys().next();
      if (oldest.done === true) break;
      this.#entries.delete(oldest.value);
    }
  }

  /** Drops a single entry, so a regenerated chapter is picked up immediately. */
  invalidate(key: CompanionKey): void {
    this.#entries.delete(CachingCompanionStore.keyOf(key));
  }

  clear(): void {
    this.#entries.clear();
  }

  get stats(): { size: number; hits: number; misses: number; hitRate: number } {
    const total = this.#hits + this.#misses;
    return {
      size: this.#entries.size,
      hits: this.#hits,
      misses: this.#misses,
      hitRate: total === 0 ? 0 : this.#hits / total,
    };
  }
}
