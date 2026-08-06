import { describe, expect, it } from 'vitest';

import type { ChapterCompanion, CompanionSection } from './chapterCompanion.js';
import { toRepairInstructions, validateChapterCompanion } from './validate.js';

/** Genesis 1 has 31 verses, which every fixture below tiles. */
const CONTEXT = { bookId: 'genesis', chapter: 1 } as const;

const BODY =
  'The chapter opens on formlessness and darkness, and then a voice speaks. ' +
  'What follows is order arriving where there had been none at all, day by day.';

function section(startVerse: number, endVerse: number): CompanionSection {
  return { startVerse, endVerse, heading: 'A scene', body: BODY, pace: 'measured', quotes: [] };
}

function companion(overrides: Partial<ChapterCompanion> = {}): ChapterCompanion {
  return {
    title: 'Let There Be Light',
    hook: 'Everything starts here.',
    recap: null,
    overview: 'The opening of the Hebrew Bible.',
    sections: [section(1, 5), section(6, 19), section(20, 31)],
    characterIntros: [],
    locationIntros: [],
    objectIntros: [],
    keyVerses: [],
    debateNotes: [],
    crossReferences: [],
    timelineCandidates: [],
    sensitiveContent: { present: false, note: null },
    closing: 'Rest is coming, but not yet.',
    ...overrides,
  };
}

const codes = (result: ReturnType<typeof validateChapterCompanion>): string[] =>
  result.issues.map((issue) => issue.code);

