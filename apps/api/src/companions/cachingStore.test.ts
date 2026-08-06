import type { StoredCompanion } from '@bible/shared';
import { describe, expect, it } from 'vitest';

import { CachingCompanionStore } from './cachingStore.js';
import type { CompanionKey, CompanionStore } from './store.js';

/** Records how often the layer underneath is actually reached. */
class CountingStore implements CompanionStore {
  readonly records = new Map<string, StoredCompanion>();
  gets = 0;
  puts = 0;

  get(key: CompanionKey): Promise<StoredCompanion | undefined> {
    this.gets += 1;
    return Promise.resolve(this.records.get(CachingCompanionStore.keyOf(key)));
  }

  put(key: CompanionKey, record: StoredCompanion): Promise<void> {
    this.puts += 1;
    this.records.set(CachingCompanionStore.keyOf(key), record);
    return Promise.resolve();
  }
}

function keyFor(chapter: number): CompanionKey {
  return {
    bookId: 'genesis',
    chapter,
    translationId: 'web',
    promptFingerprint: 'abc123',
    model: 'test-model',
  };
}

function recordFor(chapter: number): StoredCompanion {
  return {
    bookId: 'genesis',
    chapter,
    translationId: 'web',
    promptVersion: 'v1',
    schemaVersion: 3,
    model: 'test-model',
    generatedAt: new Date().toISOString(),
    companion: {
      title: `Chapter ${chapter}`,
      hook: 'A hook.',
      recap: null,
      overview: 'An overview.',
      sections: [],
      characterIntros: [],
      locationIntros: [],
      objectIntros: [],
      keyVerses: [],
      debateNotes: [],
      crossReferences: [],
      timelineCandidates: [],
      sensitiveContent: { present: false, note: null },
      closing: 'A closing.',
    },
  };
}

describe('CachingCompanionStore', () => {
  it('reads through once, then serves from memory', async () => {
    const inner = new CountingStore();
    await inner.put(keyFor(1), recordFor(1));
    inner.gets = 0;

    const cache = new CachingCompanionStore(inner);

    const first = await cache.get(keyFor(1));
    const second = await cache.get(keyFor(1));
    const third = await cache.get(keyFor(1));

    expect(first?.chapter).toBe(1);
    expect(second).toBe(first); // same object, not a re-parse
    expect(third).toBe(first);
    expect(inner.gets).toBe(1);
    expect(cache.stats).toMatchObject({ hits: 2, misses: 1 });
  });

  it('serves a freshly generated companion from memory without a read', async () => {
    const inner = new CountingStore();
    const cache = new CachingCompanionStore(inner);

    await cache.put(keyFor(3), recordFor(3));
    const read = await cache.get(keyFor(3));

    expect(read?.chapter).toBe(3);
    expect(inner.gets).toBe(0); // the write populated the cache
    expect(inner.puts).toBe(1);
  });

  it('does not cache a miss, so a later generation is picked up', async () => {
    const inner = new CountingStore();
    const cache = new CachingCompanionStore(inner);

    expect(await cache.get(keyFor(9))).toBeUndefined();
    await inner.put(keyFor(9), recordFor(9));

    expect((await cache.get(keyFor(9)))?.chapter).toBe(9);
  });

  it('keys on the full identity, so a prompt change is a different entry', async () => {
    const inner = new CountingStore();
    const cache = new CachingCompanionStore(inner);

    await cache.put(keyFor(1), recordFor(1));
    const other = await cache.get({ ...keyFor(1), promptFingerprint: 'different' });

    expect(other).toBeUndefined();
  });

  it('evicts the least recently used entry when full', async () => {
    const inner = new CountingStore();
    const cache = new CachingCompanionStore(inner, 2);

    await cache.put(keyFor(1), recordFor(1));
    await cache.put(keyFor(2), recordFor(2));
    await cache.get(keyFor(1)); // chapter 1 is now the most recently used
    await cache.put(keyFor(3), recordFor(3)); // should evict chapter 2

    inner.gets = 0;
    await cache.get(keyFor(1));
    expect(inner.gets, 'chapter 1 should still be resident').toBe(0);

    await cache.get(keyFor(2));
    expect(inner.gets, 'chapter 2 should have been evicted').toBe(1);
  });

  it('can invalidate a single entry', async () => {
    const inner = new CountingStore();
    const cache = new CachingCompanionStore(inner);

    await cache.put(keyFor(1), recordFor(1));
    cache.invalidate(keyFor(1));

    inner.gets = 0;
    await cache.get(keyFor(1));
    expect(inner.gets).toBe(1);
  });
});
