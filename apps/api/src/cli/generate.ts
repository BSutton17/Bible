/**
 * Generate a chapter companion from the command line.
 *
 *   npm run generate -- "John 3"
 *   npm run generate -- "Genesis 5" --force
 *   npm run generate -- "Numbers 7" --translation kjv
 *   npm run generate -- "Judges 19" --json > out.json
 *
 * This exists to make prompt iteration fast and legible. Editing a prompt and
 * seeing the result rendered the way a reader would meet it — sections in order,
 * verse ranges attached, debate notes visible — is the difference between
 * tuning a prompt and guessing at one.
 *
 * The `--compare` flag renders two prompt versions of the same chapter side by
 * side, which is the only honest way to tell whether a prompt edit helped.
 */

import { formatVerseRange, parseReference, type BookId } from '@bible/shared';

import { CompanionService } from '../ai/generateCompanion.js';
import { CompanionGenerationError } from '../ai/generateCompanion.js';
import { ACTIVE_PROMPT_VERSION } from '../ai/prompts/registry.js';
import { closeMongo } from '../db/mongo.js';
import type { InlineQuote, StoredCompanion } from '@bible/shared';

const COLORS = {
  reset: '\u001b[0m',
  dim: '\u001b[2m',
  bold: '\u001b[1m',
  underline: '\u001b[4m',
  cyan: '\u001b[36m',
  yellow: '\u001b[33m',
  green: '\u001b[32m',
  red: '\u001b[31m',
  magenta: '\u001b[35m',
};

const useColor = process.stdout.isTTY === true;
const paint = (color: keyof typeof COLORS, text: string): string =>
  useColor ? `${COLORS[color]}${text}${COLORS.reset}` : text;

/**
 * Marks quoted Scripture inside a section body.
 *
 * Stands in for what the web reader will do — locate each quote's exact
 * substring and wrap it. Doing it here means a quote the renderer cannot find
 * shows up while iterating on prompts, rather than after the reader ships.
 */
function markQuotes(body: string, quotes: readonly InlineQuote[]): string {
  let marked = body;
  for (const quote of quotes) {
    marked = marked.replace(quote.text, paint('underline', quote.text));
  }
  return marked;
}

/** Wraps prose to a readable measure instead of the terminal's full width. */
function wrap(text: string, width = 78, indent = '  '): string {
  return text
    .split('\n')
    .map((paragraph) => {
      if (paragraph.trim() === '') return '';
      const words = paragraph.split(/\s+/);
      const lines: string[] = [];
      let line = '';
      for (const word of words) {
        if (line.length + word.length + 1 > width) {
          lines.push(line);
          line = word;
        } else {
          line = line === '' ? word : `${line} ${word}`;
        }
      }
      if (line !== '') lines.push(line);
      return lines.map((l) => indent + l).join('\n');
    })
    .join('\n');
}

function render(record: StoredCompanion): void {
  const { companion } = record;
  const rule = '─'.repeat(80);

  console.log(`\n${rule}`);
  console.log(paint('bold', companion.title));
  console.log(
    paint('dim', `${record.bookId} ${record.chapter} · ${record.translationId} · ${record.model} · prompt ${record.promptVersion}`),
  );
  console.log(rule);

  if (companion.recap) {
    console.log(`\n${paint('cyan', 'PREVIOUSLY')}`);
    console.log(wrap(companion.recap));
  }

  console.log(`\n${paint('cyan', 'HOOK')}`);
  console.log(wrap(companion.hook));
  console.log(`\n${paint('cyan', 'OVERVIEW')}`);
  console.log(wrap(companion.overview));

  if (companion.sensitiveContent.present && companion.sensitiveContent.note) {
    console.log(`\n${paint('yellow', 'HEADS-UP')}`);
    console.log(wrap(companion.sensitiveContent.note));
  }

  console.log(`\n${paint('cyan', 'SECTIONS')}`);
  for (const section of companion.sections) {
    const range = formatVerseRange(section.startVerse, section.endVerse);
    console.log(
      `\n  ${paint('bold', paint('magenta', range))}  ${paint('bold', section.heading)} ` +
        paint('dim', `[${section.pace}]`),
    );
    // Wrap first, then mark: the escape codes would otherwise be counted as
    // visible width and wreck the measure.
    console.log(markQuotes(wrap(section.body, 76, '    '), section.quotes));
  }

  const list = <T,>(label: string, items: readonly T[], format: (item: T) => string): void => {
    if (items.length === 0) return;
    console.log(`\n${paint('cyan', label)}`);
    for (const item of items) console.log(wrap(format(item), 76, '  '));
  };

  list('WHO YOU ARE MEETING', companion.characterIntros, (intro) =>
    `${intro.name} (v${intro.anchorVerse}) — ${intro.role}\n${intro.body}`,
  );
  list('WHERE THIS HAPPENS', companion.locationIntros, (intro) =>
    `${intro.name} (v${intro.anchorVerse}) — ${intro.modernLocation}\n${intro.body}`,
  );
  list('WHAT THIS IS', companion.objectIntros, (intro) =>
    `${intro.name} (v${intro.anchorVerse}) [${intro.kind}]\n${intro.body}\n${intro.whyItMatters}`,
  );
  list('VERSES WORTH SITTING WITH', companion.keyVerses, (verse) =>
    `${formatVerseRange(verse.startVerse, verse.endVerse)} "${verse.quote}"\n${verse.whyItMatters}`,
  );
  list('WHERE SCHOLARS DIFFER', companion.debateNotes, (note) => {
    const views = note.viewpoints.map((v) => `    • ${v.label}: ${v.summary}`).join('\n');
    return `[${note.level}] ${note.topic} (v${note.anchorVerse})\n${note.explanation}${
      views ? `\n${views}` : ''
    }`;
  });
  list('CONNECTIONS', companion.crossReferences, (reference) =>
    `${reference.bookId} ${reference.chapter}:${formatVerseRange(reference.startVerse, reference.endVerse)} ` +
      `(${reference.relationship}) — ${reference.note}`,
  );
  list('TIMELINE CANDIDATES', companion.timelineCandidates, (candidate) =>
    `${candidate.title} [${candidate.category}]${
      candidate.approximateDate ? ` · ${candidate.approximateDate}` : ''
    }\n${candidate.significance}`,
  );

  console.log(`\n${paint('cyan', 'CLOSING')}`);
  console.log(wrap(companion.closing));
  console.log(`\n${rule}\n`);
}

