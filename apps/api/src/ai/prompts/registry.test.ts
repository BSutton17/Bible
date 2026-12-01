import { describe, expect, it } from 'vitest';

import {
  ACTIVE_PROMPT_VERSION,
  PROMPT_LAYERS,
  fingerprintPrompt,
  getPromptVersion,
} from './registry.js';

/**
 * The prompts are a specification, not decoration. These tests guard the two
 * failure modes that would be invisible in review and expensive in production:
 * shipping a placeholder, and editing a prompt without invalidating the
 * companions generated from the old wording.
 */

const active = getPromptVersion(ACTIVE_PROMPT_VERSION);

describe('prompt fingerprint', () => {
  it('is deterministic', () => {
    expect(fingerprintPrompt(active)).toBe(fingerprintPrompt(active));
  });

  it('changes when any layer changes, including the exemplars', () => {
    const baseline = fingerprintPrompt(active);

    for (const layer of PROMPT_LAYERS) {
      expect(
        fingerprintPrompt({ ...active, [layer]: `${active[layer]} ` }),
        `editing ${layer} must invalidate the cache`,
      ).not.toBe(baseline);
    }
  });

  it('ignores the human-facing label, which is documentation only', () => {
    expect(fingerprintPrompt({ ...active, label: 'something-else' })).toBe(
      fingerprintPrompt(active),
    );
  });
});

describe('active prompts', () => {
  it('is not a placeholder', () => {
    // The placeholder that shipped before the authoritative text arrived
    // announced itself in the file header. If any of these reappear in the
    // prompt body, something has regressed.
    for (const marker of ['PLACEHOLDER', 'stand-in', 'TODO', 'FIXME']) {
      expect(active.systemPrompt).not.toContain(marker);
      expect(active.developerPrompt).not.toContain(marker);
    }
  });

  it('carries the system prompt that defines who the companion is', () => {
    expect(active.systemPrompt).toContain('expert biblical narrator');
    expect(active.systemPrompt).toContain('THE BIBLE ALWAYS COMES FIRST');
    expect(active.systemPrompt).toContain('OBJECTIVITY');
    // The commitment that keeps the app welcoming across traditions.
    expect(active.systemPrompt).toContain('Never promote one denomination over another');
  });

  it('carries the developer prompt workflow verbatim', () => {
    expect(active.developerPrompt).toContain('DEBATE DETECTION');
    expect(active.developerPrompt).toContain('CONSENSUS RULE');
    expect(active.developerPrompt).toContain('QUALITY CHECK');
    // Reflowing this document would silently change the spec, so assert on a
    // line break that only survives a verbatim copy.
    expect(active.developerPrompt).toContain('Very Low\n\nDavid killed Goliath.\n\nTreat as fact.');
  });

  it('resolves the quotation permission the system prompt defers to the app', () => {
    // The system prompt says to quote "when permitted by the application".
    // Leaving that unanswered makes the model hedge on exactly the verses that
    // matter most, so the output contract must settle it.
    expect(active.systemPrompt).toContain('when permitted by the application');
    expect(active.outputContract).toContain('You are permitted');
    expect(active.outputContract).toContain('public domain');
  });

  it('states the section tiling rule the validator enforces', () => {
    expect(active.outputContract).toContain('first section starts at verse 1');
    expect(active.outputContract).toContain('never overlap and never leave a gap');
  });

  it('forbids markup, matching what the validator rejects', () => {
    expect(active.outputContract).toContain('No HTML, no markdown, no links, no URLs');
  });
});

describe('style exemplars', () => {
  it('keeps the house voice denominationally even', () => {
    // The supplied examples used the New World Translation's rendering of the
    // divine name. Teaching the voice by example is exactly how a tradition-
    // specific convention becomes the default without anyone deciding to.
    expect(active.exemplars).not.toContain('Jehovah');
  });

  it('carries no pasted footnote artifacts', () => {
    // e.g. "Let usx make man in our image,y" and "Hid'de*kel" in the source.
    expect(active.exemplars).not.toContain("Hid'de");
    expect(active.exemplars).not.toContain("E'den");
    expect(active.exemplars).not.toMatch(/\b\w+[a-z],[a-z]\b/);
  });

  it('does not leak the engineer-facing asides from the source examples', () => {
    // The originals annotated their own technique ("Notice how..."). Left in,
    // the model learns to narrate its method inside the reader's text.
    expect(active.exemplars).not.toContain('(notice');
    expect(active.exemplars).not.toContain('(Notice');
    expect(active.exemplars).not.toContain('explain the arguments and the sources');
  });

  it('tells the model to learn the voice rather than reuse the content', () => {
    expect(active.exemplars).toContain('Do not reuse this wording');
    expect(active.exemplars).toContain('Do not carry facts from');
  });

  it('demonstrates a balanced treatment of a genuinely debated topic', () => {
    expect(active.exemplars).toContain('no scholarly consensus');
    expect(active.exemplars).toContain('yom');
  });

  it('explains how an inline quotation is registered', () => {
    expect(active.exemplars).toContain('character-for-character');
  });
});

