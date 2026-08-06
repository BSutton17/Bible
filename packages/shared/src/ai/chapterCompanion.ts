import { z } from 'zod';

import { BOOKS, type BookId } from '../canon/books.js';

/**
 * The contract between the model and the application.
 *
 * Two rules shaped every decision in this file:
 *
 * 1. **Structure, not prose.** The model returns data. The application owns all
 *    rendering. Verse ranges arrive as numbers so the reader can tap them and
 *    land on real verses; character introductions arrive as their own records so
 *    the app can collapse one a returning reader has already met. If any of this
 *    came back as a blob of markdown we would be parsing it forever.
 *
 * 2. **Structural here, semantic in the validator.** This schema constrains
 *    shape only — it deliberately carries no min/max lengths or range checks.
 *    Those live in `validate.ts`, because a schema rejection from the API tells
 *    us nothing useful, while our own validator can say exactly which section
 *    left a gap and hand that sentence straight back to the model as a repair
 *    instruction.
 *
 * Optional fields are modelled as `.nullable()` rather than `.optional()`:
 * OpenAI's Structured Outputs strict mode requires every property to be present
 * in `required`, so absence must be expressed as an explicit null.
 */

/** Bump whenever a change here would invalidate cached companions. */
export const COMPANION_SCHEMA_VERSION = 3;

const BOOK_IDS = BOOKS.map((book) => book.id) as [BookId, ...BookId[]];

/**
 * How contested a claim is among respected scholarship. This is the mechanism
 * that keeps the app denominationally welcoming: it is a graded field rather
 * than a tone, so the UI can render genuine disagreement in a consistent,
 * visible way instead of hoping each generation happens to phrase it evenly.
 */
export const DEBATE_LEVELS = ['very_low', 'low', 'moderate', 'high'] as const;
export type DebateLevel = (typeof DEBATE_LEVELS)[number];

/**
 * The model's own pacing decision for a section. Captured as telemetry: the
 * developer prompt asks for slower treatment of covenant language and miracles
 * and brisker treatment of genealogies and measurements, and this lets us check
 * whether a prompt revision actually changed that behaviour.
 */
export const SECTION_PACES = ['slow', 'measured', 'brisk'] as const;

export const TIMELINE_CATEGORIES = [
  'creation',
  'covenant',
  'birth',
  'death',
  'calling',
  'deliverance',
  'law',
  'kingship',
  'exile',
  'return',
  'miracle',
  'prophecy',
  'judgment',
  'ministry',
  'resurrection',
  'church',
  'other',
] as const;

export const CROSS_REFERENCE_RELATIONSHIPS = [
  'fulfills',
  'foreshadows',
  'echoes',
  'quotes',
  'explains',
  'background',
] as const;

const ViewpointSchema = z.object({
  /** Short neutral label, e.g. "A literal six-day reading". */
  label: z.string(),
  summary: z.string(),
  /**
   * Who holds it, described by tradition or scholarship rather than by
   * denomination where possible. Null when attribution would be misleading.
   */
  heldBy: z.string().nullable(),
});

const DebateNoteSchema = z.object({
  topic: z.string(),
  level: z.enum(DEBATE_LEVELS),
  /** Verse the disagreement attaches to, so the UI can place it in context. */
  anchorVerse: z.number().int(),
  /** Why this is debated at all — the reader deserves to know the reason. */
  explanation: z.string(),
  /** Empty for very_low/low findings; populated where views genuinely differ. */
  viewpoints: z.array(ViewpointSchema),
});

/**
 * A quotation of Scripture appearing inside a section's body.
 *
 * This is how an important verse gets underlined and linked without any markup
 * in the text. The model supplies the exact substring it quoted along with the
 * verses it came from; the renderer locates that substring in the body and wraps
 * it. The validator enforces that the substring really is present, because a
 * quote the renderer cannot find is a quote the reader never sees marked.
 *
 * Distinct from `keyVerses`: this is a quote woven into the narrative, whereas
 * a key verse is a standalone highlight with its own commentary.
 */
const InlineQuoteSchema = z.object({
  startVerse: z.number().int(),
  endVerse: z.number().int(),
  /** Must appear character-for-character in this section's `body`. */
  text: z.string(),
});

const SectionSchema = z.object({
  startVerse: z.number().int(),
  endVerse: z.number().int(),
  /** Short scene title. Not a verse reference — the app renders that itself. */
  heading: z.string(),
  /**
   * The retelling. Plain text. Blank line between paragraphs; a single newline
   * between speakers when the section contains dialogue.
   */
  body: z.string(),
  pace: z.enum(SECTION_PACES),
  quotes: z.array(InlineQuoteSchema),
});

const CharacterIntroSchema = z.object({
  name: z.string(),
  alsoKnownAs: z.array(z.string()),
  anchorVerse: z.number().int(),
  /** One or two words: "Patriarch", "Prophet", "Roman governor". */
  role: z.string(),
  /** Who they are and why they matter. Kept short by the validator. */
  body: z.string(),
  /** What drives them — the detail that makes a name into a person. */
  motivation: z.string(),
  whyRemember: z.string(),
});

