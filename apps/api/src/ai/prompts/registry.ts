import { createHash } from 'node:crypto';

import { DEVELOPER_PROMPT_V1 } from './developer.v1.js';
import { EXEMPLARS_V1 } from './exemplars.v1.js';
import { EXEMPLARS_V2 } from './exemplars.v2.js';
import { OUTPUT_CONTRACT_V1 } from './outputContract.v1.js';
import { OUTPUT_CONTRACT_V2 } from './outputContract.v2.js';
import { STYLE_GUIDE_V1 } from './styleGuide.v1.js';
import { STYLE_GUIDE_V2 } from './styleGuide.v2.js';
import { SYSTEM_PROMPT_V1 } from './system.v1.js';

/**
 * Versioned prompts.
 *
 * Companions are cached forever — the canon is a finite 1,189 chapters, and the
 * economics of this product depend on generating each one about once. That makes
 * cache invalidation the critical concern: a companion produced by an older
 * prompt must never be silently served after the prompt improves.
 *
 * So the cache key uses a *content fingerprint*, not the version label. Change
 * one word of any prompt and the fingerprint changes, which means the old
 * companions stop matching and regenerate on demand. Nobody has to remember to
 * bump a number, because remembering is exactly what fails at 3am.
 *
 * The label is still here because humans need to talk about "v1" — but it is
 * documentation, not correctness.
 */

export interface PromptVersion {
  /** Human label used in logs and dashboards. */
  label: string;
  /** WHO the companion is. */
  systemPrompt: string;
  /** HOW it works — workflow, pacing, debate handling. */
  developerPrompt: string;
  /** What the writing sounds like. */
  styleGuide: string;
  /** Worked examples of the target voice. */
  exemplars: string;
  /** The machine-format bridge. Engineering-owned. */
  outputContract: string;
  /** What changed and why. Append, never rewrite. */
  changelog: readonly string[];
}

/** The layers, in the order they are sent to the model. */
export const PROMPT_LAYERS = [
  'systemPrompt',
  'developerPrompt',
  'styleGuide',
  'exemplars',
  'outputContract',
] as const satisfies readonly (keyof PromptVersion)[];

