/**
 * Where public-domain Scripture text comes from.
 *
 * Every translation we ship is fetched through one of these descriptors and
 * flattened into the same normalized shape, so the reader and the AI pipeline
 * never learn anything about a specific upstream API. Adding a licensed
 * translation later means adding a descriptor here plus a fetcher — not
 * touching anything downstream.
 */

export interface TranslationSource {
  /** Stable slug used in storage paths, cache keys, and the UI. */
  id: string;
  /** Full name shown to readers. */
  name: string;
  /** Short label for dense UI, e.g. a translation switcher. */
  abbreviation: string;
  /** Copyright status. Only 'public-domain' may be bundled and cached freely. */
  license: 'public-domain' | 'licensed';
  /** Attribution line rendered in the app. */
  attribution: string;
  /** Builds the upstream URL for a canonical book number (1–66). */
  bookUrl: (bookNumber: number) => string;
}

export const SOURCES: readonly TranslationSource[] = [
  {
    id: 'web',
    name: 'World English Bible',
    abbreviation: 'WEB',
    license: 'public-domain',
    attribution:
      'World English Bible (WEB). Public domain. A modern-English revision of the ' +
      'American Standard Version.',
    bookUrl: (n) => `https://api.getbible.net/v2/web/${n}.json`,
  },
  {
    id: 'kjv',
    name: 'King James Version',
    abbreviation: 'KJV',
    license: 'public-domain',
    attribution: 'King James Version (KJV), 1769 Blayney edition. Public domain.',
    bookUrl: (n) => `https://api.getbible.net/v2/kjv/${n}.json`,
  },
];

export function getSource(id: string): TranslationSource | undefined {
  return SOURCES.find((source) => source.id === id);
}

/** Shape returned by api.getbible.net v2 for a single book. */
export interface UpstreamBook {
  translation: string;
  abbreviation: string;
  nr: number;
  name: string;
  chapters: {
    chapter: number;
    name: string;
    verses: { chapter: number; verse: number; name: string; text: string }[];
  }[];
}
