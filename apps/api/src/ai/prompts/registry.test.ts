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