interface Args {
  reference: string;
  force: boolean;
  json: boolean;
  translation: string | undefined;
  promptVersion: string | undefined;
  model: string | undefined;
}

function parseArgs(argv: readonly string[]): Args {
  const positional: string[] = [];
  let force = false;
  let json = false;
  let translation: string | undefined;
  let promptVersion: string | undefined;
  let model: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined) continue;

    if (arg === '--force' || arg === '-f') force = true;
    else if (arg === '--json') json = true;
    else if (arg === '--translation' || arg === '-t') translation = argv[++i];
    else if (arg === '--prompt' || arg === '-p') promptVersion = argv[++i];
    else if (arg === '--model' || arg === '-m') model = argv[++i];
    else if (arg.startsWith('--translation=')) translation = arg.slice('--translation='.length);
    else if (arg.startsWith('--prompt=')) promptVersion = arg.slice('--prompt='.length);
    else if (arg.startsWith('--model=')) model = arg.slice('--model='.length);
    else if (!arg.startsWith('-')) positional.push(arg);
  }

  return { reference: positional.join(' '), force, json, translation, promptVersion, model };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  // Set before anything reads configuration. The model is part of the cache
  // key, so two models produce two stored companions rather than overwriting
  // each other — which is what makes an A/B comparison possible at all.
  if (args.model) process.env['OPENAI_MODEL'] = args.model;

  if (args.reference.trim() === '') {
    console.error('Usage: npm run generate -- "John 3" [--force] [--json] [--translation kjv]');
    process.exitCode = 1;
    return;
  }

  const reference = parseReference(args.reference);
  if (!reference) {
    console.error(`Could not understand the reference "${args.reference}".`);
    process.exitCode = 1;
    return;
  }

  const service = new CompanionService();

  if (!args.json) {
    console.log(
      paint('dim', `Generating ${reference.bookId} ${reference.chapter} ` +
        `(prompt ${args.promptVersion ?? ACTIVE_PROMPT_VERSION})...`),
    );
  }

  const result = await service.generate({
    bookId: reference.bookId as BookId,
    chapter: reference.chapter,
    force: args.force,
    ...(args.translation ? { translationId: args.translation } : {}),
    ...(args.promptVersion ? { promptVersionLabel: args.promptVersion } : {}),
  });

  if (args.json) {
    console.log(JSON.stringify(result.record, null, 2));
    return;
  }

  render(result.record);

  const seconds = (result.durationMs / 1000).toFixed(1);
  if (result.fromCache) {
    console.log(paint('green', `Served from cache in ${seconds}s (no tokens spent).`));
    console.log(paint('dim', 'Pass --force to regenerate.'));
  } else {
    const { usage } = result;
    console.log(
      paint(
        'green',
        `Generated in ${seconds}s · ${usage.inputTokens} in / ${usage.outputTokens} out ` +
          `(${usage.cachedInputTokens} cached) · ${result.repairAttempts} repair(s).`,
      ),
    );
  }

  for (const warning of result.warnings) {
    console.log(paint('yellow', `  warning ${warning.code} at ${warning.path}: ${warning.message}`));
  }
}

main()
  .catch((error: unknown) => {
  if (error instanceof CompanionGenerationError) {
    console.error(paint('red', `\n${error.message}\n`));
    for (const issue of error.issues) {
      console.error(paint('red', `  ${issue.code} at ${issue.path}`));
      console.error(`    ${issue.message}`);
    }
  } else {
    console.error(paint('red', `\n${error instanceof Error ? error.message : String(error)}`));
  }
  process.exitCode = 1;
  })
  // An open Atlas connection pool keeps the event loop alive, so without this
  // the command finishes its work and then appears to hang forever.
  .finally(() => closeMongo());
