import { getBook, type BookId } from '../canon/books.js';
import { DEFAULT_TRANSLATION_ID, getVerseCount } from '../canon/verseCounts.js';
import type { ChapterCompanion } from './chapterCompanion.js';

/**
 * Semantic validation of a generated companion.
 *
 * This is the most important safety net in the product. Every section carries a
 * verse range that the reader can tap, and a wrong range sends someone to the
 * wrong Scripture — which is a trust failure, not a cosmetic bug. Language
 * models are very good at prose and reliably careless with arithmetic, so we
 * never take a range on faith.
 *
 * Errors block publication and are fed back to the model as repair
 * instructions. Warnings are logged and shipped, because a slightly long
 * character introduction is not worth a second API call.
 */

export type IssueSeverity = 'error' | 'warning';

export interface ValidationIssue {
  severity: IssueSeverity;
  /** Stable machine code, for metrics on which failures are most common. */
  code: string;
  /** Location within the payload, e.g. `sections[3].endVerse`. */
  path: string;
  /**
   * Written to be read by both a developer and the model during repair, so it
   * states the problem *and* what correct output looks like.
   */
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  issues: ValidationIssue[];
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
}

export interface ValidationContext {
  bookId: BookId;
  chapter: number;
  translationId?: string;
}

/** Per the developer prompt: character introductions stay under ~150 words. */
const CHARACTER_INTRO_WORD_LIMIT = 150;
/** Quoting more than this starts to substitute for Scripture instead of pointing at it. */
const KEY_VERSE_QUOTE_WORD_LIMIT = 60;
/** A section this short is almost always a dropped generation, not a real beat. */
const MIN_SECTION_BODY_WORDS = 15;

/**
 * Constructions that reliably make a retelling sound like a commentary. Kept in
 * lockstep with the banned list in the output contract — the prompt tells the
 * model not to use them, and this measures whether it listened.
 */
const STIFF_CONSTRUCTIONS: readonly RegExp[] = [
  /\bthis (?:demonstrates|illustrates|emphasi[sz]es|reflects|serves to|shows us)\b/i,
  /\bit is worth noting\b/i,
  /\bthe (?:text|passage|author|chapter|narrative) (?:presents|describes|shows|tells us|is showing)\b/i,
  /\bthe point is\b/i,
  /\bwe see here\b/i,
  /\bit should be remembered\b/i,
];

const HTML_TAG = /<\/?[a-z][^>]*>/i;
const MARKDOWN_LINK = /\[[^\]]*\]\([^)]*\)/;
const BARE_URL = /\b(?:https?:\/\/|www\.)\S+/i;

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed.length === 0 ? 0 : trimmed.split(/\s+/).length;
}

/** Keeps error messages readable when they have to embed a long quotation. */
function truncate(text: string, limit = 60): string {
  return text.length <= limit ? text : `${text.slice(0, limit)}…`;
}

/**
 * Walks every string in the payload so markup checks cannot be defeated by the
 * model putting a link somewhere we forgot to check individually.
 */
function* walkStrings(value: unknown, path: string): Generator<[string, string]> {
  if (typeof value === 'string') {
    yield [path, value];
  } else if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) yield* walkStrings(item, `${path}[${index}]`);
  } else if (value !== null && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      yield* walkStrings(item, path === '' ? key : `${path}.${key}`);
    }
  }
}