describe('section coverage', () => {
  it('accepts sections that tile the chapter exactly', () => {
    const result = validateChapterCompanion(companion(), CONTEXT);
    expect(result.ok).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('rejects a gap between sections', () => {
    const result = validateChapterCompanion(
      companion({ sections: [section(1, 5), section(9, 31)] }),
      CONTEXT,
    );
    expect(result.ok).toBe(false);
    expect(codes(result)).toContain('SECTIONS_GAP');
    // The message must tell the model exactly how to fix it.
    expect(result.errors[0]?.message).toContain('Verses 6–8 are not covered');
    expect(result.errors[0]?.message).toContain('should start at verse 6');
  });

  it('rejects overlapping sections', () => {
    const result = validateChapterCompanion(
      companion({ sections: [section(1, 10), section(8, 31)] }),
      CONTEXT,
    );
    expect(codes(result)).toContain('SECTIONS_OVERLAP');
  });

  it('rejects a chapter that does not start at verse 1', () => {
    const result = validateChapterCompanion(companion({ sections: [section(2, 31)] }), CONTEXT);
    expect(codes(result)).toContain('COVERAGE_MISSING_START');
  });

  it('rejects a chapter that stops short of the last verse', () => {
    const result = validateChapterCompanion(companion({ sections: [section(1, 25)] }), CONTEXT);
    expect(codes(result)).toContain('COVERAGE_MISSING_END');
    expect(result.errors[0]?.message).toContain('Verses 26–31 are never covered');
  });

  it('rejects a verse number past the end of the chapter', () => {
    const result = validateChapterCompanion(companion({ sections: [section(1, 45)] }), CONTEXT);
    expect(codes(result)).toContain('SECTION_END_ABOVE_RANGE');
    expect(result.errors[0]?.message).toContain('has only 31 verses');
  });

  it('rejects a backwards range', () => {
    const result = validateChapterCompanion(
      companion({ sections: [section(1, 20), { ...section(30, 21), startVerse: 30, endVerse: 21 }] }),
      CONTEXT,
    );
    expect(codes(result)).toContain('SECTION_REVERSED');
  });

  it('rejects an empty section list', () => {
    const result = validateChapterCompanion(companion({ sections: [] }), CONTEXT);
    expect(codes(result)).toEqual(['SECTIONS_EMPTY']);
  });
});

describe('anchors', () => {
  it('rejects an anchor outside the chapter', () => {
    const result = validateChapterCompanion(
      companion({
        characterIntros: [
          {
            name: 'Adam',
            alsoKnownAs: [],
            anchorVerse: 99,
            role: 'The first human',
            body: 'Formed from the dust.',
            motivation: 'To keep the garden.',
            whyRemember: 'Everything after traces back to him.',
          },
        ],
      }),
      CONTEXT,
    );
    expect(codes(result)).toContain('ANCHOR_OUT_OF_RANGE');
  });

  it('warns when a character introduction runs long', () => {
    const result = validateChapterCompanion(
      companion({
        characterIntros: [
          {
            name: 'Adam',
            alsoKnownAs: [],
            anchorVerse: 26,
            role: 'The first human',
            body: 'word '.repeat(200),
            motivation: 'To keep the garden.',
            whyRemember: 'Everything after traces back to him.',
          },
        ],
      }),
      CONTEXT,
    );
    expect(result.ok).toBe(true); // a long intro ships; it is not worth a retry
    expect(codes(result)).toContain('CHARACTER_INTRO_TOO_LONG');
  });
});

describe('debate handling', () => {
  it('requires at least two viewpoints on genuinely contested topics', () => {
    const result = validateChapterCompanion(
      companion({
        debateNotes: [
          {
            topic: 'The length of the creation days',
            level: 'high',
            anchorVerse: 5,
            explanation: 'The Hebrew word yom carries more than one sense.',
            viewpoints: [{ label: 'Ordinary days', summary: 'Read as 24-hour days.', heldBy: null }],
          },
        ],
      }),
      CONTEXT,
    );
    expect(result.ok).toBe(false);
    expect(codes(result)).toContain('DEBATE_MISSING_VIEWPOINTS');
  });

  it('warns when a settled matter is dressed up as contested', () => {
    const result = validateChapterCompanion(
      companion({
        debateNotes: [
          {
            topic: 'Whether the chapter describes creation',
            level: 'very_low',
            anchorVerse: 1,
            explanation: 'It does.',
            viewpoints: [{ label: 'A view', summary: 'A summary.', heldBy: null }],
          },
        ],
      }),
      CONTEXT,
    );
    expect(codes(result)).toContain('DEBATE_OVERSTATED');
  });
});

describe('cross references', () => {
  it('rejects a citation to a chapter that does not exist', () => {
    const result = validateChapterCompanion(
      companion({
        crossReferences: [
          {
            bookId: 'jude',
            chapter: 4,
            startVerse: 1,
            endVerse: 2,
            relationship: 'echoes',
            note: 'A later echo.',
            anchorVerse: 1,
          },
        ],
      }),
      CONTEXT,
    );
    expect(codes(result)).toContain('XREF_BAD_CHAPTER');
  });

  it('rejects a citation past the end of a real chapter', () => {
    const result = validateChapterCompanion(
      companion({
        crossReferences: [
          {
            bookId: 'john',
            chapter: 3,
            startVerse: 30,
            endVerse: 99,
            relationship: 'fulfills',
            note: 'A connection.',
            anchorVerse: 1,
          },
        ],
      }),
      CONTEXT,
    );
    expect(codes(result)).toContain('XREF_BAD_VERSE');
  });

  it('accepts a valid citation', () => {
    const result = validateChapterCompanion(
      companion({
        crossReferences: [
          {
            bookId: 'john',
            chapter: 1,
            startVerse: 1,
            endVerse: 3,
            relationship: 'echoes',
            note: 'John opens with the same three words.',
            anchorVerse: 1,
          },
        ],
      }),
      CONTEXT,
    );
    expect(result.ok).toBe(true);
  });
});

describe('inline quotes', () => {
  const QUOTE = 'Let there be light';
  const quotedSection = (overrides: Partial<CompanionSection> = {}): CompanionSection => ({
    ...section(1, 31),
    body: `God speaks, and it happens. "${QUOTE}," he says, and there is light.`,
    quotes: [{ startVerse: 3, endVerse: 3, text: QUOTE }],
    ...overrides,
  });

  it('accepts a quote whose text appears in the body', () => {
    const result = validateChapterCompanion(
      companion({ sections: [quotedSection()] }),
      CONTEXT,
    );
    expect(result.ok).toBe(true);
  });

  it('rejects a quote the renderer could not find in the body', () => {
    const result = validateChapterCompanion(
      companion({
        sections: [
          quotedSection({ quotes: [{ startVerse: 3, endVerse: 3, text: 'Let there be lite' }] }),
        ],
      }),
      CONTEXT,
    );
    expect(result.ok).toBe(false);
    expect(codes(result)).toContain('QUOTE_NOT_IN_BODY');
    expect(result.errors[0]?.message).toContain('character-for-character');
  });

  it('rejects a quote citing verses outside its own section', () => {
    const result = validateChapterCompanion(
      companion({
        sections: [
          section(1, 10),
          { ...quotedSection(), startVerse: 11, endVerse: 31 }, // quote cites v3
        ],
      }),
      CONTEXT,
    );
    expect(codes(result)).toContain('QUOTE_OUTSIDE_SECTION');
  });

  it('warns when a quotation runs long enough to substitute for Scripture', () => {
    const long = 'word '.repeat(80).trim();
    const result = validateChapterCompanion(
      companion({
        sections: [
          quotedSection({
            body: `Here it is: ${long}`,
            quotes: [{ startVerse: 3, endVerse: 3, text: long }],
          }),
        ],
      }),
      CONTEXT,
    );
    expect(result.ok).toBe(true);
    expect(codes(result)).toContain('QUOTE_TOO_LONG');
  });
});

describe('voice heuristics', () => {
  const flat =
    'The land then produces vegetation, including seed-bearing plants and fruit trees. ' +
    'This demonstrates that creation is ordered and purposeful in its design.';
  const lively =
    "Then God tells the ground to get to work, and you can almost hear it happen. " +
    "Boom: grass. Boom: fruit trees. The planet isn't just solid now, it's productive.";

  it('flags prose that never addresses the reader', () => {
    const result = validateChapterCompanion(
      companion({ sections: [{ ...section(1, 31), body: flat }] }),
      CONTEXT,
    );
    expect(result.ok, 'voice issues must never block publication').toBe(true);
    expect(codes(result)).toContain('VOICE_NO_DIRECT_ADDRESS');
    expect(codes(result)).toContain('VOICE_NO_CONTRACTIONS');
  });

  it('passes prose in the target register', () => {
    const result = validateChapterCompanion(
      companion({ sections: [{ ...section(1, 31), body: lively }] }),
      CONTEXT,
    );
    expect(codes(result)).not.toContain('VOICE_NO_DIRECT_ADDRESS');
    expect(codes(result)).not.toContain('VOICE_NO_CONTRACTIONS');
  });

  it('flags the essay constructions the contract bans', () => {
    const essayish =
      "This demonstrates that creation is ordered. It is worth noting that the text " +
      "presents the sea creatures as tame. We see here a deliberate contrast, and you'd " +
      'be right to notice it.';
    const result = validateChapterCompanion(
      companion({ sections: [{ ...section(1, 31), body: essayish }] }),
      CONTEXT,
    );
    expect(result.ok, 'style issues must never block publication').toBe(true);
    expect(codes(result)).toContain('VOICE_STIFF_CONSTRUCTION');
  });

  it('does not flag prose that simply tells the story', () => {
    const result = validateChapterCompanion(
      companion({
        sections: [
          {
            ...section(1, 31),
            body:
              "Even the things in the deep that terrified everybody — God made those too. " +
              "They're not rival powers. They're wildlife, and you can stop worrying about them.",
          },
        ],
      }),
      CONTEXT,
    );
    expect(codes(result)).not.toContain('VOICE_STIFF_CONSTRUCTION');
  });

  it('recognises typographic apostrophes as contractions', () => {
    const result = validateChapterCompanion(
      companion({
        sections: [{ ...section(1, 31), body: 'You’d think that would be the end of it.' }],
      }),
      CONTEXT,
    );
    expect(codes(result)).not.toContain('VOICE_NO_CONTRACTIONS');
  });
});

describe('title', () => {
  it('rejects a title that only repeats the reference', () => {
    for (const title of ['Genesis 1', 'genesis 1', '  Genesis 1  ']) {
      const result = validateChapterCompanion(companion({ title }), CONTEXT);
      expect(codes(result), title).toContain('TITLE_IS_REFERENCE');
    }
  });

  it('accepts a title that says something about the chapter', () => {
    for (const title of ['Let There Be Light', 'Genesis 1: The World Begins']) {
      const result = validateChapterCompanion(companion({ title }), CONTEXT);
      expect(codes(result), title).not.toContain('TITLE_IS_REFERENCE');
    }
  });
});

describe('recap', () => {
  it('warns when Genesis 1 carries a recap of something that does not exist', () => {
    const result = validateChapterCompanion(
      companion({ recap: 'Last time, God rested.' }),
      CONTEXT,
    );
    expect(result.ok).toBe(true);
    expect(codes(result)).toContain('RECAP_ON_FIRST_CHAPTER');
  });

  it('accepts a recap on any other chapter', () => {
    const result = validateChapterCompanion(
      companion({ recap: 'Last time, God made everything and called it very good.' }),
      { bookId: 'genesis', chapter: 2 },
    );
    // Genesis 2 has 25 verses, so re-tile for that chapter.
    expect(codes(result)).not.toContain('RECAP_ON_FIRST_CHAPTER');
  });
});

describe('markup rejection', () => {
  it('rejects HTML, markdown links, and bare URLs anywhere in the payload', () => {
    const withHtml = validateChapterCompanion(
      companion({ closing: 'Read <b>on</b>.' }),
      CONTEXT,
    );
    expect(codes(withHtml)).toContain('MARKUP_HTML');

    const withLink = validateChapterCompanion(
      companion({ overview: 'See [verse 1](/read/genesis/1).' }),
      CONTEXT,
    );
    expect(codes(withLink)).toContain('MARKUP_LINK');

    const withUrl = validateChapterCompanion(
      companion({ hook: 'Sources at https://example.com for more.' }),
      CONTEXT,
    );
    expect(codes(withUrl)).toContain('MARKUP_URL');
  });

  it('finds markup nested deep inside arrays', () => {
    const result = validateChapterCompanion(
      companion({ sections: [{ ...section(1, 31), body: `${BODY} <script>x</script>` }] }),
      CONTEXT,
    );
    expect(codes(result)).toContain('MARKUP_HTML');
    expect(result.errors[0]?.path).toBe('sections[0].body');
  });
});

describe('toRepairInstructions', () => {
  it('produces actionable instructions from errors', () => {
    const result = validateChapterCompanion(
      companion({ sections: [section(1, 5), section(9, 31)] }),
      CONTEXT,
    );
    const instructions = toRepairInstructions(result);
    expect(instructions).toContain('Verses 6–8 are not covered');
    expect(instructions).toContain('Return the complete corrected object');
  });

  it('is empty when nothing is wrong', () => {
    expect(toRepairInstructions(validateChapterCompanion(companion(), CONTEXT))).toBe('');
  });
});