describe('prompt v2 (animated-history narration voice)', () => {
  const v1 = getPromptVersion('v1');
  const v2 = getPromptVersion('v2');

  it('produces a different fingerprint from v1, so it never serves v1 companions', () => {
    expect(fingerprintPrompt(v2)).not.toBe(fingerprintPrompt(v1));
  });

  it('keeps every authoritative v1 layer it does not deliberately change', () => {
    expect(v2.systemPrompt).toBe(v1.systemPrompt);
    expect(v2.developerPrompt).toBe(v1.developerPrompt);
    // The supplied v1 style guide survives verbatim; v2 only appends to it.
    expect(v2.styleGuide.startsWith(v1.styleGuide)).toBe(true);
  });

  it('carries every machine-format rule of the v1 output contract unchanged', () => {
    // Only the VOICE section is replaced. Everything before and after it —
    // field mapping, tiling, quotation matching, plain text — must be the v1
    // text byte for byte, or the schema contract has drifted.
    const voiceStart = v1.outputContract.indexOf('VOICE — READ THIS TWICE');
    const tilingStart = v1.outputContract.indexOf('THE ONE RULE THAT CANNOT BEND');
    const head = v1.outputContract.slice(0, voiceStart - '=========================================================\n'.length);
    const tail = v1.outputContract.slice(tilingStart);
    expect(v2.outputContract.startsWith(head)).toBe(true);
    expect(v2.outputContract.endsWith(tail)).toBe(true);
  });

  it('replaces the v1 contract voice section that pulled against the tuned voice', () => {
    expect(v2.outputContract).not.toContain('VOICE — READ THIS TWICE');
    expect(v2.outputContract).not.toContain('PARAGRAPH SHAPE');
    expect(v2.outputContract).toContain('QUOTE OR DRAMATIZE, NEVER BOTH');
    expect(v2.outputContract).toContain('THE LANDING ADDS');
    // The grief override must survive the replacement.
    expect(v2.outputContract).toContain('WHERE THE HUMOR STOPS');
    expect(v2.outputContract).toContain('This override beats every rule above it.');
  });

  it('carries the tonal-drop rule the voice depends on', () => {
    expect(v2.styleGuide).toContain('THE TONAL DROP');
    expect(v2.styleGuide).toContain('stops joking completely');
  });

  it('keeps God and Jesus out of the joke', () => {
    expect(v2.styleGuide).toContain('God and Jesus are never the butt of a joke');
  });

  it('names the reference style but forbids reusing its material', () => {
    expect(v2.styleGuide).toContain('OverSimplified');
    expect(v2.styleGuide).toContain('MATCH THE SOUND, NOT THE SCRIPT');
    expect(v2.styleGuide).toContain('Never present yourself as its narrator');
    // Only the style guide may mention it; exemplars must stand on their own.
    expect(v2.exemplars).not.toContain('OverSimplified');
  });

  it('teaches the narrate / dramatize / land unit the style is built on', () => {
    expect(v2.styleGuide).toContain('NARRATE, DRAMATIZE, LAND');
    expect(v2.exemplars).toContain('narrate,\ndramatize, land');
  });

  it('names and excludes the parts of the source style that do not belong here', () => {
    expect(v2.styleGuide).toContain('WHAT DOES NOT CARRY OVER');
    expect(v2.styleGuide).toContain('No crude, sexual, or bathroom humor');
    expect(v2.styleGuide).toContain('Never shrug at brutality');
    expect(v2.styleGuide).toContain('Never undercut a dropped moment with a joke');
  });

  it('bans justifying a signpost while saying it', () => {
    expect(v2.styleGuide).toContain('NEVER JUSTIFY A LINE WHILE SAYING IT');
    expect(v2.exemplars).not.toContain('Quick bit of background, because');
  });

  it('holds the v2 exemplars to the same rules as v1', () => {
    expect(v2.exemplars).not.toContain('Jehovah');
    expect(v2.exemplars).toContain('Do not reuse this wording');
    expect(v2.exemplars).toContain('Do not carry facts from');
    expect(v2.exemplars).toContain('character-for-character');
    // The output contract forbids asterisks; an exemplar must not teach them.
    expect(v2.exemplars).not.toContain('*');
  });
});
