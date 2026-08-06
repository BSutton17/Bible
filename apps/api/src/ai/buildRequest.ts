import { BOOKS, getBook, type BookId, type Chapter } from '@bible/shared';

import { toNumberedText } from '../scripture/chapterRepository.js';
import { getPromptVersion, type PromptVersion } from './prompts/registry.js';

/**
 * Assembles the request sent to the model.
 *
 * The three prompt roles map onto the three kinds of instruction we have:
 *
 *   system    — who the companion is (voice, commitments, audience)
 *   developer — how it works (workflow, pacing, humor, debate handling) plus
 *               the machine output contract
 *   user      — this specific chapter, its text, and what the reader has
 *               already seen
 *
 * Keeping them separate is not cosmetic. The system and developer content is
 * byte-identical across all 1,189 chapters, which makes it the natural prefix
 * for prompt caching; only the user message varies.
 */

/**
 * What the reader has already encountered.
 *
 * This is how the "Memory" and "do not re-explain the same location" rules are
 * actually enforced. Note that it is strictly backward-looking — it carries only
 * chapters already read — because the prompt forbids future spoilers and a
 * reader who starts in John must not be told that Jerusalem needs no
 * introduction because Genesis covered it.
 */
export interface MemoryContext {
  /** Recently read chapters, oldest first. */
  priorChapters: readonly { reference: string; title: string; oneLine: string }[];
  /** Figures already introduced, so they are not introduced twice. */
  knownCharacters: readonly string[];
  /** Places already explained. */
  knownLocations: readonly string[];
}

export const EMPTY_MEMORY: MemoryContext = {
  priorChapters: [],
  knownCharacters: [],
  knownLocations: [],
};

export interface BuildRequestOptions {
  bookId: BookId;
  chapter: number;
  chapterText: Chapter;
  memory?: MemoryContext;
  promptVersionLabel?: string;
}

export interface BuiltRequest {
  systemPrompt: string;
  developerPrompt: string;
  userPrompt: string;
  promptVersion: PromptVersion;
}

function formatMemory(memory: MemoryContext): string {
  const parts: string[] = [];

  if (memory.priorChapters.length > 0) {
    const recent = memory.priorChapters
      .slice(-12)
      .map((entry) => `  - ${entry.reference} — ${entry.title}: ${entry.oneLine}`)
      .join('\n');
    parts.push(
      'CHAPTERS THIS READER HAS ALREADY READ (most recent last)\n' +
        `${recent}\n\n` +
        'Refer back to these naturally when it genuinely helps — "Remember when...",\n' +
        '"This is the promise from...". Do not force a callback into every chapter.',
    );
  } else {
    parts.push(
      'This is the first chapter this reader has read. Assume no prior context,\n' +
        'and do not refer back to earlier chapters as though they were shared\n' +
        'ground.',
    );
  }

  if (memory.knownCharacters.length > 0) {
    parts.push(
      'ALREADY INTRODUCED — do not introduce again:\n' +
        `  ${memory.knownCharacters.join(', ')}\n` +
        'You may still mention them freely; just skip the introduction.',
    );
  }

  if (memory.knownLocations.length > 0) {
    parts.push(`PLACES ALREADY EXPLAINED — do not explain again:\n  ${memory.knownLocations.join(', ')}`);
  }

  return parts.join('\n\n');
}

/**
 * Tells the model what the recap should look back at.
 *
 * Deliberately based on *canonical* order rather than this reader's history. A
 * companion is generated once and served to everyone, so a recap tied to one
 * person's path would be wrong for the next. The app decides whether to show it.
 */
function formatRecapGuidance(bookId: BookId, chapter: number): string {
  const previous = previousChapter(bookId, chapter);

  if (!previous) {
    return (
      'RECAP: set recap to null. This is the opening chapter of the Bible and ' +
      'has nothing before it to look back on.'
    );
  }

  return (
    `RECAP: the chapter before this one, in canonical order, is ${previous.name}.\n` +
    'Open with one or two sentences catching the reader up on it. Write as though ' +
    'they read it — the application hides this for anyone who did not.\n' +
    'Set recap to null only if a story runs straight through the chapter break and ' +
    'a recap would interrupt it.'
  );
}

export function buildRequest(options: BuildRequestOptions): BuiltRequest {
  const { bookId, chapter, chapterText } = options;
  const memory = options.memory ?? EMPTY_MEMORY;
  const promptVersion = getPromptVersion(options.promptVersionLabel);

  const book = getBook(bookId);
  if (!book) throw new Error(`Unknown book "${bookId}"`);

  const userPrompt = [
    `CHAPTER TO WRITE: ${book.name} ${chapter}`,
    '',
    `Book:        ${book.name} (${book.testament === 'old' ? 'Old' : 'New'} Testament, ` +
      `book ${book.number} of 66)`,
    `Genre:       ${book.genre}`,
    `Chapter:     ${chapter} of ${book.chapterCount}`,
    // Stated plainly and separately because it is the single number the
    // sections must add up to, and the most common failure is ending short.
    `Verse count: ${chapterText.verseCount}`,
    `Translation: ${chapterText.translationId}`,
    '',
    'Your final section must end at verse ' +
      `${chapterText.verseCount}, and your first must start at verse 1.`,
    '',
    formatRecapGuidance(bookId, chapter),
    '',
    formatMemory(memory),
    '',
    '=========================================================',
    `SCRIPTURE — ${book.name} ${chapter}`,
    '=========================================================',
    '',
    toNumberedText(chapterText),
  ].join('\n');

  return {
    systemPrompt: promptVersion.systemPrompt,
    // Workflow, voice, worked examples, and machine format all describe *how to
    // work*, so they share the developer role. Keeping them in one contiguous
    // block also keeps the cacheable prefix intact — it is byte-identical across
    // all 1,189 chapters, and only the user message varies.
    //
    // Order matters: rules before demonstrations, and the machine contract last
    // so its hard constraints are the final thing read before the chapter.
    developerPrompt: [
      promptVersion.developerPrompt,
      promptVersion.styleGuide,
      promptVersion.exemplars,
      promptVersion.outputContract,
    ].join('\n\n'),
    userPrompt,
    promptVersion,
  };
}

/**
 * The chapter immediately before this one in canonical order, used to tell the
 * model what a recap should look back at. Returns undefined for Genesis 1,
 * which has nothing behind it.
 */
export function previousChapter(
  bookId: BookId,
  chapter: number,
): { bookId: BookId; chapter: number; name: string } | undefined {
  const book = getBook(bookId);
  if (!book) return undefined;

  if (chapter > 1) {
    return { bookId, chapter: chapter - 1, name: `${book.name} ${chapter - 1}` };
  }

  const previousBook = BOOKS.find((candidate) => candidate.number === book.number - 1);
  if (!previousBook) return undefined;

  return {
    bookId: previousBook.id,
    chapter: previousBook.chapterCount,
    name: `${previousBook.name} ${previousBook.chapterCount}`,
  };
}
