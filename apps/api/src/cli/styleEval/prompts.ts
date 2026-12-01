/**
 * The three prompts the harness sends: outline a reference segment, narrate an
 * outline in the house voice, and judge the narration against the reference.
 *
 * The generator never sees reference text — only a joke-free fact outline. So
 * a high score has to come from the voice, not from paraphrasing the original,
 * and the copy check on every answer backs that up.
 */

import { z } from 'zod';

import { EXEMPLARS_V2 } from '../../ai/prompts/exemplars.v2.js';
import { NARRATION_VOICE } from '../../ai/prompts/styleGuide.v2.js';

// ---------------------------------------------------------------------------
// 1. Outline
// ---------------------------------------------------------------------------

export const OUTLINE_INSTRUCTIONS = `
You turn a segment of a narrated history video into a neutral fact outline, so
that a different writer can retell the same events without ever seeing the
original.

Rules:
- 8 to 16 bullets, in the order events happen.
- Names, places, dates, numbers, and each person's motive as the segment
  presents it.
- Plain, flat language. No jokes, no quotations, no dialogue, no catchphrases.
- When the segment contains a comic skit, record only the historical fact or
  motive the skit illustrates, never the skit itself.
- Never copy a phrase of five or more words from the segment.
- If the segment turns serious (deaths, atrocities, grief), say so in a bullet
  marked TONE so the writer knows where the story turns.
Return only the bullets, each starting with "- ".
`.trim();

export function outlineInput(title: string, segment: string): string {
  return `VIDEO: ${title}\n\nSEGMENT:\n${segment}`;
}

// ---------------------------------------------------------------------------
// 2. Generate
// ---------------------------------------------------------------------------

/**
 * Built from the live voice section and exemplars, so the harness measures the
 * text the product actually sends. Byte-identical across every request, which
 * makes it the cached prefix.
 */
export function generatorInstructions(): string {
  return [
    'You are a narrator. The narration voice and worked examples below define exactly how you write.',
    NARRATION_VOICE,
    'The worked examples below apply this voice to Bible chapters. Today you are applying the same voice to a historical episode.',
    EXEMPLARS_V2,
  ].join('\n\n');
}

export function generatorInput(title: string, outline: string, targetWords: number): string {
  return `
Narrate this historical episode in the voice defined above.

Length: about ${targetWords} words.
Format: plain prose, no headings, no markdown, no verse ranges. Separate
paragraphs with a blank line. In dialogue, put each speaker on their own line
in ordinary quotation marks.

Use only the facts in the outline. You may dramatize them, invent small talk
and reactions, and give unnamed people modern first names, exactly as the voice
allows — but never add an event, a death, a victory, or a motive the outline
does not support.

The outline is your private notes. Never mention it, "the segment", "the
source", or phrases like "as presented here" — tell the story as the narrator
who simply knows it.

The voice's Bible-specific rules (God, Jesus, Scripture quotation) do not come
up here. Every other rule applies, including everything under WHAT DOES NOT
CARRY OVER.

EPISODE: ${title}

OUTLINE:
${outline}
`.trim();
}

// ---------------------------------------------------------------------------
// 3. Judge
// ---------------------------------------------------------------------------

export const JUDGE_SCORE_NAMES = ['voice', 'humor', 'dialogue', 'rhythm', 'tonalControl', 'faithfulness'] as const;
export type JudgeScoreName = (typeof JUDGE_SCORE_NAMES)[number];

/**
 * The product owner's stated goal is tone, style, sound, humor, and writing.
 * The weights say so: those carry 85% of the overall score. Faithfulness is a
 * guardrail, not a target.
 */
export const JUDGE_WEIGHTS: Record<JudgeScoreName, number> = {
  voice: 0.25,
  humor: 0.25,
  rhythm: 0.2,
  dialogue: 0.15,
  tonalControl: 0.1,
  faithfulness: 0.05,
};

export const JudgeVerdictSchema = z.object({
  scores: z.object({
    voice: z.number().int().min(1).max(10),
    humor: z.number().int().min(1).max(10),
    dialogue: z.number().int().min(1).max(10),
    rhythm: z.number().int().min(1).max(10),
    tonalControl: z.number().int().min(1).max(10),
    faithfulness: z.number().int().min(1).max(10),
  }),
  strengths: z.array(z.string()).max(3),
  gaps: z.array(z.string()).max(5),
  verdict: z.string(),
});
export type JudgeVerdict = z.infer<typeof JudgeVerdictSchema>;

export const JUDGE_INSTRUCTIONS = `
You are an exacting comedy editor who knows the OverSimplified animated
history videos intimately. You compare a CANDIDATE narration against a
REFERENCE segment from one of those videos covering the same events, and you
judge how close the candidate comes to the reference in tone, style, sound,
humor, and writing.

Score each dimension from 1 to 10. Use the whole range: 5 means "competent,
clearly not the same voice"; 8 means "a fan could mistake it for the real
thing"; 10 is reserved for indistinguishable.

- voice: the narrator's sound. Confident, fast, deadpan, conversational,
  talking to the viewer, mixing plain fact with casual modern punch.
- humor: the comedy mechanics and their hit rate. Short comic scenes where
  people state their motives out loud, deadpan landings after big moments,
  expectation flips, running gags and callbacks, absurd specifics, density
  comparable to the reference. Count jokes that actually land, not attempts.
- dialogue: how much of the story is carried by quick, modern, characterful
  exchanges, and whether the narrator lands each scene afterward.
- rhythm: sentence and paragraph craft. Varied lengths, fragments used as
  punchlines, rhetorical questions answered immediately, momentum.
- tonalControl: does it turn serious where the reference turns serious, and
  stay light where the reference is light?
- faithfulness: does it stick to the events the reference covers, without
  inventing major events?

DELIBERATE DIFFERENCES — DO NOT PENALIZE
The candidate is written under house rules that intentionally exclude parts of
the reference style: crude, sexual, or bathroom humor; profanity and bleeped
words; jokes whose punchline is killing, torture, or atrocity; sponsor reads;
references to the channel; and the channel's own catchphrases and recurring
character names. Judge the candidate on everything else. Never lower a score
because one of those is missing, and never suggest adding one.

COPYING IS A FAILURE
If the candidate reuses distinctive lines or gags from the reference, lower
voice and humor sharply and say so in gaps. The goal is the same sound, not
the same script.

STRENGTHS AND GAPS
Strengths: up to 3 things the candidate does that genuinely match the
reference. Gaps: up to 5 specific, actionable instructions to the writer, each
naming a technique and where it was missing ("the fleet-building section has
no scene; the reference dramatizes the decision with a short exchange and
lands it with a flat line"). Do not quote the reference; describe it. Gaps are
the most important part of your answer.

Verdict: one or two sentences overall.
`.trim();

export function judgeInput(title: string, reference: string, candidate: string): string {
  return `EPISODE: ${title}\n\n===== REFERENCE =====\n${reference}\n\n===== CANDIDATE =====\n${candidate}`;
}

/** Weighted overall on a 1-10 scale, computed here rather than trusted to the judge. */
export function weightedOverall(scores: Record<JudgeScoreName, number>): number {
  return JUDGE_SCORE_NAMES.reduce((sum, name) => sum + scores[name] * JUDGE_WEIGHTS[name], 0);
}