export const PROMPT_VERSIONS: Readonly<Record<string, PromptVersion>> = {
  v1: {
    label: 'v1',
    systemPrompt: SYSTEM_PROMPT_V1,
    developerPrompt: DEVELOPER_PROMPT_V1,
    styleGuide: STYLE_GUIDE_V1,
    exemplars: EXEMPLARS_V1,
    outputContract: OUTPUT_CONTRACT_V1,
    changelog: [
      'Initial version. Developer prompt as supplied; system prompt is a ' +
        'placeholder pending the authoritative text.',
      'Authoritative system prompt installed, replacing the placeholder. ' +
        'Output contract now answers the "when permitted by the application" ' +
        'condition on direct quotation: permitted, because every translation ' +
        'served is public domain, and quotations must come from the supplied ' +
        'text rather than memory.',
      'Style guide and worked exemplars added as their own layers. Exemplars ' +
        'are the supplied examples with the copyrighted New World Translation ' +
        'excerpts removed, translation-specific divine-name conventions ' +
        'neutralized to keep the house voice denominationally even, pasted ' +
        'footnote artifacts stripped, and factual slips corrected — an ' +
        'exemplar teaches harder than a rule. Schema v2 adds section-level ' +
        'inline quotes and a chapter recap.',
      'Voice section added to the output contract after the first real ' +
        'generations came back in a study-Bible register: accurate and careful ' +
        'but flat. Diagnosis was that voice guidance was outnumbered by ' +
        'constraint text, so the requirements are now concrete and countable ' +
        '(direct address, contractions, a joke per ordinary section, dialogue ' +
        'where the chapter has conversation, a comedic scenario for hard ' +
        'concepts) with a worked before/after calibration example. The ' +
        'humor-stops override for grief and judgment is restated so strictness ' +
        'about humor cannot erode it. Title-is-just-the-reference is now a ' +
        'validation error; direct address and contractions are warnings.',
      'Schema v3 adds objectIntros — the same card treatment as people and ' +
        'places, for objects, customs, practices, measures, and concepts a ' +
        'modern reader slides past without noticing meaning went by. Voice ' +
        'tightened again after output still read stiff: a named ban list of ' +
        'essay constructions ("this demonstrates", "the text presents", "it is ' +
        'worth noting"), a rule against explaining a scene after narrating it, ' +
        'and short-paragraph shape. Both are measured as warnings.',
    ],
  },
  v2: {
    label: 'v2',
    systemPrompt: SYSTEM_PROMPT_V1,
    developerPrompt: DEVELOPER_PROMPT_V1,
    styleGuide: STYLE_GUIDE_V2,
    exemplars: EXEMPLARS_V2,
    outputContract: OUTPUT_CONTRACT_V2,
    changelog: [
      'Branched from v1. System prompt, developer prompt, and output contract ' +
        'are unchanged. The style guide keeps v1 verbatim and adds a NARRATION ' +
        'VOICE section modelled on animated-history narration: personalities ' +
        'built from what the text shows, a narrator who reacts in real time, ' +
        'timing through line breaks, fast zoom-outs for context, plant-and-' +
        'payoff, and a hard tonal drop where humor stops entirely. The reference ' +
        'is named only in a source comment; the prompt describes techniques and ' +
        'forbids borrowing any real narrator\'s lines. Exemplars replaced ' +
        '(not supplemented) with Jonah 1, Genesis 27:18-38, and Genesis 5:18-32 ' +
        'written in the new voice, because the model averages whatever examples ' +
        'it sees. Also fixes the v1 exemplar misquote of Genesis 3:15 by no ' +
        'longer using it.',
      'Reference style now named in the prompt (OverSimplified) after the ' +
        'technique-only description read too polished; the model already knows ' +
        'the style and imitates it better from the name. Reuse of the channel\'s ' +
        'actual lines and catchphrases stays forbidden, and no transcripts are ' +
        'included. Added "tell it through the characters" as the lead technique, ' +
        'and banned justified signposts ("Quick bit of background, because...") ' +
        'in both the guide and the exemplars.',
      'Narration voice rewritten from a close reading of eleven supplied ' +
        'transcripts (sponsor segments excluded), weighted toward the Punic ' +
        'Wars series as the nearest in period to the Bible. Diagnosis: the ' +
        'source is built on a narrate / dramatize / land unit — fact, short ' +
        'comic scene where people say their motives aloud, flat landing — and ' +
        'the previous draft was almost all narrator. The guide now documents ' +
        'that unit plus sentence mechanics, scene types, chapter structure, ' +
        'pacing, the tonal drop, an explicit list of source habits that do not ' +
        'carry over, and a self-check, each with original Scripture examples. ' +
        'Exemplars rebuilt around the unit. No transcript text is included.',
      'Tuned with the style-eval harness (cli/styleEval): 7 transcripts for ' +
        'training, 4 held out. Round 1 fixed the register (contractions, ' +
        'characters who exclaim, build-then-punch rhythm, decisions acted out, ' +
        'dialogue with attitude, no explained jokes); rounds 2-3 added scrappier ' +
        'scenes, entry sketches, forward-leaning endings, hardship-vs-grief, and ' +
        '"the landing adds, never restates". A round-4 Exodus 5 exemplar made ' +
        'scores worse and was reverted. Held-out score 6.33 -> 6.89 / 10, with ' +
        'nearly all of the transferable gain coming from round 1.',
      'Output contract forked to v2. The first full-pipeline Jonah 1 under v2 ' +
        'showed the v1 contract VOICE section (read last, so it wins) pulling ' +
        'against the tuned voice: an explained landing, and a verse quoted then ' +
        'replayed as modern dialogue. v2 replaces only that section — deferring ' +
        'to NARRATION VOICE, keeping the humor-stops override and banned ' +
        'constructions, adding quote-or-dramatize-never-both and the-landing-adds. ' +
        'Every machine-format rule is carried over byte for byte. A humor ' +
        'punch-up pass was trialled and dropped: it changed almost nothing at ' +
        'any price point.',
    ],
  },
};

/**
 * Switching this invalidates every cached companion (the fingerprint changes),
 * so compare first: `npm run generate -- "Jonah 1" --prompt v2`.
 */
export const ACTIVE_PROMPT_VERSION = 'v1';

export function getPromptVersion(label: string = ACTIVE_PROMPT_VERSION): PromptVersion {
  const version = PROMPT_VERSIONS[label];
  if (!version) {
    throw new Error(
      `Unknown prompt version "${label}". Known versions: ${Object.keys(PROMPT_VERSIONS).join(', ')}`,
    );
  }
  return version;
}

/**
 * Short content hash of everything that shapes the model's behaviour.
 *
 * Every layer goes in. The exemplars are the tempting one to leave out, since
 * they only "demonstrate" — but a change to them changes the voice, and omitting
 * them would let a new voice ship while companions written in the old one kept
 * being served from cache.
 *
 * Twelve hex characters is ~48 bits: far more than enough to distinguish the
 * handful of prompt revisions this product will ever have, and short enough to
 * read in a log line or a cache path.
 */
export function fingerprintPrompt(version: PromptVersion): string {
  const hash = createHash('sha256');
  for (const layer of PROMPT_LAYERS) {
    hash.update(version[layer]);
    hash.update('\u0000'); // separator that cannot occur inside a prompt
  }
  return hash.digest('hex').slice(0, 12);
}