const LocationIntroSchema = z.object({
  name: z.string(),
  anchorVerse: z.number().int(),
  /** Present-day placement, e.g. "central Turkey, near modern Konya". */
  modernLocation: z.string(),
  body: z.string(),
});

/**
 * Things, not people or places.
 *
 * An ark, an ephod, a mezuzah, a birthright, a burnt offering, tearing your
 * clothes in grief. Modern readers hit these constantly and slide past them
 * without realising a whole layer of meaning just went by — an animal sacrifice
 * or a covenant meal carried weight to the original audience that no amount of
 * context in the surrounding prose can carry without derailing the story.
 *
 * Same treatment as characters and places: its own card, explained once,
 * collapsible afterwards.
 */
export const OBJECT_KINDS = ['object', 'custom', 'practice', 'concept', 'measure'] as const;

const ObjectIntroSchema = z.object({
  name: z.string(),
  kind: z.enum(OBJECT_KINDS),
  anchorVerse: z.number().int(),
  /** What it actually is, in plain modern terms. */
  body: z.string(),
  /** Why the original audience cared, and why the reader should. */
  whyItMatters: z.string(),
});

const KeyVerseSchema = z.object({
  startVerse: z.number().int(),
  endVerse: z.number().int(),
  /** The memorable portion only. Long quotations defeat the point. */
  quote: z.string(),
  whyItMatters: z.string(),
});

const CrossReferenceSchema = z.object({
  bookId: z.enum(BOOK_IDS),
  chapter: z.number().int(),
  startVerse: z.number().int(),
  endVerse: z.number().int(),
  relationship: z.enum(CROSS_REFERENCE_RELATIONSHIPS),
  note: z.string(),
  /** Verse in *this* chapter the connection runs from. */
  anchorVerse: z.number().int(),
});

const TimelineCandidateSchema = z.object({
  title: z.string(),
  anchorVerse: z.number().int(),
  category: z.enum(TIMELINE_CATEGORIES),
  significance: z.string(),
  /** Free text, e.g. "c. 1446 BC" or "the reign of Tiberius". Null if unknown. */
  approximateDate: z.string().nullable(),
});

/**
 * A quiet heads-up for chapters carrying assault, atrocity, or graphic violence.
 * An app that welcomes everyone should not ambush a reader with Judges 19, and
 * a warning that is data rather than prose can be rendered — or suppressed by
 * preference — consistently.
 */
const SensitiveContentSchema = z.object({
  present: z.boolean(),
  note: z.string().nullable(),
});

export const ChapterCompanionSchema = z.object({
  /** Evocative chapter title. Not "Genesis 1" — the app already knows that. */
  title: z.string(),
  /** One or two sentences that make a reader want to begin. */
  hook: z.string(),
  /**
   * One or two sentences catching the reader up on the previous chapter.
   *
   * Written assuming *canonical* reading order, because a companion is cached
   * once and served to everyone. A reader who jumped straight to John 1 should
   * not be told "last time God made the earth" — so the app decides whether to
   * show this based on what that particular reader has actually read, rather
   * than the model guessing. Null where a recap makes no sense (Genesis 1) or
   * would interrupt a story running straight through a chapter break.
   */
  recap: z.string().nullable(),
  /** Brief orientation: where we are, who is present, what is at stake. */
  overview: z.string(),
  sections: z.array(SectionSchema),
  characterIntros: z.array(CharacterIntroSchema),
  locationIntros: z.array(LocationIntroSchema),
  objectIntros: z.array(ObjectIntroSchema),
  keyVerses: z.array(KeyVerseSchema),
  debateNotes: z.array(DebateNoteSchema),
  crossReferences: z.array(CrossReferenceSchema),
  timelineCandidates: z.array(TimelineCandidateSchema),
  sensitiveContent: SensitiveContentSchema,
  /** Closing beat: consequence, and anticipation without spoiling. */
  closing: z.string(),
});

export type ChapterCompanion = z.infer<typeof ChapterCompanionSchema>;
export type CompanionSection = z.infer<typeof SectionSchema>;
export type InlineQuote = z.infer<typeof InlineQuoteSchema>;
export type CharacterIntro = z.infer<typeof CharacterIntroSchema>;
export type LocationIntro = z.infer<typeof LocationIntroSchema>;
export type ObjectIntro = z.infer<typeof ObjectIntroSchema>;
export type KeyVerse = z.infer<typeof KeyVerseSchema>;
export type DebateNote = z.infer<typeof DebateNoteSchema>;
export type CrossReference = z.infer<typeof CrossReferenceSchema>;
export type TimelineCandidate = z.infer<typeof TimelineCandidateSchema>;

/**
 * A stored companion: the model's output plus the provenance needed to decide
 * whether a cached copy is still valid. Every field in the key matters — a
 * prompt edit, a model change, or a translation switch all produce different
 * output and must not silently reuse each other's cache entries.
 */
export interface StoredCompanion {
  bookId: BookId;
  chapter: number;
  translationId: string;
  promptVersion: string;
  schemaVersion: number;
  model: string;
  generatedAt: string;
  companion: ChapterCompanion;
}