export function validateChapterCompanion(
  companion: ChapterCompanion,
  context: ValidationContext,
): ValidationResult {
  const issues: ValidationIssue[] = [];
  const translationId = context.translationId ?? DEFAULT_TRANSLATION_ID;

  const error = (code: string, path: string, message: string): void => {
    issues.push({ severity: 'error', code, path, message });
  };
  const warn = (code: string, path: string, message: string): void => {
    issues.push({ severity: 'warning', code, path, message });
  };

  const verseCount = getVerseCount(context.bookId, context.chapter, translationId);
  if (verseCount === undefined) {
    return finish([
      {
        severity: 'error',
        code: 'UNKNOWN_CHAPTER',
        path: '',
        message:
          `Cannot validate: no verse count known for ${context.bookId} ${context.chapter} ` +
          `in translation "${translationId}".`,
      },
    ]);
  }

  // ---------------------------------------------------------------------------
  // Sections must tile the chapter exactly: start at verse 1, end at the last
  // verse, ascend, and neither overlap nor leave gaps. Anything else means some
  // of Scripture went uncommented or a passage got covered twice.
  // ---------------------------------------------------------------------------

  const { sections } = companion;

  if (sections.length === 0) {
    error('SECTIONS_EMPTY', 'sections', 'The chapter has no sections. At least one is required.');
    return finish(issues);
  }

  sections.forEach((section, index) => {
    const path = `sections[${index}]`;

    if (!Number.isInteger(section.startVerse) || !Number.isInteger(section.endVerse)) {
      error('SECTION_NOT_INTEGER', path, `${path}: verse numbers must be whole numbers.`);
      return;
    }
    if (section.startVerse < 1) {
      error(
        'SECTION_START_BELOW_RANGE',
        `${path}.startVerse`,
        `${path} starts at verse ${section.startVerse}. Verses are numbered from 1.`,
      );
    }
    if (section.endVerse > verseCount) {
      error(
        'SECTION_END_ABOVE_RANGE',
        `${path}.endVerse`,
        `${path} ends at verse ${section.endVerse}, but ${describe(context)} has only ` +
          `${verseCount} verses. The last section must end at verse ${verseCount}.`,
      );
    }
    if (section.startVerse > section.endVerse) {
      error(
        'SECTION_REVERSED',
        path,
        `${path} runs backwards (${section.startVerse}–${section.endVerse}). ` +
          'startVerse must be less than or equal to endVerse.',
      );
    }
    if (countWords(section.body) < MIN_SECTION_BODY_WORDS) {
      warn(
        'SECTION_BODY_THIN',
        `${path}.body`,
        `${path} has only ${countWords(section.body)} words. Sections this short usually ` +
          'mean a passage was skimmed rather than retold.',
      );
    }
    if (section.heading.trim().length === 0) {
      error('SECTION_HEADING_EMPTY', `${path}.heading`, `${path} has an empty heading.`);
    }

    // Inline quotes are located in the body by exact substring match so the
    // renderer can underline and link them. A quote it cannot find is a quote
    // the reader never sees marked as Scripture, which is precisely the signal
    // that separates the retelling from the text it is retelling.
    section.quotes.forEach((quote, quoteIndex) => {
      const quotePath = `${path}.quotes[${quoteIndex}]`;

      if (!section.body.includes(quote.text)) {
        error(
          'QUOTE_NOT_IN_BODY',
          `${quotePath}.text`,
          `${quotePath} quotes "${truncate(quote.text)}" but that text does not appear ` +
            `character-for-character in ${path}.body. The quotation must be copied into the ` +
            'body exactly as written here, so the application can mark it as Scripture.',
        );
      }
      if (quote.text.trim().length === 0) {
        error('QUOTE_EMPTY', `${quotePath}.text`, `${quotePath} has empty quote text.`);
      }
      if (quote.startVerse < section.startVerse || quote.endVerse > section.endVerse) {
        error(
          'QUOTE_OUTSIDE_SECTION',
          quotePath,
          `${quotePath} cites verses ${quote.startVerse}–${quote.endVerse}, which fall outside ` +
            `the section it appears in (${section.startVerse}–${section.endVerse}).`,
        );
      }
      if (quote.startVerse > quote.endVerse) {
        error('QUOTE_REVERSED', quotePath, `${quotePath} has a reversed verse range.`);
      }
      if (countWords(quote.text) > KEY_VERSE_QUOTE_WORD_LIMIT) {
        warn(
          'QUOTE_TOO_LONG',
          `${quotePath}.text`,
          `${quotePath} quotes ${countWords(quote.text)} words. Quote the memorable portion ` +
            'only — the full text is already on screen beside the companion.',
        );
      }
    });
  });

  const first = sections[0];
  const last = sections[sections.length - 1];

  if (first && first.startVerse !== 1) {
    error(
      'COVERAGE_MISSING_START',
      'sections[0].startVerse',
      `The first section starts at verse ${first.startVerse}, so verses 1–${first.startVerse - 1} ` +
        'are never covered. Sections must begin at verse 1.',
    );
  }
  if (last && last.endVerse !== verseCount) {
    error(
      'COVERAGE_MISSING_END',
      `sections[${sections.length - 1}].endVerse`,
      `The last section ends at verse ${last.endVerse}, but ${describe(context)} has ` +
        `${verseCount} verses. Verses ${last.endVerse + 1}–${verseCount} are never covered.`,
    );
  }

  for (let index = 1; index < sections.length; index += 1) {
    const previous = sections[index - 1];
    const current = sections[index];
    if (!previous || !current) continue;

    if (current.startVerse <= previous.endVerse) {
      error(
        'SECTIONS_OVERLAP',
        `sections[${index}].startVerse`,
        `sections[${index}] starts at verse ${current.startVerse}, but sections[${index - 1}] ` +
          `already covered through verse ${previous.endVerse}. Sections must not overlap; ` +
          `sections[${index}] should start at verse ${previous.endVerse + 1}.`,
      );
    } else if (current.startVerse > previous.endVerse + 1) {
      error(
        'SECTIONS_GAP',
        `sections[${index}].startVerse`,
        `Verses ${previous.endVerse + 1}–${current.startVerse - 1} are not covered by any ` +
          `section. Every verse must appear in exactly one section, so sections[${index}] ` +
          `should start at verse ${previous.endVerse + 1}.`,
      );
    }
  }

  // ---------------------------------------------------------------------------
  // Anchors point at a verse in this chapter, so the UI can place a character
  // card or debate note beside the passage that prompted it.
  // ---------------------------------------------------------------------------

  const checkAnchor = (verse: number, path: string): void => {
    if (!Number.isInteger(verse) || verse < 1 || verse > verseCount) {
      error(
        'ANCHOR_OUT_OF_RANGE',
        path,
        `${path} is verse ${verse}, which is outside ${describe(context)} (1–${verseCount}).`,
      );
    }
  };

  companion.characterIntros.forEach((intro, i) => {
    checkAnchor(intro.anchorVerse, `characterIntros[${i}].anchorVerse`);
    const words = countWords(intro.body);
    if (words > CHARACTER_INTRO_WORD_LIMIT) {
      warn(
        'CHARACTER_INTRO_TOO_LONG',
        `characterIntros[${i}].body`,
        `The introduction for ${intro.name} is ${words} words; the limit is ` +
          `${CHARACTER_INTRO_WORD_LIMIT}.`,
      );
    }
  });

  companion.locationIntros.forEach((intro, i) => {
    checkAnchor(intro.anchorVerse, `locationIntros[${i}].anchorVerse`);
  });

  companion.objectIntros.forEach((intro, i) => {
    checkAnchor(intro.anchorVerse, `objectIntros[${i}].anchorVerse`);
  });

  companion.timelineCandidates.forEach((candidate, i) => {
    checkAnchor(candidate.anchorVerse, `timelineCandidates[${i}].anchorVerse`);
  });

  companion.keyVerses.forEach((keyVerse, i) => {
    checkAnchor(keyVerse.startVerse, `keyVerses[${i}].startVerse`);
    checkAnchor(keyVerse.endVerse, `keyVerses[${i}].endVerse`);
    if (keyVerse.startVerse > keyVerse.endVerse) {
      error(
        'KEY_VERSE_REVERSED',
        `keyVerses[${i}]`,
        `keyVerses[${i}] runs backwards (${keyVerse.startVerse}–${keyVerse.endVerse}).`,
      );
    }
    const words = countWords(keyVerse.quote);
    if (words > KEY_VERSE_QUOTE_WORD_LIMIT) {
      warn(
        'KEY_VERSE_QUOTE_TOO_LONG',
        `keyVerses[${i}].quote`,
        `The quotation is ${words} words. Quote only the memorable portion — the full text ` +
          'is already on screen beside the companion.',
      );
    }
  });

  // ---------------------------------------------------------------------------
  // Debate handling. This is what keeps the app denominationally welcoming, so
  // it is checked rather than trusted.
  // ---------------------------------------------------------------------------

  companion.debateNotes.forEach((note, i) => {
    checkAnchor(note.anchorVerse, `debateNotes[${i}].anchorVerse`);

    if ((note.level === 'moderate' || note.level === 'high') && note.viewpoints.length < 2) {
      error(
        'DEBATE_MISSING_VIEWPOINTS',
        `debateNotes[${i}].viewpoints`,
        `"${note.topic}" is marked ${note.level} debate but lists ` +
          `${note.viewpoints.length} viewpoint(s). Genuinely contested topics must present at ` +
          'least two respected positions fairly.',
      );
    }
    if (note.level === 'very_low' && note.viewpoints.length > 0) {
      warn(
        'DEBATE_OVERSTATED',
        `debateNotes[${i}]`,
        `"${note.topic}" is marked very_low debate yet lists competing viewpoints. Presenting ` +
          'settled matters as contested misleads the reader just as much as the reverse.',
      );
    }
  });

  // ---------------------------------------------------------------------------
  // Cross references must resolve to real passages — they become links too.
  // ---------------------------------------------------------------------------

  companion.crossReferences.forEach((reference, i) => {
    const path = `crossReferences[${i}]`;
    checkAnchor(reference.anchorVerse, `${path}.anchorVerse`);

    const targetBook = getBook(reference.bookId);
    if (!targetBook) {
      error('XREF_UNKNOWN_BOOK', `${path}.bookId`, `${path} names an unknown book.`);
      return;
    }
    if (reference.chapter < 1 || reference.chapter > targetBook.chapterCount) {
      error(
        'XREF_BAD_CHAPTER',
        `${path}.chapter`,
        `${path} cites ${targetBook.name} ${reference.chapter}, but that book has ` +
          `${targetBook.chapterCount} chapters.`,
      );
      return;
    }
    const targetVerses = getVerseCount(reference.bookId, reference.chapter, translationId);
    if (targetVerses !== undefined) {
      if (reference.startVerse < 1 || reference.endVerse > targetVerses) {
        error(
          'XREF_BAD_VERSE',
          `${path}`,
          `${path} cites ${targetBook.name} ${reference.chapter}:${reference.startVerse}–` +
            `${reference.endVerse}, but that chapter has ${targetVerses} verses.`,
        );
      }
      if (reference.startVerse > reference.endVerse) {
        error('XREF_REVERSED', path, `${path} has a reversed verse range.`);
      }
    }
  });

  // ---------------------------------------------------------------------------
  // No markup anywhere. The app builds every link itself from structured verse
  // numbers, so markup in the payload is either wasted or a rendering hazard.
  // ---------------------------------------------------------------------------

  for (const [path, text] of walkStrings(companion, '')) {
    if (HTML_TAG.test(text)) {
      error('MARKUP_HTML', path, `${path} contains an HTML tag. Output plain text only.`);
    }
    if (MARKDOWN_LINK.test(text)) {
      error(
        'MARKUP_LINK',
        path,
        `${path} contains a markdown link. The application builds links from the verse ` +
          'numbers you provide; do not write them yourself.',
      );
    }
    if (BARE_URL.test(text)) {
      error('MARKUP_URL', path, `${path} contains a URL. Output plain text only.`);
    }
  }

  // ---------------------------------------------------------------------------
  // Voice heuristics.
  //
  // Warnings only — prose quality is not something a regular expression can
  // judge, and blocking on it would be worse than useless. But the two failure
  // modes below are the reliable symptoms of the study-Bible register the style
  // guide exists to prevent, and they are cheap to measure. Tracked across
  // chapters they turn "this feels flat" into a number that moves when a prompt
  // revision works.
  // ---------------------------------------------------------------------------

  const prose = companion.sections.map((section) => section.body).join('\n');

  if (prose.length > 0) {
    if (!/\b(you|your|you're|you’re|yourself)\b/i.test(prose)) {
      warn(
        'VOICE_NO_DIRECT_ADDRESS',
        'sections',
        'No section ever addresses the reader directly. The voice is supposed to be a ' +
          'friend telling you a story, and never once saying "you" is the clearest sign ' +
          'it has drifted into commentary.',
      );
    }

    // The essay reflexes the output contract bans. Each one narrates the text
    // instead of the story, which is the specific thing that reads as stiff.
    const stiff = STIFF_CONSTRUCTIONS.filter((pattern) => pattern.test(prose));
    if (stiff.length > 0) {
      const found = stiff.map((pattern) => pattern.source.replace(/\\[bs]\+?/g, ' ').trim());
      warn(
        'VOICE_STIFF_CONSTRUCTION',
        'sections',
        `The retelling uses ${stiff.length} construction(s) the style rules ban for sounding ` +
          `like an essay rather than a story: ${found.join('; ')}. Narrate the scene so the ` +
          'meaning is obvious instead of explaining what the text is doing.',
      );
    }

    const paragraphs = companion.sections
      .flatMap((section) => section.body.split(/\n{2,}/))
      .filter((paragraph) => paragraph.trim() !== '');
    const longParagraphs = paragraphs.filter((paragraph) => countWords(paragraph) > 90);

    if (paragraphs.length > 0 && longParagraphs.length / paragraphs.length > 0.4) {
      warn(
        'VOICE_DENSE_PARAGRAPHS',
        'sections',
        `${longParagraphs.length} of ${paragraphs.length} paragraphs run past 90 words. ` +
          'Long blocks read as lecture however good the sentences are, and the reader this ' +
          'app exists for has already quit a wall of text once.',
      );
    }

    if (!/\w['’](s|t|re|ll|ve|d|m)\b/i.test(prose)) {
      warn(
        'VOICE_NO_CONTRACTIONS',
        'sections',
        'The retelling contains no contractions. The style guide asks for them ' +
          'specifically, because their absence is what makes prose sound written rather ' +
          'than spoken.',
      );
    }
  }

  // The title sits beside a heading that already says "Genesis 1", so repeating
  // the reference wastes the one line that could make a reader want to start.
  const bookName = getBook(context.bookId)?.name ?? context.bookId;
  const titleIsJustTheReference = new RegExp(
    `^\\s*${bookName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+${context.chapter}\\s*$`,
    'i',
  ).test(companion.title);

  if (titleIsJustTheReference) {
    error(
      'TITLE_IS_REFERENCE',
      'title',
      `The title is "${companion.title}", which only repeats the reference the ` +
        'application already displays. Give the chapter an evocative title that says ' +
        'something about what happens in it.',
    );
  }

  // Genesis 1 is the one chapter with nothing behind it to recap.
  if (context.bookId === 'genesis' && context.chapter === 1 && companion.recap !== null) {
    warn(
      'RECAP_ON_FIRST_CHAPTER',
      'recap',
      'Genesis 1 has no previous chapter, so recap should be null.',
    );
  }

  if (companion.sensitiveContent.present && !companion.sensitiveContent.note?.trim()) {
    warn(
      'SENSITIVE_NOTE_MISSING',
      'sensitiveContent.note',
      'sensitiveContent.present is true but no note explains what a reader should expect.',
    );
  }

  return finish(issues);
}

function describe(context: ValidationContext): string {
  return `${getBook(context.bookId)?.name ?? context.bookId} ${context.chapter}`;
}

function finish(issues: ValidationIssue[]): ValidationResult {
  const errors = issues.filter((issue) => issue.severity === 'error');
  const warnings = issues.filter((issue) => issue.severity === 'warning');
  return { ok: errors.length === 0, issues, errors, warnings };
}

/**
 * Turns validation errors into a repair instruction for the model.
 *
 * Handing back the precise arithmetic problem ("verses 12–14 are not covered;
 * sections[3] should start at verse 12") repairs far more reliably than asking
 * for a general retry, and it costs one cheap follow-up call instead of
 * regenerating the whole chapter from scratch.
 */
export function toRepairInstructions(result: ValidationResult): string {
  if (result.errors.length === 0) return '';

  const lines = result.errors.map((issue) => `- ${issue.message}`);
  return [
    'Your previous response was rejected by automated validation. Fix exactly these problems:',
    '',
    ...lines,
    '',
    'Return the complete corrected object. Keep everything that was already correct — ' +
      'especially the wording of the retelling — and change only what is needed to resolve ' +
      'the problems listed above.',
  ].join('\n');
}
