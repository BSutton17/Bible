import { describe, expect, it } from 'vitest';

import { formatReference, formatVerseRange, isResolvable, parseReference } from './index.js';

describe('parseReference', () => {
  it('parses the shapes readers actually type', () => {
    expect(parseReference('John 3:16')).toEqual({ bookId: 'john', chapter: 3, startVerse: 16 });
    expect(parseReference('john 3')).toEqual({ bookId: 'john', chapter: 3 });
    expect(parseReference('Jn 3:16-18')).toEqual({
      bookId: 'john',
      chapter: 3,
      startVerse: 16,
      endVerse: 18,
    });
    expect(parseReference('  GENESIS  1 : 1  ')).toEqual({
      bookId: 'genesis',
      chapter: 1,
      startVerse: 1,
    });
    expect(parseReference('Ps. 23')).toEqual({ bookId: 'psalms', chapter: 23 });
  });

  it('handles numbered books written every common way', () => {
    const expected = { bookId: '1-corinthians', chapter: 13 };
    expect(parseReference('1 Corinthians 13')).toEqual(expected);
    expect(parseReference('1cor 13')).toEqual(expected);
    expect(parseReference('1 Cor 13')).toEqual(expected);
    expect(parseReference('I Corinthians 13')).toEqual(expected);
    expect(parseReference('first corinthians 13')).toEqual(expected);
    expect(parseReference('2 Kings 5')).toEqual({ bookId: '2-kings', chapter: 5 });
    expect(parseReference('III John 1')).toEqual({ bookId: '3-john', chapter: 1 });
  });

  it('accepts alternate names readers know books by', () => {
    expect(parseReference('Song of Songs 2')).toEqual({ bookId: 'song-of-solomon', chapter: 2 });
    expect(parseReference('Revelations 1')).toEqual({ bookId: 'revelation', chapter: 1 });
  });

  it('treats a bare book name as chapter 1', () => {
    expect(parseReference('Jude')).toEqual({ bookId: 'jude', chapter: 1 });
    expect(parseReference('Philemon')).toEqual({ bookId: 'philemon', chapter: 1 });
  });

  it('accepts a dot as the chapter/verse separator', () => {
    expect(parseReference('John 3.16')).toEqual({ bookId: 'john', chapter: 3, startVerse: 16 });
  });

  it('rejects chapters the book does not have', () => {
    expect(parseReference('Genesis 51')).toBeUndefined();
    expect(parseReference('Jude 2')).toBeUndefined();
  });

  it('returns undefined for unparseable input instead of throwing', () => {
    expect(parseReference('')).toBeUndefined();
    expect(parseReference('Hobbits 3:16')).toBeUndefined();
    expect(parseReference('12345')).toBeUndefined();
  });
});

describe('isResolvable', () => {
  it('accepts verses that exist and rejects those that do not', () => {
    expect(isResolvable({ bookId: 'john', chapter: 3, startVerse: 36 })).toBe(true);
    expect(isResolvable({ bookId: 'john', chapter: 3, startVerse: 37 })).toBe(false);
    expect(isResolvable({ bookId: 'psalms', chapter: 119, endVerse: 176, startVerse: 1 })).toBe(true);
    expect(isResolvable({ bookId: 'psalms', chapter: 117, startVerse: 1, endVerse: 9 })).toBe(false);
  });
});

describe('formatting', () => {
  it('renders references with an en dash for ranges', () => {
    expect(formatReference({ bookId: 'john', chapter: 3, startVerse: 16 })).toBe('John 3:16');
    expect(formatReference({ bookId: 'john', chapter: 3 })).toBe('John 3');
    expect(
      formatReference({ bookId: '1-corinthians', chapter: 13, startVerse: 4, endVerse: 8 }),
    ).toBe('1 Corinthians 13:4–8');
  });

  it('collapses single-verse ranges in section labels', () => {
    expect(formatVerseRange(1, 4)).toBe('1–4');
    expect(formatVerseRange(7, 7)).toBe('7');
  });

  it('round-trips parse and format', () => {
    for (const input of ['John 3:16', '1 Corinthians 13:4–8', 'Genesis 1', 'Psalms 23:1']) {
      const parsed = parseReference(input);
      expect(parsed, input).toBeDefined();
      expect(formatReference(parsed!)).toBe(input);
    }
  });
});
