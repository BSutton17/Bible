/**
 * Scripture ingestion.
 *
 *   npm run ingest              # all public-domain translations
 *   npm run ingest -- web       # a single translation
 *
 * Produces two artifacts:
 *
 *   1. data/bible/<translation>/<book>/<chapter>.json — normalized chapter text.
 *      Large, gitignored, fully reproducible from this script.
 *
 *   2. packages/shared/src/canon/verseCounts.generated.ts — the verse-count
 *      table, which IS committed. It is small, and the app must typecheck and
 *      run its test suite without anyone having to fetch 31,000 verses first.
 *
 * The second artifact is the important one. It is what the AI output validator
 * checks every generated verse range against, so it is derived from the very
 * text the reader will see rather than transcribed by hand.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BOOKS, type BookId } from '@bible/shared/canon/books';

import { normalizeVerses } from './normalize.js';
import { SOURCES, getSource, type TranslationSource, type UpstreamBook } from './sources.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const DATA_DIR = join(REPO_ROOT, 'data', 'bible');
const VERSE_COUNTS_FILE = join(
  REPO_ROOT,
  'packages',
  'shared',
  'src',
  'canon',
  'verseCounts.generated.ts',
);

/** Upstream is a free community service; stay well inside neighbourly limits. */
const CONCURRENCY = 4;
const MAX_ATTEMPTS = 4;

async function fetchBook(source: TranslationSource, bookNumber: number): Promise<UpstreamBook> {
  const url = source.bookUrl(bookNumber);

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return (await response.json()) as UpstreamBook;
    } catch (error) {
      if (attempt === MAX_ATTEMPTS) {
        throw new Error(`Failed to fetch ${url} after ${MAX_ATTEMPTS} attempts: ${String(error)}`);
      }
      // Exponential backoff. A transient upstream blip should not fail a run
      // that is already several thousand requests deep.
      await new Promise((r) => setTimeout(r, 2 ** attempt * 250));
    }
  }

  throw new Error('unreachable');
}

/** Runs `worker` over `items`, at most `limit` in flight at once. */
async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      const item = items[index];
      if (item === undefined) continue;
      results[index] = await worker(item, index);
    }
  });

  await Promise.all(runners);
  return results;
}

interface IngestedBook {
  bookId: BookId;
  chapterCount: number;
  verseCount: number;
  /** Verse count per chapter, index 0 = chapter 1. */
  verseCounts: number[];
}

async function ingestTranslation(source: TranslationSource): Promise<Map<BookId, number[]>> {
  console.log(`\n${source.name} (${source.id})`);
  console.log('─'.repeat(50));

  const problems: string[] = [];

  const ingested = await mapWithConcurrency(BOOKS, CONCURRENCY, async (book): Promise<IngestedBook> => {
    const upstream = await fetchBook(source, book.number);

    // Guard against upstream renumbering books out from under us. A silent
    // off-by-one here would attach Exodus text to the Genesis slug.
    if (upstream.nr !== book.number) {
      problems.push(`${book.name}: expected book number ${book.number}, upstream said ${upstream.nr}`);
    }

    const chapters = [...upstream.chapters].sort((a, b) => a.chapter - b.chapter);
    if (chapters.length !== book.chapterCount) {
      problems.push(
        `${book.name}: expected ${book.chapterCount} chapters, upstream had ${chapters.length}`,
      );
    }

    const verseCounts: number[] = [];
    let bookVerseCount = 0;

    for (const chapter of chapters) {
      const verses = normalizeVerses(chapter.verses);
      verseCounts[chapter.chapter - 1] = verses.length;
      bookVerseCount += verses.length;

      if (verses.length === 0) {
        problems.push(`${book.name} ${chapter.chapter}: no verses`);
      }

      const outPath = join(DATA_DIR, source.id, book.id, `${chapter.chapter}.json`);
      await mkdir(dirname(outPath), { recursive: true });
      await writeFile(
        outPath,
        JSON.stringify(
          {
            translationId: source.id,
            bookId: book.id,
            bookName: book.name,
            chapter: chapter.chapter,
            verseCount: verses.length,
            verses,
          },
          null,
          0,
        ),
        'utf8',
      );
    }

    process.stdout.write('.');
    return {
      bookId: book.id,
      chapterCount: chapters.length,
      verseCount: bookVerseCount,
      verseCounts,
    };
  });

  process.stdout.write('\n');

  if (problems.length > 0) {
    console.error(`\n${problems.length} problem(s) in ${source.id}:`);
    for (const problem of problems) console.error(`  ! ${problem}`);
    throw new Error(
      `Ingestion of ${source.id} found canon mismatches. ` +
        `Refusing to write a verse-count table the validator would then trust.`,
    );
  }

  const totalChapters = ingested.reduce((sum, b) => sum + b.chapterCount, 0);
  const totalVerses = ingested.reduce((sum, b) => sum + b.verseCount, 0);

  await writeFile(
    join(DATA_DIR, source.id, 'manifest.json'),
    JSON.stringify(
      {
        id: source.id,
        name: source.name,
        abbreviation: source.abbreviation,
        license: source.license,
        attribution: source.attribution,
        ingestedAt: new Date().toISOString(),
        bookCount: ingested.length,
        chapterCount: totalChapters,
        verseCount: totalVerses,
      },
      null,
      2,
    ),
    'utf8',
  );

  console.log(`  ${ingested.length} books, ${totalChapters} chapters, ${totalVerses} verses`);

  return new Map(ingested.map((b) => [b.bookId, b.verseCounts]));
}

