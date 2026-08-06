import { describe, expect, it } from 'vitest';

import { BOOKS, TOTAL_CHAPTERS, getBook, getBookByNumber } from './books.js';
import { VERSE_COUNTS, getVerseCount } from './verseCounts.js';

describe('canon metadata', () => {
  it('contains the 66-book Protestant canon in order', () => {
    expect(BOOKS).toHaveLength(66);
    expect(BOOKS.map((b) => b.number)).toEqual(Array.from({ length: 66 }, (_, i) => i + 1));
    expect(BOOKS[0]?.id).toBe('genesis');
    expect(BOOKS[65]?.id).toBe('revelation');
  });

  it('totals 1,189 chapters', () => {
    expect(TOTAL_CHAPTERS).toBe(1189);
  });

  it('has unique ids and no duplicate aliases across books', () => {
    const ids = new Set(BOOKS.map((b) => b.id));
    expect(ids.size).toBe(66);

    const seen = new Map<string, string>();
    for (const book of BOOKS) {
      for (const alias of book.aliases) {
        const owner = seen.get(alias);
        expect(owner, `alias "${alias}" is claimed by both ${owner} and ${book.id}`).toBeUndefined();
        seen.set(alias, book.id);
      }
    }
  });

  it('resolves books by id and number', () => {
    expect(getBook('john')?.name).toBe('John');
    expect(getBookByNumber(1)?.id).toBe('genesis');
    expect(getBook('nope')).toBeUndefined();
  });
});

describe('derived verse counts', () => {
  it('covers every chapter of every book for each translation', () => {
    for (const translationId of Object.keys(VERSE_COUNTS)) {
      for (const book of BOOKS) {
        const counts = VERSE_COUNTS[translationId]?.[book.id];
        expect(counts, `${translationId}/${book.id} missing`).toBeDefined();
        expect(counts, `${translationId}/${book.id} chapter count`).toHaveLength(book.chapterCount);
        for (const [index, count] of (counts ?? []).entries()) {
          expect(count, `${translationId} ${book.id} ${index + 1}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('matches known verse counts', () => {
    expect(getVerseCount('psalms', 119)).toBe(176);
    expect(getVerseCount('genesis', 1)).toBe(31);
    expect(getVerseCount('john', 3)).toBe(36);
    expect(getVerseCount('revelation', 22)).toBe(21);
  });

  it('totals 31,102 verses for the KJV', () => {
    const total = BOOKS.reduce(
      (sum, book) => sum + (VERSE_COUNTS['kjv']?.[book.id] ?? []).reduce((a, b) => a + b, 0),
      0,
    );
    expect(total).toBe(31_102);
  });

  it('returns undefined outside the canon rather than throwing', () => {
    expect(getVerseCount('genesis', 51)).toBeUndefined();
    expect(getVerseCount('genesis', 0)).toBeUndefined();
  });
});