function renderVerseCountsModule(tables: Map<string, Map<BookId, number[]>>): string {
  const lines: string[] = [
    '/* eslint-disable */',
    '// GENERATED FILE — do not edit by hand.',
    '// Produced by `npm run ingest` from the ingested Scripture text.',
    '//',
    '// Verse counts are per-translation on purpose. Translations genuinely differ',
    '// in versification (the end of 3 John and Revelation 12 are the usual',
    '// examples), and a companion generated against one translation must be',
    '// validated against that translation\'s numbering, not an approximation.',
    '',
    "import type { BookId } from './books.js';",
    '',
    'export type VerseCountTable = Readonly<Record<BookId, readonly number[]>>;',
    '',
    'export const VERSE_COUNTS: Readonly<Record<string, VerseCountTable>> = {',
  ];

  for (const [translationId, table] of tables) {
    lines.push(`  ${JSON.stringify(translationId)}: {`);
    for (const book of BOOKS) {
      const counts = table.get(book.id) ?? [];
      lines.push(`    ${JSON.stringify(book.id)}: [${counts.join(', ')}],`);
    }
    lines.push('  },');
  }

  lines.push('};', '');
  return lines.join('\n');
}

async function main(): Promise<void> {
  const requested = process.argv.slice(2);
  const sources =
    requested.length > 0
      ? requested.map((id) => {
          const source = getSource(id);
          if (!source) throw new Error(`Unknown translation "${id}"`);
          return source;
        })
      : SOURCES;

  const tables = new Map<string, Map<BookId, number[]>>();

  for (const source of sources) {
    tables.set(source.id, await ingestTranslation(source));
  }

  // A partial run must not clobber the committed table with a table missing
  // translations, so merge onto whatever is already generated.
  if (requested.length > 0) {
    try {
      const existing = (await import(`file://${VERSE_COUNTS_FILE}`)) as {
        VERSE_COUNTS: Record<string, Record<string, number[]>>;
      };
      for (const [id, table] of Object.entries(existing.VERSE_COUNTS)) {
        if (tables.has(id)) continue;
        tables.set(id, new Map(Object.entries(table) as [BookId, number[]][]));
      }
    } catch {
      // No previous table; first run.
    }
  }

  const ordered = new Map([...tables].sort((a, b) => a[0].localeCompare(b[0])));
  await writeFile(VERSE_COUNTS_FILE, renderVerseCountsModule(ordered), 'utf8');

  console.log(`\nWrote ${VERSE_COUNTS_FILE}`);
  console.log('Done.\n');
}

main().catch((error: unknown) => {
  console.error(`\nIngestion failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
